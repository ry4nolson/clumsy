use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Window};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

use crate::plugin_package::{Summary, bullets, grant_lines, install_prompt, is_plugin_package, new_lines, summary, unpack, valid_id, MAX_PACKAGE};
use crate::{file_dialog, lock, readable_path};

const MAX_MANIFEST: u64 = 256 * 1024;
const MAX_MAIN: u64 = 4 * 1024 * 1024;
const MAX_STORAGE: usize = 1024 * 1024;
const MAX_STORAGE_NAME: usize = 128;
const NO_PLUGINS_FLAG: &str = "--no-plugins";

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Entry {
    enabled: bool,
    permissions: Vec<String>,
    hosts: Vec<String>,
    #[serde(default)]
    folder: Option<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct Stored {
    #[serde(default)]
    plugins: BTreeMap<String, Entry>,
}

#[derive(Default)]
pub struct Plugins {
    stored: Mutex<Stored>,
    safe: Mutex<Option<&'static str>>,
    announced: AtomicBool,
    pub(crate) runs: Mutex<crate::plugin_runs::Runs>,
}

pub struct Grant {
    pub permissions: Vec<String>,
    pub hosts: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    id: String,
    manifest: Option<Value>,
    enabled: bool,
    folder: Option<String>,
    grants: Vec<String>,
    permissions: Vec<String>,
    hosts: Vec<String>,
    problem: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginList {
    safe_mode: Option<&'static str>,
    announce: bool,
    plugins: Vec<Listed>,
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|dir| dir.join("plugins")).map_err(|err| err.to_string())
}

fn source_dir(app: &AppHandle, id: &str, entry: &Entry) -> Result<PathBuf, String> {
    match &entry.folder {
        Some(folder) => Ok(PathBuf::from(folder)),
        None => Ok(root(app)?.join("packages").join(id)),
    }
}

fn read_capped(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let size = fs::metadata(path).map_err(|_| format!("It has no {name}."))?.len();
    if size > limit {
        return Err(format!("Its {name} is too large."));
    }
    fs::read(path).map_err(|err| format!("Its {name} can't be read: {err}"))
}

fn read_summary(dir: &Path) -> Result<(Summary, Value), String> {
    let bytes = read_capped(&dir.join("manifest.json"), MAX_MANIFEST)?;
    let plugin = summary(&bytes)?;
    let manifest = serde_json::from_slice(&bytes).map_err(|err| err.to_string())?;
    Ok((plugin, manifest))
}

fn within(asked: &[String], approved: &[String]) -> Vec<String> {
    asked.iter().filter(|item| approved.contains(item)).cloned().collect()
}

fn save(app: &AppHandle, stored: &Stored) -> Result<(), String> {
    let dir = root(app)?;
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let text = serde_json::to_vec_pretty(stored).map_err(|err| err.to_string())?;
    crate::files::write_file(&dir.join("state.json"), &text, true)
}

fn changed(app: &AppHandle) {
    let _ = app.emit("plugins-changed", ());
}

fn confirm(app: &AppHandle, window: &Window, title: &str, text: String, action: &str) -> bool {
    let dialog = app
        .dialog()
        .message(text)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(action.into(), "Cancel".into()));
    #[cfg(desktop)]
    let dialog = dialog.parent(window);
    #[cfg(mobile)]
    let _ = window;
    dialog.blocking_show()
}

#[cfg(target_os = "macos")]
fn shift_held() -> bool {
    objc2_app_kit::NSEvent::modifierFlags_class().contains(objc2_app_kit::NSEventModifierFlags::Shift)
}

#[cfg(windows)]
fn shift_held() -> bool {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetAsyncKeyState(key: i32) -> i16;
    }
    const VK_SHIFT: i32 = 0x10;
    unsafe { GetAsyncKeyState(VK_SHIFT) < 0 }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn shift_held() -> bool {
    false
}

pub fn safe_reason(flagged: bool, shift: bool, unfinished: bool) -> Option<&'static str> {
    if flagged {
        Some("flag")
    } else if shift {
        Some("shift")
    } else if unfinished {
        Some("unfinished")
    } else {
        None
    }
}

pub fn start(app: &AppHandle) {
    let plugins = app.state::<Plugins>();
    let Ok(dir) = root(app) else {
        return;
    };
    let mut stored: Stored = fs::read(dir.join("state.json")).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    stored.plugins.retain(|id, _| valid_id(id));
    let any_enabled = stored.plugins.values().any(|entry| entry.enabled);
    *lock(&plugins.stored) = stored;
    if !any_enabled {
        return;
    }
    let marker = dir.join("starting");
    let unfinished = marker.exists();
    let safe = safe_reason(std::env::args().any(|arg| arg == NO_PLUGINS_FLAG), shift_held(), unfinished);
    *lock(&plugins.safe) = safe;
    if safe.is_some() {
        let _ = fs::remove_file(&marker);
    } else {
        let _ = fs::write(&marker, b"");
    }
}

pub fn grant(app: &AppHandle, id: &str) -> Result<Grant, String> {
    let plugins = app.state::<Plugins>();
    if lock(&plugins.safe).is_some() {
        return Err("Plugins are off for this launch.".into());
    }
    let entry = lock(&plugins.stored).plugins.get(id).filter(|entry| entry.enabled).cloned().ok_or("That plugin isn't installed or is turned off.")?;
    let (plugin, _) = read_summary(&source_dir(app, id, &entry)?)?;
    if plugin.id != id {
        return Err("That plugin's id has changed.".into());
    }
    Ok(Grant { permissions: within(&plugin.permissions, &entry.permissions), hosts: within(&plugin.hosts, &entry.hosts) })
}

fn permitted(app: &AppHandle, id: &str, permission: &str) -> Result<(), String> {
    if grant(app, id)?.permissions.iter().any(|granted| granted == permission) {
        Ok(())
    } else {
        Err(format!("This plugin doesn't have the “{permission}” permission."))
    }
}

fn listing(app: &AppHandle, id: &str, entry: &Entry) -> Listed {
    let read = source_dir(app, id, entry).and_then(|dir| read_summary(&dir));
    let blank = |problem: String| Listed { id: id.into(), manifest: None, enabled: entry.enabled, folder: entry.folder.clone(), grants: vec![], permissions: vec![], hosts: vec![], problem: Some(problem) };
    match read {
        Err(reason) => blank(reason),
        Ok((plugin, _)) if plugin.id != id => blank(format!("Its id changed to {}. Load the folder again.", plugin.id)),
        Ok((plugin, manifest)) => {
            let permissions = within(&plugin.permissions, &entry.permissions);
            let hosts = within(&plugin.hosts, &entry.hosts);
            let wider = permissions.len() < plugin.permissions.len() || hosts.len() < plugin.hosts.len();
            Listed {
                id: id.into(),
                manifest: Some(manifest),
                enabled: entry.enabled,
                folder: entry.folder.clone(),
                grants: grant_lines(&permissions, &hosts),
                permissions,
                hosts,
                problem: wider.then(|| "It asks for more than you've allowed. Choose Reload Plugins to review what changed.".into()),
            }
        }
    }
}

#[tauri::command]
pub async fn list_plugins(app: AppHandle) -> PluginList {
    let plugins = app.state::<Plugins>();
    let entries = lock(&plugins.stored).plugins.clone();
    let safe_mode = *lock(&plugins.safe);
    PluginList {
        safe_mode,
        announce: safe_mode.is_some() && !plugins.announced.swap(true, Ordering::SeqCst),
        plugins: entries.iter().map(|(id, entry)| listing(&app, id, entry)).collect(),
    }
}

#[tauri::command]
pub fn plugins_started(app: AppHandle) {
    if let Ok(dir) = root(&app) {
        let _ = fs::remove_file(dir.join("starting"));
    }
}

fn approved_summary(app: &AppHandle, id: &str, entry: &Entry) -> Option<Summary> {
    let (plugin, _) = read_summary(&source_dir(app, id, entry).ok()?).ok()?;
    Some(Summary { permissions: entry.permissions.clone(), hosts: entry.hosts.clone(), ..plugin })
}

fn record(app: &AppHandle, plugin: &Summary, folder: Option<String>) -> Result<(), String> {
    let plugins = app.state::<Plugins>();
    let mut stored = lock(&plugins.stored);
    stored.plugins.insert(plugin.id.clone(), Entry { enabled: true, permissions: plugin.permissions.clone(), hosts: plugin.hosts.clone(), folder });
    save(app, &stored)
}

fn write_package(app: &AppHandle, id: &str, files: &[(&'static str, Vec<u8>)]) -> Result<(), String> {
    let packages = root(app)?.join("packages");
    let staging = packages.join(format!("_{id}.installing"));
    let target = packages.join(id);
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|err| err.to_string())?;
    for (name, content) in files {
        fs::write(staging.join(name), content).map_err(|err| err.to_string())?;
    }
    let _ = fs::remove_dir_all(&target);
    fs::rename(&staging, &target).map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn install_plugin(app: AppHandle, window: Window, path: Option<String>) -> Result<Option<String>, String> {
    let path = match path {
        Some(path) => readable_path(&app, &path, is_plugin_package)?,
        None => {
            let picked = file_dialog(&window).add_filter("Clumsy Plugin", &["clumsyplugin"]).blocking_pick_file().and_then(|picked| picked.into_path().ok());
            match picked {
                Some(path) if is_plugin_package(&path) => path,
                Some(_) => return Err("Choose a .clumsyplugin file.".into()),
                None => return Ok(None),
            }
        }
    };
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let refused = |reason: String| format!("“{name}” can't be installed. {reason}");
    let bytes = read_capped(&path, MAX_PACKAGE as u64).map_err(|_| refused("It's larger than 2 MB, or it can't be read.".into()))?;
    let package = unpack(&bytes).map_err(refused)?;
    let plugin = &package.summary;
    let current = lock(&app.state::<Plugins>().stored).plugins.get(&plugin.id).cloned();
    let installed = current.as_ref().and_then(|entry| approved_summary(&app, &plugin.id, entry));
    let action = if installed.is_some() { "Update" } else { "Install" };
    if !confirm(&app, &window, "Install Plugin", install_prompt(plugin, installed.as_ref()), action) {
        return Ok(None);
    }
    if installed.as_ref().is_some_and(|current| current.publisher != plugin.publisher) {
        let _ = fs::remove_file(storage_path(&app, &plugin.id)?);
    }
    write_package(&app, &plugin.id, &package.files)?;
    record(&app, plugin, None)?;
    changed(&app);
    Ok(Some(plugin.id.clone()))
}

#[tauri::command]
pub async fn load_plugin_folder(app: AppHandle, window: Window) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    let picked = file_dialog(&window).blocking_pick_folder().and_then(|picked| picked.into_path().ok());
    #[cfg(mobile)]
    let picked: Option<PathBuf> = None;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let refused = |reason: String| format!("That folder can't be loaded as a plugin. {reason}");
    let (plugin, _) = read_summary(&folder).map_err(&refused)?;
    read_capped(&folder.join("main.js"), MAX_MAIN).map_err(&refused)?;
    let replaces = if lock(&app.state::<Plugins>().stored).plugins.contains_key(&plugin.id) { " It replaces the plugin with the same id that you have now, and keeps what that one saved." } else { "" };
    let prompt = format!(
        "Load “{}” {} from the folder {}?{replaces}\n\nIt says it comes from {}.\n\nThis plugin will be able to:\n{}\n\nIt runs from that folder, so changing its files changes what it does. Only load a plugin you wrote or trust.",
        plugin.name,
        plugin.version,
        folder.display(),
        plugin.publisher,
        bullets(&grant_lines(&plugin.permissions, &plugin.hosts))
    );
    if !confirm(&app, &window, "Load Plugin Folder", prompt, "Load") {
        return Ok(None);
    }
    let _ = fs::remove_dir_all(root(&app)?.join("packages").join(&plugin.id));
    record(&app, &plugin, Some(folder.to_string_lossy().into_owned()))?;
    changed(&app);
    Ok(Some(plugin.id))
}

#[tauri::command]
pub async fn reload_plugin_folders(app: AppHandle, window: Window) -> Result<(), String> {
    let plugins = app.state::<Plugins>();
    let folders: Vec<(String, Entry)> = lock(&plugins.stored).plugins.iter().filter(|(_, entry)| entry.folder.is_some()).map(|(id, entry)| (id.clone(), entry.clone())).collect();
    for (id, entry) in folders {
        let Some(folder) = &entry.folder else { continue };
        let Ok((plugin, _)) = read_summary(Path::new(folder)) else { continue };
        if plugin.id != id || (plugin.permissions == entry.permissions && plugin.hosts == entry.hosts) {
            continue;
        }
        let approved = Summary { permissions: entry.permissions.clone(), hosts: entry.hosts.clone(), ..plugin.clone() };
        let added = new_lines(&approved, &plugin);
        let prompt = format!("“{}” now asks to:\n{}\n\nAllow this?", plugin.name, added.iter().map(|line| format!("• {line}")).collect::<Vec<_>>().join("\n"));
        if added.is_empty() || confirm(&app, &window, "Reload Plugins", prompt, "Allow") {
            let mut stored = lock(&plugins.stored);
            if let Some(current) = stored.plugins.get_mut(&id) {
                current.permissions = plugin.permissions.clone();
                current.hosts = plugin.hosts.clone();
            }
            save(&app, &stored)?;
        }
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_plugin_enabled(app: AppHandle, window: Window, id: String, enabled: bool) -> Result<(), String> {
    let plugins = app.state::<Plugins>();
    let entry = lock(&plugins.stored).plugins.get(&id).cloned().ok_or("That plugin isn't installed.")?;
    if enabled && !entry.enabled {
        let plugin = approved_summary(&app, &id, &entry).ok_or("That plugin can't be read.")?;
        let prompt = format!("Turn on “{}”?\n\nThis plugin will be able to:\n{}", plugin.name, bullets(&grant_lines(&plugin.permissions, &plugin.hosts)));
        if !confirm(&app, &window, "Turn On Plugin", prompt, "Turn On") {
            return Ok(());
        }
    }
    {
        let mut stored = lock(&plugins.stored);
        stored.plugins.get_mut(&id).ok_or("That plugin isn't installed.")?.enabled = enabled;
        save(&app, &stored)?;
    }
    if !enabled {
        lock(&plugins.runs).forget_plugin(&id);
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn remove_plugin(app: AppHandle, window: Window, id: String) -> Result<bool, String> {
    let plugins = app.state::<Plugins>();
    let entry = lock(&plugins.stored).plugins.get(&id).cloned().ok_or("That plugin isn't installed.")?;
    let name = approved_summary(&app, &id, &entry).map_or_else(|| id.clone(), |plugin| plugin.name);
    if !confirm(&app, &window, "Remove Plugin", format!("Remove “{name}”? Its commands and everything it saved are removed too."), "Remove") {
        return Ok(false);
    }
    let dir = root(&app)?;
    let _ = fs::remove_dir_all(dir.join("packages").join(&id));
    let _ = fs::remove_file(dir.join("data").join(format!("{id}.json")));
    {
        let mut stored = lock(&plugins.stored);
        stored.plugins.remove(&id);
        save(&app, &stored)?;
    }
    lock(&plugins.runs).forget_plugin(&id);
    changed(&app);
    Ok(true)
}

#[tauri::command]
pub async fn read_plugin_main(app: AppHandle, id: String) -> Result<String, String> {
    grant(&app, &id)?;
    let entry = lock(&app.state::<Plugins>().stored).plugins.get(&id).cloned().ok_or("That plugin isn't installed.")?;
    let bytes = read_capped(&source_dir(&app, &id, &entry)?.join("main.js"), MAX_MAIN)?;
    String::from_utf8(bytes).map_err(|_| "Its main.js isn't UTF-8 text.".into())
}

fn storage_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(root(app)?.join("data").join(format!("{id}.json")))
}

fn read_storage(path: &Path) -> BTreeMap<String, Value> {
    fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

pub fn stored_with(mut values: BTreeMap<String, Value>, name: String, value: Value) -> Result<Vec<u8>, String> {
    if name.is_empty() || name.len() > MAX_STORAGE_NAME {
        return Err("A storage name is 1 to 128 characters.".into());
    }
    if value.is_null() {
        values.remove(&name);
    } else {
        values.insert(name, value);
    }
    let bytes = serde_json::to_vec(&values).map_err(|err| err.to_string())?;
    if bytes.len() > MAX_STORAGE { Err("A plugin can keep up to 1 MB.".into()) } else { Ok(bytes) }
}

#[tauri::command]
pub async fn plugin_storage_get(app: AppHandle, window: Window, id: String, name: String) -> Result<Value, String> {
    permitted(&app, &id, "storage")?;
    crate::plugin_runs::running(&app, &window, &id)?;
    Ok(read_storage(&storage_path(&app, &id)?).remove(&name).unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn plugin_storage_set(app: AppHandle, window: Window, id: String, name: String, value: Value) -> Result<(), String> {
    permitted(&app, &id, "storage")?;
    crate::plugin_runs::running(&app, &window, &id)?;
    let plugins = app.state::<Plugins>();
    let _writing = lock(&plugins.stored);
    let path = storage_path(&app, &id)?;
    let bytes = stored_with(read_storage(&path), name, value)?;
    fs::create_dir_all(path.parent().unwrap_or(&path)).map_err(|err| err.to_string())?;
    crate::files::write_file(&path, &bytes, true)
}

#[tauri::command]
pub async fn plugin_open_external(app: AppHandle, window: Window, id: String, url: String) -> Result<(), String> {
    let url = crate::plugin_hosts::approved_url(&url, &grant(&app, &id)?.hosts)?;
    crate::plugin_runs::opening(&app, &window, &id)?;
    app.opener().open_url(url, None::<&str>).map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_flag_or_shift_or_an_unfinished_start_turns_plugins_off() {
        assert_eq!(safe_reason(false, false, false), None);
        assert_eq!(safe_reason(true, true, true), Some("flag"));
        assert_eq!(safe_reason(false, true, true), Some("shift"));
        assert_eq!(safe_reason(false, false, true), Some("unfinished"));
    }

    #[test]
    fn a_grant_never_exceeds_what_was_approved() {
        let asked = vec!["document.send".to_string(), "ui".to_string()];
        assert_eq!(within(&asked, &["ui".to_string(), "storage".to_string()]), ["ui"]);
        assert!(within(&asked, &[]).is_empty());
    }

    #[test]
    fn storage_sets_removes_and_stays_under_its_cap() {
        let values: BTreeMap<String, Value> = serde_json::from_slice(&stored_with(BTreeMap::new(), "a".into(), json!({"n": 1})).unwrap()).unwrap();
        assert_eq!(values["a"], json!({"n": 1}));
        let cleared: BTreeMap<String, Value> = serde_json::from_slice(&stored_with(values.clone(), "a".into(), Value::Null).unwrap()).unwrap();
        assert!(cleared.is_empty());
        assert!(stored_with(values.clone(), String::new(), json!(1)).is_err());
        assert!(stored_with(values, "big".into(), json!("x".repeat(MAX_STORAGE))).is_err());
    }
}
