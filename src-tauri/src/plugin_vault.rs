#![cfg_attr(mobile, allow(dead_code))]

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

const PIECE: usize = 1000;
const MAX_PIECES: usize = 64;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Credential {
    pub access: String,
    #[serde(default)]
    pub refresh: Option<String>,
    #[serde(default)]
    pub expires: Option<u64>,
}

impl Credential {
    pub fn usable(&self, now: u64) -> bool {
        self.refresh.is_some() || self.expires.is_none_or(|expires| expires > now)
    }
}

pub trait Vault {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

fn account(id: &str, index: usize) -> String {
    if index == 0 { id.to_string() } else { format!("{id}#{index}") }
}

pub fn pieces(text: &str) -> Vec<String> {
    let rest: Vec<String> = text.as_bytes().chunks(PIECE).map(|piece| String::from_utf8_lossy(piece).into_owned()).collect();
    let count = rest.len().max(1);
    let mut all = vec![format!("{count}:{}", rest.first().cloned().unwrap_or_default())];
    all.extend(rest.into_iter().skip(1));
    all
}

fn head(first: &str) -> Option<(usize, &str)> {
    let (count, rest) = first.split_once(':')?;
    let count: usize = count.parse().ok()?;
    (1..=MAX_PIECES).contains(&count).then_some((count, rest))
}

fn stored_pieces(vault: &dyn Vault, id: &str) -> Result<usize, String> {
    Ok(vault.get(id)?.as_deref().and_then(head).map_or(0, |(count, _)| count))
}

pub fn save(vault: &dyn Vault, id: &str, credential: &Credential) -> Result<(), String> {
    let text = STANDARD.encode(serde_json::to_vec(credential).map_err(|err| err.to_string())?);
    let all = pieces(&text);
    if all.len() > MAX_PIECES {
        return Err("The sign-in the service returned is too large to keep.".into());
    }
    let before = stored_pieces(vault, id).unwrap_or(0);
    let written = all.iter().enumerate().rev().try_for_each(|(index, piece)| vault.set(&account(id, index), piece)).and_then(|()| trim(vault, id, all.len(), before));
    if written.is_err() {
        let _ = clear(vault, id);
    }
    written
}

fn trim(vault: &dyn Vault, id: &str, from: usize, known: usize) -> Result<(), String> {
    let mut index = from.max(1);
    while index < MAX_PIECES && (index < known || vault.get(&account(id, index))?.is_some()) {
        vault.delete(&account(id, index))?;
        index += 1;
    }
    Ok(())
}

pub fn load(vault: &dyn Vault, id: &str) -> Result<Option<Credential>, String> {
    let Some(first) = vault.get(id)? else {
        return Ok(None);
    };
    let Some((count, start)) = head(&first) else {
        return Ok(None);
    };
    let mut text = start.to_string();
    for index in 1..count {
        match vault.get(&account(id, index))? {
            Some(piece) => text.push_str(&piece),
            None => return Ok(None),
        }
    }
    Ok(STANDARD.decode(text).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()))
}

pub fn clear(vault: &dyn Vault, id: &str) -> Result<(), String> {
    trim(vault, id, 1, stored_pieces(vault, id).unwrap_or(0))?;
    vault.delete(id)
}

const SERVICE: &str = "Clumsy plugin sign-in";
const RELEASE_IDENTIFIER: &str = "com.ry4nolson.clumsy";

pub fn service_for(identifier: &str) -> String {
    if identifier == RELEASE_IDENTIFIER { SERVICE.to_string() } else { format!("{SERVICE} ({identifier})") }
}

#[cfg(desktop)]
pub struct System(String);

#[cfg(desktop)]
impl System {
    pub fn of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Self {
        System(service_for(&app.config().identifier))
    }
}

#[cfg(desktop)]
fn unavailable(err: keyring::Error) -> String {
    format!("Clumsy couldn't use this computer's password store. {err}")
}

#[cfg(desktop)]
impl Vault for System {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        match keyring::Entry::new(&self.0, account).and_then(|entry| entry.get_password()) {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(unavailable(err)),
        }
    }

    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        keyring::Entry::new(&self.0, account).and_then(|entry| entry.set_password(value)).map_err(unavailable)
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        match keyring::Entry::new(&self.0, account).and_then(|entry| entry.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(unavailable(err)),
        }
    }
}

#[cfg(test)]
pub mod tests {
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    use super::*;

    #[test]
    fn other_builds_keep_their_sign_ins_apart_from_the_release() {
        assert_eq!(service_for("com.ry4nolson.clumsy"), "Clumsy plugin sign-in");
        assert_eq!(service_for("com.ry4nolson.clumsy.sourcestest"), "Clumsy plugin sign-in (com.ry4nolson.clumsy.sourcestest)");
    }

    #[derive(Default)]
    pub struct Memory(pub Mutex<BTreeMap<String, String>>, pub Mutex<Option<String>>);

    impl Vault for Memory {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().get(account).cloned())
        }

        fn set(&self, account: &str, value: &str) -> Result<(), String> {
            if value.len() > PIECE + 8 || self.1.lock().unwrap().as_deref() == Some(account) {
                return Err("too long for one entry".into());
            }
            self.0.lock().unwrap().insert(account.into(), value.into());
            Ok(())
        }

        fn delete(&self, account: &str) -> Result<(), String> {
            self.0.lock().unwrap().remove(account);
            Ok(())
        }
    }

    fn credential(size: usize) -> Credential {
        Credential { access: "a".repeat(size), refresh: Some("r".repeat(size)), expires: Some(1_800_000_000) }
    }

    #[test]
    fn keeps_a_long_sign_in_in_pieces_one_entry_can_hold() {
        let vault = Memory::default();
        assert!(load(&vault, "com.example.hello").unwrap().is_none());
        save(&vault, "com.example.hello", &credential(3000)).unwrap();
        assert!(vault.0.lock().unwrap().len() > 4);
        assert!(load(&vault, "com.example.hello").unwrap() == Some(credential(3000)));
        save(&vault, "com.example.hello", &credential(10)).unwrap();
        assert_eq!(vault.0.lock().unwrap().len(), 1);
        assert!(load(&vault, "com.example.hello").unwrap() == Some(credential(10)));
    }

    #[test]
    fn clears_every_piece_and_only_its_own() {
        let vault = Memory::default();
        save(&vault, "com.example.hello", &credential(3000)).unwrap();
        save(&vault, "com.example.hello.1", &credential(10)).unwrap();
        clear(&vault, "com.example.hello").unwrap();
        assert!(load(&vault, "com.example.hello").unwrap().is_none());
        assert_eq!(vault.0.lock().unwrap().keys().collect::<Vec<_>>(), ["com.example.hello.1"]);
        clear(&vault, "com.example.missing").unwrap();
    }

    #[test]
    fn leaves_no_stale_pieces_behind_a_damaged_head_or_a_failed_save() {
        let vault = Memory::default();
        save(&vault, "com.example.hello", &credential(3000)).unwrap();
        vault.set("com.example.hello", "nonsense").unwrap();
        clear(&vault, "com.example.hello").unwrap();
        assert!(vault.0.lock().unwrap().is_empty());
        save(&vault, "com.example.hello", &credential(3000)).unwrap();
        vault.delete("com.example.hello").unwrap();
        save(&vault, "com.example.hello", &credential(10)).unwrap();
        assert_eq!(vault.0.lock().unwrap().len(), 1);
        *vault.1.lock().unwrap() = Some("com.example.hello".into());
        assert!(save(&vault, "com.example.hello", &credential(3000)).is_err());
        assert!(vault.0.lock().unwrap().is_empty());
    }

    #[test]
    fn a_damaged_or_partial_sign_in_reads_as_signed_out() {
        let vault = Memory::default();
        save(&vault, "com.example.hello", &credential(3000)).unwrap();
        vault.delete("com.example.hello#2").unwrap();
        assert!(load(&vault, "com.example.hello").unwrap().is_none());
        vault.set("com.example.hello", "nonsense").unwrap();
        assert!(load(&vault, "com.example.hello").unwrap().is_none());
        vault.set("com.example.hello", "1:bm90IGpzb24=").unwrap();
        assert!(load(&vault, "com.example.hello").unwrap().is_none());
    }

    #[test]
    fn a_sign_in_lasts_while_it_can_be_renewed_or_has_not_expired() {
        let lasting = |refresh: Option<&str>, expires| Credential { access: "a".into(), refresh: refresh.map(str::to_string), expires }.usable(100);
        assert!(lasting(None, None) && lasting(None, Some(101)) && lasting(Some("r"), Some(1)));
        assert!(!lasting(None, Some(100)));
    }
}
