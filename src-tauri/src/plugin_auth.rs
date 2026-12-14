#![cfg_attr(mobile, allow(dead_code, unused_imports, unused_variables))]

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, Window};

use crate::lock;
use crate::plugin_package::Auth;
use crate::plugin_vault::Credential;
use crate::plugins::{self, Plugins};

const SIGN_IN_WAIT: Duration = Duration::from_secs(5 * 60);
const RENEW_BEFORE: u64 = 60;
const NO_AUTH: &str = "This plugin doesn't have the “auth” permission, or its sign-in settings changed since you allowed them.";
const SIGNED_OUT: &str = "This plugin isn't signed in. Call clumsy.auth.signIn() first.";
const EXPIRED: &str = "This plugin's sign-in has expired. Sign in again.";
const CANCELLED: &str = "Sign-in was cancelled.";

#[derive(Default)]
pub struct Sessions {
    known: Mutex<HashMap<String, Option<Credential>>>,
    signing_in: Mutex<HashMap<String, Arc<AtomicBool>>>,
    renewing: Mutex<HashMap<String, Arc<tauri::async_runtime::Mutex<()>>>>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_secs())
}

pub fn needs_renewal(credential: &Credential, now: u64) -> bool {
    credential.expires.is_some_and(|expires| expires <= now.saturating_add(RENEW_BEFORE))
}

#[cfg(mobile)]
pub fn forget(_app: &AppHandle, _id: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
mod desktop {
    use std::net::TcpListener;
    use std::time::Instant;

    use tauri_plugin_opener::OpenerExt;

    use super::*;
    use crate::plugin_oauth::{TokenError, authorize_address, challenge, exchange, form, random_token, redirect_address, token_client, wait_for_code};
    use crate::plugin_vault::{System, clear, load, save};

    fn credential(app: &AppHandle, id: &str) -> Result<Option<Credential>, String> {
        let sessions = &app.state::<Plugins>().sessions;
        if let Some(known) = lock(&sessions.known).get(id) {
            return Ok(known.clone());
        }
        let marked = plugins::signed_in(app, id);
        let loaded = if marked { load(&System::of(app), id)? } else { None };
        if marked && loaded.is_none() {
            plugins::set_signed_in(app, id, false);
        }
        lock(&sessions.known).insert(id.into(), loaded.clone());
        Ok(loaded)
    }

    fn keep(app: &AppHandle, id: &str, credential: &Credential) -> Result<(), String> {
        save(&System::of(app), id, credential)?;
        lock(&app.state::<Plugins>().sessions.known).insert(id.into(), Some(credential.clone()));
        plugins::set_signed_in(app, id, true);
        Ok(())
    }

    pub fn forget(app: &AppHandle, id: &str) -> Result<(), String> {
        let sessions = &app.state::<Plugins>().sessions;
        let known = lock(&sessions.known).insert(id.into(), None).flatten().is_some();
        if (known || plugins::signed_in(app, id))
            && let Err(err) = clear(&System::of(app), id)
        {
            lock(&sessions.known).remove(id);
            return Err(err);
        }
        plugins::set_signed_in(app, id, false);
        Ok(())
    }

    fn still_current(app: &AppHandle, id: &str, auth: &Auth, before: &Credential) -> bool {
        let unchanged = lock(&app.state::<Plugins>().sessions.known).get(id).is_some_and(|known| known.as_ref() == Some(before));
        unchanged && granted_auth(app, id).is_ok_and(|(_, granted)| &granted == auth)
    }

    struct SigningIn {
        app: AppHandle,
        id: String,
        cancelled: Arc<AtomicBool>,
    }

    impl Drop for SigningIn {
        fn drop(&mut self) {
            lock(&self.app.state::<Plugins>().sessions.signing_in).remove(&self.id);
        }
    }

    fn begin(app: &AppHandle, id: &str) -> Result<SigningIn, String> {
        let plugins = app.state::<Plugins>();
        let mut signing_in = lock(&plugins.sessions.signing_in);
        if signing_in.contains_key(id) {
            return Err("This plugin is already signing in.".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        signing_in.insert(id.into(), cancelled.clone());
        Ok(SigningIn { app: app.clone(), id: id.into(), cancelled })
    }

    fn with_client<'a>(auth: &'a Auth, mut pairs: Vec<(&'a str, &'a str)>, scope: &'a str) -> String {
        if let Some(client) = &auth.client_id {
            pairs.push(("client_id", client));
        }
        if !scope.is_empty() {
            pairs.push(("scope", scope));
        }
        form(&pairs)
    }

    pub async fn bearer(app: &AppHandle, id: &str, auth: &Auth) -> Result<String, String> {
        let plugins = app.state::<Plugins>();
        let turn = lock(&plugins.sessions.renewing).entry(id.into()).or_default().clone();
        let _renewing = turn.lock().await;
        let current = credential(app, id)?.ok_or(SIGNED_OUT)?;
        if !needs_renewal(&current, now()) {
            return Ok(current.access);
        }
        let Some(refresh) = current.refresh.clone() else {
            let _ = forget(app, id);
            return Err(EXPIRED.into());
        };
        let body = with_client(auth, vec![("grant_type", "refresh_token"), ("refresh_token", &refresh)], "");
        match exchange(&token_client()?, &auth.token_url, body, now()).await {
            Ok(_) | Err(TokenError::Refused(_)) if !still_current(app, id, auth, &current) => Err(SIGNED_OUT.into()),
            Ok(renewed) => {
                let renewed = Credential { refresh: renewed.refresh.or(Some(refresh)), ..renewed };
                keep(app, id, &renewed)?;
                Ok(renewed.access)
            }
            Err(TokenError::Refused(_)) => {
                let _ = forget(app, id);
                Err(EXPIRED.into())
            }
            Err(TokenError::Failed(text)) => Err(text),
        }
    }

    async fn in_browser(app: &AppHandle, window: &Window, id: &str, auth: &Auth, cancelled: Arc<AtomicBool>) -> Result<Credential, String> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|err| format!("Clumsy couldn't listen for the sign-in to finish: {err}"))?;
        let redirect = redirect_address(listener.local_addr().map_err(|err| err.to_string())?.port());
        let (verifier, state) = (random_token(32)?, random_token(16)?);
        let address = authorize_address(auth, &redirect, &state, &challenge(&verifier))?;
        crate::plugin_runs::opening(app, window, id)?;
        app.opener().open_url(address.as_str(), None::<&str>).map_err(|err| err.to_string())?;
        let (watched, label, plugin) = (app.clone(), window.label().to_string(), id.to_string());
        let wanted = move || !cancelled.load(Ordering::SeqCst) && watched.get_webview_window(&label).is_some() && lock(&watched.state::<Plugins>().runs).running(&label, &plugin);
        let front = window.clone();
        let returned = move || {
            let _ = front.unminimize();
            let _ = front.set_focus();
        };
        let code = tauri::async_runtime::spawn_blocking(move || wait_for_code(&listener, &state, Instant::now() + SIGN_IN_WAIT, &wanted, &returned)).await.map_err(|err| err.to_string())??;
        let body = with_client(auth, vec![("grant_type", "authorization_code"), ("code", &code), ("redirect_uri", &redirect), ("code_verifier", &verifier)], "");
        exchange(&token_client()?, &auth.token_url, body, now()).await.map_err(TokenError::text)
    }

    async fn with_password(window: &Window, name: &str, auth: &Auth) -> Result<Credential, String> {
        let typed = crate::plugin_prompt::credentials(window, name, &auth.token_host()).await?.ok_or(CANCELLED)?;
        if typed.user.is_empty() || typed.password.is_empty() {
            return Err("Sign-in needs a user name and a password.".into());
        }
        let scope = auth.scopes.join(" ");
        let body = with_client(auth, vec![("grant_type", "password"), ("username", &typed.user), ("password", &typed.password)], &scope);
        exchange(&token_client()?, &auth.token_url, body, now()).await.map_err(|err| match err {
            TokenError::Refused(_) => "That user name or password wasn't accepted.".to_string(),
            TokenError::Failed(text) => text,
        })
    }

    fn granted_auth(app: &AppHandle, id: &str) -> Result<(String, Auth), String> {
        let granted = plugins::grant(app, id)?;
        Ok((granted.name, granted.auth.ok_or(NO_AUTH)?))
    }

    #[tauri::command]
    pub async fn plugin_auth_status(app: AppHandle, window: Window, id: String) -> Result<&'static str, String> {
        granted_auth(&app, &id)?;
        crate::plugin_runs::running(&app, &window, &id)?;
        let signed_in = credential(&app, &id)?.is_some_and(|current| current.usable(now()));
        Ok(if signed_in { "signedIn" } else { "signedOut" })
    }

    #[tauri::command]
    pub async fn plugin_auth_sign_in(app: AppHandle, window: Window, id: String) -> Result<(), String> {
        let (name, auth) = granted_auth(&app, &id)?;
        crate::plugin_runs::running_fully(&app, &window, &id)?;
        let signing = begin(&app, &id)?;
        let credential = if auth.asks_password() { with_password(&window, &name, &auth).await? } else { in_browser(&app, &window, &id, &auth, signing.cancelled.clone()).await? };
        if granted_auth(&app, &id)?.1 != auth {
            return Err(NO_AUTH.into());
        }
        keep(&app, &id, &credential)
    }

    #[tauri::command]
    pub async fn plugin_auth_cancel(app: AppHandle, id: String) {
        if let Some(cancelled) = lock(&app.state::<Plugins>().sessions.signing_in).get(&id) {
            cancelled.store(true, Ordering::SeqCst);
        }
    }

    #[tauri::command]
    pub async fn plugin_auth_sign_out(app: AppHandle, id: String) -> Result<(), String> {
        if !plugins::installed(&app, &id) {
            return Err("That plugin isn't installed.".into());
        }
        forget(&app, &id)
    }
}

#[cfg(desktop)]
pub use desktop::*;

#[cfg(mobile)]
mod phone {
    use super::*;

    const UNAVAILABLE: &str = "Plugins aren't available on this device";

    #[tauri::command]
    pub async fn plugin_auth_status(_app: AppHandle) -> Result<&'static str, String> {
        Err(UNAVAILABLE.into())
    }

    #[tauri::command]
    pub async fn plugin_auth_sign_in(_app: AppHandle) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    #[tauri::command]
    pub async fn plugin_auth_cancel(_app: AppHandle) {}

    #[tauri::command]
    pub async fn plugin_auth_sign_out(_app: AppHandle) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}

#[cfg(mobile)]
pub use phone::*;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renews_a_token_shortly_before_it_expires() {
        let credential = |expires| Credential { access: "a".into(), refresh: None, expires };
        assert!(!needs_renewal(&credential(None), 1000));
        assert!(!needs_renewal(&credential(Some(1000 + RENEW_BEFORE + 1)), 1000));
        assert!(needs_renewal(&credential(Some(1000 + RENEW_BEFORE)), 1000));
        assert!(needs_renewal(&credential(Some(5)), 1000));
    }
}
