//! File > Print on Windows: the page prints through WebView2's own print settings, which give
//! it its paper size and orientation and leave out the browser's header and footer (date, title,
//! address, page numbers). WebView2's Print window doesn't follow the page's CSS `@page` size,
//! so a landscape page came out turned on portrait paper. The printer, copies and pages are
//! chosen in the app's own Print window. Elsewhere the page uses the system's Print window.

#[derive(serde::Serialize)]
pub struct Printers {
    names: Vec<String>,
    default: Option<String>,
}

/// The printers Windows knows (installed and connected), and its default one.
#[tauri::command]
pub fn printers() -> Printers {
    imp::printers()
}

/// The printer's own settings from the Print screen: collated or not, one or two sides
/// ("one", "long", "short" edge, or "default": the printer's), and "color", "gray" or "default".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Device {
    pub collate: bool,
    pub duplex: Duplex,
    pub color: ColorMode,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Duplex {
    Default,
    One,
    Long,
    Short,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorMode {
    Default,
    Color,
    Gray,
}

/// The settings as the page names them (anything else: the printer's own).
pub fn device(collate: bool, duplex: &str, color: &str) -> Device {
    Device {
        collate,
        duplex: match duplex {
            "one" => Duplex::One,
            "long" => Duplex::Long,
            "short" => Duplex::Short,
            _ => Duplex::Default,
        },
        color: match color {
            "color" => ColorMode::Color,
            "gray" => ColorMode::Gray,
            _ => ColorMode::Default,
        },
    }
}

/// Print the page as it now is to `printer`, on w × h point pages (turned landscape when wider
/// than tall), `copies` times; `pages` like "1-3, 5" (empty: all of them); collated or not, on one
/// or both sides and in color or gray as the Print screen chose (older callers: the printer's own).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn print_page(
    window: tauri::WebviewWindow,
    printer: String,
    w: f64,
    h: f64,
    copies: i32,
    pages: String,
    collate: Option<bool>,
    duplex: Option<String>,
    color: Option<String>,
) -> Result<(), String> {
    crate::test_copy::refuse("the printers")?;
    let d = device(collate.unwrap_or(true), duplex.as_deref().unwrap_or("default"), color.as_deref().unwrap_or("default"));
    imp::print(window, printer, w, h, copies, pages, d).await
}

/// HRESULTs that say the WebView2 runtime lacks an interface or a method (a runtime too old for
/// print settings): E_NOTIMPL and E_NOINTERFACE.
const LACKS_API: [u32; 2] = [0x8000_4001, 0x8000_4002];

/// "unsupported: …", which the page takes as a runtime too old for print settings and prints
/// through the system's Print window instead.
#[cfg_attr(not(windows), allow(dead_code))]
fn unsupported(message: &str) -> String {
    let m = message.trim();
    format!("unsupported: {}", if m.is_empty() { "this WebView2 is too old for print settings" } else { m })
}

/// What to say of a WebView2 call that failed with HRESULT `code`: "unsupported" when the
/// runtime lacks the call, else Windows' own words, or the error's number when it gives none.
#[cfg_attr(not(windows), allow(dead_code))]
fn print_error(code: i32, message: &str) -> String {
    let m = message.trim();
    if LACKS_API.contains(&(code as u32)) {
        unsupported(m)
    } else if m.is_empty() {
        format!("Windows didn't say why printing failed (error 0x{:08X}).", code as u32)
    } else {
        m.to_string()
    }
}

#[cfg(windows)]
mod imp {
    use super::{ColorMode, Device, Duplex, Printers};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PrintCompletedHandler;
    use windows::core::{Interface, HSTRING, PWSTR};
    use windows::Win32::Graphics::Printing::{EnumPrintersW, GetDefaultPrinterW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_INFO_4W};

    pub fn printers() -> Printers {
        let mut names = Vec::new();
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let (mut need, mut count) = (0u32, 0u32);
            let _ = EnumPrintersW(flags, None, 4, None, &mut need, &mut count);
            if need > 0 {
                // u64s, so the PRINTER_INFO_4W records at its start are aligned
                let mut buf = vec![0u64; (need as usize).div_ceil(8)];
                let bytes = std::slice::from_raw_parts_mut(buf.as_mut_ptr().cast::<u8>(), buf.len() * 8);
                if EnumPrintersW(flags, None, 4, Some(bytes), &mut need, &mut count).is_ok() {
                    let infos = std::slice::from_raw_parts(buf.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize);
                    names.extend(infos.iter().filter_map(|i| i.pPrinterName.to_string().ok()));
                }
            }
        }
        let default = unsafe {
            let mut len = 0u32;
            let _ = GetDefaultPrinterW(None, &mut len);
            let mut buf = vec![0u16; len as usize + 1];
            if len > 0 && GetDefaultPrinterW(Some(PWSTR(buf.as_mut_ptr())), &mut len).as_bool() {
                Some(String::from_utf16_lossy(&buf[..(len as usize).saturating_sub(1)]))
            } else {
                None
            }
        };
        Printers { names, default }
    }

    /// A printer that prints to a file (Microsoft Print to PDF, the XPS writer) asks where to save
    /// it in a window of the print spooler's own, which Windows opens minimized behind the app:
    /// bring it up in front for a while after printing starts.
    fn raise_save_window() {
        use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE};
        std::thread::spawn(|| {
            let title = HSTRING::from("Save Print Output As");
            for _ in 0..100 {
                std::thread::sleep(std::time::Duration::from_millis(150));
                // (the dialog's class is #32770)
                if let Ok(w) = unsafe { FindWindowW(&HSTRING::from("#32770"), &title) } {
                    if !w.is_invalid() {
                        unsafe {
                            if IsIconic(w).as_bool() {
                                let _ = ShowWindow(w, SW_RESTORE);
                            }
                            let _ = SetForegroundWindow(w);
                        }
                        return;
                    }
                }
            }
        });
    }

    pub async fn print(window: tauri::WebviewWindow, printer: String, w: f64, h: f64, copies: i32, pages: String, device: Device) -> Result<(), String> {
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let done = tx.clone();
        window
            .with_webview(move |wv| {
                // (only a WebView2 too old for print settings, one whose interfaces or calls can't be
                // had, is "unsupported", which falls back to the system's Print window; a printer
                // name or pages it refuses, or another error, are reported as they are, so the
                // choices made aren't lost)
                let started = (|| -> Result<(), String> {
                    unsafe {
                        let old = |e: windows::core::Error| super::unsupported(&e.message());
                        let fail = |e: windows::core::Error| super::print_error(e.code().0, &e.message());
                        let core: ICoreWebView2_16 = wv.controller().CoreWebView2().map_err(fail)?.cast().map_err(old)?;
                        let env: ICoreWebView2Environment6 = core.cast::<ICoreWebView2_2>().map_err(old)?.Environment().map_err(fail)?.cast().map_err(old)?;
                        let s = env.CreatePrintSettings().map_err(fail)?;
                        let s2: ICoreWebView2PrintSettings2 = s.cast().map_err(old)?;
                        (|| -> windows::core::Result<()> {
                            // the paper upright, turned by the orientation (as WebView2 takes them)
                            s.SetPageWidth(w.min(h) / 72.0)?;
                            s.SetPageHeight(w.max(h) / 72.0)?;
                            s.SetOrientation(if w > h { COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE } else { COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT })?;
                            s.SetMarginTop(0.0)?;
                            s.SetMarginBottom(0.0)?;
                            s.SetMarginLeft(0.0)?;
                            s.SetMarginRight(0.0)?;
                            s.SetScaleFactor(1.0)?;
                            s.SetShouldPrintBackgrounds(true)?;
                            s.SetShouldPrintHeaderAndFooter(false)?;
                            s2.SetMediaSize(COREWEBVIEW2_PRINT_MEDIA_SIZE_CUSTOM)?;
                            s2.SetPrinterName(&HSTRING::from(printer.as_str()))?;
                            s2.SetCopies(copies.clamp(1, 999))?;
                            if !pages.trim().is_empty() {
                                s2.SetPageRanges(&HSTRING::from(pages.trim()))?;
                            }
                            s2.SetCollation(if device.collate { COREWEBVIEW2_PRINT_COLLATION_COLLATED } else { COREWEBVIEW2_PRINT_COLLATION_UNCOLLATED })?;
                            match device.duplex {
                                Duplex::Default => {}
                                Duplex::One => s2.SetDuplex(COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED)?,
                                Duplex::Long => s2.SetDuplex(COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE)?,
                                Duplex::Short => s2.SetDuplex(COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE)?,
                            }
                            match device.color {
                                ColorMode::Default => {}
                                ColorMode::Color => s2.SetColorMode(COREWEBVIEW2_PRINT_COLOR_MODE_COLOR)?,
                                ColorMode::Gray => s2.SetColorMode(COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE)?,
                            }
                            let handler = PrintCompletedHandler::create(Box::new(move |hr, status| {
                                let _ = done.send(match (hr, status) {
                                    (Err(e), _) => Err(super::print_error(e.code().0, &e.message())),
                                    (Ok(()), COREWEBVIEW2_PRINT_STATUS_SUCCEEDED) => Ok(()),
                                    (Ok(()), COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE) => Err("The printer isn't available.".into()),
                                    (Ok(()), _) => Err("The printer couldn't print it.".into()),
                                });
                                Ok(())
                            }));
                            let printing = core.Print(&s, &handler);
                            if printing.is_ok() {
                                raise_save_window();
                            }
                            printing
                        })()
                        .map_err(fail)
                    }
                })();
                if let Err(e) = started {
                    let _ = tx.send(Err(e));
                }
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or_else(|_| Err("Printing stopped.".into())))
            .await
            .map_err(|e| e.to_string())?
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{Device, Printers};

    pub fn printers() -> Printers {
        Printers { names: Vec::new(), default: None }
    }

    pub async fn print(_window: tauri::WebviewWindow, _printer: String, _w: f64, _h: f64, _copies: i32, _pages: String, _device: Device) -> Result<(), String> {
        Err("unsupported: printing through the app's own Print window is on Windows only".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_runtime_without_the_call_is_unsupported_and_other_errors_are_told() {
        // E_NOINTERFACE and E_NOTIMPL: an old runtime, printed through the system's Print window
        assert_eq!(print_error(0x8000_4002_u32 as i32, "No such interface supported"), "unsupported: No such interface supported");
        assert_eq!(print_error(0x8000_4001_u32 as i32, ""), "unsupported: this WebView2 is too old for print settings");
        // E_INVALIDARG (pages or a printer name refused): Windows' own words
        assert_eq!(print_error(0x8007_0057_u32 as i32, "The parameter is incorrect.\r\n"), "The parameter is incorrect.");
        // no words from Windows: its number, with a reason
        assert_eq!(print_error(0x8000_4005_u32 as i32, "  "), "Windows didn't say why printing failed (error 0x80004005).");
        assert_eq!(unsupported(""), "unsupported: this WebView2 is too old for print settings");
    }

    #[test]
    fn the_print_screens_settings_are_read_and_anything_else_is_the_printers_own() {
        assert_eq!(device(false, "long", "gray"), Device { collate: false, duplex: Duplex::Long, color: ColorMode::Gray });
        assert_eq!(device(true, "short", "color"), Device { collate: true, duplex: Duplex::Short, color: ColorMode::Color });
        assert_eq!(device(true, "one", "default"), Device { collate: true, duplex: Duplex::One, color: ColorMode::Default });
        assert_eq!(device(true, "sideways", "sepia"), Device { collate: true, duplex: Duplex::Default, color: ColorMode::Default });
    }
}
