//! Links in a document that point to files on this computer. A document can come
//! from anyone, so a click must never run a program. Only the types listed here
//! are handed to Windows to open; anything else is only shown in its folder.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri_plugin_opener::{open_path, reveal_item_in_dir};

/// An allow-list, because the list of types that Windows can run is open-ended
/// (.exe, .bat, .cmd, .ps1, .vbs, .js, .py, .lnk, .msi, .scr, …). Web pages, SVG
/// pictures and Office files that can hold macros are left out as well.
const OPENABLE: &[&str] = &[
    // documents
    "pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp",
    // pictures
    "png", "jpg", "jpeg", "gif", "bmp", "webp", "tif", "tiff",
    // text and data
    "txt", "md", "markdown", "mmd", "tex", "bib", "log", "csv", "tsv", "json", "yaml", "yml",
    // sound and video
    "mp3", "wav", "mp4", "webm", "mov",
];

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Opened,
    /// Not opened; selected in its folder.
    Shown,
    /// Not opened, and the folder could not be shown either.
    Refused,
}

fn may_open(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else { return false };
    // A colon would name a hidden stream of another file (Windows).
    !name.contains(':')
        && path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| OPENABLE.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

#[tauri::command]
pub async fn open_linked_file(path: String) -> Result<Outcome, String> {
    let p = PathBuf::from(&path);
    let meta = std::fs::metadata(&p).map_err(|_| "the file was not found".to_string())?;
    if meta.is_file() && may_open(&p) {
        open_path(&p, None::<&str>).map_err(|e| e.to_string())?;
        return Ok(Outcome::Opened);
    }
    let shown = reveal_item_in_dir(&p);
    // Showing a folder is what was asked for; showing a file instead of opening it is not.
    match shown {
        Ok(()) if meta.is_dir() => Ok(Outcome::Opened),
        Ok(()) => Ok(Outcome::Shown),
        Err(e) if meta.is_dir() => Err(e.to_string()),
        Err(_) => Ok(Outcome::Refused),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_documents_and_pictures() {
        for name in ["paper.pdf", "fig.PNG", "data.csv", "refs.bib", "macros.tex", "report.docx"] {
            assert!(may_open(Path::new(name)), "{name}");
        }
    }

    #[test]
    fn never_opens_anything_that_can_run() {
        for name in [
            "run.bat", "run.BAT", "setup.exe", "a.cmd", "a.com", "a.ps1", "a.vbs", "a.js", "a.py", "a.lnk",
            "a.msi", "a.scr", "a.hta", "a.reg", "a.url", "a.jar", "page.html", "drawing.svg", "macro.xlsm",
            "old.doc", "noextension", ".bat", "paper.pdf.exe", "file.pdf ", "file.bat.", "a.exe:b.txt",
        ] {
            assert!(!may_open(Path::new(name)), "{name}");
        }
    }
}
