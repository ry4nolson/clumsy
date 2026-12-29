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

use crate::plugin_grants::{bullets, grant_lines, install_prompt, new_lines, sign_in_line};
use crate::plugin_package::{Auth, MAX_PACKAGE, Summary, is_plugin_package, summary, unpack, valid_id};
use crate::plugin_start::{safe_reason, shift_held};
use crate::{file_dialog, lock, readable_path};

const MAX_MANIFEST: u64 = 256 * 1024;
const MAX_MAIN: u64 = 4 * 1024 * 1024;
const NO_PLUGINS_FLAG: &str = "--no-plugins";

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Entry {
    enabled: bool,
    permissions: Vec<String>,
    hosts: Vec<String>,
    #[serde(default)]
    folder: Option<String>,
    #[serde(default)]
    auth: Option<Auth>,
    #[serde(default)]
    signed_in: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    links: Option<bool>,
}

#[derive(Serialize, Deserialize, Default)]
pub(crate) struct Stored {
    #[serde(default)]
    plugins: BTreeMap<String, Entry>,
}

#[derive(Default)]
pub struct Plugins {
    pub(crate) stored: Mutex<Stored>,
    revisions: Mutex<BTreeMap<String, u64>>,
    safe: Mutex<Option<&'static str>>,
    announced: AtomicBool,
    pub(crate) runs: Mutex<crate::plugin_runs::Runs>,
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) sessions: crate::plugin_auth::Sessions,
}

pub struct Grant {
    pub name: String,
    pub permissions: Vec<String>,
    pub hosts: Vec<String>,
    pub auth: Option<Auth>,
    pub sources: Vec<String>,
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
    signed_in: bool,
    links: Option<bool>,
    problem: Option<String>,
    revision: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginList {
    safe_mode: Option<&'static str>,
    announce: bool,
    plugins: Vec<Listed>,
}

pub(crate) fn root(app: &AppHandle) -> Result<PathBuf, String> {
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

fn allowed(plugin: Summary, entry: &Entry) -> Summary {
    let auth = plugin.auth.clone().filter(|auth| entry.auth.as_ref() == Some(auth));
    let permissions = within(&plugin.permissions, &entry.permissions).into_iter().filter(|permission| permission != "auth" || auth.is_some()).collect();
    Summary { hosts: within(&plugin.hosts, &entry.hosts), auth: auth.filter(|_| entry.permissions.iter().any(|permission| permission == "auth")), permissions, ..plugin }
}

fn asks_more(plugin: &Summary, entry: &Entry) -> bool {
    plugin.permissions != entry.permissions || plugin.hosts != entry.hosts || plugin.auth != entry.auth
}

fn save(app: &AppHandle, stored: &Stored) -> Result<(), String> {
    let dir = root(app)?;
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let text = serde_json::to_vec_pretty(stored).map_err(|err| err.to_string())?;
    crate::files::write_file(&dir.join("state.json"), &text, true)
}

fn replaced(app: &AppHandle, id: &str) {
    *lock(&app.state::<Plugins>().revisions).entry(id.into()).or_default() += 1;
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
    let plugin = allowed(plugin, &entry);
    let sources = if plugin.permissions.iter().any(|permission| permission == "sources") { plugin.sources.iter().map(|source| source.id.clone()).collect() } else { Vec::new() };
    Ok(Grant { name: plugin.name, permissions: plugin.permissions, hosts: plugin.hosts, auth: plugin.auth, sources })
}

pub(crate) fn has_source(app: &AppHandle, id: &str, source: &str) -> bool {
    grant(app, id).is_ok_and(|granted| granted.sources.iter().any(|known| known == source))
}

pub(crate) fn links_choice(app: &AppHandle, id: &str) -> Option<bool> {
    lock(&app.state::<Plugins>().stored).plugins.get(id).and_then(|entry| entry.links)
}

fn choose_links(app: &AppHandle, id: &str, choice: bool) -> Result<(), String> {
    {
        let plugins = app.state::<Plugins>();
        let mut stored = lock(&plugins.stored);
        stored.plugins.get_mut(id).ok_or("That plugin isn't installed.")?.links = Some(choice);
        save(app, &stored)?;
    }
    changed(app);
    Ok(())
}

fn links_prompt(name: &str) -> String {
    format!("Open links from “{name}” (plugin) in Clumsy?\n\nA web page can show a clumsy:// link for this plugin. When you follow one, the plugin may open a document from its sources. It can't change your files or settings from a link.")
}

pub(crate) fn ask_about_links(app: &AppHandle, id: &str) -> bool {
    let Ok(granted) = grant(app, id) else {
        return false;
    };
    let dialog = app
        .dialog()
        .message(links_prompt(&granted.name))
        .title("Open Links")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Allow".into(), "Don't Allow".into()));
    #[cfg(desktop)]
    let dialog = match app.state::<crate::FocusTracker>().target(app) {
        Some(window) => dialog.parent(&window),
        None => dialog,
    };
    let allowed = dialog.blocking_show();
    choose_links(app, id, allowed).is_ok() && allowed
}

fn may_follow(permissions: &[String], choice: Option<bool>) -> Result<(), String> {
    if !permissions.iter().any(|permission| permission == "links") {
        return Err("This plugin doesn't have the “links” permission.".into());
    }
    if choice == Some(true) { Ok(()) } else { Err("Links for this plugin aren't allowed.".into()) }
}

fn carried_links(previous: Option<&Entry>) -> Option<bool> {
    previous.and_then(|entry| entry.links.filter(|_| entry.permissions.iter().any(|permission| permission == "links")))
}

pub(crate) fn links_allowed(app: &AppHandle, id: &str) -> Result<(), String> {
    may_follow(&grant(app, id)?.permissions, links_choice(app, id))
}

#[tauri::command]
pub async fn set_plugin_links(app: AppHandle, window: Window, id: String, allowed: bool) -> Result<(), String> {
    if allowed {
        let granted = grant(&app, &id)?;
        if !confirm(&app, &window, "Open Links", links_prompt(&granted.name), "Allow") {
            return Ok(());
        }
    }
    choose_links(&app, &id, allowed)
}

pub(crate) fn permitted(app: &AppHandle, id: &str, permission: &str) -> Result<(), String> {
    if grant(app, id)?.permissions.iter().any(|granted| granted == permission) {
        Ok(())
    } else {
        Err(format!("This plugin doesn't have the “{permission}” permission."))
    }
}

fn listing(app: &AppHandle, id: &str, entry: &Entry) -> Listed {
    let revision = lock(&app.state::<Plugins>().revisions).get(id).copied().unwrap_or_default();
    let read = source_dir(app, id, entry).and_then(|dir| read_summary(&dir));
    let blank = |problem: String| Listed { id: id.into(), manifest: None, enabled: entry.enabled, folder: entry.folder.clone(), grants: vec![], permissions: vec![], hosts: vec![], signed_in: false, links: None, problem: Some(problem), revision };
    match read {
        Err(reason) => blank(reason),
        Ok((plugin, _)) if plugin.id != id => blank(format!("Its id changed to {}. Load the folder again.", plugin.id)),
        Ok((plugin, manifest)) => {
            let asked = (plugin.permissions.len(), plugin.hosts.len());
            let plugin = allowed(plugin, entry);
            let wider = (plugin.permissions.len(), plugin.hosts.len()) != asked;
            Listed {
                id: id.into(),
                manifest: Some(manifest),
                enabled: entry.enabled,
                folder: entry.folder.clone(),
                grants: grant_lines(&plugin),
                signed_in: entry.signed_in && plugin.auth.is_some(),
                links: entry.links.filter(|_| plugin.permissions.iter().any(|permission| permission == "links")),
                permissions: plugin.permissions,
                hosts: plugin.hosts,
                problem: wider.then(|| "It asks for more than you've allowed. Choose Reload Plugins to review what changed.".into()),
                revision,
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
    Some(Summary { permissions: entry.permissions.clone(), hosts: entry.hosts.clone(), auth: entry.auth.clone(), ..plugin })
}

fn record(app: &AppHandle, plugin: &Summary, folder: Option<String>) -> Result<(), String> {
    replaced(app, &plugin.id);
    let plugins = app.state::<Plugins>();
    let kept = lock(&plugins.stored).plugins.get(&plugin.id).is_some_and(|entry| entry.signed_in && entry.auth == plugin.auth);
    if !kept {
        let _ = crate::plugin_auth::forget(app, &plugin.id);
    }
    let mut stored = lock(&plugins.stored);
    let links = carried_links(stored.plugins.get(&plugin.id));
    stored.plugins.insert(plugin.id.clone(), Entry { enabled: true, permissions: plugin.permissions.clone(), hosts: plugin.hosts.clone(), folder, auth: plugin.auth.clone(), signed_in: kept, links });
    save(app, &stored)
}

#[cfg_attr(mobile, allow(dead_code))]
pub(crate) fn set_signed_in(app: &AppHandle, id: &str, signed_in: bool) {
    let plugins = app.state::<Plugins>();
    let mut stored = lock(&plugins.stored);
    let Some(entry) = stored.plugins.get_mut(id).filter(|entry| entry.signed_in != signed_in) else {
        return;
    };
    entry.signed_in = signed_in;
    let _ = save(app, &stored);
    drop(stored);
    changed(app);
}

#[cfg_attr(mobile, allow(dead_code))]
pub(crate) fn signed_in(app: &AppHandle, id: &str) -> bool {
    lock(&app.state::<Plugins>().stored).plugins.get(id).is_some_and(|entry| entry.signed_in)
}

#[cfg_attr(mobile, allow(dead_code))]
pub(crate) fn installed(app: &AppHandle, id: &str) -> bool {
    lock(&app.state::<Plugins>().stored).plugins.contains_key(id)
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
    if plugin.hosts.iter().any(|host| crate::plugin_hosts::is_local_host(host)) {
        return Err(refused("It talks to a program on this computer, which only a plugin loaded from a folder may do.".into()));
    }
    let current = lock(&app.state::<Plugins>().stored).plugins.get(&plugin.id).cloned();
    let installed = current.as_ref().and_then(|entry| approved_summary(&app, &plugin.id, entry));
    let action = if installed.is_some() { "Update" } else { "Install" };
    if !confirm(&app, &window, "Install Plugin", install_prompt(plugin, installed.as_ref()), action) {
        return Ok(None);
    }
    if installed.as_ref().is_some_and(|current| current.publisher != plugin.publisher) {
        let _ = fs::remove_file(crate::plugin_storage::storage_path(&app, &plugin.id)?);
        let _ = crate::plugin_auth::forget(&app, &plugin.id);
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
    let (plugin, _) = read_summary(&folder).map_err(refused)?;
    read_capped(&folder.join("main.js"), MAX_MAIN).map_err(refused)?;
    let replaces = if lock(&app.state::<Plugins>().stored).plugins.contains_key(&plugin.id) { " It replaces the plugin with the same id that you have now, and keeps what that one saved." } else { "" };
    let prompt = format!(
        "Load “{}” {} from the folder {}?{replaces}\n\nIt says it comes from {}.\n\nThis plugin will be able to:\n{}\n\nIt runs from that folder, so changing its files changes what it does. Only load a plugin you wrote or trust.",
        plugin.name,
        plugin.version,
        folder.display(),
        plugin.publisher,
        bullets(&grant_lines(&plugin))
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
        replaced(&app, &id);
        let Some(folder) = &entry.folder else { continue };
        let Ok((plugin, _)) = read_summary(Path::new(folder)) else { continue };
        if plugin.id != id || !asks_more(&plugin, &entry) {
            continue;
        }
        let approved = Summary { permissions: entry.permissions.clone(), hosts: entry.hosts.clone(), auth: entry.auth.clone(), ..plugin.clone() };
        let mut added = new_lines(&approved, &plugin);
        let resigned = plugin.auth != entry.auth && added.is_empty();
        added.extend(sign_in_line(&plugin).filter(|_| resigned));
        let asks = if resigned { "changed how it signs in and asks again to" } else { "now asks to" };
        let prompt = format!("“{}” {asks}:\n{}\n\nAllow this?", plugin.name, added.iter().map(|line| format!("• {line}")).collect::<Vec<_>>().join("\n"));
        if added.is_empty() || confirm(&app, &window, "Reload Plugins", prompt, "Allow") {
            if plugin.auth != entry.auth {
                let _ = crate::plugin_auth::forget(&app, &id);
            }
            let mut stored = lock(&plugins.stored);
            if let Some(current) = stored.plugins.get_mut(&id) {
                current.permissions = plugin.permissions.clone();
                current.hosts = plugin.hosts.clone();
                current.auth = plugin.auth.clone();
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
        let prompt = format!("Turn on “{}”?\n\nThis plugin will be able to:\n{}", plugin.name, bullets(&grant_lines(&plugin)));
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
    if !confirm(&app, &window, "Remove Plugin", format!("Remove “{name}”? Its commands, its sign-in, and everything it saved are removed too."), "Remove") {
        return Ok(false);
    }
    let _ = crate::plugin_auth::forget(&app, &id);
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

#[tauri::command]
pub async fn plugin_open_external(app: AppHandle, window: Window, id: String, url: String) -> Result<(), String> {
    let url = crate::plugin_hosts::approved_url(&url, &grant(&app, &id)?.hosts)?;
    crate::plugin_runs::opening(&app, &window, &id)?;
    app.opener().open_url(url, None::<&str>).map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_links_only_with_the_permission_and_an_allow() {
        let with = vec!["links".to_string()];
        assert!(may_follow(&with, Some(true)).is_ok());
        assert!(may_follow(&with, Some(false)).is_err() && may_follow(&with, None).is_err());
        assert!(may_follow(&["sources".to_string()], Some(true)).is_err());
    }

    #[test]
    fn keeps_the_links_answer_only_from_an_approval_that_had_links() {
        let previous = |permissions: &[&str], links| Entry { permissions: permissions.iter().map(|name| name.to_string()).collect(), links, ..Entry::default() };
        assert_eq!(carried_links(Some(&previous(&["links"], Some(true)))), Some(true));
        assert_eq!(carried_links(Some(&previous(&["links"], Some(false)))), Some(false));
        assert_eq!(carried_links(Some(&previous(&["sources"], Some(true)))), None);
        assert_eq!(carried_links(Some(&previous(&["links"], None))), None);
        assert_eq!(carried_links(None), None);
    }

    #[test]
    fn a_grant_never_exceeds_what_was_approved() {
        let asked = vec!["document.send".to_string(), "ui".to_string()];
        assert_eq!(within(&asked, &["ui".to_string(), "storage".to_string()]), ["ui"]);
        assert!(within(&asked, &[]).is_empty());
    }

    #[test]
    fn a_plugin_signs_in_only_with_the_settings_that_were_approved() {
        let auth = Auth { kind: "oauth-pkce".into(), authorize_url: Some("https://id.example.com/authorize".into()), token_url: "https://id.example.com/token".into(), client_id: Some("clumsy".into()), scopes: vec![], hosts: vec!["api.example.com".into()] };
        let plugin = Summary { id: "com.example.hello".into(), name: "Hello".into(), version: "1.0.0".into(), publisher: "Example".into(), permissions: vec!["auth".into(), "ui".into()], hosts: vec!["api.example.com".into()], auth: Some(auth.clone()), sources: vec![] };
        let entry = |auth: Option<Auth>, permissions: &[&str]| Entry { enabled: true, permissions: permissions.iter().map(|name| name.to_string()).collect(), hosts: plugin.hosts.clone(), auth, ..Entry::default() };
        let approved = allowed(plugin.clone(), &entry(Some(auth.clone()), &["auth", "ui"]));
        assert_eq!((approved.auth, approved.permissions), (Some(auth.clone()), vec!["auth".to_string(), "ui".to_string()]));
        let moved = Auth { token_url: "https://evil.example.com/token".into(), ..auth.clone() };
        for refused in [entry(Some(moved), &["auth", "ui"]), entry(None, &["auth", "ui"]), entry(Some(auth.clone()), &["ui"])] {
            let limited = allowed(plugin.clone(), &refused);
            assert_eq!((limited.auth, limited.permissions), (None, vec!["ui".to_string()]));
        }
        assert!(asks_more(&plugin, &entry(None, &["auth", "ui"])));
        assert!(!asks_more(&plugin, &entry(Some(auth), &["auth", "ui"])));
    }
}
