use tauri_plugin_dialog::DialogExt;

/// Save converted bytes through the native save dialog.
/// (Blob downloads don't work inside Android/Windows WebViews, so the
/// frontend calls this command when running under Tauri.)
#[tauri::command]
fn save_file(app: tauri::AppHandle, name: String, data: Vec<u8>) -> Result<String, String> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&name)
        .blocking_save_file();
    match picked {
        Some(path) => {
            let path = path.into_path().map_err(|e| e.to_string())?;
            std::fs::write(&path, &data).map_err(|e| e.to_string())?;
            Ok(path.display().to_string())
        }
        None => Err("Save cancelled".to_string()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_file])
        .run(tauri::generate_context!())
        .expect("error while running SwapLite");
}
