//! The bytes a page sends with a command. They come raw; but once one message has failed on its way,
//! Tauri's page side sends every later one as JSON until the page is loaded again. A command that took
//! only raw bytes would then refuse every save and recovery copy, so the bytes are read either way:
//! raw, as {"base64": "..."} (src/io/raw-bytes.ts), or as Tauri's own list of numbers.

use base64::Engine;
use std::borrow::Cow;
use tauri::ipc::InvokeBody;

/// The bytes of a command's body, or `wanted` as the error.
pub(crate) fn bytes<'a>(body: &'a InvokeBody, wanted: &str) -> Result<Cow<'a, [u8]>, String> {
    let json = match body {
        InvokeBody::Raw(b) => return Ok(Cow::Borrowed(b)),
        InvokeBody::Json(v) => v,
    };
    let read = match json {
        serde_json::Value::Array(list) => list.iter().map(|n| n.as_u64().and_then(|n| u8::try_from(n).ok())).collect(),
        // (only an object of that one name: a command's ordinary arguments are not bytes)
        serde_json::Value::Object(o) if o.len() == 1 => {
            o.get("base64").and_then(|t| t.as_str()).and_then(|t| base64::engine::general_purpose::STANDARD.decode(t).ok())
        }
        _ => None,
    };
    // (what src/io/raw-bytes.ts sends when the text would be too long)
    if json.get("tooLarge").is_some() {
        return Err("This file is too large to save until Chemweave is restarted. Save your other work first, then restart it.".into());
    }
    read.map(Cow::Owned).ok_or_else(|| wanted.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn bytes_are_read_raw_as_base64_and_as_numbers() {
        assert_eq!(&*bytes(&InvokeBody::Raw(vec![0, 255]), "no").unwrap(), [0, 255]);
        assert_eq!(&*bytes(&InvokeBody::Json(json!({ "base64": "AP8=" })), "no").unwrap(), [0, 255]);
        assert_eq!(&*bytes(&InvokeBody::Json(json!([0, 255])), "no").unwrap(), [0, 255]);
        // an empty file is one too
        assert!(bytes(&InvokeBody::Json(json!({ "base64": "" })), "no").unwrap().is_empty());
        assert!(bytes(&InvokeBody::Json(json!([])), "no").unwrap().is_empty());
    }

    #[test]
    fn one_too_large_to_send_says_so() {
        assert!(bytes(&InvokeBody::Json(json!({ "tooLarge": true })), "no").unwrap_err().contains("too large"));
    }

    #[test]
    fn anything_else_is_refused_never_written_as_an_empty_file() {
        for v in [json!(null), json!({}), json!([256]), json!([-1]), json!([1.5]), json!(["1"]), json!({ "base64": "A" }), json!({ "base64": 1 }), json!({ "base64": "AP8=", "path": "x" }), json!("AP8=")] {
            assert_eq!(bytes(&InvokeBody::Json(v.clone()), "expected bytes").unwrap_err(), "expected bytes", "{v}");
        }
    }
}
