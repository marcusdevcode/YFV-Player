//! Open the folder of a file in the system's file manager, with the file selected.

use std::path::Path;
use std::process::Command;

#[tauri::command]
pub async fn reveal_in_file_manager(path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err(format!("File not found: {path}"));
    }
    reveal(&path).map_err(|e| e.to_string())
}

/// macOS: Finder.
#[cfg(target_os = "macos")]
fn reveal(path: &str) -> std::io::Result<()> {
    let status = Command::new("open").arg("-R").arg(path).status()?;
    status.success().then_some(()).ok_or_else(|| std::io::Error::other("Finder could not show the file"))
}

/// Windows: Explorer. It reads its own command line, so the quotes go around the path only. (Its exit code says nothing.)
#[cfg(target_os = "windows")]
fn reveal(path: &str) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    Command::new("explorer").raw_arg(format!("/select,\"{}\"", path.replace('/', "\\"))).spawn()?;
    Ok(())
}

/// Linux: the file manager's standard D-Bus call selects the file; where there is none, only the folder is opened.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn reveal(path: &str) -> std::io::Result<()> {
    if let Ok(url) = tauri::Url::from_file_path(path) {
        // A comma would split the list of addresses dbus-send is given.
        let item = format!("array:string:{}", url.as_str().replace(',', "%2C"));
        let shown = Command::new("dbus-send")
            .args(["--session", "--print-reply", "--dest=org.freedesktop.FileManager1", "/org/freedesktop/FileManager1"])
            .args(["org.freedesktop.FileManager1.ShowItems", &item, "string:"])
            .output();
        if shown.is_ok_and(|o| o.status.success()) {
            return Ok(());
        }
    }
    let folder = Path::new(path).parent().unwrap_or(Path::new("/"));
    let status = Command::new("xdg-open").arg(folder).status()?;
    status.success().then_some(()).ok_or_else(|| std::io::Error::other("The folder could not be opened"))
}
