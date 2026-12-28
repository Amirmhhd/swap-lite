use std::io::Write;
use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Keep only a plain file name: no directories, no traversal, no control chars.
fn sanitize_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.').trim().to_string();
    let stem = cleaned.split('.').next().unwrap_or("").to_ascii_uppercase();
    let cleaned = if matches!(stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5"
        | "COM6" | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4"
        | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9") {
        format!("_{cleaned}")
    } else { cleaned };
    if cleaned.is_empty() {
        "swap-lite-output".to_string()
    } else {
        cleaned
    }
}

/// Save converted bytes through the native save dialog.
/// (Blob downloads don't work inside Android/Windows WebViews, so the
/// frontend calls this command when running under Tauri.)
/// Bytes arrive as a raw IPC body — no JSON number-array blow-up —
/// and the suggested file name in the `x-file-name` header.
/// Writing goes through tauri-plugin-fs so Android `content://` URIs
/// from the save dialog work, not just plain filesystem paths.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
    // Windows sends a raw IPC body; Android WebView delivers JSON instead.
    // Accept both so saving works on every platform.
    let data: Vec<u8> = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(value) => {
            let arr = value
                .as_array()
                .or_else(|| value.get("data").and_then(|v| v.as_array()))
                .ok_or_else(|| "Expected file bytes".to_string())?;
            arr.iter()
                .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()).ok_or_else(|| "Bad byte value".to_string()))
                .collect::<Result<Vec<u8>, String>>()?
        }
    };
    let raw_name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_default();
    let name = sanitize_name(&raw_name);

    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_file_name(&name)
            .blocking_save_file();
        match picked {
            Some(path) => {
                let mut opts = OpenOptions::new();
                opts.write(true).create(true).truncate(true);
                let mut file = app
                    .fs()
                    .open(path.clone(), opts)
                    .map_err(|e| e.to_string())?;
                file.write_all(&data).map_err(|e| e.to_string())?;
                file.flush().map_err(|e| e.to_string())?;
                Ok(format!("{path:?}"))
            }
            None => Err("Save cancelled".to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![save_file])
        .run(tauri::generate_context!())
        .expect("error while running SwapLite");
}
