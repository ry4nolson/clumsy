use serde::Deserialize;
use serde_json::{Value, json};
use tauri::plugin::PluginHandle;
use tauri::{AppHandle, Manager, Wry};

pub struct Printer(pub PluginHandle<Wry>);

#[derive(Deserialize)]
struct Shown {
    outcome: String,
}

fn call(app: &AppHandle, command: &str, payload: Value) -> Result<String, String> {
    let shown: Shown = app.state::<Printer>().0.run_mobile_plugin(command, payload).map_err(|err| err.to_string())?;
    Ok(shown.outcome)
}

pub fn print(app: &AppHandle, bytes: &[u8], name: &str, page: Option<(f64, f64)>) -> Result<String, String> {
    let _ = std::fs::remove_dir_all(app.path().app_cache_dir().map_err(|err| err.to_string())?.join("print"));
    let path = super::spool_path(app, bytes)?;
    call(app, "document", json!({ "name": name, "path": path, "width": page.map(|page| page.0), "height": page.map(|page| page.1) }))
}

pub fn print_webview(app: &AppHandle, name: &str) -> Result<String, String> {
    call(app, "webview", json!({ "name": name }))
}
