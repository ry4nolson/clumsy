#![cfg_attr(mobile, allow(dead_code, unused_imports))]

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Deserialize;
use tauri::webview::Color;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};

use crate::lock;
use crate::windows::is_document_window;

const QUERY_LIMIT: usize = 8000;
const MIN_WINDOW: (f64, f64) = (320.0, 180.0);

#[derive(Default)]
pub struct Shows {
    next: AtomicU64,
    owners: Mutex<HashMap<String, String>>,
}

#[derive(Default)]
pub struct Wake(Mutex<Option<awake::Awake>>);

#[derive(Debug, Default, PartialEq)]
pub struct Closed {
    pub owner: Option<String>,
    pub shows: Vec<String>,
}

impl Shows {
    fn add(&self, owner: &str) -> String {
        let label = format!("show-{}", self.next.fetch_add(1, Ordering::Relaxed));
        lock(&self.owners).insert(label.clone(), owner.to_string());
        label
    }

    fn owns_one(&self, owner: &str) -> bool {
        lock(&self.owners).values().any(|held| held == owner)
    }

    fn owner_of(&self, label: &str) -> Option<String> {
        lock(&self.owners).get(label).cloned()
    }

    fn forget(&self, label: &str) -> Closed {
        let mut owners = lock(&self.owners);
        let owner = owners.remove(label);
        let mut shows: Vec<String> = owners.iter().filter(|(_, owner)| owner.as_str() == label).map(|(show, _)| show.clone()).collect();
        shows.sort();
        Closed { owner, shows }
    }

    fn running(&self) -> bool {
        !lock(&self.owners).is_empty()
    }
}

fn stay_awake(app: &AppHandle) {
    let running = app.state::<Shows>().running();
    let wake = app.state::<Wake>();
    let mut held = lock(&wake.0);
    if !running {
        *held = None;
    } else if held.is_none() {
        *held = awake::hold(app);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowRequest {
    query: String,
    title: String,
    windowed: bool,
    display: (i32, i32),
    size: Option<(f64, f64)>,
}

fn valid_query(query: &str) -> bool {
    query.len() <= QUERY_LIMIT && query.starts_with("show=") && !query.contains(['#', '&', ' ', '\n'])
}

fn window_size(wanted: Option<(f64, f64)>, area: (f64, f64)) -> (f64, f64) {
    let (width, height) = wanted.filter(|(width, height)| width.is_finite() && height.is_finite()).unwrap_or((960.0, 540.0));
    (width.clamp(MIN_WINDOW.0, area.0.max(MIN_WINDOW.0)), height.clamp(MIN_WINDOW.1, area.1.max(MIN_WINDOW.1)))
}

fn monitor_at(window: &Window, position: (i32, i32)) -> Option<Monitor> {
    let monitors = window.available_monitors().unwrap_or_default();
    monitors
        .into_iter()
        .find(|monitor| (monitor.position().x, monitor.position().y) == position)
        .or_else(|| window.current_monitor().ok().flatten())
}

#[cfg(mobile)]
#[tauri::command]
pub async fn open_show() -> Result<String, String> {
    Err("The slideshow couldn't start.".into())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn open_show(window: Window, app: AppHandle, shows: tauri::State<'_, Shows>, request: ShowRequest) -> Result<String, String> {
    if !is_document_window(window.label()) || !valid_query(&request.query) || shows.owns_one(window.label()) {
        return Err("The slideshow couldn't start.".into());
    }
    let monitor = monitor_at(&window, request.display).ok_or("The slideshow couldn't find a display to use.")?;
    let scale = monitor.scale_factor();
    let origin: LogicalPosition<f64> = monitor.position().to_logical(scale);
    let area: LogicalSize<f64> = monitor.size().to_logical(scale);
    let label = shows.add(window.label());
    let url = WebviewUrl::App(format!("index.html?{}", request.query).into());
    let builder = WebviewWindowBuilder::new(&app, &label, url).title(&request.title).background_color(Color(0, 0, 0, 255)).focused(true);
    let builder = if request.windowed {
        let (width, height) = window_size(request.size, (area.width - 80.0, area.height - 120.0));
        builder
            .inner_size(width, height)
            .min_inner_size(MIN_WINDOW.0, MIN_WINDOW.1)
            .position(origin.x + (area.width - width) / 2.0, origin.y + (area.height - height) / 2.0)
    } else {
        covering(builder.decorations(false).position(origin.x, origin.y).inner_size(area.width, area.height))
    };
    match builder.build() {
        Ok(built) => {
            if app.get_webview_window(window.label()).is_none() || shows.owner_of(&label).is_none() {
                shows.forget(&label);
                let _ = built.destroy();
                stay_awake(&app);
                return Err("The slideshow couldn't start.".into());
            }
            if request.windowed {
                clear_title_bar(&built);
            } else {
                cover(&built, &monitor);
            }
            let _ = built.set_focus();
            stay_awake(&app);
            Ok(label)
        }
        Err(error) => {
            shows.forget(&label);
            Err(format!("The slideshow window couldn't open. {error}"))
        }
    }
}

#[cfg(target_os = "macos")]
fn covering<'a>(builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    builder.resizable(false)
}

#[cfg(all(desktop, not(target_os = "macos")))]
fn covering<'a>(builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    builder.visible(false)
}

#[cfg(target_os = "macos")]
const ABOVE_MENU_BAR: isize = 26;

#[cfg(target_os = "macos")]
fn cover(window: &WebviewWindow, _monitor: &Monitor) {
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    let pointer = pointer as usize;
    let _ = window.run_on_main_thread(move || {
        let window = unsafe { &*(pointer as *const objc2_app_kit::NSWindow) };
        window.setLevel(ABOVE_MENU_BAR);
    });
}

#[cfg(all(desktop, not(target_os = "macos")))]
fn cover(window: &WebviewWindow, monitor: &Monitor) {
    let _ = window.set_position(*monitor.position());
    let _ = window.set_fullscreen(true);
    let _ = window.show();
}

#[cfg(target_os = "macos")]
fn clear_title_bar(window: &WebviewWindow) {
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    let pointer = pointer as usize;
    let _ = window.run_on_main_thread(move || {
        let window = unsafe { &*(pointer as *const objc2_app_kit::NSWindow) };
        let mut frame = window.frame();
        let bar = frame.size.height - window.contentLayoutRect().size.height;
        if bar > 0.0 {
            frame.size.height += bar;
            frame.origin.y -= bar / 2.0;
            window.setFrame_display(frame, true);
        }
    });
}

#[cfg(all(desktop, not(target_os = "macos")))]
fn clear_title_bar(_window: &WebviewWindow) {}

#[tauri::command]
pub fn close_show(window: Window, app: AppHandle, shows: tauri::State<'_, Shows>, label: String) {
    if shows.owner_of(&label).as_deref() == Some(window.label())
        && let Some(show) = app.get_webview_window(&label)
    {
        window_destroyed(&app, &label);
        let _ = show.destroy();
    }
}

pub fn window_destroyed(app: &AppHandle, label: &str) {
    let shows = app.state::<Shows>();
    let closed = shows.forget(label);
    if let Some(owner) = closed.owner {
        let _ = app.emit_to(owner.as_str(), "show-closed", label);
    }
    for show in closed.shows {
        if let Some(window) = app.get_webview_window(&show) {
            let _ = window.destroy();
        }
    }
    stay_awake(app);
}

#[cfg(target_os = "macos")]
mod awake {
    use core_foundation::base::TCFType;
    use core_foundation::string::{CFString, CFStringRef};

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMAssertionCreateWithName(kind: CFStringRef, level: u32, name: CFStringRef, id: *mut u32) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }

    const ASSERTION_ON: u32 = 255;

    pub struct Awake(u32);

    pub fn hold(_app: &tauri::AppHandle) -> Option<Awake> {
        let kind = CFString::from_static_string("PreventUserIdleDisplaySleep");
        let name = CFString::from_static_string("Clumsy is showing a slideshow");
        let mut id = 0;
        let result = unsafe { IOPMAssertionCreateWithName(kind.as_concrete_TypeRef(), ASSERTION_ON, name.as_concrete_TypeRef(), &mut id) };
        (result == 0).then_some(Awake(id))
    }

    impl Drop for Awake {
        fn drop(&mut self) {
            unsafe {
                IOPMAssertionRelease(self.0);
            }
        }
    }
}

#[cfg(windows)]
mod awake {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }

    const CONTINUOUS: u32 = 0x8000_0000;
    const DISPLAY_REQUIRED: u32 = 0x0000_0002;
    const SYSTEM_REQUIRED: u32 = 0x0000_0001;

    pub struct Awake(tauri::AppHandle);

    fn set(app: &tauri::AppHandle, flags: u32) -> bool {
        app.run_on_main_thread(move || unsafe {
            SetThreadExecutionState(flags);
        })
        .is_ok()
    }

    pub fn hold(app: &tauri::AppHandle) -> Option<Awake> {
        set(app, CONTINUOUS | DISPLAY_REQUIRED | SYSTEM_REQUIRED).then(|| Awake(app.clone()))
    }

    impl Drop for Awake {
        fn drop(&mut self) {
            set(&self.0, CONTINUOUS);
        }
    }
}

#[cfg(target_os = "linux")]
mod awake {
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;

    use gtk::prelude::*;

    pub struct Awake(tauri::AppHandle, Arc<AtomicU32>);

    fn application() -> Option<gtk::Application> {
        gtk::gio::Application::default().and_then(|application| application.downcast::<gtk::Application>().ok())
    }

    pub fn hold(app: &tauri::AppHandle) -> Option<Awake> {
        let cookie = Arc::new(AtomicU32::new(0));
        let held = cookie.clone();
        app.run_on_main_thread(move || {
            if let Some(application) = application() {
                held.store(application.inhibit(None::<&gtk::Window>, gtk::ApplicationInhibitFlags::IDLE, Some("Showing a slideshow")), Ordering::Relaxed);
            }
        })
        .ok()?;
        Some(Awake(app.clone(), cookie))
    }

    impl Drop for Awake {
        fn drop(&mut self) {
            let cookie = self.1.clone();
            let _ = self.0.run_on_main_thread(move || {
                let cookie = cookie.load(Ordering::Relaxed);
                if cookie != 0
                    && let Some(application) = application()
                {
                    application.uninhibit(cookie);
                }
            });
        }
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod awake {
    pub struct Awake;

    pub fn hold(_app: &tauri::AppHandle) -> Option<Awake> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_show_windows_apart_from_document_windows() {
        let label = Shows::default().add("main");
        assert!(label.starts_with("show-"));
        assert!(!is_document_window(&label));
    }

    #[test]
    fn a_closed_show_tells_its_owner() {
        let shows = Shows::default();
        let label = shows.add("doc-2");
        assert_eq!(shows.owner_of(&label).as_deref(), Some("doc-2"));
        assert!(shows.running());
        assert_eq!(shows.forget(&label), Closed { owner: Some("doc-2".into()), shows: vec![] });
        assert!(!shows.running());
        assert_eq!(shows.forget(&label), Closed::default());
    }

    #[test]
    fn a_closed_document_window_takes_its_shows_with_it() {
        let shows = Shows::default();
        let first = shows.add("main");
        let other = shows.add("doc-1");
        let second = shows.add("main");
        assert_eq!(shows.forget("main"), Closed { owner: None, shows: vec![first.clone(), second.clone()] });
        shows.forget(&first);
        shows.forget(&second);
        assert_eq!(shows.owner_of(&other).as_deref(), Some("doc-1"));
        assert!(shows.running());
    }

    #[test]
    fn gives_every_show_its_own_label() {
        let shows = Shows::default();
        assert_ne!(shows.add("main"), shows.add("main"));
    }

    #[test]
    fn knows_when_a_window_already_has_a_show() {
        let shows = Shows::default();
        assert!(!shows.owns_one("main"));
        let label = shows.add("main");
        assert!(shows.owns_one("main"));
        assert!(!shows.owns_one("doc-1"));
        shows.forget(&label);
        assert!(!shows.owns_one("main"));
    }

    #[test]
    fn only_takes_a_show_query() {
        assert!(valid_query("show=%7B%22owner%22%3A%22main%22%7D"));
        assert!(!valid_query("window=document"));
        assert!(!valid_query("show=1&restore=2"));
        assert!(!valid_query("show=1#x"));
        assert!(!valid_query(&format!("show={}", "a".repeat(QUERY_LIMIT))));
    }

    #[test]
    fn keeps_a_show_window_on_its_display() {
        assert_eq!(window_size(Some((1058.0, 595.0)), (1432.0, 862.0)), (1058.0, 595.0));
        assert_eq!(window_size(Some((4000.0, 3000.0)), (1432.0, 862.0)), (1432.0, 862.0));
        assert_eq!(window_size(Some((10.0, 10.0)), (1432.0, 862.0)), MIN_WINDOW);
        assert_eq!(window_size(None, (1432.0, 862.0)), (960.0, 540.0));
        assert_eq!(window_size(Some((f64::NAN, 500.0)), (1432.0, 862.0)), (960.0, 540.0));
    }
}
