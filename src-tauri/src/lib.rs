//! HMarkdown back end: file access, file association, single instance,
//! auto-reload, math macros file and PDF export. The window never loads
//! anything from the network (see `on_navigation` and the CSP in tauri.conf.json).

mod pdf;
mod watch;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Files given on the command line at start-up (double-click in Explorer).
struct LaunchFiles(Mutex<Vec<String>>);

const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;

/// Turn command-line arguments into existing file paths.
fn file_args(args: &[String], cwd: Option<&Path>) -> Vec<String> {
    args.iter()
        .skip(1) // the program itself
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| {
            let p = PathBuf::from(a);
            let p = if p.is_absolute() {
                p
            } else {
                match cwd {
                    Some(c) => c.join(p),
                    None => std::env::current_dir().ok()?.join(p),
                }
            };
            p.is_file().then(|| p.to_string_lossy().into_owned())
        })
        .collect()
}

/// Decode a text file: UTF-8 (with or without BOM) or UTF-16 with BOM.
fn decode_text(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        let le = bytes[0] == 0xFF;
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        return String::from_utf16_lossy(&units);
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

#[tauri::command]
fn launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[tauri::command]
fn read_text_file(app: AppHandle, path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("not a file".into());
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err("the file is larger than 64 MB".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    // Let the preview show images stored next to the document (and in subfolders).
    if let Some(dir) = p.parent() {
        let _ = app.asset_protocol_scope().allow_directory(dir, true);
    }
    Ok(decode_text(&bytes))
}

#[tauri::command]
fn watch_file(path: String, watcher: State<'_, watch::FileWatcher>) -> Result<(), String> {
    watcher.watch(&path)
}

#[tauri::command]
fn unwatch_file(path: String, watcher: State<'_, watch::FileWatcher>) {
    watcher.unwatch(&path)
}

#[derive(Serialize)]
struct Macros {
    content: String,
    path: String,
}

/// The user's KaTeX macros file, %APPDATA%\com.hameefy.hmarkdown\macros.tex.
/// It is created with examples the first time.
#[tauri::command]
fn load_macros(app: AppHandle, default_content: String) -> Result<Macros, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("macros.tex");
    if !file.exists() {
        std::fs::write(&file, default_content.replace('\n', "\r\n")).map_err(|e| e.to_string())?;
    }
    let content = decode_text(&std::fs::read(&file).map_err(|e| e.to_string())?);
    Ok(Macros { content, path: file.to_string_lossy().into_owned() })
}

#[tauri::command]
async fn export_pdf(window: WebviewWindow, path: String) -> Result<(), String> {
    pdf::print_to_pdf(&window, path).await
}

/// Only the app's own pages may be shown in the window. Links are opened by the
/// front end in the default browser instead.
fn allowed_navigation(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "http" | "https" => {
            let host = url.host_str().unwrap_or("");
            host == "tauri.localhost"
                || host == "asset.localhost"
                || (cfg!(debug_assertions) && (host == "127.0.0.1" || host == "localhost"))
        }
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch hands its files to this window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = file_args(&argv, Some(Path::new(&cwd)));
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if !files.is_empty() {
                let _ = app.emit_to("main", "open-files", files);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(LaunchFiles(Mutex::new(file_args(&std::env::args().collect::<Vec<_>>(), None))))
        .setup(|app| {
            app.manage(watch::FileWatcher::new(app.handle().clone()));
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("HMarkdown")
                .inner_size(1120.0, 840.0)
                .min_inner_size(480.0, 360.0)
                .on_navigation(allowed_navigation)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            launch_files,
            read_text_file,
            watch_file,
            unwatch_file,
            load_macros,
            export_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running HMarkdown");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_bom_and_utf16() {
        assert_eq!(decode_text(b"\xEF\xBB\xBF# Hi"), "# Hi");
        assert_eq!(decode_text(b"\xFF\xFE#\x00 \x00H\x00i\x00"), "# Hi");
        assert_eq!(decode_text("√x".as_bytes()), "√x");
    }

    #[test]
    fn keeps_only_existing_files() {
        let dir = std::env::temp_dir();
        let f = dir.join("hmd_test_file.md");
        std::fs::write(&f, "x").unwrap();
        let args = vec!["hmarkdown.exe".into(), "--flag".into(), "hmd_test_file.md".into(), "missing.md".into()];
        let got = file_args(&args, Some(&dir));
        assert_eq!(got, vec![f.to_string_lossy().into_owned()]);
    }
}
