//! Reading and saving documents without changing anything the writer did not
//! change: the encoding (UTF-8, with or without BOM, or UTF-16) and the line
//! endings are remembered, a save is all-or-nothing, and a save never
//! overwrites a version of the file that the window has not seen.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

pub const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;

/// The window may only write documents of these types.
const SAVE_EXTENSIONS: [&str; 9] =
    ["md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "txt", "mmd", "mermaid"];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Encoding {
    #[serde(rename = "utf-8")]
    Utf8,
    #[serde(rename = "utf-8-bom")]
    Utf8Bom,
    #[serde(rename = "utf-16le")]
    Utf16Le,
    #[serde(rename = "utf-16be")]
    Utf16Be,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Eol {
    Lf,
    Crlf,
    Cr,
}

#[derive(Serialize, Debug)]
pub struct Document {
    /// Text with "\n" line endings.
    pub content: String,
    pub encoding: Encoding,
    pub eol: Eol,
    /// Some bytes could not be decoded, so saving over the file would lose them.
    pub lossy: bool,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Saved {
    Saved,
    /// The file on disk is not the version the window expected; nothing was written.
    Conflict,
}

fn normalise(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// The most frequent line ending (a file without any is given CRLF on Windows).
fn dominant_eol(text: &str) -> Eol {
    let crlf = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - crlf;
    let cr = text.matches('\r').count() - crlf;
    if crlf + lf + cr == 0 {
        if cfg!(windows) { Eol::Crlf } else { Eol::Lf }
    } else if crlf >= lf && crlf >= cr {
        Eol::Crlf
    } else if lf >= cr {
        Eol::Lf
    } else {
        Eol::Cr
    }
}

/// Decode a text file: UTF-8 (with or without BOM) or UTF-16 with BOM.
pub fn decode(bytes: &[u8]) -> Document {
    let (text, encoding, lossy) = if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        let le = bytes[0] == 0xFF;
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        let odd = bytes.len() % 2 != 0;
        let (text, bad) = match String::from_utf16(&units) {
            Ok(s) => (s, false),
            Err(_) => (String::from_utf16_lossy(&units), true),
        };
        (text, if le { Encoding::Utf16Le } else { Encoding::Utf16Be }, bad || odd)
    } else {
        let (body, encoding) = match bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
            Some(rest) => (rest, Encoding::Utf8Bom),
            None => (bytes, Encoding::Utf8),
        };
        match std::str::from_utf8(body) {
            Ok(s) => (s.to_string(), encoding, false),
            Err(_) => (String::from_utf8_lossy(body).into_owned(), encoding, true),
        }
    };
    Document { eol: dominant_eol(&text), content: normalise(&text), encoding, lossy }
}

pub fn encode(content: &str, encoding: Encoding, eol: Eol) -> Vec<u8> {
    let text = normalise(content);
    let text = match eol {
        Eol::Lf => text,
        Eol::Crlf => text.replace('\n', "\r\n"),
        Eol::Cr => text.replace('\n', "\r"),
    };
    match encoding {
        Encoding::Utf8 => text.into_bytes(),
        Encoding::Utf8Bom => [&[0xEF, 0xBB, 0xBF], text.as_bytes()].concat(),
        Encoding::Utf16Le => [0xFF, 0xFE]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect(),
        Encoding::Utf16Be => [0xFE, 0xFF]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_be_bytes))
            .collect(),
    }
}

pub fn read(path: &Path) -> Result<Document, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("not a file".into());
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err("the file is larger than 64 MB".into());
    }
    Ok(decode(&fs::read(path).map_err(|e| e.to_string())?))
}

fn is_document(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| SAVE_EXTENSIONS.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// Whether `path` still holds the text the window expects (or does not exist).
/// Without an expectation, anything may be replaced.
fn unchanged(path: &Path, expected: Option<&str>) -> std::io::Result<bool> {
    let Some(expected) = expected else { return Ok(true) };
    match fs::read(path) {
        Ok(bytes) => {
            let now = decode(&bytes);
            Ok(!now.lossy && now.content == normalise(expected))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e),
    }
}

/// Save `content` to `path`. With `expected`, the file must still hold that text
/// (or not exist any more); otherwise `Saved::Conflict` is returned.
pub fn save(
    path: &Path,
    content: &str,
    encoding: Encoding,
    eol: Eol,
    expected: Option<&str>,
) -> Result<Saved, String> {
    const REFUSED: &str = "HMarkdown saves only Markdown, Mermaid and text files (for example .md)";
    if !is_document(path) {
        return Err(REFUSED.into());
    }
    // One save at a time, so that two of our own cannot interleave.
    static SAVING: Mutex<()> = Mutex::new(());
    let _guard = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    // Save through a symbolic link to the file it points to, which must be a document too.
    let target: PathBuf = if path.is_symlink() {
        fs::canonicalize(path).map_err(|e| e.to_string())?
    } else {
        path.to_path_buf()
    };
    if !is_document(&target) {
        return Err(REFUSED.into());
    }
    if !unchanged(&target, expected).map_err(|e| e.to_string())? {
        return Ok(Saved::Conflict);
    }
    write_atomic(&target, &encode(content, encoding, eol), expected).map_err(|e| e.to_string())
}

/// Write to a temporary file beside the target, flush it to disk, then put it in
/// the target's place. A crash or a full disk leaves the old file intact. The
/// target is compared once more at that last moment, because writing takes time.
fn write_atomic(target: &Path, bytes: &[u8], expected: Option<&str>) -> std::io::Result<Saved> {
    static SERIAL: AtomicU32 = AtomicU32::new(0);
    let existing = fs::metadata(target).ok();
    if existing.as_ref().is_some_and(|m| m.permissions().readonly()) {
        return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "the file is read-only"));
    }
    let name = target.file_name().ok_or(std::io::ErrorKind::InvalidInput)?.to_string_lossy();
    let temp = target.with_file_name(format!(
        ".{name}.{}-{}.hmd-tmp",
        std::process::id(),
        SERIAL.fetch_add(1, Ordering::Relaxed)
    ));
    let result = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        if !unchanged(target, expected)? {
            Ok(Saved::Conflict)
        } else if target.exists() {
            replace(&temp, target, expected)
        } else {
            fs::rename(&temp, target).map(|()| Saved::Saved)
        }
    })();
    if !matches!(result, Ok(Saved::Saved)) {
        let _ = fs::remove_file(&temp);
    }
    result
}

/// ReplaceFileW keeps the old file's creation date, permissions and attributes.
/// Another program (a virus scanner, a sync client) may hold the file for a
/// moment, so a few attempts are made.
#[cfg(windows)]
fn replace(temp: &Path, target: &Path, expected: Option<&str>) -> std::io::Result<Saved> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS};

    let wide = |p: &Path| -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() };
    let (from, to) = (wide(temp), wide(target));
    let mut last = None;
    for attempt in 0..5u64 {
        let done = unsafe {
            ReplaceFileW(PCWSTR(to.as_ptr()), PCWSTR(from.as_ptr()), PCWSTR::null(), REPLACE_FILE_FLAGS(0), None, None)
        };
        if done.is_ok() {
            return Ok(Saved::Saved);
        }
        std::thread::sleep(std::time::Duration::from_millis(40 * (attempt + 1)));
        if !unchanged(target, expected)? {
            return Ok(Saved::Conflict);
        }
        // Some drives (network shares, FAT) do not support ReplaceFileW.
        match fs::rename(temp, target) {
            Ok(()) => return Ok(Saved::Saved),
            Err(e) => last = Some(e),
        }
    }
    Err(last.unwrap_or_else(|| std::io::ErrorKind::Other.into()))
}

#[cfg(not(windows))]
fn replace(temp: &Path, target: &Path, _expected: Option<&str>) -> std::io::Result<Saved> {
    let permissions = fs::metadata(target)?.permissions();
    fs::set_permissions(temp, permissions)?;
    fs::rename(temp, target).map(|()| Saved::Saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hmd_files_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn decodes_utf8_bom_and_utf16() {
        assert_eq!(decode(b"\xEF\xBB\xBF# Hi").content, "# Hi");
        assert_eq!(decode(b"\xFF\xFE#\x00 \x00H\x00i\x00").content, "# Hi");
        assert_eq!(decode("√x".as_bytes()).content, "√x");
    }

    #[test]
    fn unchanged_text_keeps_every_byte() {
        let samples: [&[u8]; 5] = [
            b"a\nb\n",
            b"a\r\nb\r\n",
            b"\xEF\xBB\xBFa\r\nb",
            b"\xFF\xFEa\x00\r\x00\n\x00\xb1\x03",
            b"\xFE\xFF\x00a\x00\n\x03\xb1",
        ];
        for bytes in samples {
            let d = decode(bytes);
            assert!(!d.lossy);
            assert_eq!(encode(&d.content, d.encoding, d.eol), bytes);
        }
    }

    #[test]
    fn reports_bytes_that_cannot_be_decoded() {
        assert!(decode(b"caf\xE9").lossy);
        assert!(decode(b"\xFF\xFEa\x00b").lossy);
        assert!(!decode("café".as_bytes()).lossy);
    }

    #[test]
    fn saves_new_and_existing_files_without_leftovers() {
        let dir = scratch("save");
        let f = dir.join("note.md");
        assert_eq!(save(&f, "one\n", Encoding::Utf8, Eol::Crlf, None), Ok(Saved::Saved));
        assert_eq!(fs::read(&f).unwrap(), b"one\r\n");
        assert_eq!(save(&f, "two\n", Encoding::Utf8, Eol::Lf, Some("one\n")), Ok(Saved::Saved));
        assert_eq!(fs::read(&f).unwrap(), b"two\n");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[test]
    fn does_not_overwrite_an_unseen_change() {
        let dir = scratch("conflict");
        let f = dir.join("note.md");
        fs::write(&f, "theirs").unwrap();
        assert_eq!(save(&f, "mine", Encoding::Utf8, Eol::Lf, Some("old")), Ok(Saved::Conflict));
        assert_eq!(fs::read_to_string(&f).unwrap(), "theirs");
        // A file that was deleted meanwhile is simply written again.
        fs::remove_file(&f).unwrap();
        assert_eq!(save(&f, "mine", Encoding::Utf8, Eol::Lf, Some("old")), Ok(Saved::Saved));
    }

    #[test]
    fn compares_again_at_the_moment_of_replacing() {
        let dir = scratch("late");
        let f = dir.join("note.md");
        fs::write(&f, "theirs").unwrap(); // as if written after the first comparison
        assert_eq!(write_atomic(&f, b"mine", Some("old")).unwrap(), Saved::Conflict);
        assert_eq!(fs::read_to_string(&f).unwrap(), "theirs");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_cannot_lead_a_save_into_another_file_type() {
        let dir = scratch("link");
        let script = dir.join("run.bat");
        let real = dir.join("real.md");
        fs::write(&script, "keep").unwrap();
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink(&script, dir.join("note.md")).unwrap();
        std::os::unix::fs::symlink(&real, dir.join("alias.md")).unwrap();
        assert!(save(&dir.join("note.md"), "x", Encoding::Utf8, Eol::Lf, None).is_err());
        assert_eq!(fs::read_to_string(&script).unwrap(), "keep");
        assert_eq!(save(&dir.join("alias.md"), "new", Encoding::Utf8, Eol::Lf, Some("old")), Ok(Saved::Saved));
        assert_eq!(fs::read_to_string(&real).unwrap(), "new");
        assert!(dir.join("alias.md").is_symlink());
    }

    #[test]
    fn refuses_other_file_types_and_read_only_files() {
        let dir = scratch("refuse");
        assert!(save(&dir.join("run.bat"), "x", Encoding::Utf8, Eol::Lf, None).is_err());
        assert!(save(&dir.join("noext"), "x", Encoding::Utf8, Eol::Lf, None).is_err());
        let f = dir.join("locked.md");
        fs::write(&f, "keep").unwrap();
        let mut p = fs::metadata(&f).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&f, p.clone()).unwrap();
        assert!(save(&f, "x", Encoding::Utf8, Eol::Lf, None).is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "keep");
        #[allow(clippy::permissions_set_readonly_false)]
        p.set_readonly(false);
        fs::set_permissions(&f, p).unwrap();
    }
}
