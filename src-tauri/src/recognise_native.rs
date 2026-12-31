// The structure reader run in native ONNX Runtime: the picture's encoder (the slow part, about
// 1.6 s a picture in the page's single-threaded WebAssembly, about 0.2 s here on every core) and
// the decoder's steps (src/recognise_model.rs). The page's worker hands over the picture's pixels
// and gets back the decoder's tokens, scores and hidden states; it still runs the small bond
// reader and reads the tokens itself (src/worker/recognise-worker.ts).
//
// ONNX Runtime is loaded when first needed from the copy the desktop build puts beside the app
// (ort/, fetched and checked by .github/workflows/desktop-build.yml), not linked into it, so a build
// without that copy, a copy that won't load, or a phone only means the page keeps reading in
// WebAssembly: recognise_native_ready says why, and nothing else changes.

/// Whether the native reader can read with this model pack: loads ONNX Runtime and the pack's
/// encoder and decoder the first time (about a second), then answers at once. An error says why not.
#[tauri::command]
pub async fn recognise_native_ready(app: tauri::AppHandle, pack: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || desktop::ready(&app, &pack))
        .await
        .map_err(|e| format!("The native reader stopped: {e}"))?
}

/// The decoder's tokens, scores and hidden states for one picture (recognise_model::Decoded::to_bytes).
/// The body is the picture's pixels (RGBA bytes, already cropped and stretched to the model's
/// square); the "pack" header names the model pack.
#[tauri::command]
pub async fn recognise_decode(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let bytes = crate::payload::bytes(request.body(), "The picture was not sent as bytes.")?.into_owned();
    let pack = request
        .headers()
        .get("pack")
        .and_then(|v| v.to_str().ok())
        .ok_or("No model pack named.")?
        .to_string();
    let rgba = bytes;
    let out = tauri::async_runtime::spawn_blocking(move || desktop::decode(&app, &pack, &rgba))
        .await
        .map_err(|e| format!("The native reader stopped: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

/// Loads ONNX Runtime alone (no model pack needed): the self-test's proof that the copy beside
/// the app loads. An error says why not; "This copy of the app has no ..." when there is none.
#[tauri::command]
pub async fn recognise_native_runtime(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || desktop::runtime_only(&app))
        .await
        .map_err(|e| format!("The native reader stopped: {e}"))?
}

/// Lets go of the native model (after the page fell back to WebAssembly), freeing its memory.
/// (Off the main thread: it waits for a picture still being read, which a stalled one never ends.)
#[tauri::command(async)]
pub fn recognise_native_release() {
    desktop::release();
}

/// Run `f` on the model in `slot` (loaded with `load` when `pack` is not the one it holds). One
/// picture at a time. A panic inside (the runtime's, on a pack that is not what it should be)
/// becomes an error and lets the model go, so it is loaded afresh next time; it never leaves
/// the slot poisoned and the native reader dead until the app restarts.
#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
fn with_slot<M, T>(
    slot: &std::sync::Mutex<Option<(String, M)>>,
    pack: &str,
    load: impl FnOnce() -> Result<M, String>,
    f: impl FnOnce(&mut M) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = match slot.lock() {
        Ok(g) => g,
        Err(p) => {
            // an earlier panic left the slot poisoned: what it holds is not trusted
            let mut g = p.into_inner();
            *g = None;
            slot.clear_poison();
            g
        }
    };
    if guard.as_ref().map_or(true, |(p, _)| p != pack) {
        *guard = None;
        let model = load()?;
        *guard = Some((pack.to_string(), model));
    }
    let model = &mut guard.as_mut().unwrap().1;
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(model))) {
        Ok(r) => r,
        Err(_) => {
            *guard = None;
            Err("The native reader failed on this picture.".into())
        }
    }
}

/// A verbatim Windows path ("\\?\C:\x", "\\?\UNC\server\share\x") as the plain one it stands
/// for ("C:\x", "\\server\share\x"), when that is short enough to be one (under MAX_PATH);
/// anything else as it is.
#[cfg(any(windows, test))]
fn without_verbatim(p: &str) -> String {
    const MAX_PATH: usize = 260;
    let plain = match p.strip_prefix("\\\\?\\") {
        Some(rest) if rest.get(..4).is_some_and(|h| h.eq_ignore_ascii_case("UNC\\")) => format!("\\\\{}", &rest[4..]),
        Some(rest) if rest.len() >= 3 && rest.as_bytes()[0].is_ascii_alphabetic() && rest.as_bytes()[1..3] == *b":\\" => rest.to_string(),
        _ => return p.to_string(),
    };
    if plain.len() < MAX_PATH { plain } else { p.to_string() }
}

/// ONNX Runtime itself, for the 3-D engine too (src/engine3d.rs): loaded once for the whole app.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(crate) use desktop::runtime;
#[cfg(all(test, not(any(target_os = "android", target_os = "ios"))))]
pub(crate) use desktop::load_from;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop {
    use crate::recognise_model::Model;
    use std::path::Path;
    use std::sync::Mutex;
    use tauri::Manager;

    #[cfg(windows)]
    const LIB: &str = "onnxruntime.dll";
    #[cfg(target_os = "macos")]
    const LIB: &str = "libonnxruntime.dylib";
    #[cfg(all(unix, not(target_os = "macos")))]
    const LIB: &str = "libonnxruntime.so";

    /// ONNX Runtime, once loaded, or why it couldn't be (not tried again: the copy won't change while the app runs).
    static RUNTIME: Mutex<Option<Result<ort::environment::Environment, String>>> = Mutex::new(None);
    /// The model of the pack last used. One picture at a time: the page's worker reads one at a time anyway.
    static MODEL: Mutex<Option<(String, Model)>> = Mutex::new(None);

    pub fn runtime(app: &tauri::AppHandle) -> Result<ort::environment::Environment, String> {
        let mut rt = RUNTIME.lock().unwrap_or_else(|p| p.into_inner());
        if rt.is_none() {
            *rt = Some(load(app));
        }
        rt.as_ref().unwrap().clone()
    }

    fn load(app: &tauri::AppHandle) -> Result<ort::environment::Environment, String> {
        let dir = app.path().resource_dir().map_err(|e| format!("No resource folder: {e}"))?;
        load_from(&dir.join("ort"))
    }

    /// ONNX Runtime from the folder `ort` (the library, and on Windows the C++ runtime it needs beside it).
    pub fn load_from(ort: &Path) -> Result<ort::environment::Environment, String> {
        let lib = ort.join(LIB);
        if !lib.is_file() {
            return Err(format!("This copy of the app has no {} (in {}).", LIB, lib.display()));
        }
        with_dll_folder(&lib, || ort::init_from(&lib))
            .map_err(|e| format!("ONNX Runtime ({}) could not be loaded: {e}", lib.display()))?
            .with_name("chemweave-reader")
            .build()
            .map_err(|e| format!("ONNX Runtime could not start: {e}"))
    }

    /// On Windows, the library's own dependencies (the Visual C++ runtime, shipped in ort/ beside
    /// it, as a computer may not have it installed) are looked for in its folder while it loads.
    /// Only for this one library: it is loaded first with LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR, so its
    /// own folder is searched for what it needs, and `f` then finds it loaded already. (Not
    /// SetDllDirectoryW, which changes where the whole app looks for libraries while it is set: any
    /// other thread loading one then could pick up a copy from ort/ in place of the system's.)
    #[cfg(windows)]
    fn with_dll_folder<T>(lib: &Path, f: impl FnOnce() -> T) -> T {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::FreeLibrary;
        use windows_sys::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR};
        // (Tauri's resource folder is the app's own path made canonical, so verbatim, "\\?\C:\...":
        // given as a plain path, which LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR is documented to take)
        let plain = lib.to_str().map(|s| std::path::PathBuf::from(super::without_verbatim(s))).unwrap_or_else(|| lib.to_path_buf());
        let wide: Vec<u16> = plain.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: a NUL-terminated wide string (a full path) that lives across the call; no file handle.
        // A failure (null) is left to `f`, whose own load then says why.
        let held = unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS) };
        let r = f();
        if !held.is_null() {
            // SAFETY: the handle this call loaded; `f`'s own load keeps the library in memory when it succeeded
            unsafe { FreeLibrary(held) };
        }
        r
    }

    #[cfg(not(windows))]
    fn with_dll_folder<T>(_lib: &Path, f: impl FnOnce() -> T) -> T {
        f()
    }

    pub fn runtime_only(app: &tauri::AppHandle) -> Result<(), String> {
        runtime(app).map(|_| ())
    }

    pub fn release() {
        let mut slot = MODEL.lock().unwrap_or_else(|p| p.into_inner());
        *slot = None;
        MODEL.clear_poison();
    }

    /// The pack's model, loaded when the pack changes (or the first time).
    fn with_model<T>(app: &tauri::AppHandle, pack: &str, f: impl FnOnce(&mut Model) -> Result<T, String>) -> Result<T, String> {
        let env = runtime(app)?;
        let folder = crate::recognise::pack_folder(app, pack)?;
        super::with_slot(&MODEL, pack, || Model::load(&env, &folder), f)
    }

    pub fn ready(app: &tauri::AppHandle, pack: &str) -> Result<(), String> {
        with_model(app, pack, |_| Ok(()))
    }

    pub fn decode(app: &tauri::AppHandle, pack: &str, rgba: &[u8]) -> Result<Vec<u8>, String> {
        with_model(app, pack, |model| Ok(model.decode(rgba)?.to_bytes()))
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod desktop {
    const WHY: &str = "The native reader is only in the desktop app.";
    pub fn ready(_: &tauri::AppHandle, _: &str) -> Result<(), String> {
        Err(WHY.into())
    }
    pub fn decode(_: &tauri::AppHandle, _: &str, _: &[u8]) -> Result<Vec<u8>, String> {
        Err(WHY.into())
    }
    pub fn runtime_only(_: &tauri::AppHandle) -> Result<(), String> {
        Err(WHY.into())
    }
    pub fn release() {}
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    #[test]
    fn a_verbatim_windows_path_is_made_plain_for_the_library_search() {
        assert_eq!(super::without_verbatim(r"\\?\C:\Program Files\Chemweave\ort\onnxruntime.dll"), r"C:\Program Files\Chemweave\ort\onnxruntime.dll");
        assert_eq!(super::without_verbatim(r"\\?\UNC\server\share\ort\onnxruntime.dll"), r"\\server\share\ort\onnxruntime.dll");
        assert_eq!(super::without_verbatim(r"C:\Chemweave\ort\onnxruntime.dll"), r"C:\Chemweave\ort\onnxruntime.dll");
        // (a volume path has no plain form, and one too long for a plain path stays verbatim)
        assert_eq!(super::without_verbatim(r"\\?\Volume{0}\ort\onnxruntime.dll"), r"\\?\Volume{0}\ort\onnxruntime.dll");
        let long = format!(r"\\?\C:\{}\onnxruntime.dll", "a".repeat(300));
        assert_eq!(super::without_verbatim(&long), long);
    }

    #[test]
    fn a_panic_in_a_read_is_an_error_and_does_not_kill_the_native_reader() {
        let slot: Mutex<Option<(String, u32)>> = Mutex::new(None);
        let loads = std::cell::Cell::new(0);
        let load = || {
            loads.set(loads.get() + 1);
            Ok(7u32)
        };
        let hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(|_| {})); // (the panic below is the point of the test)
        let got: Result<u32, String> = super::with_slot(&slot, "p", &load, |_| panic!("no output named `logp`"));
        std::panic::set_hook(hook);
        assert_eq!(got, Err("The native reader failed on this picture.".to_string()));
        assert!(!slot.is_poisoned(), "the slot is not left poisoned");
        // the next picture loads the model afresh and is read
        let again = super::with_slot(&slot, "p", &load, |m| Ok(*m + 1));
        assert_eq!(again, Ok(8));
        assert_eq!(loads.get(), 2);
        // and a model that is there is kept for the next picture, until the pack changes
        assert_eq!(super::with_slot(&slot, "p", &load, |m| Ok(*m)), Ok(7));
        assert_eq!(loads.get(), 2);
        assert_eq!(super::with_slot(&slot, "q", &load, |m| Ok(*m)), Ok(7));
        assert_eq!(loads.get(), 3);
    }

    #[test]
    fn a_slot_poisoned_by_an_earlier_panic_is_reset_not_refused() {
        let slot: std::sync::Arc<Mutex<Option<(String, u32)>>> = std::sync::Arc::new(Mutex::new(Some(("p".into(), 1))));
        let s2 = slot.clone();
        let hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(|_| {}));
        let _ = std::thread::spawn(move || {
            let _held = s2.lock().unwrap();
            panic!("died holding the slot");
        })
        .join();
        std::panic::set_hook(hook);
        assert!(slot.is_poisoned());
        let got = super::with_slot(&slot, "p", || Ok(5u32), |m| Ok(*m));
        assert_eq!(got, Ok(5), "loaded again rather than refused");
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    #[test]
    fn a_missing_library_is_said_plainly() {
        let dir = std::env::temp_dir().join("chemweave-no-ort-here");
        let e = super::desktop::load_from(&dir).err().expect("there is no library there");
        assert!(e.starts_with("This copy of the app has no"), "{e}");
    }
}
