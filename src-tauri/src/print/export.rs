use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;

use tauri::{Manager, Webview};

use super::{clean_job_name, spool_target};
use crate::{allowed_path, documents, files};

struct Spooled(PathBuf);

impl Drop for Spooled {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn finished_pdf(path: &Path) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(path).map_err(|_| "No PDF came out of the export.".to_string())?;
    if bytes.starts_with(b"%PDF-") { Ok(bytes) } else { Err("The export didn't produce a PDF.".into()) }
}

#[tauri::command]
pub async fn export_webview_pdf(webview: Webview, path: String, name: String) -> Result<(), String> {
    let app = webview.app_handle().clone();
    let target = allowed_path(&app, &path, files::is_pdf)?;
    let spooled = Spooled(spool_target(&app)?);
    print_to_file(&webview, clean_job_name(&name), spooled.0.clone()).await?;
    tauri::async_runtime::spawn_blocking(move || documents::write(&app, &target, &finished_pdf(&spooled.0)?, None).map(drop))
        .await
        .map_err(|err| err.to_string())?
}

#[cfg(desktop)]
async fn print_to_file(webview: &Webview, name: String, target: PathBuf) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    let _ = &name;
    let (sender, receiver) = std::sync::mpsc::channel();
    let (finished, done) = std::sync::mpsc::channel();
    webview
        .with_webview(move |platform| {
            #[cfg(target_os = "macos")]
            let outcome = super::macos::export_webview(platform.inner(), &name, &target, finished);
            #[cfg(target_os = "linux")]
            let outcome = super::linux::export_webview(&platform.inner(), &target, finished);
            #[cfg(windows)]
            let outcome = super::windows::export_webview(&platform.controller(), &platform.environment(), &target, finished);
            let _ = sender.send(outcome);
        })
        .map_err(|err| err.to_string())?;
    let outcome = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The export didn't start.".to_string())??;
    if outcome == "busy" {
        return Err("Close the open dialog first.".into());
    }
    let app = webview.app_handle().clone();
    let label = webview.label().to_string();
    let success = tauri::async_runtime::spawn_blocking(move || wait_for(&done, || app.get_webview_window(&label).is_some())).await.map_err(|err| err.to_string())?;
    if success { Ok(()) } else { Err("The pages couldn't be written as a PDF.".into()) }
}

#[cfg(not(desktop))]
async fn print_to_file(_webview: &Webview, _name: String, _target: PathBuf) -> Result<(), String> {
    Err("Exporting as PDF isn't available on this platform yet.".into())
}

#[cfg_attr(not(desktop), allow(dead_code))]
fn wait_for(done: &Receiver<bool>, open: impl Fn() -> bool) -> bool {
    loop {
        match done.recv_timeout(std::time::Duration::from_secs(1)) {
            Ok(success) => return success,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) if open() => {}
            Err(_) => return false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spooled(name: &str, bytes: &[u8]) -> Spooled {
        let path = std::env::temp_dir().join(format!("clumsy-export-{}-{name}.pdf", std::process::id()));
        std::fs::write(&path, bytes).unwrap();
        Spooled(path)
    }

    #[test]
    fn only_a_pdf_counts_as_finished() {
        assert_eq!(finished_pdf(&spooled("good", b"%PDF-1.4 rest").0).unwrap(), b"%PDF-1.4 rest");
        assert!(finished_pdf(&spooled("empty", b"").0).is_err());
        assert!(finished_pdf(&spooled("other", b"%!PS-Adobe-3.0").0).is_err());
        assert!(finished_pdf(Path::new("/nowhere/missing.pdf")).is_err());
    }

    #[test]
    fn the_temporary_file_goes_whether_the_export_works_or_not() {
        for bytes in [b"%PDF-1.4".as_slice(), b""] {
            let spooled = spooled(&format!("drop-{}", bytes.len()), bytes);
            let path = spooled.0.clone();
            let _ = finished_pdf(&path);
            assert!(path.exists());
            drop(spooled);
            assert!(!path.exists());
        }
    }

    #[test]
    fn waiting_ends_with_the_job_or_the_window() {
        let (sender, receiver) = std::sync::mpsc::channel();
        sender.send(true).unwrap();
        assert!(wait_for(&receiver, || true));
        sender.send(false).unwrap();
        assert!(!wait_for(&receiver, || true));
        assert!(!wait_for(&receiver, || false));
        drop(sender);
        assert!(!wait_for(&receiver, || true));
    }
}
