//! HMarkdown back end: file access, file association, single instance,
//! auto-reload, math macros file and PDF export. The window never loads
//! anything from the network (see `on_navigation` and the CSP in tauri.conf.json).

mod files;
mod open;
mod pdf;
mod watch;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Files given on the command line at start-up (double-click in Explorer).
struct LaunchFiles(Mutex<Vec<String>>);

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

#[tauri::command]
fn launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// Let the preview show images stored next to the document (and in subfolders).
fn allow_pictures(app: &AppHandle, document: &Path) {
    if let Some(dir) = document.parent() {
        let _ = app.asset_protocol_scope().allow_directory(dir, true);
    }
}

#[tauri::command]
fn read_text_file(app: AppHandle, path: String) -> Result<files::Document, String> {
    let p = PathBuf::from(&path);
    let document = files::read(&p)?;
    allow_pictures(&app, &p);
    Ok(document)
}

// async: a slow or synchronised drive must not freeze the window.
#[tauri::command]
async fn save_text_file(
    app: AppHandle,
    path: String,
    content: String,
    encoding: files::Encoding,
    eol: files::Eol,
    expected: Option<String>,
) -> Result<files::Saved, String> {
    let p = PathBuf::from(&path);
    let saved = files::save(&p, &content, encoding, eol, expected.as_deref())?;
    allow_pictures(&app, &p);
    Ok(saved)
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
    let content = files::decode(&std::fs::read(&file).map_err(|e| e.to_string())?).content;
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
            save_text_file,
            watch_file,
            unwatch_file,
            load_macros,
            export_pdf,
            open::open_linked_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running HMarkdown");
}

#[cfg(test)]
mod tests {
    use super::*;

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
