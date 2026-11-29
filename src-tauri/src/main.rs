// Prevents an extra console window on Windows in release builds. Do not remove.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    nouveau_safe_rendering();
    chem_illustrator_lib::run();
}

/// On NVIDIA cards run by the open-source nouveau driver, WebKitGTK sharing its GPU buffers with
/// the desktop's compositor can fault the GPU and take the whole desktop down (seen on a GTX 970
/// under KDE Plasma, Wayland, with the window maximized at 4K). Drawing stays on the GPU; only the
/// buffer sharing is turned off, as WebKitGTK's own setting does. Someone who has set it keeps
/// their choice. Must run before any thread starts (setting the environment is not thread-safe).
#[cfg(target_os = "linux")]
fn nouveau_safe_rendering() {
    const VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    if std::env::var_os(VAR).is_some() {
        return;
    }
    let nouveau = std::fs::read_dir("/sys/class/drm").into_iter().flatten().flatten().any(|e| {
        e.file_name().to_string_lossy().starts_with("renderD")
            && std::fs::read_link(e.path().join("device/driver"))
                .is_ok_and(|d| d.file_name().is_some_and(|n| n == "nouveau"))
    });
    if nouveau {
        // (first thing in main, before any other thread exists)
        std::env::set_var(VAR, "1");
    }
}
