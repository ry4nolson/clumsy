use std::collections::{BTreeMap, HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Url};

use crate::lock;
use crate::plugin_package::valid_id;

pub const SCHEME: &str = "clumsy";
const MAX_PATH: usize = 200;
const MAX_QUERY: usize = 2000;
const MAX_PER_MINUTE: usize = 10;
const MAX_PENDING: usize = 20;
const MINUTE: Duration = Duration::from_secs(60);
const KEPT: Duration = Duration::from_secs(60);

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Link {
    pub plugin: String,
    pub path: String,
    pub query: BTreeMap<String, String>,
}

#[derive(Default)]
pub struct Links {
    pending: Mutex<Vec<(Instant, Link)>>,
    recent: Mutex<HashMap<String, VecDeque<Instant>>>,
    asking: Mutex<HashMap<String, Vec<Link>>>,
}

fn visible(text: &str) -> bool {
    !text.chars().any(char::is_control)
}

pub fn is_link(text: &str) -> bool {
    text.get(..SCHEME.len() + 1).is_some_and(|start| start.eq_ignore_ascii_case(&format!("{SCHEME}:")))
}

pub fn parse(url: &Url) -> Option<Link> {
    if url.scheme() != SCHEME || url.host_str() != Some("plugin") || !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return None;
    }
    let raw = url.path().strip_prefix('/')?;
    let (plugin, rest) = raw.split_once('/').unwrap_or((raw, ""));
    if !valid_id(plugin) {
        return None;
    }
    let path = percent_decode_str(rest).decode_utf8().ok()?.into_owned();
    if path.chars().count() > MAX_PATH || !visible(&path) {
        return None;
    }
    if url.query().is_some_and(|query| query.len() > MAX_QUERY) {
        return None;
    }
    let mut query = BTreeMap::new();
    for (name, value) in url.query_pairs() {
        if !name.is_empty() && visible(&name) && visible(&value) && !query.contains_key(name.as_ref()) {
            query.insert(name.into_owned(), value.into_owned());
        }
    }
    Some(Link { plugin: plugin.into(), path, query })
}

fn within_rate(recent: &mut VecDeque<Instant>, now: Instant) -> bool {
    while recent.front().is_some_and(|at| now.duration_since(*at) >= MINUTE) {
        recent.pop_front();
    }
    if recent.len() >= MAX_PER_MINUTE {
        return false;
    }
    recent.push_back(now);
    true
}

fn deliver(app: &AppHandle, link: Link) {
    let links = app.state::<Links>();
    if !within_rate(lock(&links.recent).entry(link.plugin.clone()).or_default(), Instant::now()) {
        return;
    }
    {
        let mut pending = lock(&links.pending);
        let now = Instant::now();
        pending.retain(|(at, _)| now.duration_since(*at) < KEPT);
        if pending.len() >= MAX_PENDING {
            return;
        }
        pending.push((now, link));
    }
    if let Some(window) = app.state::<crate::FocusTracker>().target(app) {
        let _ = window.emit_to(window.label(), "plugin-links", ());
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

async fn arrive(app: AppHandle, link: Link) {
    if crate::plugins::permitted(&app, &link.plugin, "links").is_err() {
        return;
    }
    let allowed = match crate::plugins::links_choice(&app, &link.plugin) {
        Some(choice) => choice,
        None => {
            {
                let links = app.state::<Links>();
                let mut asking = lock(&links.asking);
                if let Some(waiting) = asking.get_mut(&link.plugin) {
                    if waiting.len() < MAX_PENDING {
                        waiting.push(link);
                    }
                    return;
                }
                asking.insert(link.plugin.clone(), Vec::new());
            }
            let choice = crate::plugins::ask_about_links(&app, &link.plugin);
            let waiting = lock(&app.state::<Links>().asking).remove(&link.plugin).unwrap_or_default();
            if choice {
                deliver(&app, link);
                waiting.into_iter().for_each(|later| deliver(&app, later));
            }
            return;
        }
    };
    if allowed {
        deliver(&app, link);
    }
}

pub fn receive(app: &AppHandle, urls: impl IntoIterator<Item = Url>) {
    for link in urls.into_iter().filter_map(|url| parse(&url)) {
        tauri::async_runtime::spawn(arrive(app.clone(), link));
    }
}

fn take_known(pending: &mut Vec<(Instant, Link)>, known: &[String], now: Instant) -> Vec<Link> {
    pending.retain(|(at, _)| now.duration_since(*at) < KEPT);
    let (taken, kept) = std::mem::take(pending).into_iter().partition(|(_, link)| known.contains(&link.plugin));
    *pending = kept;
    taken.into_iter().map(|(_, link)| link).collect()
}

#[tauri::command]
pub fn take_plugin_links(app: AppHandle, known: Vec<String>) -> Vec<Link> {
    take_known(&mut lock(&app.state::<Links>().pending), &known, Instant::now())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(text: &str) -> Option<Link> {
        parse(&Url::parse(text).ok()?)
    }

    #[test]
    fn reads_a_plugin_link_and_its_first_query_values() {
        let read = link("clumsy://plugin/com.example.shelf/open/a%20b?id=42&id=43&name=Plan%20A").unwrap();
        assert_eq!(read.plugin, "com.example.shelf");
        assert_eq!(read.path, "open/a b");
        assert_eq!(read.query, BTreeMap::from([("id".into(), "42".into()), ("name".into(), "Plan A".into())]));
        assert_eq!(link("clumsy://plugin/com.example.shelf").unwrap().path, "");
    }

    #[test]
    fn refuses_anything_but_that_shape() {
        let long_path = format!("clumsy://plugin/com.example.shelf/{}", "a".repeat(201));
        let long_query = format!("clumsy://plugin/com.example.shelf/open?q={}", "a".repeat(2000));
        for refused in [
            "clumsy://other/com.example.shelf/open",
            "https://plugin/com.example.shelf/open",
            "clumsy://plugin/../open",
            "clumsy://plugin/Not An Id/open",
            "clumsy://user@plugin/com.example.shelf/open",
            "clumsy://plugin:80/com.example.shelf/open",
            "clumsy://plugin/com.example.shelf/a%0Ab",
            long_path.as_str(),
            long_query.as_str(),
        ] {
            assert!(link(refused).is_none(), "{refused}");
        }
        assert!(link(&format!("clumsy://plugin/com.example.shelf/{}", "a".repeat(200))).is_some());
        assert_eq!(link("clumsy://plugin/com.example.shelf/open?bad=%07&ok=1").unwrap().query, BTreeMap::from([("ok".into(), "1".into())]));
    }

    #[test]
    fn spots_link_arguments() {
        assert!(is_link("clumsy://plugin/x/y") && is_link("CLUMSY:x"));
        assert!(!is_link("clumsy.pdf") && !is_link("/tmp/clumsy:x") && !is_link("c"));
    }

    #[test]
    fn hands_a_window_only_links_for_plugins_it_knows_and_drops_old_ones() {
        let start = Instant::now();
        let mut pending = vec![
            (start, link("clumsy://plugin/com.example.a/x").unwrap()),
            (start, link("clumsy://plugin/com.example.b/y").unwrap()),
            (start + Duration::from_secs(30), link("clumsy://plugin/com.example.b/z").unwrap()),
        ];
        let taken = take_known(&mut pending, &["com.example.a".into()], start + Duration::from_secs(1));
        assert_eq!(taken.iter().map(|link| link.path.as_str()).collect::<Vec<_>>(), ["x"]);
        assert_eq!(pending.len(), 2);
        let later = take_known(&mut pending, &["com.example.b".into()], start + KEPT);
        assert_eq!(later.iter().map(|link| link.path.as_str()).collect::<Vec<_>>(), ["z"]);
        assert!(pending.is_empty());
    }

    #[test]
    fn lets_ten_links_through_a_minute() {
        let mut recent = VecDeque::new();
        let start = Instant::now();
        assert!((0..MAX_PER_MINUTE).all(|_| within_rate(&mut recent, start)));
        assert!(!within_rate(&mut recent, start + Duration::from_secs(59)));
        assert!(within_rate(&mut recent, start + MINUTE));
    }
}
