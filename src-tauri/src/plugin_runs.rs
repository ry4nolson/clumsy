use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use tauri::{AppHandle, Manager, Window};

use crate::lock;
use crate::plugin_blobs::Blobs;
use crate::plugins::{Plugins, grant};

pub const MAX_OPENED: u32 = 3;
const MAX_RUNS: usize = 64;
const MAX_RUN_ID: usize = 64;
const MAX_REQUESTS: u32 = 8;

#[derive(Default)]
struct Run {
    ids: HashSet<String>,
    links: HashSet<String>,
    opened: u32,
    requests: u32,
    blobs: Blobs,
}

#[derive(Default)]
pub struct Runs(HashMap<(String, String), Run>);

impl Runs {
    #[cfg(test)]
    pub fn begin(&mut self, window: &str, plugin: &str, run: &str) -> Result<(), String> {
        self.begin_kind(window, plugin, run, false)
    }

    pub fn begin_kind(&mut self, window: &str, plugin: &str, run: &str, link: bool) -> Result<(), String> {
        if run.is_empty() || run.len() > MAX_RUN_ID {
            return Err("That isn't a run id.".into());
        }
        let entry = self.0.entry((window.into(), plugin.into())).or_default();
        if entry.ids.len() >= MAX_RUNS {
            return Err("This plugin already has too many commands running.".into());
        }
        entry.ids.insert(run.into());
        if link {
            entry.links.insert(run.into());
        }
        Ok(())
    }

    pub fn end(&mut self, window: &str, plugin: &str, run: &str) {
        let key = (window.to_string(), plugin.to_string());
        if let Some(entry) = self.0.get_mut(&key) {
            entry.ids.remove(run);
            entry.links.remove(run);
            if entry.ids.is_empty() {
                self.0.remove(&key);
            }
        }
    }

    pub fn running(&self, window: &str, plugin: &str) -> bool {
        self.0.contains_key(&(window.to_string(), plugin.to_string()))
    }

    pub fn only_links(&self, window: &str, plugin: &str) -> bool {
        self.0.get(&(window.to_string(), plugin.to_string())).is_some_and(|entry| entry.links.len() == entry.ids.len())
    }

    pub fn opening(&mut self, window: &str, plugin: &str) -> bool {
        match self.0.get_mut(&(window.to_string(), plugin.to_string())) {
            Some(entry) if entry.opened < MAX_OPENED => {
                entry.opened += 1;
                true
            }
            _ => false,
        }
    }

    pub fn request_begin(&mut self, window: &str, plugin: &str) -> bool {
        match self.0.get_mut(&(window.to_string(), plugin.to_string())) {
            Some(entry) if entry.requests < MAX_REQUESTS => {
                entry.requests += 1;
                true
            }
            _ => false,
        }
    }

    pub fn request_end(&mut self, window: &str, plugin: &str) {
        if let Some(entry) = self.0.get_mut(&(window.to_string(), plugin.to_string())) {
            entry.requests = entry.requests.saturating_sub(1);
        }
    }

    fn blobs(&mut self, window: &str, plugin: &str) -> Option<&mut Blobs> {
        self.0.get_mut(&(window.to_string(), plugin.to_string())).map(|entry| &mut entry.blobs)
    }

    pub fn forget_window(&mut self, window: &str) {
        self.0.retain(|(owner, _), _| owner != window);
    }

    pub fn forget_plugin(&mut self, plugin: &str) {
        self.0.retain(|(_, owner), _| owner != plugin);
    }
}

const NOT_RUNNING: &str = "A plugin can only do that while one of its commands is running.";

pub fn running(app: &AppHandle, window: &Window, id: &str) -> Result<(), String> {
    if lock(&app.state::<Plugins>().runs).running(window.label(), id) { Ok(()) } else { Err(NOT_RUNNING.into()) }
}

const LINK_REFUSED: &str = "A plugin can't do that from a link.";

pub fn running_fully(app: &AppHandle, window: &Window, id: &str) -> Result<(), String> {
    running(app, window, id)?;
    if lock(&app.state::<Plugins>().runs).only_links(window.label(), id) { Err(LINK_REFUSED.into()) } else { Ok(()) }
}

pub fn opening(app: &AppHandle, window: &Window, id: &str) -> Result<(), String> {
    running_fully(app, window, id)?;
    if lock(&app.state::<Plugins>().runs).opening(window.label(), id) { Ok(()) } else { Err(format!("A command can open at most {MAX_OPENED} pages in the browser.")) }
}

const DOWNLOAD_GONE: &str = "That download is no longer held. Ask for it again in the command that uses it.";

pub struct Downloading {
    app: AppHandle,
    window: String,
    plugin: String,
    reserved: usize,
}

impl Downloading {
    pub fn grow(&mut self, more: usize) -> bool {
        let fits = lock(&self.app.state::<Plugins>().runs).blobs(&self.window, &self.plugin).is_some_and(|blobs| blobs.reserve(self.reserved, more));
        if fits {
            self.reserved += more;
        }
        fits
    }

    pub fn keep(mut self, bytes: Vec<u8>) -> Result<String, String> {
        let plugins = self.app.state::<Plugins>();
        let mut runs = lock(&plugins.runs);
        let blobs = runs.blobs(&self.window, &self.plugin).ok_or(NOT_RUNNING)?;
        blobs.release(std::mem::take(&mut self.reserved));
        blobs.keep(bytes)
    }
}

impl Drop for Downloading {
    fn drop(&mut self) {
        if self.reserved > 0
            && let Some(blobs) = lock(&self.app.state::<Plugins>().runs).blobs(&self.window, &self.plugin)
        {
            blobs.release(self.reserved);
        }
    }
}

pub fn downloading(app: &AppHandle, window: &Window, id: &str) -> Downloading {
    Downloading { app: app.clone(), window: window.label().into(), plugin: id.into(), reserved: 0 }
}

pub fn download(app: &AppHandle, window: &Window, id: &str, blob: &str) -> Result<Arc<Vec<u8>>, String> {
    lock(&app.state::<Plugins>().runs).blobs(window.label(), id).and_then(|blobs| blobs.get(blob)).ok_or(DOWNLOAD_GONE.into())
}

#[tauri::command]
pub async fn plugin_download_take(app: AppHandle, window: Window, id: String, blob: String) -> Result<tauri::ipc::Response, String> {
    grant(&app, &id)?;
    let taken = lock(&app.state::<Plugins>().runs).blobs(window.label(), &id).and_then(|blobs| blobs.take(&blob)).ok_or(DOWNLOAD_GONE)?;
    Ok(tauri::ipc::Response::new(Arc::try_unwrap(taken).unwrap_or_else(|shared| shared.as_ref().clone())))
}

const KINDS: [&str; 4] = ["command", "source", "save", "link"];

pub fn kind_allowed(kind: &str, permissions: &[String]) -> Result<(), String> {
    if !KINDS.contains(&kind) {
        return Err("That isn't a kind of run.".into());
    }
    let needs = match kind {
        "command" => return Ok(()),
        "link" => "links",
        _ => "sources",
    };
    if !permissions.iter().any(|permission| permission == needs) {
        return Err(format!("This plugin doesn't have the “{needs}” permission."));
    }
    Ok(())
}

pub struct Requesting {
    app: AppHandle,
    window: String,
    plugin: String,
}

impl Drop for Requesting {
    fn drop(&mut self) {
        lock(&self.app.state::<Plugins>().runs).request_end(&self.window, &self.plugin);
    }
}

pub fn requesting(app: &AppHandle, window: &Window, id: &str) -> Result<Requesting, String> {
    running(app, window, id)?;
    if lock(&app.state::<Plugins>().runs).request_begin(window.label(), id) {
        Ok(Requesting { app: app.clone(), window: window.label().into(), plugin: id.into() })
    } else {
        Err(format!("A plugin can send at most {MAX_REQUESTS} requests at a time."))
    }
}

#[tauri::command]
pub async fn plugin_run_started(app: AppHandle, window: Window, id: String, run: String, kind: Option<String>) -> Result<(), String> {
    let kind = kind.as_deref().unwrap_or("command");
    kind_allowed(kind, &grant(&app, &id)?.permissions)?;
    if kind == "link" {
        crate::plugins::links_allowed(&app, &id)?;
    }
    lock(&app.state::<Plugins>().runs).begin_kind(window.label(), &id, &run, kind == "link")
}

#[tauri::command]
pub async fn plugin_run_ended(app: AppHandle, window: Window, id: String, run: String) {
    lock(&app.state::<Plugins>().runs).end(window.label(), &id, &run);
}

#[tauri::command]
pub async fn plugin_runs_reset(app: AppHandle, window: Window) {
    lock(&app.state::<Plugins>().runs).forget_window(window.label());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plugin_sends_a_few_requests_at_a_time_and_only_while_running() {
        let mut runs = Runs::default();
        assert!(!runs.request_begin("main", "p"));
        runs.begin("main", "p", "a").unwrap();
        assert!((0..MAX_REQUESTS).all(|_| runs.request_begin("main", "p")));
        assert!(!runs.request_begin("main", "p"));
        runs.request_end("main", "p");
        assert!(runs.request_begin("main", "p"));
    }

    #[test]
    fn a_plugin_is_running_only_in_the_window_that_started_it_and_until_every_run_ends() {
        let mut runs = Runs::default();
        assert!(!runs.running("main", "p"));
        runs.begin("main", "p", "a").unwrap();
        runs.begin("main", "p", "b").unwrap();
        assert!(runs.running("main", "p"));
        assert!(!runs.running("doc-1", "p"));
        assert!(!runs.running("main", "q"));
        runs.end("main", "p", "a");
        runs.end("main", "p", "a");
        runs.end("doc-1", "p", "b");
        assert!(runs.running("main", "p"));
        runs.end("main", "p", "b");
        assert!(!runs.running("main", "p"));
    }

    #[test]
    fn downloads_last_as_long_as_the_runs_that_made_them() {
        let mut runs = Runs::default();
        assert!(runs.blobs("main", "p").is_none());
        runs.begin("main", "p", "a").unwrap();
        runs.begin("main", "p", "b").unwrap();
        let id = runs.blobs("main", "p").unwrap().keep(vec![1, 2, 3]).unwrap();
        assert!(runs.blobs("doc-1", "p").is_none());
        runs.end("main", "p", "a");
        assert!(runs.blobs("main", "p").unwrap().get(&id).is_some());
        runs.end("main", "p", "b");
        runs.begin("main", "p", "c").unwrap();
        assert!(runs.blobs("main", "p").unwrap().get(&id).is_none());
    }

    #[test]
    fn link_runs_stay_limited_until_another_run_joins_them() {
        let mut runs = Runs::default();
        runs.begin_kind("main", "p", "l1", true).unwrap();
        assert!(runs.only_links("main", "p"));
        runs.begin_kind("main", "p", "l2", true).unwrap();
        runs.end("main", "p", "l2");
        runs.begin("main", "p", "c").unwrap();
        assert!(!runs.only_links("main", "p"));
        runs.end("main", "p", "c");
        assert!(runs.only_links("main", "p"));
        runs.end("main", "p", "l1");
        assert!(!runs.only_links("main", "p"));
    }

    #[test]
    fn a_source_run_needs_the_sources_permission() {
        let with = vec!["sources".to_string()];
        assert!(kind_allowed("command", &[]).is_ok());
        assert!(kind_allowed("source", &with).is_ok() && kind_allowed("save", &with).is_ok());
        assert!(kind_allowed("source", &[]).is_err() && kind_allowed("save", &["ui".to_string()]).is_err());
        assert!(kind_allowed("link", &with).is_err() && kind_allowed("link", &["links".to_string()]).is_ok());
        assert!(kind_allowed("panel", &with).is_err());
    }

    #[test]
    fn refuses_bad_run_ids_and_too_many_runs() {
        let mut runs = Runs::default();
        assert!(runs.begin("main", "p", "").is_err());
        assert!(runs.begin("main", "p", &"x".repeat(MAX_RUN_ID + 1)).is_err());
        assert!(!runs.running("main", "p"));
        for index in 0..MAX_RUNS {
            runs.begin("main", "p", &index.to_string()).unwrap();
        }
        assert!(runs.begin("main", "p", "one more").is_err());
    }

    #[test]
    fn opens_a_few_pages_a_command_and_none_without_one() {
        let mut runs = Runs::default();
        assert!(!runs.opening("main", "p"));
        runs.begin("main", "p", "a").unwrap();
        for _ in 0..MAX_OPENED {
            assert!(runs.opening("main", "p"));
        }
        assert!(!runs.opening("main", "p"));
        runs.end("main", "p", "a");
        runs.begin("main", "p", "b").unwrap();
        assert!(runs.opening("main", "p"));
    }

    #[test]
    fn forgets_a_closed_window_and_a_plugin_that_was_turned_off() {
        let mut runs = Runs::default();
        runs.begin("main", "p", "a").unwrap();
        runs.begin("doc-1", "p", "b").unwrap();
        runs.begin("doc-1", "q", "c").unwrap();
        runs.forget_window("doc-1");
        assert!(runs.running("main", "p") && !runs.running("doc-1", "p") && !runs.running("doc-1", "q"));
        runs.begin("doc-1", "q", "c").unwrap();
        runs.forget_plugin("p");
        assert!(!runs.running("main", "p") && runs.running("doc-1", "q"));
    }
}
