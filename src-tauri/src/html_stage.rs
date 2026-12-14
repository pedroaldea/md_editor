//! Serves an HTML document being text-edited from its own `mdhtml://` origin.
//!
//! The app's own CSP forbids inline scripts, and `srcdoc` frames inherit it, so
//! slide decks would not run. Served from this scheme the document gets no CSP
//! from us, runs inside a sandboxed (opaque-origin) iframe, and can still load
//! images, fonts and styles that sit next to the original file.

use std::borrow::Cow;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, Runtime, State, UriSchemeContext};

pub const SCHEME: &str = "mdhtml";

const MAX_ASSET_BYTES: u64 = 64 * 1024 * 1024;

struct StagedDocument {
    name: String,
    html: String,
    base_dir: PathBuf,
}

#[derive(Default)]
pub struct StagedHtml {
    document: Mutex<Option<StagedDocument>>,
    revision: Mutex<u64>,
}

fn percent_encode_segment(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{:02X}", byte));
        }
    }
    encoded
}

fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut output = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = value.get(index + 1..index + 3)?;
            output.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            output.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(output).ok()
}

fn asset_mime(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => return None,
    })
}

/// Resolves a request path to a file inside `base_dir`, refusing anything that escapes it.
fn resolve_asset(base_dir: &Path, relative: &str) -> Option<PathBuf> {
    let relative_path = Path::new(relative);
    if relative_path
        .components()
        .any(|component| !matches!(component, Component::Normal(_)))
    {
        return None;
    }
    let candidate = base_dir.join(relative_path).canonicalize().ok()?;
    let base = base_dir.canonicalize().ok()?;
    if !candidate.starts_with(&base) || !candidate.is_file() {
        return None;
    }
    asset_mime(&candidate)?;
    Some(candidate)
}

fn frame_url(name: &str, revision: u64) -> String {
    let encoded = percent_encode_segment(name);
    if cfg!(windows) {
        format!("http://{SCHEME}.localhost/{encoded}?v={revision}")
    } else {
        format!("{SCHEME}://localhost/{encoded}?v={revision}")
    }
}

#[tauri::command]
pub fn stage_html_document(
    state: State<'_, StagedHtml>,
    path: String,
    html: String,
) -> Result<String, String> {
    let file_path = PathBuf::from(&path);
    let name = file_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("document.html")
        .to_string();
    let base_dir = file_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("/"));

    let revision = {
        let mut revision = state.revision.lock().map_err(|_| "stage lock poisoned")?;
        *revision += 1;
        *revision
    };
    let mut document = state.document.lock().map_err(|_| "stage lock poisoned")?;
    *document = Some(StagedDocument {
        name: name.clone(),
        html,
        base_dir,
    });
    Ok(frame_url(&name, revision))
}

fn respond(status: StatusCode, mime: &str, body: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "no-store")
        .body(Cow::<'static, [u8]>::Owned(body))
        .unwrap_or_else(|_| Response::new(Cow::Owned(Vec::new())))
}

pub fn handle_request<R: Runtime>(
    context: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Cow<'static, [u8]>> {
    let not_found = || respond(StatusCode::NOT_FOUND, "text/plain", b"Not found".to_vec());
    let state = context.app_handle().state::<StagedHtml>();
    let Ok(guard) = state.document.lock() else {
        return not_found();
    };
    let Some(document) = guard.as_ref() else {
        return not_found();
    };

    let raw_path = request.uri().path().trim_start_matches('/');
    let Some(relative) = percent_decode(raw_path) else {
        return not_found();
    };

    if relative == document.name {
        return respond(
            StatusCode::OK,
            "text/html; charset=utf-8",
            document.html.clone().into_bytes(),
        );
    }

    let Some(asset) = resolve_asset(&document.base_dir, &relative) else {
        return not_found();
    };
    let mime = asset_mime(&asset).unwrap_or("application/octet-stream");
    match std::fs::metadata(&asset) {
        Ok(metadata) if metadata.len() <= MAX_ASSET_BYTES => {}
        _ => return not_found(),
    }
    match std::fs::read(&asset) {
        Ok(bytes) => respond(StatusCode::OK, mime, bytes),
        Err(_) => not_found(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_and_decodes_file_names() {
        let name = "2026 y Plan 2027 · Comité.html";
        let encoded = percent_encode_segment(name);
        assert!(!encoded.contains(' '));
        assert_eq!(percent_decode(&encoded).as_deref(), Some(name));
    }

    #[test]
    fn serves_only_static_assets_inside_the_document_folder() {
        let root = tempfile::tempdir().expect("tempdir");
        let base = root.path().join("deck");
        std::fs::create_dir_all(base.join("img")).unwrap();
        std::fs::write(base.join("img/logo.png"), b"png").unwrap();
        std::fs::write(base.join("notes.txt"), b"secret").unwrap();
        std::fs::write(root.path().join("outside.png"), b"png").unwrap();

        assert!(resolve_asset(&base, "img/logo.png").is_some());
        assert!(resolve_asset(&base, "notes.txt").is_none(), "non-asset types are refused");
        assert!(resolve_asset(&base, "../outside.png").is_none(), "parent folders are refused");
        assert!(resolve_asset(&base, "/etc/hosts").is_none(), "absolute paths are refused");
    }

    #[test]
    fn frame_urls_use_the_custom_scheme() {
        let url = frame_url("a b.html", 3);
        assert!(url.ends_with("/a%20b.html?v=3"));
    }
}
