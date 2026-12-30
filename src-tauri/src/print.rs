use percent_encoding::percent_decode_str;
use tauri::ipc::Request;
use tauri::{Manager, Webview, Window};

const NAME_LIMIT: usize = 200;
const FALLBACK_NAME: &str = "Document";
#[cfg(any(target_os = "macos", target_os = "linux", target_os = "ios"))]
const SHEET_POLL: std::time::Duration = std::time::Duration::from_secs(1);

fn job_name(encoded: Option<&str>) -> String {
    let decoded = encoded.and_then(|value| percent_decode_str(value).decode_utf8().ok()).unwrap_or_default();
    clean_job_name(&decoded)
}

fn clean_job_name(decoded: &str) -> String {
    let cleaned: String = decoded
        .chars()
        .filter(|character| !character.is_control())
        .map(|character| if matches!(character, '/' | '\\' | ':') { '-' } else { character })
        .take(NAME_LIMIT)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() { FALLBACK_NAME.into() } else { trimmed.into() }
}

#[cfg_attr(not(any(target_os = "linux", target_os = "android")), allow(dead_code))]
fn page_size(value: Option<&str>) -> Option<(f64, f64)> {
    let (width, height) = value?.split_once('x')?;
    let size = (width.parse::<f64>().ok()?, height.parse::<f64>().ok()?);
    (size.0.is_finite() && size.1.is_finite() && size.0 > 0.0 && size.1 > 0.0).then_some(size)
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn output_basename(name: &str) -> String {
    let stem = name.len().checked_sub(4).filter(|&cut| name.is_char_boundary(cut) && name[cut..].eq_ignore_ascii_case(".pdf")).map_or(name, |cut| &name[..cut]);
    let stem = stem.trim();
    if stem.is_empty() { FALLBACK_NAME.into() } else { stem.into() }
}

#[cfg_attr(not(any(target_os = "android", target_os = "linux")), allow(dead_code))]
fn spool_path(app: &tauri::AppHandle, bytes: &[u8]) -> Result<std::path::PathBuf, String> {
    let path = spool_target(app)?;
    std::fs::write(&path, bytes).map_err(|err| err.to_string())?;
    Ok(path)
}

fn spool_folder(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|err| err.to_string())?.join("print"))
}

pub fn clear_spool(app: &tauri::AppHandle) {
    if let Ok(folder) = spool_folder(app) {
        let _ = std::fs::remove_dir_all(folder);
    }
}

fn private_folder(folder: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(folder)?;
    #[cfg(unix)]
    std::fs::set_permissions(folder, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    Ok(())
}

fn spool_target(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let folder = spool_folder(app)?;
    private_folder(&folder).map_err(|err| err.to_string())?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|elapsed| elapsed.as_nanos()).unwrap_or_default();
    Ok(folder.join(format!("{stamp}.pdf")))
}

fn print_body(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.is_empty() { Err("Expected raw PDF bytes".into()) } else { Ok(bytes.to_vec()) }
}

#[tauri::command]
pub async fn print_pdf(window: Window, request: Request<'_>) -> Result<String, String> {
    let bytes = print_body(&crate::uploads::body(window.app_handle(), &request)?)?;
    let name = job_name(crate::header(&request, "x-name"));
    let page = page_size(crate::header(&request, "x-page-size"));
    show_print_panel(window, bytes, name, page).await
}

#[tauri::command]
pub async fn print_webview(webview: Webview, name: String) -> Result<String, String> {
    show_webview_print_panel(webview, clean_job_name(&name)).await
}

#[cfg(any(target_os = "macos", target_os = "linux", target_os = "ios"))]
async fn show_webview_print_panel(webview: Webview, name: String) -> Result<String, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let (finished, done) = std::sync::mpsc::channel();
    webview
        .with_webview(move |platform| {
            #[cfg(target_os = "macos")]
            let outcome = macos::print_webview(platform.inner(), &name, finished);
            #[cfg(target_os = "linux")]
            let outcome = linux::print_webview(&platform.inner(), &name, finished);
            #[cfg(target_os = "ios")]
            let outcome = ios::print_webview(platform.inner(), &name, finished);
            let _ = sender.send(outcome);
        })
        .map_err(|err| err.to_string())?;
    let outcome = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The print panel didn't open".to_string())??;
    if outcome == "shown" {
        let app = webview.app_handle().clone();
        let label = webview.label().to_string();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            while let Err(std::sync::mpsc::RecvTimeoutError::Timeout) = done.recv_timeout(SHEET_POLL) {
                if app.get_webview_window(&label).is_none() {
                    break;
                }
            }
        })
        .await;
    }
    Ok(outcome)
}

#[cfg(target_os = "android")]
async fn show_webview_print_panel(webview: Webview, name: String) -> Result<String, String> {
    let app = webview.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || android::print_webview(&app, &name)).await.map_err(|err| err.to_string())?
}

#[cfg(not(any(target_os = "macos", target_os = "android", target_os = "linux", target_os = "ios")))]
async fn show_webview_print_panel(_webview: Webview, _name: String) -> Result<String, String> {
    Err("Printing isn't available on this platform yet".into())
}

#[cfg(target_os = "macos")]
async fn show_print_panel(window: Window, bytes: Vec<u8>, name: String, _page: Option<(f64, f64)>) -> Result<String, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = sender.send(macos::print(&target, bytes, &name));
        })
        .map_err(|err| err.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The print panel didn't open".to_string())?
}

#[cfg(target_os = "android")]
async fn show_print_panel(window: Window, bytes: Vec<u8>, name: String, page: Option<(f64, f64)>) -> Result<String, String> {
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || android::print(&app, &bytes, &name, page)).await.map_err(|err| err.to_string())?
}

#[cfg(target_os = "linux")]
async fn show_print_panel(window: Window, bytes: Vec<u8>, name: String, page: Option<(f64, f64)>) -> Result<String, String> {
    let path = spool_path(window.app_handle(), &bytes)?;
    let (sender, receiver) = std::sync::mpsc::channel();
    let target = window.clone();
    let spooled = path.clone();
    window
        .run_on_main_thread(move || {
            let parent = target.gtk_window().ok().map(gtk::prelude::Cast::upcast::<gtk::Window>);
            let _ = sender.send(linux::print(parent, spooled, &name, page));
        })
        .map_err(|err| {
            let _ = std::fs::remove_file(&path);
            err.to_string()
        })?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The print dialog didn't open".to_string())?
}

#[cfg(target_os = "ios")]
async fn show_print_panel(window: Window, bytes: Vec<u8>, name: String, page: Option<(f64, f64)>) -> Result<String, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = sender.send(ios::print(bytes, &name, page));
        })
        .map_err(|err| err.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The print panel didn't open".to_string())?
}

#[cfg(not(any(target_os = "macos", target_os = "android", target_os = "linux", target_os = "ios")))]
async fn show_print_panel(_window: Window, _bytes: Vec<u8>, _name: String, _page: Option<(f64, f64)>) -> Result<String, String> {
    Err("Printing isn't available on this platform yet".into())
}

#[cfg(target_os = "android")]
pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("print")
        .setup(|app, api| {
            app.manage(android::Printer(api.register_android_plugin("com.ry4nolson.clumsy", "PrintPlugin")?));
            Ok(())
        })
        .build()
}

#[cfg(not(target_os = "android"))]
pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("print")
        .on_webview_ready(|webview| {
            #[cfg(windows)]
            let _ = webview.with_webview(|platform| {
                let _ = windows::hide_downloads(&platform.controller());
            });
            #[cfg(not(windows))]
            let _ = webview;
        })
        .build()
}

pub mod export;

#[cfg(target_os = "linux")]
mod linux;

#[cfg(windows)]
mod windows;

#[cfg(target_os = "android")]
mod android;

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "ios")]
mod ios;

#[cfg(test)]
mod tests {
    use super::{clean_job_name, job_name, output_basename, page_size, print_body};

    #[test]
    fn names_the_saved_file_without_its_pdf_extension() {
        assert_eq!(output_basename("Floor Plan.PDF"), "Floor Plan");
        assert_eq!(output_basename("Notes"), "Notes");
        assert_eq!(output_basename("café.pdf"), "café");
        assert_eq!(output_basename(" .pdf"), "Document");
        assert_eq!(output_basename("é"), "é");
    }

    #[test]
    fn reads_the_first_page_size_only_when_it_is_a_real_size() {
        assert_eq!(page_size(Some("288x432")), Some((288.0, 432.0)));
        assert_eq!(page_size(Some("612.5x792")), Some((612.5, 792.0)));
        for bad in ["", "288", "0x432", "-1x2", "NaNx2", "infx2", "axb", "288x432x1"] {
            assert_eq!(page_size(Some(bad)), None, "{bad}");
        }
        assert_eq!(page_size(None), None);
    }

    #[test]
    fn refuses_an_empty_body() {
        assert_eq!(print_body(b"%PDF-1.7"), Ok(b"%PDF-1.7".to_vec()));
        assert!(print_body(&[]).is_err());
    }

    #[test]
    fn names_the_print_job_after_the_document() {
        assert_eq!(job_name(Some("Lease%20agreement.pdf")), "Lease agreement.pdf");
        assert_eq!(job_name(Some("caf%C3%A9.pdf")), "café.pdf");
    }

    #[test]
    fn keeps_separators_and_control_characters_out_of_the_job_name() {
        assert_eq!(job_name(Some("..%2F..%2Fetc%2Fpasswd")), "..-..-etc-passwd");
        assert_eq!(job_name(Some("a%0Ab%09c:d%5Ce")), "abc-d-e");
    }

    #[test]
    fn falls_back_when_the_job_name_is_missing_or_unreadable() {
        assert_eq!(job_name(None), "Document");
        assert_eq!(job_name(Some("%20%20")), "Document");
        assert_eq!(job_name(Some("%FF%FE")), "Document");
    }

    #[test]
    fn cleans_a_plain_job_name() {
        assert_eq!(clean_job_name("Notes/2026.md"), "Notes-2026.md");
        assert_eq!(clean_job_name("  "), "Document");
    }

    #[test]
    fn caps_the_job_name_length() {
        assert_eq!(job_name(Some(&"a".repeat(500))).chars().count(), 200);
    }
}
