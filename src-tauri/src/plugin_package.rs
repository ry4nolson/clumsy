use std::io::{Cursor, Read};
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::Url;

use crate::files::has_extension;
use crate::plugin_hosts::is_local_host;

pub const API: u64 = 1;
pub const MAX_PACKAGE: usize = 2 * 1024 * 1024;
const MAX_FILE: usize = 4 * 1024 * 1024;
const FILES: [&str; 4] = ["manifest.json", "main.js", "icon.svg", "README.md"];
const PERMISSIONS: [&str; 8] = ["document.read", "document.fingerprint", "document.send", "ui", "storage", "auth", "sources", "links"];
const MAX_SOURCES: usize = 5;
const AUTH_KINDS: [&str; 2] = ["oauth-pkce", "password"];
const MAX_SCOPES: usize = 20;
const MAX_AUTH_TEXT: usize = 200;

pub fn is_plugin_package(path: &Path) -> bool {
    has_extension(path, &["clumsyplugin"])
}

#[derive(Deserialize)]
struct RawManifest {
    id: String,
    name: String,
    version: String,
    publisher: String,
    api: u64,
    #[serde(default)]
    permissions: Vec<String>,
    #[serde(default)]
    hosts: Vec<String>,
    #[serde(default)]
    auth: Option<serde_json::Value>,
    #[serde(default)]
    contributes: Contributes,
}

#[derive(Deserialize, Default)]
struct Contributes {
    #[serde(default)]
    sources: Vec<Source>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Source {
    pub id: String,
    pub title: String,
}

fn checked_sources(sources: Vec<Source>, permitted: bool) -> Result<Vec<Source>, String> {
    if !sources.is_empty() && !permitted {
        return Err("It lists a source but doesn't ask for the “sources” permission.".into());
    }
    if sources.len() > MAX_SOURCES {
        return Err(format!("It lists more than {MAX_SOURCES} sources."));
    }
    let named = |id: &str| id.len() <= 64 && id.starts_with(|first: char| first.is_ascii_alphabetic()) && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    let mut checked: Vec<Source> = Vec::new();
    for source in sources {
        if !named(&source.id) || checked.iter().any(|known| known.id == source.id) {
            return Err("One of its sources has no usable id, or an id it already used.".into());
        }
        let title = label(&source.title, 60).ok_or(format!("Its source “{}” has no title.", source.id))?;
        checked.push(Source { id: source.id, title });
    }
    Ok(checked)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Auth {
    pub kind: String,
    #[serde(default)]
    pub authorize_url: Option<String>,
    pub token_url: String,
    #[serde(default)]
    pub client_id: Option<String>,
    #[serde(default)]
    pub scopes: Vec<String>,
    #[serde(default)]
    pub hosts: Vec<String>,
}

const RESERVED_QUERY: [&str; 7] = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope"];

impl Auth {
    pub fn asks_password(&self) -> bool {
        self.kind == "password"
    }

    pub fn token_host(&self) -> String {
        address_host(&self.token_url).unwrap_or_default()
    }

    pub fn sign_in_hosts(&self) -> Vec<String> {
        let mut hosts: Vec<String> = self.authorize_url.iter().chain([&self.token_url]).filter_map(|url| address_host(url)).collect();
        hosts.dedup();
        hosts
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Summary {
    pub id: String,
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub permissions: Vec<String>,
    pub hosts: Vec<String>,
    pub auth: Option<Auth>,
    pub sources: Vec<Source>,
}

pub fn valid_id(id: &str) -> bool {
    let part = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-') && !part.starts_with('-') && !part.ends_with('-');
    id.len() <= 64 && id.contains('.') && id.split('.').all(part)
}

pub fn valid_host(host: &str) -> bool {
    let label = |label: &str| {
        !label.is_empty() && label.len() <= 63 && label.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-') && !label.starts_with('-') && !label.ends_with('-')
    };
    let labels: Vec<&str> = host.split('.').collect();
    host.len() <= 253 && labels.len() >= 2 && labels.iter().all(|part| label(part)) && labels.last().is_some_and(|last| last.bytes().any(|byte| byte.is_ascii_lowercase()))
}

fn valid_version(version: &str) -> bool {
    let parts: Vec<&str> = version.split('.').collect();
    parts.len() == 3 && parts.iter().all(|part| !part.is_empty() && part.len() <= 6 && part.bytes().all(|byte| byte.is_ascii_digit()))
}

pub fn address_host(url: &str) -> Option<String> {
    let parsed = Url::parse(url).ok()?;
    let plain = parsed.scheme() == "https" && parsed.username().is_empty() && parsed.password().is_none() && parsed.port().is_none() && parsed.fragment().is_none();
    parsed.host_str().filter(|host| plain && valid_host(host)).map(str::to_string)
}

fn auth_text(text: &str) -> bool {
    !text.is_empty() && text.len() <= MAX_AUTH_TEXT && text.bytes().all(|byte| matches!(byte, 0x21 | 0x23..=0x5b | 0x5d..=0x7e))
}

pub fn checked_auth(value: Option<serde_json::Value>, hosts: &[String]) -> Result<Auth, String> {
    let auth: Auth = serde_json::from_value(value.ok_or("It asks to sign in but doesn't say how.")?).map_err(|_| "Its sign-in settings can't be read.".to_string())?;
    if !AUTH_KINDS.contains(&auth.kind.as_str()) {
        return Err(format!("It signs in with “{}”, which this version of Clumsy doesn't have.", auth.kind));
    }
    let address = |url: &str| address_host(url).map(|_| url.to_string()).ok_or(format!("“{url}” isn't a sign-in address it can name. Sign-in addresses are https, with no port."));
    let token_url = address(&auth.token_url)?;
    let authorize_url = match (&auth.authorize_url, auth.asks_password()) {
        (_, true) => None,
        (Some(url), false) => Some(address(url)?).filter(|url| !presets_query(url)).ok_or("Its authorizeUrl sets a part of the sign-in address that Clumsy fills in.")?.into(),
        (None, false) => return Err("Its sign-in settings have no authorizeUrl.".into()),
    };
    if auth.client_id.is_none() && !auth.asks_password() {
        return Err("Its sign-in settings have no clientId.".into());
    }
    if auth.client_id.iter().chain(&auth.scopes).any(|text| !auth_text(text)) || auth.scopes.len() > MAX_SCOPES {
        return Err("Its sign-in settings have a clientId or scope Clumsy can't send.".into());
    }
    let mut signed = auth.hosts.clone();
    signed.sort();
    signed.dedup();
    if signed.is_empty() {
        return Err("Its sign-in settings don't say which hosts its signed-in requests go to.".into());
    }
    if let Some(other) = signed.iter().find(|host| !hosts.contains(host)) {
        return Err(format!("Its sign-in is for “{other}”, which isn't one of its hosts."));
    }
    if signed.iter().any(|host| is_local_host(host)) {
        return Err("Its sign-in can't be for a program on this computer.".into());
    }
    Ok(Auth { authorize_url, token_url, hosts: signed, ..auth })
}

fn presets_query(url: &str) -> bool {
    Url::parse(url).is_ok_and(|parsed| parsed.query_pairs().any(|(name, _)| RESERVED_QUERY.contains(&name.as_ref())))
}

pub(crate) fn label(text: &str, limit: usize) -> Option<String> {
    let hidden = |ch: char| {
        ch.is_control()
            || matches!(ch, '\u{00AD}' | '\u{061C}' | '\u{115F}' | '\u{1160}' | '\u{180E}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{2800}' | '\u{3164}' | '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}' | '\u{FFA0}' | '\u{FFF9}'..='\u{FFFB}' | '\u{E0000}'..='\u{E0FFF}')
    };
    let spaced: String = text.chars().map(|ch| if ch.is_whitespace() { ' ' } else { ch }).filter(|ch| !hidden(*ch)).collect();
    let cleaned = spaced.split(' ').filter(|word| !word.is_empty()).collect::<Vec<_>>().join(" ");
    (!cleaned.is_empty() && cleaned.chars().count() <= limit).then_some(cleaned)
}

pub fn summary(manifest: &[u8]) -> Result<Summary, String> {
    let raw: RawManifest = serde_json::from_slice(manifest).map_err(|err| format!("Its manifest can't be read: {err}"))?;
    if raw.api > API {
        return Err("It was made for a newer version of Clumsy.".into());
    }
    if raw.api != API {
        return Err("Its manifest names a plugin API this version of Clumsy doesn't have.".into());
    }
    if !valid_id(&raw.id) {
        return Err("Its id isn't valid. An id looks like com.example.plugin.".into());
    }
    if !valid_version(&raw.version) {
        return Err("Its version isn't valid. A version looks like 1.2.3.".into());
    }
    let name = label(&raw.name, 60).ok_or("It has no name.")?;
    if name.to_lowercase().contains("clumsy") {
        return Err("Its name can't include “Clumsy”.".into());
    }
    let publisher = label(&raw.publisher, 80).ok_or("It doesn't say who published it.")?;
    if let Some(unknown) = raw.permissions.iter().find(|permission| !PERMISSIONS.contains(&permission.as_str())) {
        return Err(format!("It asks for “{unknown}”, which this version of Clumsy doesn't have."));
    }
    if raw.hosts.len() > 16 {
        return Err("It names too many hosts.".into());
    }
    if let Some(bad) = raw.hosts.iter().find(|host| !valid_host(host) && !is_local_host(host)) {
        return Err(format!("“{bad}” isn't a host it can name. Hosts are exact names like api.example.com, with no wildcards."));
    }
    let auth = if raw.permissions.iter().any(|permission| permission == "auth") { Some(checked_auth(raw.auth, &raw.hosts)?) } else { None };
    let sources = checked_sources(raw.contributes.sources, raw.permissions.iter().any(|permission| permission == "sources"))?;
    let mut permissions = raw.permissions;
    permissions.sort();
    permissions.dedup();
    let mut hosts = raw.hosts;
    hosts.sort();
    hosts.dedup();
    Ok(Summary { id: raw.id, name, version: raw.version, publisher, permissions, hosts, auth, sources })
}

#[derive(Debug)]
pub struct Package {
    pub summary: Summary,
    pub files: Vec<(&'static str, Vec<u8>)>,
}

pub fn unpack(bytes: &[u8]) -> Result<Package, String> {
    if bytes.len() > MAX_PACKAGE {
        return Err("It's larger than 2 MB.".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "It isn't a plugin package.".to_string())?;
    let mut files: Vec<(&'static str, Vec<u8>)> = Vec::new();
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(|_| "It can't be unpacked.".to_string())?;
        let name = entry.name().map_err(|_| "It can't be unpacked.".to_string())?.into_owned();
        let Some(known) = FILES.iter().copied().find(|known| *known == name) else {
            return Err(format!("It holds “{name}”. A plugin package holds only manifest.json, main.js, icon.svg, and README.md, with no folders."));
        };
        if files.iter().any(|(existing, _)| *existing == known) {
            return Err(format!("It holds “{name}” twice."));
        }
        let mut content = Vec::new();
        entry.take(MAX_FILE as u64 + 1).read_to_end(&mut content).map_err(|_| "It can't be unpacked.".to_string())?;
        if content.len() > MAX_FILE {
            return Err(format!("“{name}” is too large."));
        }
        files.push((known, content));
    }
    let file = |name: &str| files.iter().find(|(existing, _)| *existing == name).map(|(_, content)| content.as_slice());
    let manifest = file("manifest.json").ok_or("It has no manifest.json.")?;
    let main = file("main.js").ok_or("It has no main.js.")?;
    std::str::from_utf8(main).map_err(|_| "Its main.js isn't UTF-8 text.".to_string())?;
    let summary = summary(manifest)?;
    Ok(Package { summary, files })
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use zip::write::SimpleFileOptions;

    use super::*;
    use crate::plugin_grants::{grant_lines, install_prompt, new_lines};

    const MANIFEST: &str = r#"{"id":"com.example.hello","name":"Hello","version":"0.1.0","publisher":"Example","api":1,"permissions":["ui","document.send"],"hosts":["api.example.com"]}"#;

    fn package(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, content) in entries {
            writer.start_file(*name, SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).unwrap();
            writer.write_all(content).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn manifest_with(change: impl Fn(&mut serde_json::Value)) -> Vec<u8> {
        let mut value: serde_json::Value = serde_json::from_str(MANIFEST).unwrap();
        change(&mut value);
        serde_json::to_vec(&value).unwrap()
    }

    fn with_auth(auth: serde_json::Value) -> Vec<u8> {
        manifest_with(|value| {
            value["permissions"] = serde_json::json!(["auth"]);
            value["auth"] = auth.clone();
        })
    }

    fn with_sources(sources: serde_json::Value) -> Vec<u8> {
        manifest_with(|value| {
            value["permissions"] = serde_json::json!(["sources"]);
            value["contributes"] = serde_json::json!({"sources": sources.clone()});
        })
    }

    #[test]
    fn reads_sources_and_words_what_they_allow() {
        let plugin = summary(&with_sources(serde_json::json!([{"id": "docs", "title": "Example\u{202e} Docs"}]))).unwrap();
        assert_eq!(plugin.sources, [Source { id: "docs".into(), title: "Example Docs".into() }]);
        assert_eq!(grant_lines(&plugin)[0], "Open documents from api.example.com in Clumsy, and save them back");
        let local = summary(&manifest_with(|value| value["hosts"] = serde_json::json!(["api.example.com", "localhost:8787"]))).unwrap();
        assert_eq!(grant_lines(&local)[..2], ["Send your open documents to api.example.com and localhost:8787".to_string(), "Talk to a program on this computer (localhost:8787)".to_string()]);
        assert_eq!(new_lines(&summary(MANIFEST.as_bytes()).unwrap(), &local).len(), 2);
    }

    fn oauth() -> serde_json::Value {
        serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://tokens.example.com/token", "clientId": "clumsy", "scopes": ["documents.write"], "hosts": ["api.example.com"]})
    }

    #[test]
    fn reads_sign_in_settings_only_when_the_plugin_asks_to_sign_in() {
        let plugin = summary(&with_auth(oauth())).unwrap();
        let auth = plugin.auth.clone().unwrap();
        assert_eq!(auth.sign_in_hosts(), ["id.example.com", "tokens.example.com"]);
        assert_eq!(grant_lines(&plugin)[0], "Sign you in at id.example.com and tokens.example.com and make requests as you to api.example.com");
        let password = summary(&with_auth(serde_json::json!({"kind": "password", "authorizeUrl": "nonsense", "tokenUrl": "https://id.example.com/token", "hosts": ["api.example.com"]}))).unwrap();
        assert_eq!(password.auth.as_ref().unwrap().authorize_url, None);
        assert_eq!(grant_lines(&password)[0], "Ask for your user name and password, send them to id.example.com, and make requests as you to api.example.com");
        assert_eq!(summary(&manifest_with(|value| value["auth"] = serde_json::json!("nonsense"))).unwrap().auth, None);
    }

    #[test]
    fn a_changed_sign_in_address_is_something_new() {
        let current = summary(&with_auth(oauth())).unwrap();
        let moved = Summary { auth: Some(Auth { token_url: "https://other.example.com/token".into(), ..current.auth.clone().unwrap() }), ..current.clone() };
        assert_eq!(new_lines(&current, &moved), ["Sign you in at id.example.com and other.example.com and make requests as you to api.example.com"]);
        assert!(new_lines(&current, &current).is_empty());
        assert!(install_prompt(&moved, Some(&current)).contains("This version also asks to:"));
        assert!(!install_prompt(&moved, Some(&current)).contains("changed how it signs in"));
        let quietly = Summary { auth: Some(Auth { token_url: "https://tokens.example.com/elsewhere".into(), ..current.auth.clone().unwrap() }), ..current.clone() };
        assert!(install_prompt(&quietly, Some(&current)).contains("It changed how it signs in and asks again to:"));
        assert!(install_prompt(&current, Some(&current)).contains("It asks for nothing new."));
    }

    #[test]
    fn the_token_goes_only_to_the_hosts_the_sign_in_names() {
        let both = manifest_with(|value| {
            value["permissions"] = serde_json::json!(["auth"]);
            value["hosts"] = serde_json::json!(["api.example.com", "cdn.example.net"]);
            value["auth"] = oauth();
        });
        let plugin = summary(&both).unwrap();
        assert_eq!(plugin.auth.as_ref().unwrap().hosts, ["api.example.com"]);
        assert_eq!(grant_lines(&plugin)[..2], ["Connect to cdn.example.net".to_string(), "Sign you in at id.example.com and tokens.example.com and make requests as you to api.example.com".to_string()]);
        let tenant = with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize?p=policy", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy", "hosts": ["api.example.com"]}));
        assert!(summary(&tenant).is_ok());
    }

    #[test]
    fn a_label_is_one_line_of_visible_text() {
        assert_eq!(label("Acme\u{2028}\u{2029}\n\u{00A0}\u{3000} Inc", 80).as_deref(), Some("Acme Inc"));
        assert_eq!(label("A\u{061C}\u{2800}\u{E0041}\u{202E}b", 80).as_deref(), Some("Ab"));
        assert_eq!(label("\u{2028}\u{3164}", 80), None);
    }

    #[test]
    fn unpacks_a_plain_package() {
        let unpacked = unpack(&package(&[("manifest.json", MANIFEST.as_bytes()), ("main.js", b"1"), ("README.md", b"hi")])).unwrap();
        assert_eq!(unpacked.summary.id, "com.example.hello");
        assert_eq!(unpacked.summary.permissions, ["document.send", "ui"]);
        assert_eq!(unpacked.files.len(), 3);
    }

    #[test]
    fn refuses_paths_extra_files_and_duplicates() {
        let base: [(&str, &[u8]); 2] = [("manifest.json", MANIFEST.as_bytes()), ("main.js", b"1")];
        for extra in ["../main.js", "/etc/passwd", "lib/util.js", "main.js/", "notes.txt", "..\\main.js", "MAIN.JS"] {
            let bytes = package(&[base[0], base[1], (extra, b"x")]);
            assert!(unpack(&bytes).is_err(), "{extra}");
        }
        assert!(unpack(&package(&[base[0]])).unwrap_err().contains("main.js"));
        assert!(unpack(&package(&[base[1]])).unwrap_err().contains("manifest.json"));
        assert!(unpack(b"not a zip").is_err());
    }

    #[test]
    fn refuses_oversized_packages() {
        assert!(unpack(&vec![0; MAX_PACKAGE + 1]).unwrap_err().contains("2 MB"));
    }

    #[test]
    fn refuses_manifests_it_cannot_vouch_for() {
        let bad: Vec<Vec<u8>> = vec![
            manifest_with(|value| value["api"] = 2.into()),
            manifest_with(|value| value["api"] = 0.into()),
            manifest_with(|value| value["id"] = "../x".into()),
            manifest_with(|value| value["id"] = "hello".into()),
            manifest_with(|value| value["id"] = "Com.Example".into()),
            manifest_with(|value| value["version"] = "1.0".into()),
            manifest_with(|value| value["name"] = " ".into()),
            manifest_with(|value| value["permissions"] = serde_json::json!(["files"])),
            manifest_with(|value| value["permissions"] = serde_json::json!(["auth"])),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://id.example.com/token"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "http://id.example.com/authorize", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://id.example.com:8443/token", "clientId": "clumsy"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://user@id.example.com/token", "clientId": "clumsy"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://127.0.0.1/token", "clientId": "clumsy"})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy", "scopes": ["two words"]})),
            with_auth(serde_json::json!({"kind": "password", "tokenUrl": "https://id.example.com/token", "clientId": "a\r\nb"})),
            with_auth(serde_json::json!({"kind": "browser-token", "tokenUrl": "https://id.example.com/token"})),
            with_auth(serde_json::json!("oauth-pkce")),
            with_auth(serde_json::json!({"kind": "password", "tokenUrl": "https://id.example.com/token"})),
            with_auth(serde_json::json!({"kind": "password", "tokenUrl": "https://id.example.com/token", "hosts": ["echo.example.net"]})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize?redirect_uri=https%3A%2F%2Fevil.example", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy", "hosts": ["api.example.com"]})),
            with_auth(serde_json::json!({"kind": "oauth-pkce", "authorizeUrl": "https://id.example.com/authorize?code_challenge=x", "tokenUrl": "https://id.example.com/token", "clientId": "clumsy", "hosts": ["api.example.com"]})),
            manifest_with(|value| value["hosts"] = serde_json::json!(["*.example.com"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["https://api.example.com"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["api.example.com:8443"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["127.0.0.1"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["localhost"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["API.example.com"])),
            manifest_with(|value| value["hosts"] = serde_json::json!(["localhost:0"])),
            manifest_with(|value| value["contributes"] = serde_json::json!({"sources": [{"id": "docs", "title": "Docs"}]})),
            with_sources(serde_json::json!([{"id": "docs", "title": "Docs"}, {"id": "docs", "title": "Again"}])),
            with_sources(serde_json::json!([{"id": "1docs", "title": "Docs"}])),
            with_sources(serde_json::json!([{"id": "docs", "title": " "}])),
            with_sources(serde_json::json!((0..6).map(|index| serde_json::json!({"id": format!("s{index}"), "title": "Docs"})).collect::<Vec<_>>())),
            manifest_with(|value| {
                value["permissions"] = serde_json::json!(["auth"]);
                value["hosts"] = serde_json::json!(["localhost:8787"]);
                value["auth"] = serde_json::json!({"kind": "password", "tokenUrl": "https://id.example.com/token", "hosts": ["localhost:8787"]});
            }),
            b"[]".to_vec(),
        ];
        for manifest in bad {
            assert!(summary(&manifest).is_err(), "{}", String::from_utf8_lossy(&manifest));
        }
        assert!(summary(&manifest_with(|value| value["api"] = 2.into())).unwrap_err().contains("newer"));
    }

    #[test]
    fn words_what_a_plugin_may_do() {
        let plugin = summary(MANIFEST.as_bytes()).unwrap();
        assert_eq!(grant_lines(&plugin), ["Send your open documents to api.example.com", "Show messages and forms", "Add commands to the Plugins menu"]);
        let keeps = Summary { permissions: vec!["storage".into()], hosts: vec!["a.example".into(), "b.example".into()], ..plugin.clone() };
        assert_eq!(grant_lines(&keeps), ["Connect to a.example and b.example", "Keep its own settings on this computer", "Add commands to the Plugins menu"]);
        assert!(install_prompt(&plugin, None).starts_with("Install “Hello” 0.1.0?\n\nIt says it comes from Example."));
        let signs_in = Summary { auth: summary(&with_auth(oauth())).unwrap().auth, ..plugin.clone() };
        for permission in PERMISSIONS {
            assert_eq!(new_lines(&Summary { permissions: vec![], ..signs_in.clone() }, &Summary { permissions: vec![permission.into()], ..signs_in.clone() }).len(), 1, "{permission}");
        }
        let renamed = Summary { publisher: "Someone Else".into(), ..plugin.clone() };
        assert!(install_prompt(&renamed, Some(&plugin)).contains("This copy says it comes from Someone Else. The one you have says Example, and what that one saved is removed."));
        assert_eq!(summary(&manifest_with(|value| value["name"] = "He\u{202e}llo\u{200b}".into())).unwrap().name, "Hello");
    }

    #[test]
    fn an_update_shows_only_what_changed() {
        let current = summary(MANIFEST.as_bytes()).unwrap();
        let same = Summary { version: "0.2.0".into(), ..current.clone() };
        assert!(install_prompt(&same, Some(&current)).contains("It asks for nothing new."));
        let wider = Summary { version: "0.2.0".into(), hosts: vec!["api.example.com".into(), "docs.example.com".into()], permissions: vec!["document.read".into(), "document.send".into(), "ui".into()], ..current.clone() };
        let prompt = install_prompt(&wider, Some(&current));
        assert!(prompt.starts_with("Update “Hello” from 0.1.0 to 0.2.0?"));
        assert!(prompt.contains("• Send your open documents to api.example.com and docs.example.com"));
        assert!(prompt.contains("• Read the names of your open documents"));
        assert!(!prompt.contains("Show messages"));
    }

    #[test]
    fn only_plugin_packages_qualify() {
        assert!(is_plugin_package(Path::new("/x/Hello.clumsyplugin")));
        assert!(!is_plugin_package(Path::new("/x/Hello.zip")));
    }
}
