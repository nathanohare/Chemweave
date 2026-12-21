// The parts of the embedded drawings (ole.rs) that are only bytes and text, kept apart from the
// Windows code so they are tested on every system.
//
// Word and PowerPoint draw an embedded object from the picture saved with it, its "presentation"
// (a stream named "\2OlePres000" in the object's storage), and refuse to paste an object that has
// none (coordinators #1434). Its layout is Microsoft's published one: [MS-OLEDS] 2.3.4
// OLEPresentationStream, with the clipboard format as in 2.3.1 ClipboardFormatOrAnsiString.

#![cfg_attr(not(windows), allow(dead_code))]

/// The old-style metafile's clipboard format (CF_METAFILEPICT): the presentation every OLE
/// container reads. Its data is a Windows metafile ([MS-OLEDS] 2.3.4, Data).
pub const CF_METAFILEPICT: u32 = 3;
/// The enhanced metafile's clipboard format (CF_ENHMETAFILE).
pub const CF_ENHMETAFILE: u32 = 14;
/// The name of the first presentation stream ("\2OlePres" and three digits, [MS-OLEDS] 2.3.4).
pub const PRES_STREAM: &str = "\u{2}OlePres000";
/// The default handler's first content aspect (DVASPECT_CONTENT).
const DVASPECT_CONTENT: u32 = 1;

/// A presentation stream holding a picture in a standard clipboard format (`format`), `width` and
/// `height` its size in hundredths of a millimetre (a metafile's extent in MM_ANISOTROPIC,
/// [MS-OLEDS] 2.1.8), for no particular printer, of the whole drawing.
pub fn presentation(format: u32, width: i32, height: i32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(40 + data.len());
    let mut put = |v: u32| out.extend_from_slice(&v.to_le_bytes());
    put(0xFFFF_FFFF); // AnsiClipboardFormat.MarkerOrLength: a standard format follows
    put(format); // AnsiClipboardFormat.FormatOrAnsiString
    put(4); // TargetDeviceSize: no TargetDevice
    put(DVASPECT_CONTENT); // Aspect
    put(u32::MAX); // Lindex: -1, the whole picture
    put(0); // Advf: kept up to date whenever the drawing changes
    put(0); // Reserved1
    put(width as u32);
    put(height as u32);
    put(data.len() as u32); // Size
    out.extend_from_slice(data);
    // (no Reserved2 or table of contents: a stream may end after its data, 2.3.4)
    out
}

/// A presentation stream read back: its standard clipboard format, size and data.
#[derive(Debug, PartialEq)]
pub struct Presentation<'a> {
    pub format: u32,
    pub width: i32,
    pub height: i32,
    pub data: &'a [u8],
}

/// Read a presentation stream; None when it is not one, has no size, or names its format by name.
/// ([MS-OLEDS] 2.3.1 ClipboardFormatOrAnsiString: a MarkerOrLength of 0xFFFFFFFF or 0xFFFFFFFE
/// both mean a standard clipboard format follows, in 4 bytes; 0 means none, and any other value
/// is the length of a registered format's name, which no format read here has.)
pub fn read_presentation<'a>(bytes: &'a [u8]) -> Option<Presentation<'a>> {
    let mut at = 0usize;
    let mut take = |n: usize| -> Option<&'a [u8]> {
        let end = at.checked_add(n).filter(|&e| e <= bytes.len())?;
        let s = &bytes[at..end];
        at = end;
        Some(s)
    };
    let mut word = || take(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let format = match word()? {
        0xFFFF_FFFF | 0xFFFF_FFFE => word()?,
        _ => return None,
    };
    let target = word()? as usize;
    if target < 4 {
        return None;
    }
    take(target - 4)?;
    let mut word = || take(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let (_aspect, _lindex, _advf, _reserved) = (word()?, word()?, word()?, word()?);
    let (width, height, size) = (word()? as i32, word()? as i32, word()? as usize);
    // (the document's bytes, not ours: a picture of no size, or of a negative one, is not one)
    if width <= 0 || height <= 0 {
        return None;
    }
    let data = take(size)?;
    Some(Presentation { format, width, height, data })
}

/// The name of this app's own stream that keeps the picture's size beside the drawing: the
/// presentation streams belong to Windows' handler once the object is in a document, and it may
/// hold them open while the object runs, so the size is kept where this app can always read it.
pub const SIZE_STREAM: &str = "Size";

/// The picture's size (hundredths of a millimetre) as kept in SIZE_STREAM: width, height.
pub fn size_bytes(width: i32, height: i32) -> [u8; 8] {
    let mut out = [0u8; 8];
    out[..4].copy_from_slice(&width.to_le_bytes());
    out[4..].copy_from_slice(&height.to_le_bytes());
    out
}

/// SIZE_STREAM read back; None unless it holds a size of something.
pub fn read_size(bytes: &[u8]) -> Option<(i32, i32)> {
    let b = bytes.get(..8)?;
    let (w, h) = (i32::from_le_bytes([b[0], b[1], b[2], b[3]]), i32::from_le_bytes([b[4], b[5], b[6], b[7]]));
    (w > 0 && h > 0).then_some((w, h))
}

/// An enhanced metafile's frame (its header's rclFrame) as a size in hundredths of a millimetre.
pub fn emf_size(emf: &[u8]) -> Option<(i32, i32)> {
    if emf.len() < 40 {
        return None;
    }
    let at = |i: usize| i32::from_le_bytes([emf[i], emf[i + 1], emf[i + 2], emf[i + 3]]);
    let (l, t, r, b) = (at(24), at(28), at(32), at(36));
    // (read from a document's bytes: a frame too wide to measure is not a size)
    let (w, h) = (r.checked_sub(l)?, b.checked_sub(t)?);
    (w > 0 && h > 0).then_some((w, h))
}

/// The most this app reads from one stream of an object's storage (a document's bytes, which a
/// damaged or hostile file could make any length): 256 MiB, far above any drawing with photos.
pub const MAX_STREAM: usize = 256 << 20;

/// Whether a stream of `len` bytes is one Load reads back (MAX_STREAM): a larger one is not
/// written, so no drawing is saved in a document that could not be opened from it again.
pub fn fits_in_stream(len: usize) -> bool {
    len <= MAX_STREAM
}

/// Said when a drawing is too large to put back in its document.
pub const TOO_LARGE: &str = "This drawing is too large to put back in the other program (over 256 MB). Save it as a file here instead.";

/// The picture a drawing saved here is shown by: the one saved with it, or, for a drawing emptied
/// before its save (it has no picture: there is nothing to draw), a blank one made by `blank`, not
/// the picture from before, which Word would go on showing.
pub fn saved_picture(emf: Vec<u8>, blank: impl FnOnce() -> Vec<u8>) -> Vec<u8> {
    if emf.is_empty() {
        blank()
    } else {
        emf
    }
}

/// An enhanced metafile that draws nothing, `width` by `height` hundredths of a millimetre: the
/// picture of a new, empty drawing (Insert > Object), so its size, its picture and the picture the
/// document saves agree. Two records, as [MS-EMF] lays them out: the header (2.3.4.2 EMR_HEADER,
/// 88 bytes) and the end of file (2.3.4.1 EMR_EOF, 20 bytes).
pub fn blank_emf(width: i32, height: i32) -> Vec<u8> {
    let mut out = Vec::with_capacity(108);
    let mut put = |v: i32| out.extend_from_slice(&v.to_le_bytes());
    put(1); // Type: EMR_HEADER
    put(88); // Size
    for v in [0, 0, -1, -1] {
        put(v); // Bounds: nothing drawn (an empty inclusive rectangle)
    }
    for v in [0, 0, width, height] {
        put(v); // Frame, in .01 mm
    }
    put(0x464D_4520); // Signature: " EMF"
    put(0x0001_0000); // Version
    put(108); // Bytes: the whole metafile
    put(2); // Records
    put(1); // Handles (index 0 is reserved, so at least 1), then Reserved, both 16-bit
    put(0); // nDescription
    put(0); // offDescription
    put(0); // nPalEntries
    put(1024); // Device: a reference screen 1024 by 768 pixels,
    put(768);
    put(320); // Millimeters: 320 by 240 mm
    put(240);
    put(14); // Type: EMR_EOF
    put(20); // Size
    put(0); // nPalEntries
    put(16); // offPalEntries
    put(20); // SizeLast
    out
}

/// What a format sent for the clipboard becomes beside our own object ("Embed Source"):
/// `object` is None when the copy has no object, Some(made) when it has one, made or not.
/// The object's descriptor goes only with an object that was made. Plain text (CF_UNICODETEXT)
/// goes only without one: PowerPoint pastes plain text before an object, so a drawing came in as
/// a text box of its SMILES (coordinators #1434); a copy whose object couldn't be made keeps its
/// text, so it still pastes as something in a text box.
pub fn goes_beside_object(name: &str, object: Option<bool>) -> bool {
    match name {
        "Object Descriptor" => object == Some(true),
        "CF_UNICODETEXT" => object != Some(true),
        _ => true,
    }
}

/// Whether these bytes are an enhanced metafile: its first record is the header (type 1) with the
/// " EMF" signature ([MS-EMF] 2.2.9 Header Object).
pub fn is_emf(data: &[u8]) -> bool {
    data.len() >= 44 && data[0..4] == 1u32.to_le_bytes() && data[40..44] == 0x464D_4520u32.to_le_bytes()
}

/// The name a document is shown by: Word gives its full path (C:\Users\…\Report.docx, a network
/// path \\server\share\…, or a web address for a document kept online), PowerPoint its file name
/// only, which may itself hold a slash ("Q1/Q2 results" stays whole).
pub fn document_name(doc: &str) -> String {
    let doc = doc.trim();
    let lower = doc.to_ascii_lowercase();
    let web = lower.starts_with("http://") || lower.starts_with("https://");
    let b = doc.as_bytes();
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'\\' | b'/');
    let unc = doc.starts_with("\\\\") || doc.starts_with("//");
    if !(web || drive || unc) {
        return doc.to_string();
    }
    // (a web address's query and fragment are not part of its name)
    let path = if web { doc.split(['?', '#']).next().unwrap_or(doc) } else { doc };
    let name = path.trim_end_matches(['\\', '/']).rsplit(['\\', '/']).next().unwrap_or(path);
    let name = if web { percent_decoded(name) } else { name.to_string() };
    if name.trim().is_empty() { doc.to_string() } else { name }
}

/// A web address's part with its %XX escapes decoded (as UTF-8; a broken escape is kept as it is).
fn percent_decoded(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_metafile_presentation_as_published() {
        // [MS-OLEDS] 2.3.4: format marker, CF_METAFILEPICT (3), TargetDeviceSize 4, DVASPECT_CONTENT,
        // lindex -1, advf, reserved, width, height, size, then the data itself
        let p = presentation(CF_METAFILEPICT, 5080, 2540, &[1, 2, 3]);
        let words: Vec<u32> = p[..40].chunks(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        assert_eq!(words, vec![0xFFFF_FFFF, 3, 4, 1, 0xFFFF_FFFF, 0, 0, 5080, 2540, 3]);
        assert_eq!(&p[40..], &[1, 2, 3]);
    }

    #[test]
    fn reads_its_own_presentation_back() {
        let p = presentation(CF_METAFILEPICT, 1234, 567, b"metafile");
        assert_eq!(read_presentation(&p), Some(Presentation { format: 3, width: 1234, height: 567, data: b"metafile" }));
        // cut short, or with no format, it is not one
        assert_eq!(read_presentation(&p[..p.len() - 1]), None);
        assert_eq!(read_presentation(&[0, 0, 0, 0]), None);
    }

    #[test]
    fn reads_the_published_example_header() {
        // [MS-OLEDS] 3.3, the first 40 bytes of its example (a CF_DIB presentation), with the data cut to 2 bytes
        let mut b = vec![
            0xFF, 0xFF, 0xFF, 0xFF, 0x08, 0, 0, 0, 0x04, 0, 0, 0, 0x01, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0x02, 0, 0, 0, 0, 0, 0, 0, 0x91,
            0x74, 0, 0, 0xA7, 0x42, 0, 0,
        ];
        b.extend_from_slice(&2u32.to_le_bytes());
        b.extend_from_slice(&[0x28, 0]);
        let p = read_presentation(&b).unwrap();
        assert_eq!((p.format, p.width, p.height, p.data), (8, 0x7491, 0x42A7, &[0x28u8, 0][..]));
    }

    #[test]
    fn skips_a_target_device() {
        let mut b = vec![];
        for w in [0xFFFF_FFFEu32, 3, 8] {
            b.extend_from_slice(&w.to_le_bytes());
        }
        b.extend_from_slice(&[9, 9, 9, 9]); // four bytes of device
        for w in [1u32, u32::MAX, 0, 0, 10, 20, 1] {
            b.extend_from_slice(&w.to_le_bytes());
        }
        b.push(7);
        assert_eq!(read_presentation(&b), Some(Presentation { format: 3, width: 10, height: 20, data: &[7] }));
    }

    #[test]
    fn tells_an_enhanced_metafile_and_its_size() {
        // [MS-EMF] 2.2.9: type 1, size, bounds, then rclFrame (left, top, right, bottom) in .01 mm at 24, " EMF" at 40
        let mut emf = vec![0u8; 88];
        emf[0] = 1;
        for (i, v) in [100i32, 200, 5180, 2740].iter().enumerate() {
            emf[24 + 4 * i..28 + 4 * i].copy_from_slice(&v.to_le_bytes());
        }
        emf[40..44].copy_from_slice(b" EMF");
        assert!(is_emf(&emf));
        assert_eq!(emf_size(&emf), Some((5080, 2540)));
        assert!(!is_emf(&emf[..40]));
        assert!(!is_emf(b"\x01\0\x09\0 not an EMF, a Windows metafile........................"));
    }

    #[test]
    fn keeps_the_size_beside_the_drawing() {
        assert_eq!(read_size(&size_bytes(5080, 2540)), Some((5080, 2540)));
        assert_eq!(size_bytes(1, 2), [1, 0, 0, 0, 2, 0, 0, 0]);
        assert_eq!(read_size(&size_bytes(0, 2540)), None);
        assert_eq!(read_size(&[1, 0, 0]), None);
    }

    #[test]
    fn shows_a_document_by_its_file_name() {
        assert_eq!(document_name(r"C:\Users\jdoe\Documents\Report.docx"), "Report.docx");
        assert_eq!(document_name("https://example.org/Shared/Talk.pptx"), "Talk.pptx");
        assert_eq!(document_name("Talk.pptx"), "Talk.pptx");
        assert_eq!(document_name(""), "");
        // a network path, and a drive path written with forward slashes
        assert_eq!(document_name(r"\\server\share\Lab\Report.docx"), "Report.docx");
        assert_eq!(document_name("D:/Talks/Talk.pptx"), "Talk.pptx");
        // a web address: no query or fragment, its escapes decoded
        assert_eq!(document_name("https://example.org/Shared%20Documents/Group%20Report.docx?web=1#page"), "Group Report.docx");
        assert_eq!(document_name("HTTPS://example.org/a/caf%C3%A9.docx"), "café.docx");
        assert_eq!(document_name("https://example.org/a/100%25%zz.docx"), "100%%zz.docx");
        // a name of its own (PowerPoint's), slash and all, stays whole
        assert_eq!(document_name("Q1/Q2 results"), "Q1/Q2 results");
        assert_eq!(document_name(r"Notes \ draft"), r"Notes \ draft");
    }

    #[test]
    fn a_frame_too_wide_to_measure_is_no_size() {
        let mut emf = vec![0u8; 88];
        emf[0] = 1;
        for (i, v) in [i32::MIN, 0, i32::MAX, 10].iter().enumerate() {
            emf[24 + 4 * i..28 + 4 * i].copy_from_slice(&v.to_le_bytes());
        }
        assert_eq!(emf_size(&emf), None);
    }

    #[test]
    fn a_presentation_of_no_size_is_none() {
        assert_eq!(read_presentation(&presentation(CF_METAFILEPICT, 0, 567, b"x")), None);
        assert_eq!(read_presentation(&presentation(CF_METAFILEPICT, 1234, -5, b"x")), None);
    }

    #[test]
    fn a_new_drawing_has_a_blank_picture_of_its_size() {
        // [MS-EMF] 2.3.4.2: an 88-byte header whose nBytes is the file's length, then the
        // 20-byte EMR_EOF (type 14) that 2.3.4.1 says ends every metafile
        let emf = blank_emf(5000, 2500);
        assert_eq!(emf.len(), 108);
        assert!(is_emf(&emf));
        assert_eq!(emf_size(&emf), Some((5000, 2500)));
        let word = |i: usize| u32::from_le_bytes([emf[i], emf[i + 1], emf[i + 2], emf[i + 3]]);
        assert_eq!((word(4), word(48), word(52)), (88, 108, 2));
        assert_eq!((word(88), word(92), word(104)), (14, 20, 20));
    }

    #[test]
    fn plain_text_goes_only_without_an_object() {
        // the object made: its descriptor goes, the plain text does not (PowerPoint would paste that)
        assert!(goes_beside_object("Object Descriptor", Some(true)));
        assert!(!goes_beside_object("CF_UNICODETEXT", Some(true)));
        // the object couldn't be made: no descriptor of an object that isn't there, and the text goes
        assert!(!goes_beside_object("Object Descriptor", Some(false)));
        assert!(goes_beside_object("CF_UNICODETEXT", Some(false)));
        // no object asked for (a table, the object type turned off): the text goes
        assert!(goes_beside_object("CF_UNICODETEXT", None));
        // the other formats always go
        for f in ["SMILES", "CF_ENHMETAFILE", "CF_DIB", "Embed Source"] {
            assert!(goes_beside_object(f, Some(true)) && goes_beside_object(f, Some(false)) && goes_beside_object(f, None), "{f}");
        }
    }

    #[test]
    fn an_emptied_drawing_is_saved_with_a_blank_picture() {
        let blank = || blank_emf(5000, 2500);
        // the drawing emptied: no picture comes with it, so a blank one, not the one from before
        assert_eq!(saved_picture(Vec::new(), blank), blank_emf(5000, 2500));
        // a drawing with something in it keeps the picture it came with
        let pic = blank_emf(1200, 800);
        assert_eq!(saved_picture(pic.clone(), blank), pic);
    }

    #[test]
    fn nothing_is_written_larger_than_load_reads_back() {
        assert!(fits_in_stream(0) && fits_in_stream(MAX_STREAM));
        assert!(!fits_in_stream(MAX_STREAM + 1));
    }
}
