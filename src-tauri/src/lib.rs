mod context_menu;
mod default_app;
mod documents;
mod files;
mod form_question;
mod attachments;
mod images;
#[cfg(target_os = "ios")]
mod launch_urls;
mod navigation;
mod plugin_auth;
mod plugin_blobs;
mod plugin_grants;
mod plugin_hosts;
#[cfg_attr(mobile, allow(dead_code))]
mod plugin_links;
mod plugin_http;
#[cfg(desktop)]
mod plugin_oauth;
mod plugin_package;
#[cfg(desktop)]
mod plugin_prompt;
mod plugin_runs;
mod plugin_start;
mod plugin_storage;
mod plugin_vault;
mod plugins;
mod print;
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod print_layout;
#[cfg(target_os = "macos")]
mod print_paper;
mod recent;
mod session;
mod slideshow;
mod tool_chest;
mod signatures;
mod title_bar;
mod updates;
mod uploads;
mod windows;

use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::sync::atomic::{AtomicBool, Ordering};

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, Runtime, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, MessageDialogButtons, MessageDialogKind};

use files::{
    AllowedFolders, AllowedPaths, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, ReadOnlyPaths, is_document, is_image, is_markdown, is_pdf,
};
use recent::RecentFiles;
use session::RestartSession;
use updates::Updates;
use windows::{Documents, FocusTracker, Transfers, WindowDocuments};

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

#[derive(Default)]
struct QuitPrompt(AtomicBool);

fn allow_paths(app: &AppHandle, paths: &[PathBuf]) {
    let allowed = app.state::<AllowedPaths>();
    for path in paths.iter().filter(|path| is_document(path) && path.is_file()) {
        allowed.allow(path);
    }
}

fn allow_recent(app: &AppHandle, paths: &[PathBuf]) {
    let allowed = app.state::<AllowedPaths>();
    for path in paths.iter().filter(|path| is_document(path) && !path.is_dir()) {
        allowed.allow(path);
    }
}

fn allow_dropped(app: &AppHandle, paths: &[PathBuf]) {
    allow_paths(app, paths);
    let read_only = app.state::<ReadOnlyPaths>();
    for path in paths.iter().filter(|path| (is_image(path) || tool_chest::is_tool_chest(path) || plugin_package::is_plugin_package(path)) && path.is_file()) {
        read_only.0.allow(path);
    }
}

fn queue_files(app: &AppHandle, paths: Vec<PathBuf>) {
    let paths: Vec<PathBuf> = paths.into_iter().filter(|path| is_document(path) && path.is_file()).collect();
    if paths.is_empty() {
        return;
    }
    allow_paths(app, &paths);
    announce(app, paths.iter().map(|path| path.to_string_lossy().into_owned()).collect());
}

fn launch_path(arg: &str, cwd: &std::path::Path) -> Option<PathBuf> {
    if plugin_links::is_link(arg) {
        return None;
    }
    match arg.strip_prefix("file://") {
        Some(rest) => {
            let path = rest.strip_prefix("localhost").unwrap_or(rest);
            path.starts_with('/').then(|| PathBuf::from(percent_encoding::percent_decode_str(path).decode_utf8_lossy().into_owned()))
        }
        None => Some(cwd.join(arg)),
    }
}

fn launch_paths(args: impl IntoIterator<Item = String>, cwd: &std::path::Path) -> Vec<PathBuf> {
    args.into_iter().skip(1).filter_map(|arg| launch_path(&arg, cwd)).collect()
}

#[cfg(any(target_os = "linux", windows))]
fn launched_again(app: &AppHandle, args: Vec<String>, cwd: &std::path::Path) {
    queue_files(app, launch_paths(args, cwd));
    if let Some(window) = app.state::<FocusTracker>().target(app) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub(crate) fn announce(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    lock(&app.state::<PendingFiles>().0).extend(paths);
    if let Some(window) = app.state::<FocusTracker>().target(app) {
        let _ = window.emit_to(window.label(), "files-opened", ());
        let _ = window.set_focus();
    }
}

pub(crate) fn allowed_path(app: &AppHandle, path: &str, kind: fn(&std::path::Path) -> bool) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if kind(&path) && app.state::<AllowedPaths>().is_allowed(&path) {
        Ok(path)
    } else {
        Err(format!("Clumsy wasn't given access to {}", path.display()))
    }
}

pub(crate) fn readable_path(app: &AppHandle, path: &str, kind: fn(&std::path::Path) -> bool) -> Result<PathBuf, String> {
    allowed_path(app, path, kind).or_else(|err| {
        let path = PathBuf::from(path);
        (kind(&path) && app.state::<ReadOnlyPaths>().0.is_allowed(&path)).then_some(path).ok_or(err)
    })
}

pub(crate) fn file_dialog<R: Runtime>(window: &Window<R>) -> FileDialogBuilder<R> {
    let dialog = window.dialog().file();
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.set_parent(window);
    dialog
}

fn chosen(app: &AppHandle, picked: Option<tauri_plugin_dialog::FilePath>) -> Option<String> {
    let path = picked?.into_path().ok()?;
    app.state::<AllowedPaths>().allow(&path);
    Some(path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, allow(unused_variables))]
fn agreed_to_replace(window: &Window, path: &std::path::Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let dialog = window
        .dialog()
        .message(format!("“{name}” already exists. Replace it?"))
        .title("Replace existing file?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Replace".into(), "Cancel".into()));
    #[cfg(desktop)]
    let dialog = dialog.parent(window);
    dialog.blocking_show()
}

pub(crate) fn chosen_to_save(app: &AppHandle, window: &Window, picked: Option<tauri_plugin_dialog::FilePath>, extensions: &[&str]) -> Option<String> {
    let picked = picked?.into_path().ok()?;
    let path = files::with_extension_from(picked.clone(), extensions);
    if path != picked && std::fs::symlink_metadata(&path).is_ok() && !agreed_to_replace(window, &path) {
        return None;
    }
    app.state::<AllowedPaths>().allow(&path);
    Some(path.to_string_lossy().into_owned())
}

pub(crate) fn chosen_to_read(app: &AppHandle, picked: tauri_plugin_dialog::FilePath) -> Option<String> {
    let path = picked.into_path().ok()?;
    app.state::<ReadOnlyPaths>().0.allow(&path);
    Some(path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn pick_pdf(app: AppHandle, window: Window) -> Option<String> {
    let picked = file_dialog(&window).add_filter("PDF", &["pdf"]).blocking_pick_file();
    chosen(&app, picked)
}

#[tauri::command]
async fn pick_document(app: AppHandle, window: Window) -> Option<String> {
    let picked = file_dialog(&window)
        .add_filter("PDF and Markdown", &[&["pdf"], &MARKDOWN_EXTENSIONS[..]].concat())
        .blocking_pick_file();
    chosen(&app, picked)
}

#[tauri::command]
async fn pick_pdfs(app: AppHandle, window: Window) -> Vec<String> {
    let picked = file_dialog(&window).add_filter("PDF", &["pdf"]).blocking_pick_files().unwrap_or_default();
    picked.into_iter().filter_map(|path| chosen(&app, Some(path))).collect()
}

#[tauri::command]
async fn pick_image(app: AppHandle, window: Window) -> Option<String> {
    let picked = file_dialog(&window)
        .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif", "svg"])
        .blocking_pick_file();
    chosen_to_read(&app, picked?)
}

#[tauri::command]
async fn pick_images(app: AppHandle, window: Window, include_pdfs: bool) -> Vec<String> {
    let dialog = file_dialog(&window);
    let dialog = if include_pdfs {
        dialog.add_filter("PDFs and Images", &[&["pdf"], &IMAGE_EXTENSIONS[..]].concat())
    } else {
        dialog.add_filter("Images", &IMAGE_EXTENSIONS)
    };
    let picked = dialog.blocking_pick_files().unwrap_or_default();
    picked.into_iter().filter_map(|path| chosen_to_read(&app, path)).collect()
}

#[cfg(mobile)]
#[tauri::command]
async fn pick_folder() -> Option<String> {
    None
}

#[cfg(desktop)]
#[tauri::command]
async fn pick_folder(app: AppHandle, window: Window) -> Option<String> {
    let folder = file_dialog(&window).set_can_create_directories(true).blocking_pick_folder()?.into_path().ok()?;
    app.state::<AllowedFolders>().allow(&folder);
    Some(folder.to_string_lossy().into_owned())
}

#[tauri::command]
async fn pick_save_path(app: AppHandle, window: Window, suggested_name: String) -> Option<String> {
    let picked = file_dialog(&window)
        .add_filter("PDF", &["pdf"])
        .set_file_name(suggested_name)
        .blocking_save_file();
    chosen_to_save(&app, &window, picked, &["pdf"])
}

#[tauri::command]
async fn pick_markdown_save_path(app: AppHandle, window: Window, suggested_name: String) -> Option<String> {
    let picked = file_dialog(&window)
        .add_filter("Markdown", &MARKDOWN_EXTENSIONS)
        .set_file_name(suggested_name)
        .blocking_save_file();
    chosen_to_save(&app, &window, picked, &MARKDOWN_EXTENSIONS)
}

#[tauri::command]
async fn read_pdf(app: AppHandle, path: String) -> Result<Response, String> {
    let path = readable_path(&app, &path, is_pdf)?;
    documents::read(&app, &path)
        .map(Response::new)
        .map_err(|err| format!("Could not read {}: {err}", path.display()))
}

#[tauri::command]
async fn read_markdown(app: AppHandle, path: String) -> Result<Response, String> {
    let path = readable_path(&app, &path, is_markdown)?;
    documents::read(&app, &path)
        .map(Response::new)
        .map_err(|err| format!("Could not read {}: {err}", path.display()))
}

fn linked_target(app: &AppHandle, document: &str, href: &str, kind: fn(&std::path::Path) -> bool) -> Result<PathBuf, String> {
    let document = readable_path(app, document, is_markdown)?;
    files::resolve_linked(&document, href)
        .filter(|path| kind(path))
        .ok_or_else(|| format!("Could not find {href}"))
}

#[tauri::command]
async fn read_linked_image(app: AppHandle, document: String, src: String) -> Result<Response, String> {
    let path = linked_target(&app, &document, &src, is_image)?;
    fs::read(&path)
        .map(Response::new)
        .map_err(|err| format!("Could not read {}: {err}", path.display()))
}

#[tauri::command]
async fn open_linked_file(app: AppHandle, document: String, href: String) -> Result<String, String> {
    let path = linked_target(&app, &document, &href, is_document)?;
    app.state::<ReadOnlyPaths>().0.allow(&path);
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn read_image(app: AppHandle, path: String) -> Result<Response, String> {
    let path = readable_path(&app, &path, is_image)?;
    documents::read(&app, &path)
        .map(Response::new)
        .map_err(|err| format!("Could not read {}: {err}", path.display()))
}

#[tauri::command]
async fn file_stamp(app: AppHandle, path: String) -> Result<Option<String>, String> {
    Ok(documents::stamp(&app, &readable_path(&app, &path, is_document)?))
}

pub(crate) fn header<'a>(request: &'a Request<'_>, name: &str) -> Option<&'a str> {
    request.headers().get(name).and_then(|value| value.to_str().ok())
}

#[tauri::command]
async fn write_pdf(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    write_document(&app, &request, is_pdf)
}

#[tauri::command]
async fn write_markdown(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    write_document(&app, &request, is_markdown)
}

fn write_document(app: &AppHandle, request: &Request<'_>, kind: fn(&std::path::Path) -> bool) -> Result<String, String> {
    let bytes = uploads::body(app, request)?;
    let encoded = header(request, "x-path").ok_or("Missing destination path")?;
    let decoded = percent_decode_str(encoded).decode_utf8().map_err(|err| err.to_string())?;
    let path = allowed_path(app, &decoded, kind).map_err(|err| if readable_path(app, &decoded, kind).is_ok() { files::NOT_WRITABLE.into() } else { err })?;
    documents::write(app, &path, &bytes, header(request, "x-expected-stamp"))
}

#[tauri::command]
async fn stash_transfer(request: Request<'_>, transfers: tauri::State<'_, Transfers>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw document bytes".into());
    };
    transfers.stash(bytes.clone())
}

#[tauri::command]
async fn take_transfer(id: String, transfers: tauri::State<'_, Transfers>) -> Result<Response, String> {
    transfers.take(&id).map(Response::new).ok_or_else(|| "That document is no longer available to move".into())
}

#[tauri::command]
fn report_documents(window: Window, paths: Vec<String>, unsaved: Vec<String>, documents: tauri::State<'_, Documents>) {
    documents.report(window.label(), WindowDocuments { paths, unsaved });
}

#[tauri::command]
fn document_window(window: Window, path: String, documents: tauri::State<'_, Documents>) -> Option<String> {
    documents.window_with(&path, window.label())
}

#[tauri::command]
fn owns_app_menu(app: AppHandle, window: Window, tracker: tauri::State<'_, FocusTracker>) -> bool {
    tracker.last().is_none_or(|label| label == window.label() || app.get_webview_window(&label).is_none())
}

fn discard_prompt(names: &[String], action: &str) -> String {
    match names {
        [name] => format!("“{name}” has unsaved changes. Discard them and {action}?"),
        _ => format!("{} documents have unsaved changes ({}). Discard them and {action}?", names.len(), names.join(", ")),
    }
}

fn quit(app: &AppHandle, restart: bool) {
    if restart {
        app.restart();
    }
    app.exit(0);
}

pub(crate) fn confirm_quit(app: &AppHandle, restart: bool) {
    let unsaved = app.state::<Documents>().unsaved();
    if unsaved.is_empty() {
        quit(app, restart);
        return;
    }
    if app.state::<QuitPrompt>().0.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message(discard_prompt(&unsaved, if restart { "restart" } else { "quit" }))
        .title("Unsaved changes")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(if restart { "Discard and Restart" } else { "Discard and Quit" }.into(), "Cancel".into()))
        .show(move |discard| {
            handle.state::<QuitPrompt>().0.store(false, Ordering::SeqCst);
            if discard {
                quit(&handle, restart);
            }
        });
}

#[tauri::command]
fn request_quit(app: AppHandle) {
    confirm_quit(&app, false);
}

#[tauri::command]
fn default_app_status(app: AppHandle, kind: String) -> Result<default_app::DefaultAppStatus, String> {
    Ok(default_app::status(&default_app::document_kind(&kind)?, &app.config().identifier))
}

#[tauri::command]
fn open_chrome_pdf_settings() -> Result<(), String> {
    default_app::open_chrome_pdf_settings()
}

#[tauri::command]
fn make_default_app(app: AppHandle, kind: String) -> Result<default_app::DefaultAppStatus, String> {
    default_app::make_default(&default_app::document_kind(&kind)?, &app.config().identifier)
}

#[tauri::command]
fn take_pending_files(state: tauri::State<'_, PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *lock(&state.0))
}

#[cfg(desktop)]
fn listen_for_links(app: &AppHandle) {
    use tauri_plugin_deep_link::DeepLinkExt;
    #[cfg(windows)]
    let _ = app.deep_link().register_all();
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| plugin_links::receive(&handle, event.urls()));
    #[cfg(any(target_os = "linux", windows))]
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        plugin_links::receive(app, urls);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init()).plugin(documents::init()).plugin(print::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(any(target_os = "linux", windows))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| launched_again(app, args, std::path::Path::new(&cwd))));
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_deep_link::init());
    let loaded = navigation::Loaded::default();
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    let builder = builder.manage(loaded.clone()).on_web_content_process_terminate(navigation::reload_after_crash);
    let app = builder
        .manage(PendingFiles::default())
        .manage(uploads::Uploads::default())
        .manage(RecentFiles::default())
        .manage(FocusTracker::default())
        .manage(Transfers::default())
        .manage(slideshow::Shows::default())
        .manage(slideshow::Wake::default())
        .manage(AllowedPaths::default())
        .manage(AllowedFolders::default())
        .manage(ReadOnlyPaths::default())
        .plugin(navigation::guard(loaded))
        .plugin(title_bar::plugin())
        .register_asynchronous_uri_scheme_protocol(form_question::SCHEME, form_question::answer)
        .manage(Documents::default())
        .manage(QuitPrompt::default())
        .manage(Updates::default())
        .manage(RestartSession::default())
        .manage(signatures::SeenCertificates::default())
        .manage(plugins::Plugins::default())
        .manage(plugin_links::Links::default())
        .on_window_event(|window, event| match event {
            WindowEvent::Focused(true) => window.state::<FocusTracker>().focused(window.label()),
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => allow_dropped(window.app_handle(), paths),
            WindowEvent::Destroyed => {
                window.state::<Documents>().forget(window.label());
                lock(&window.state::<plugins::Plugins>().runs).forget_window(window.label());
                slideshow::window_destroyed(window.app_handle(), window.label());
            }
            _ => {}
        })
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                allow_dropped(webview.app_handle(), paths);
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            title_bar::create_main_window(app)?;
            let recent = app.state::<RecentFiles>();
            recent.load(app.handle());
            allow_recent(app.handle(), &recent.paths());
            plugins::start(app.handle());
            print::clear_spool(app.handle());
            #[cfg(desktop)]
            listen_for_links(app.handle());
            if !session::load(app.handle()) {
                queue_files(app.handle(), launch_paths(std::env::args(), &std::env::current_dir().unwrap_or_default()));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            take_pending_files,
            plugin_links::take_plugin_links,
            plugins::set_plugin_links,
            pick_pdf,
            pick_document,
            pick_pdfs,
            pick_image,
            pick_images,
            pick_folder,
            images::pick_image_save_path,
            images::pick_csv_save_path,
            pick_save_path,
            pick_markdown_save_path,
            read_pdf,
            read_markdown,
            read_linked_image,
            open_linked_file,
            read_image,
            file_stamp,
            write_pdf,
            write_markdown,
            images::write_image,
            images::confirm_replace,
            images::write_text_export,
            attachments::save_attachment,
            tool_chest::pick_tool_chest_save_path,
            tool_chest::write_tool_chest,
            tool_chest::pick_tool_chest,
            tool_chest::read_tool_chest,
            context_menu::show_document_menu,
            print::print_pdf,
            print::print_webview,
            print::export::export_webview_pdf,
            title_bar::traffic_light_position,
            report_documents,
            document_window,
            owns_app_menu,
            request_quit,
            session::request_restart,
            session::report_session,
            session::restored_windows,
            session::take_restored_window,
            updates::install_update,
            updates::updates_from_store,
            signatures::verify_signatures,
            signatures::list_signing_identities,
            signatures::sign_pdf,
            signatures::fetch_validation_data,
            signatures::timestamp_pdf,
            signatures::show_certificate,
            default_app_status,
            make_default_app,
            open_chrome_pdf_settings,
            recent::recent_files,
            recent::record_recent_file,
            recent::remove_recent_file,
            recent::clear_recent_files,
            stash_transfer,
            take_transfer,
            slideshow::open_show,
            slideshow::close_show,
            documents::pick_documents,
            documents::create_document,
            uploads::upload_chunk,
            uploads::discard_upload,
            plugins::list_plugins,
            plugins::plugins_started,
            plugins::install_plugin,
            plugins::load_plugin_folder,
            plugins::reload_plugin_folders,
            plugins::set_plugin_enabled,
            plugins::remove_plugin,
            plugins::read_plugin_main,
            plugin_storage::plugin_storage_get,
            plugin_storage::plugin_storage_set,
            plugin_auth::plugin_auth_status,
            plugin_auth::plugin_auth_sign_in,
            plugin_auth::plugin_auth_cancel,
            plugin_auth::plugin_auth_sign_out,
            plugins::plugin_open_external,
            plugin_runs::plugin_run_started,
            plugin_runs::plugin_run_ended,
            plugin_runs::plugin_runs_reset,
            plugin_runs::plugin_download_take,
            plugin_http::plugin_http_request
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    #[cfg(target_os = "ios")]
    launch_urls::install();

    app.run(|_app, _event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = _event {
            let paths = urls.into_iter().filter(|url| url.scheme() == "file").filter_map(|url| url.to_file_path().ok()).collect();
            queue_files(_app, paths);
        }
        #[cfg(target_os = "android")]
        if let tauri::RunEvent::Opened { urls } = _event {
            documents::opened(_app, urls);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{discard_prompt, launch_paths};
    use std::path::{Path, PathBuf};

    #[test]
    fn resolves_launch_arguments_against_the_folder_they_were_typed_in() {
        let args = ["clumsy", "notes.md", "clumsy://plugin/com.example.shelf/open?id=1", "/tmp/a.pdf"].map(String::from);
        assert_eq!(launch_paths(args, Path::new("/home/me")), [PathBuf::from("/home/me/notes.md"), PathBuf::from("/tmp/a.pdf")]);
        assert!(launch_paths(["clumsy".to_string()], Path::new("/home/me")).is_empty());
        let uris = ["clumsy", "file:///home/me/Floor%20Plan.pdf", "file://localhost/tmp/a.md", "file://server/share/b.pdf"].map(String::from);
        assert_eq!(launch_paths(uris, Path::new("/x")), [PathBuf::from("/home/me/Floor Plan.pdf"), PathBuf::from("/tmp/a.md")]);
    }

    #[test]
    fn names_the_documents_that_would_be_discarded() {
        assert_eq!(discard_prompt(&["a.pdf".into()], "quit"), "“a.pdf” has unsaved changes. Discard them and quit?");
        assert_eq!(
            discard_prompt(&["a.pdf".into(), "b.pdf".into()], "restart"),
            "2 documents have unsaved changes (a.pdf, b.pdf). Discard them and restart?"
        );
    }
}
