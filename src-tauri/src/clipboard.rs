// The Windows clipboard. Web pages can only put text and PNG pictures on the clipboard, but
// Word and PowerPoint want a vector picture (EMF) and ChemDraw wants its own format, so on
// Windows the page hands the data to these commands. Other systems use the page's clipboard.
//
// The page sends one block of bytes holding every format: a count, then for each format its
// name and data, each preceded by its length (32-bit little-endian). Format names are the
// registered clipboard names ("ChemDraw Interchange Format"), or "CF_ENHMETAFILE", "CF_DIB"
// and "CF_UNICODETEXT" for the built-in formats used here. Formats are put on the clipboard
// in the order given, most detailed first, since programs take the first one they know.

/// The clipboard formats a name is read from, in order. An object is on the clipboard as "Embed
/// Source" when the program that made it, or a document it was just pasted in, copied it, and as
/// "Embedded Object" when PowerPoint or Word copied one kept in a file. Here "Embed Source" asks for
/// the drawing in one of our own objects, and "Embedded Object" for any program's object as it is.
#[cfg_attr(not(windows), allow(dead_code))]
fn read_names(name: &str) -> Vec<&str> {
    match name {
        "Embed Source" | "Embedded Object" => vec!["Embed Source", "Embedded Object"],
        _ => vec![name],
    }
}

/// Split the block the page sent into (name, data) pairs.
pub fn unpack(block: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    fn take<'a>(block: &'a [u8], at: &mut usize, n: usize) -> Result<&'a [u8], String> {
        let end = at.checked_add(n).filter(|&e| e <= block.len()).ok_or("clipboard data is cut short")?;
        let s = &block[*at..end];
        *at = end;
        Ok(s)
    }
    fn len(block: &[u8], at: &mut usize) -> Result<usize, String> {
        let b = take(block, at, 4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
    }
    let mut at = 0usize;
    let count = len(block, &mut at)?;
    let mut out = Vec::with_capacity(count.min(16));
    for _ in 0..count {
        let n = len(block, &mut at)?;
        let name = String::from_utf8(take(block, &mut at, n)?.to_vec()).map_err(|_| "bad format name")?;
        let n = len(block, &mut at)?;
        out.push((name, take(block, &mut at, n)?.to_vec()));
    }
    Ok(out)
}

/// One (name, data) pair in the same layout, for sending clipboard contents back to the page.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn pack(name: &str, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + name.len() + data.len());
    out.extend_from_slice(&1u32.to_le_bytes());
    out.extend_from_slice(&(name.len() as u32).to_le_bytes());
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(data);
    out
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE, HWND};
    use windows_sys::Win32::Graphics::Gdi::{DeleteEnhMetaFile, GetEnhMetaFileBits, SetEnhMetaFileBits};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData, GetClipboardFormatNameW,
        IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};

    const CF_DIB: u32 = 8;
    const CF_UNICODETEXT: u32 = 13;
    const CF_ENHMETAFILE: u32 = 14;

    /// The clipboard, open for as long as this lives.
    struct Open;
    impl Open {
        fn new(owner: HWND) -> Result<Open, String> {
            // another program may be using it for a moment
            for _ in 0..20 {
                if unsafe { OpenClipboard(owner) } != 0 {
                    return Ok(Open);
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            Err("the clipboard is being used by another program. Try again.".into())
        }
    }
    impl Drop for Open {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn format_id(name: &str) -> u32 {
        match name {
            "CF_DIB" => CF_DIB,
            "CF_UNICODETEXT" => CF_UNICODETEXT,
            "CF_ENHMETAFILE" => CF_ENHMETAFILE,
            _ => unsafe { RegisterClipboardFormatW(wide(name).as_ptr()) },
        }
    }

    fn global(bytes: &[u8]) -> Result<HANDLE, String> {
        unsafe {
            let h = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if h.is_null() {
                return Err("there is not enough memory".into());
            }
            let p = GlobalLock(h) as *mut u8;
            if p.is_null() {
                GlobalFree(h);
                return Err("there is not enough memory".into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            GlobalUnlock(h);
            Ok(h)
        }
    }

    /// Put the formats on the clipboard; Some(note) when our own object ("Embed Source") couldn't
    /// be made and was left out (the rest of the copy still goes, with its plain text: see
    /// ole_pres::goes_beside_object).
    pub fn write(owner: *mut c_void, items: &[(String, Vec<u8>)]) -> Result<Option<String>, String> {
        // our own object, made from the drawing and its picture, the metafile beside it (see ole.rs),
        // before anything goes on the clipboard: whether it was made decides what goes beside it
        let mut note = None;
        let mut object = items.iter().find(|(n, _)| n == "Embed Source").map(|(_, data)| {
            let emf = items.iter().find(|(n, _)| n == "CF_ENHMETAFILE").map_or(&[][..], |(_, d)| d.as_slice());
            crate::ole::win::embed_source(data, emf).map_err(|e| note = Some(e)).ok()
        });
        let made = object.as_ref().map(Option::is_some);
        let open = Open::new(owner);
        let mut emptied = false;
        let result = (|| {
            open.as_ref().map_err(Clone::clone)?;
            if unsafe { EmptyClipboard() } == 0 { return Err("the clipboard couldn't be emptied (another program may be using it)".to_string()); }
            emptied = true;
            for (name, data) in items {
                if !crate::ole_pres::goes_beside_object(name, made) {
                    continue;
                }
                let id = format_id(name);
                if id == 0 {
                    return Err("the clipboard didn't accept one of the copy's formats".into());
                }
                unsafe {
                    if name == "Embed Source" {
                        // (one that couldn't be made is left out, and the picture and the rest still go)
                        let Some(h) = object.as_mut().and_then(Option::take) else { continue };
                        if SetClipboardData(id, h.0).is_null() {
                            GlobalFree(h.0);
                            return Err("the clipboard didn't accept the copy".into());
                        }
                    } else if id == CF_ENHMETAFILE {
                        let emf = SetEnhMetaFileBits(data.len() as u32, data.as_ptr());
                        if emf.is_null() {
                            return Err("the picture couldn't be made".into());
                        }
                        if SetClipboardData(id, emf).is_null() {
                            DeleteEnhMetaFile(emf);
                            return Err("the clipboard didn't accept the copy".into());
                        }
                    } else {
                        let bytes: Vec<u8> = if name == "Object Descriptor" {
                            // sent as the picture's width and height in hundredths of a millimetre
                            let at = |i: usize| data.get(i..i + 4).map_or(0, |b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]));
                            crate::ole::win::object_descriptor(windows::Win32::Foundation::SIZE { cx: at(0), cy: at(4) })
                        } else if id == CF_UNICODETEXT {
                            let text = String::from_utf8_lossy(data);
                            wide(&text).iter().flat_map(|u| u.to_le_bytes()).collect()
                        } else {
                            data.clone()
                        };
                        let h = global(&bytes)?;
                        if SetClipboardData(id, h).is_null() {
                            GlobalFree(h);
                            return Err("the clipboard didn't accept the copy".into());
                        }
                    }
                }
            }
            Ok(())
        })();
        // (a copy that failed part way leaves nothing: the formats already there, the text without the
        // structure say, would be pasted as if they were the whole copy)
        if result.is_err() && emptied {
            unsafe { EmptyClipboard() };
        }
        // (an object made but not handed to the clipboard is let go of here)
        if let Some(Some(h)) = object {
            unsafe { GlobalFree(h.0) };
        }
        result.map(|()| note)
    }

    /// The data of the first of `names` that is on the clipboard.
    pub fn read(owner: *mut c_void, names: &[String]) -> Result<Option<(String, Vec<u8>)>, String> {
        let _open = Open::new(owner)?;
        for (name, id) in names.iter().flat_map(|name| super::read_names(name).into_iter().map(move |read| (name, format_id(read)))) {
            if id == 0 || unsafe { IsClipboardFormatAvailable(id) } == 0 {
                continue;
            }
            unsafe {
                let h = GetClipboardData(id);
                if h.is_null() {
                    continue;
                }
                if id == CF_ENHMETAFILE {
                    // a metafile is a handle, not memory: ask for its bytes (an EMF file)
                    let n = GetEnhMetaFileBits(h, 0, null_mut());
                    if n == 0 {
                        continue;
                    }
                    let mut bytes = vec![0u8; n as usize];
                    if GetEnhMetaFileBits(h, n, bytes.as_mut_ptr()) == 0 {
                        continue;
                    }
                    return Ok(Some((name.clone(), bytes)));
                }
                if name == "Embed Source" {
                    // the drawing inside one of our objects (copied from Word); other programs' objects are skipped
                    match crate::ole::win::drawing_in(windows::Win32::Foundation::HGLOBAL(h)) {
                        Some(cdxml) => return Ok(Some((name.clone(), cdxml))),
                        None => continue,
                    }
                }
                let p = GlobalLock(h) as *const u8;
                if p.is_null() {
                    continue;
                }
                let mut bytes = std::slice::from_raw_parts(p, GlobalSize(h)).to_vec();
                GlobalUnlock(h);
                if id == CF_UNICODETEXT {
                    let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&u| u != 0).collect();
                    bytes = String::from_utf16_lossy(&units).into_bytes();
                }
                return Ok(Some((name.clone(), bytes)));
            }
        }
        Ok(None)
    }

    /// Names of the formats on the clipboard (to find out what another program copied).
    pub fn formats(owner: *mut c_void) -> Result<Vec<String>, String> {
        let _open = Open::new(owner)?;
        let mut out = Vec::new();
        let mut id = 0u32;
        loop {
            id = unsafe { EnumClipboardFormats(id) };
            if id == 0 {
                break;
            }
            let mut buf = [0u16; 256];
            let n = unsafe { GetClipboardFormatNameW(id, buf.as_mut_ptr(), buf.len() as i32) };
            out.push(if n > 0 { String::from_utf16_lossy(&buf[..n as usize]) } else { format!("#{id}") });
        }
        Ok(out)
    }

    /// Read the clipboard on a thread of its own, one read at a time. A program that never hands over what
    /// it copied keeps that thread, and the clipboard, until it answers or ends: the paste says so after a
    /// while, and the next ones at once.
    pub fn aside<T: Send + 'static>(read: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
        use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
        static READING: AtomicBool = AtomicBool::new(false);
        // (the read under way was given up on)
        static STUCK: AtomicBool = AtomicBool::new(false);
        let limit = std::time::Instant::now() + std::time::Duration::from_secs(20);
        let stuck = || "the program that made the copy is not answering. Try again once it does, or close it.".to_string();
        while READING.swap(true, SeqCst) {
            if STUCK.load(SeqCst) || std::time::Instant::now() > limit {
                return Err(stuck());
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        struct Done;
        impl Drop for Done {
            fn drop(&mut self) {
                STUCK.store(false, SeqCst);
                READING.store(false, SeqCst);
            }
        }
        // (its own time, however long it waited for its turn)
        let limit = std::time::Instant::now() + std::time::Duration::from_secs(20);
        let (send, got) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _done = Done;
            // (an object on the clipboard is opened as the OLE library does, which wants its thread set up)
            let com = unsafe { windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED) };
            let _ = send.send(read());
            if com.is_ok() {
                unsafe { windows::Win32::System::Com::CoUninitialize() };
            }
        });
        got.recv_timeout(limit.saturating_duration_since(std::time::Instant::now())).unwrap_or_else(|_| {
            // (set for a read that ended just now, it is taken back by the next one's end)
            STUCK.store(READING.load(SeqCst), SeqCst);
            Err(stuck())
        })
    }

    pub fn null() -> *mut c_void {
        null_mut()
    }
}

#[cfg(windows)]
fn owner(window: &tauri::WebviewWindow) -> *mut std::ffi::c_void {
    window.hwnd().map(|h| h.0 as *mut std::ffi::c_void).unwrap_or(win::null())
}

/// Put pictures, ChemDraw data and text on the clipboard (Windows only).
/// Answers with a note when a part of the copy was left out (its object for Word), for the page to say.
#[tauri::command]
pub fn clipboard_write(window: tauri::WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    crate::test_copy::refuse("the clipboard")?;
    let block = crate::payload::bytes(request.body(), "expected clipboard data")?;
    let items = unpack(&block)?;
    #[cfg(windows)]
    return win::write(owner(&window), &items);
    #[cfg(not(windows))]
    {
        let _ = (window, items);
        Err("not available on this system".into())
    }
}

/// Wait for a read on a thread meant for waiting, so the other commands go on.
#[cfg(windows)]
async fn waited<T: Send + 'static>(read: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(read).await.map_err(|e| e.to_string())?
}

/// The first of the named formats found on the clipboard, packed as (name, data); empty if none.
/// (Beside the window: the program that copied it may take its time to make the data, or not answer at
/// all. Opened for no window, so a copy made meanwhile finds it in use, as it would another program's.)
#[tauri::command]
pub async fn clipboard_read(names: Vec<String>) -> Result<tauri::ipc::Response, String> {
    crate::test_copy::refuse("the clipboard")?;
    #[cfg(windows)]
    return Ok(tauri::ipc::Response::new(match waited(move || win::aside(move || win::read(win::null(), &names))).await? {
        Some((name, data)) => pack(&name, &data),
        None => Vec::new(),
    }));
    #[cfg(not(windows))]
    {
        let _ = names;
        Ok(tauri::ipc::Response::new(Vec::new()))
    }
}

/// Names of the formats on the clipboard.
#[tauri::command]
pub async fn clipboard_formats() -> Result<Vec<String>, String> {
    crate::test_copy::refuse("the clipboard")?;
    #[cfg(windows)]
    return waited(|| win::aside(|| win::formats(win::null()))).await;
    #[cfg(not(windows))]
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_object_copied_from_a_saved_file_is_read_as_our_own_too() {
        assert_eq!(read_names("Embed Source"), ["Embed Source", "Embedded Object"]);
        assert_eq!(read_names("Embedded Object"), ["Embed Source", "Embedded Object"]);
        assert_eq!(read_names("CF_UNICODETEXT"), ["CF_UNICODETEXT"]);
    }

    #[test]
    fn packs_and_unpacks() {
        let block = pack("PNG", &[1, 2, 3]);
        assert_eq!(unpack(&block).unwrap(), vec![("PNG".to_string(), vec![1, 2, 3])]);
        assert!(unpack(&block[..block.len() - 1]).is_err());
    }
}
