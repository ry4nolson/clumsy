use tauri::Window;

pub struct Typed {
    pub user: String,
    pub password: String,
}

impl Drop for Typed {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.user.zeroize();
        self.password.zeroize();
    }
}

fn wording(plugin: &str, host: &str) -> (String, String) {
    (
        format!("Sign in to {host}"),
        format!("The plugin “{plugin}” is asking for your user name and password. Clumsy sends them to {host} and keeps only the sign-in it gets back."),
    )
}

#[cfg(target_os = "macos")]
fn ask(_window: &Window, title: &str, text: &str) -> Result<Option<Typed>, String> {
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSSecureTextField, NSTextField, NSView};
    use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

    let mtm = MainThreadMarker::new().ok_or("The sign-in prompt must open on the main thread")?;
    let row = |y: f64| NSRect::new(NSPoint::new(0.0, y), NSSize::new(280.0, 24.0));
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(text));
    alert.addButtonWithTitle(&NSString::from_str("Sign In"));
    alert.addButtonWithTitle(&NSString::from_str("Cancel"));
    let user = NSTextField::initWithFrame(NSTextField::alloc(mtm), row(32.0));
    user.setPlaceholderString(Some(&NSString::from_str("User name")));
    let password = NSSecureTextField::initWithFrame(NSSecureTextField::alloc(mtm), row(0.0));
    password.setPlaceholderString(Some(&NSString::from_str("Password")));
    let fields = NSView::initWithFrame(NSView::alloc(mtm), NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(280.0, 56.0)));
    fields.addSubview(&user);
    fields.addSubview(&password);
    unsafe { user.setNextKeyView(Some(&password)) };
    alert.setAccessoryView(Some(&fields));
    alert.window().setInitialFirstResponder(Some(&user));
    let signed = alert.runModal() == NSAlertFirstButtonReturn;
    let typed = Typed { user: user.stringValue().to_string(), password: password.stringValue().to_string() };
    password.setStringValue(&NSString::from_str(""));
    Ok(signed.then_some(typed))
}

#[cfg(target_os = "linux")]
fn ask(window: &Window, title: &str, text: &str) -> Result<Option<Typed>, String> {
    use gtk::prelude::*;

    let parent = window.gtk_window().ok().map(gtk::prelude::Cast::upcast::<gtk::Window>);
    let dialog = gtk::Dialog::with_buttons(Some(title), parent.as_ref(), gtk::DialogFlags::MODAL, &[("Cancel", gtk::ResponseType::Cancel), ("Sign In", gtk::ResponseType::Accept)]);
    dialog.set_default_response(gtk::ResponseType::Accept);
    let note = gtk::Label::new(Some(text));
    note.set_line_wrap(true);
    note.set_max_width_chars(48);
    note.set_xalign(0.0);
    let user = gtk::Entry::new();
    user.set_placeholder_text(Some("User name"));
    user.set_activates_default(true);
    let password = gtk::Entry::new();
    password.set_placeholder_text(Some("Password"));
    password.set_visibility(false);
    password.set_input_purpose(gtk::InputPurpose::Password);
    password.set_activates_default(true);
    let area = dialog.content_area();
    area.set_spacing(8);
    area.set_border_width(12);
    area.add(&note);
    area.add(&user);
    area.add(&password);
    dialog.show_all();
    let signed = dialog.run() == gtk::ResponseType::Accept;
    let typed = Typed { user: user.text().to_string(), password: password.text().to_string() };
    password.set_text("");
    unsafe { dialog.destroy() };
    Ok(signed.then_some(typed))
}

#[cfg(windows)]
fn ask(window: &Window, title: &str, text: &str) -> Result<Option<Typed>, String> {
    use std::ffi::c_void;

    #[repr(C)]
    struct CredUiInfo {
        size: u32,
        parent: *mut c_void,
        message: *const u16,
        caption: *const u16,
        banner: *mut c_void,
    }
    #[link(name = "credui")]
    unsafe extern "system" {
        fn CredUIPromptForCredentialsW(
            info: *const CredUiInfo,
            target: *const u16,
            context: *mut c_void,
            error: u32,
            user: *mut u16,
            user_size: u32,
            password: *mut u16,
            password_size: u32,
            save: *mut i32,
            flags: u32,
        ) -> u32;
    }
    const DO_NOT_PERSIST: u32 = 0x2;
    const EXCLUDE_CERTIFICATES: u32 = 0x8;
    const ALWAYS_SHOW_UI: u32 = 0x80;
    const GENERIC_CREDENTIALS: u32 = 0x40000;
    const CANCELLED: u32 = 1223;
    const USER_SIZE: usize = 514;
    const PASSWORD_SIZE: usize = 257;

    let wide = |text: &str| text.encode_utf16().filter(|unit| *unit != 0).chain([0]).collect::<Vec<u16>>();
    let read = |buffer: &[u16]| String::from_utf16_lossy(&buffer[..buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len())]);
    let (message, caption, target) = (wide(text), wide(&title.chars().take(100).collect::<String>()), wide(title));
    let info = CredUiInfo {
        size: std::mem::size_of::<CredUiInfo>() as u32,
        parent: window.hwnd().map_or(std::ptr::null_mut(), |handle| handle.0),
        message: message.as_ptr(),
        caption: caption.as_ptr(),
        banner: std::ptr::null_mut(),
    };
    let mut user = [0u16; USER_SIZE];
    let mut password = [0u16; PASSWORD_SIZE];
    let mut save = 0i32;
    let result = unsafe {
        CredUIPromptForCredentialsW(
            &info,
            target.as_ptr(),
            std::ptr::null_mut(),
            0,
            user.as_mut_ptr(),
            USER_SIZE as u32,
            password.as_mut_ptr(),
            PASSWORD_SIZE as u32,
            &mut save,
            GENERIC_CREDENTIALS | ALWAYS_SHOW_UI | DO_NOT_PERSIST | EXCLUDE_CERTIFICATES,
        )
    };
    let typed = Typed { user: read(&user), password: read(&password) };
    password.fill(0);
    user.fill(0);
    match result {
        0 => Ok(Some(typed)),
        CANCELLED => Ok(None),
        code => Err(format!("Windows couldn't show the sign-in prompt (error {code}).")),
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn ask(_window: &Window, _title: &str, _text: &str) -> Result<Option<Typed>, String> {
    Err("Signing in with a password isn't available on this platform yet.".into())
}

pub async fn credentials(window: &Window, plugin: &str, host: &str) -> Result<Option<Typed>, String> {
    let (title, text) = wording(plugin, host);
    let (sender, receiver) = std::sync::mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = sender.send(ask(&target, &title, &text));
        })
        .map_err(|err| err.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|err| err.to_string())?
        .map_err(|_| "The sign-in prompt didn't open".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_prompt_names_the_plugin_and_where_the_password_goes() {
        let (title, text) = wording("FSG Docs", "id.example.com");
        assert_eq!(title, "Sign in to id.example.com");
        assert!(text.starts_with("The plugin “FSG Docs” is asking for your user name and password. Clumsy sends them to id.example.com"));
    }
}
