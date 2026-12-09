use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;
use tauri::{AppHandle, Manager, Window};

use crate::lock;
use crate::plugins::{Plugins, permitted, root};

const MAX_STORAGE: usize = 1024 * 1024;
const MAX_STORAGE_NAME: usize = 128;

pub fn storage_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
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
    crate::plugin_runs::running_fully(&app, &window, &id)?;
    let plugins = app.state::<Plugins>();
    let _writing = lock(&plugins.stored);
    let path = storage_path(&app, &id)?;
    let bytes = stored_with(read_storage(&path), name, value)?;
    fs::create_dir_all(path.parent().unwrap_or(&path)).map_err(|err| err.to_string())?;
    crate::files::write_file(&path, &bytes, true)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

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
