//! Auto-reload: watch the folders of open files and tell the front end when one
//! of the open files changes (including "save via rename", which many editors
//! and tools such as Claude Code use).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

/// Windows paths are case-insensitive and may use either slash.
fn key(p: &Path) -> String {
    p.to_string_lossy().replace('/', "\\").to_lowercase()
}

#[derive(Default)]
struct State {
    /// normalised path -> (path as the front end knows it, number of tabs)
    files: HashMap<String, (String, usize)>,
    /// watched folder -> number of open files in it
    dirs: HashMap<PathBuf, usize>,
}

pub struct FileWatcher {
    state: Arc<Mutex<State>>,
    watcher: Mutex<Option<RecommendedWatcher>>,
    app: AppHandle,
}

impl FileWatcher {
    pub fn new(app: AppHandle) -> Self {
        Self { state: Arc::default(), watcher: Mutex::new(None), app }
    }

    fn ensure_watcher(&self) -> Result<(), String> {
        let mut w = self.watcher.lock().unwrap();
        if w.is_some() {
            return Ok(());
        }
        let state = self.state.clone();
        let app = self.app.clone();
        let watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            let Ok(event) = res else { return };
            if matches!(event.kind, EventKind::Access(_)) {
                return;
            }
            let st = state.lock().unwrap();
            for p in &event.paths {
                if let Some((original, _)) = st.files.get(&key(p)) {
                    let _ = app.emit_to("main", "file-changed", original.clone());
                }
            }
        })
        .map_err(|e| e.to_string())?;
        *w = Some(watcher);
        Ok(())
    }

    pub fn watch(&self, path: &str) -> Result<(), String> {
        let p = PathBuf::from(path);
        let dir = p.parent().ok_or("file has no folder")?.to_path_buf();
        self.ensure_watcher()?;
        let mut st = self.state.lock().unwrap();
        let entry = st.files.entry(key(&p)).or_insert_with(|| (path.to_string(), 0));
        entry.1 += 1;
        let count = st.dirs.entry(dir.clone()).or_insert(0);
        *count += 1;
        if *count == 1 {
            drop(st);
            if let Some(w) = self.watcher.lock().unwrap().as_mut() {
                w.watch(&dir, RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn unwatch(&self, path: &str) {
        let p = PathBuf::from(path);
        let Some(dir) = p.parent().map(Path::to_path_buf) else { return };
        let mut st = self.state.lock().unwrap();
        let k = key(&p);
        if let Some(entry) = st.files.get_mut(&k) {
            entry.1 -= 1;
            if entry.1 == 0 {
                st.files.remove(&k);
            }
        }
        let remove_dir = match st.dirs.get_mut(&dir) {
            Some(c) => {
                *c -= 1;
                *c == 0
            }
            None => false,
        };
        if remove_dir {
            st.dirs.remove(&dir);
            drop(st);
            if let Some(w) = self.watcher.lock().unwrap().as_mut() {
                let _ = w.unwatch(&dir);
            }
        }
    }
}
