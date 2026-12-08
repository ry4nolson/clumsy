use std::collections::{HashMap, HashSet};

use tauri::{AppHandle, Manager, Window};

use crate::lock;
use crate::plugins::{Plugins, grant};

pub const MAX_OPENED: u32 = 3;
const MAX_RUNS: usize = 64;
const MAX_RUN_ID: usize = 64;
const MAX_REQUESTS: u32 = 8;

#[derive(Default)]
struct Run {
    ids: HashSet<String>,
    opened: u32,
    requests: u32,
}

#[derive(Default)]
pub struct Runs(HashMap<(String, String), Run>);

impl Runs {
    pub fn begin(&mut self, window: &str, plugin: &str, run: &str) -> Result<(), String> {
        if run.is_empty() || run.len() > MAX_RUN_ID {
            return Err("That isn't a run id.".into());
        }
        let entry = self.0.entry((window.into(), plugin.into())).or_default();
        if entry.ids.len() >= MAX_RUNS {
            return Err("This plugin already has too many commands running.".into());
        }
        entry.ids.insert(run.into());
        Ok(())
    }

    pub fn end(&mut self, window: &str, plugin: &str, run: &str) {
        let key = (window.to_string(), plugin.to_string());
        if let Some(entry) = self.0.get_mut(&key) {
            entry.ids.remove(run);
            if entry.ids.is_empty() {
                self.0.remove(&key);
            }
        }
    }

    pub fn running(&self, window: &str, plugin: &str) -> bool {
        self.0.contains_key(&(window.to_string(), plugin.to_string()))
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

pub fn opening(app: &AppHandle, window: &Window, id: &str) -> Result<(), String> {
    running(app, window, id)?;
    if lock(&app.state::<Plugins>().runs).opening(window.label(), id) { Ok(()) } else { Err(format!("A command can open at most {MAX_OPENED} pages in the browser.")) }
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
pub async fn plugin_run_started(app: AppHandle, window: Window, id: String, run: String) -> Result<(), String> {
    grant(&app, &id)?;
    lock(&app.state::<Plugins>().runs).begin(window.label(), &id, &run)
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
