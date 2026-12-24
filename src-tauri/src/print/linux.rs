use std::cell::{Cell, RefCell};
use std::ffi::{CString, c_char, c_int, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::mpsc::Sender;

use gtk::glib::translate::{FromGlibPtrFull, FromGlibPtrNone, ToGlibPtr};
use gtk::prelude::*;
use gtk::{PageOrientation, PageSetup, PaperSize, PrintSettings, Unit, ffi, glib};
use webkit2gtk::{PrintOperation, PrintOperationExt, PrintOperationResponse, WebView};

use crate::print_layout::matching_paper;

const GENERATE_PDF: c_int = 1 << 5;
const MARKDOWN_MARGIN: f64 = 36.0;

#[repr(C)]
struct GtkPrinter {
    _private: [u8; 0],
}

#[repr(C)]
struct GtkPrintJob {
    _private: [u8; 0],
}

type JobDone = unsafe extern "C" fn(*mut GtkPrintJob, *mut c_void, *const glib::ffi::GError);

unsafe extern "C" {
    fn gtk_print_unix_dialog_new(title: *const c_char, parent: *mut ffi::GtkWindow) -> *mut ffi::GtkWidget;
    fn gtk_print_unix_dialog_set_manual_capabilities(dialog: *mut ffi::GtkWidget, capabilities: c_int);
    fn gtk_print_unix_dialog_set_embed_page_setup(dialog: *mut ffi::GtkWidget, embed: glib::ffi::gboolean);
    fn gtk_print_unix_dialog_set_page_setup(dialog: *mut ffi::GtkWidget, page_setup: *mut ffi::GtkPageSetup);
    fn gtk_print_unix_dialog_set_settings(dialog: *mut ffi::GtkWidget, settings: *mut ffi::GtkPrintSettings);
    fn gtk_print_unix_dialog_get_settings(dialog: *mut ffi::GtkWidget) -> *mut ffi::GtkPrintSettings;
    fn gtk_print_unix_dialog_get_page_setup(dialog: *mut ffi::GtkWidget) -> *mut ffi::GtkPageSetup;
    fn gtk_print_unix_dialog_get_selected_printer(dialog: *mut ffi::GtkWidget) -> *mut GtkPrinter;
    fn gtk_printer_accepts_pdf(printer: *mut GtkPrinter) -> glib::ffi::gboolean;
    fn gtk_print_job_new(
        title: *const c_char,
        printer: *mut GtkPrinter,
        settings: *mut ffi::GtkPrintSettings,
        page_setup: *mut ffi::GtkPageSetup,
    ) -> *mut GtkPrintJob;
    fn gtk_print_job_set_source_file(job: *mut GtkPrintJob, filename: *const c_char, error: *mut *mut glib::ffi::GError) -> glib::ffi::gboolean;
    fn gtk_print_job_send(job: *mut GtkPrintJob, callback: JobDone, user_data: *mut c_void, notify: Option<unsafe extern "C" fn(*mut c_void)>);
}

thread_local! {
    static OPEN: Cell<bool> = const { Cell::new(false) };
    static LAST_SETTINGS: RefCell<Option<PrintSettings>> = const { RefCell::new(None) };
    static RUNNING: RefCell<Vec<PrintOperation>> = const { RefCell::new(Vec::new()) };
}

fn settings_for(name: &str) -> PrintSettings {
    let settings = LAST_SETTINGS.with_borrow(|last| last.as_ref().and_then(PrintSettings::copy)).unwrap_or_default();
    settings.set("output-basename", Some(&super::output_basename(name)));
    settings.set("output-file-format", Some("pdf"));
    settings
}

fn page_setup_for(page: (f64, f64)) -> PageSetup {
    let papers = PaperSize::paper_sizes(false);
    let sizes: Vec<_> = papers.iter().map(|paper| (paper.width(Unit::Points), paper.height(Unit::Points))).collect();
    let setup = PageSetup::new();
    match matching_paper(page, &sizes) {
        Some(found) => {
            setup.set_paper_size(&papers[found.index]);
            if found.landscape {
                setup.set_orientation(PageOrientation::Landscape);
            }
        }
        None => setup.set_paper_size(&PaperSize::new_custom("clumsy-document", "Document size", page.0, page.1, Unit::Points)),
    }
    setup
}

fn show_error(parent: Option<&gtk::Window>, message: &str) {
    let alert = gtk::MessageDialog::new(parent, gtk::DialogFlags::MODAL | gtk::DialogFlags::DESTROY_WITH_PARENT, gtk::MessageType::Error, gtk::ButtonsType::Ok, message);
    alert.set_title("Print");
    alert.connect_response(|alert, _| unsafe { alert.destroy() });
    alert.show();
}

pub fn print(parent: Option<gtk::Window>, path: PathBuf, name: &str, page: Option<(f64, f64)>) -> Result<String, String> {
    if OPEN.get() {
        let _ = std::fs::remove_file(&path);
        return Ok("busy".into());
    }
    let title = CString::new(name).map_err(|err| err.to_string())?;
    let dialog: gtk::Dialog = unsafe {
        let widget = gtk_print_unix_dialog_new(c"Print".as_ptr(), parent.to_glib_none().0);
        gtk::Widget::from_glib_none(widget).downcast().map_err(|_| "The print dialog didn't open".to_string())?
    };
    let raw: *mut ffi::GtkWidget = dialog.upcast_ref::<gtk::Widget>().to_glib_none().0;
    let settings = settings_for(name);
    unsafe {
        gtk_print_unix_dialog_set_manual_capabilities(raw, GENERATE_PDF);
        gtk_print_unix_dialog_set_settings(raw, settings.to_glib_none().0);
        gtk_print_unix_dialog_set_embed_page_setup(raw, glib::ffi::GTRUE);
        if let Some(page) = page {
            gtk_print_unix_dialog_set_page_setup(raw, page_setup_for(page).to_glib_none().0);
        }
    }
    dialog.connect_response(move |dialog, response| {
        OPEN.set(false);
        let raw: *mut ffi::GtkWidget = dialog.upcast_ref::<gtk::Widget>().to_glib_none().0;
        let sent = if response == gtk::ResponseType::Ok { unsafe { send(raw, &title, path.clone()) } } else { Ok(false) };
        if !matches!(sent, Ok(true)) {
            let _ = std::fs::remove_file(&path);
        }
        dialog.hide();
        if let Err(message) = sent {
            show_error(dialog.transient_for().as_ref(), &message);
        }
        unsafe { dialog.destroy() };
    });
    OPEN.set(true);
    dialog.show();
    Ok("shown".into())
}

unsafe fn send(dialog: *mut ffi::GtkWidget, title: &CString, path: PathBuf) -> Result<bool, String> {
    unsafe {
        let printer = gtk_print_unix_dialog_get_selected_printer(dialog);
        if printer.is_null() {
            return Err("No printer is selected.".into());
        }
        if gtk_printer_accepts_pdf(printer) == glib::ffi::GFALSE {
            return Err("This printer can't print PDF documents.".into());
        }
        let settings = PrintSettings::from_glib_full(gtk_print_unix_dialog_get_settings(dialog));
        LAST_SETTINGS.set(Some(settings.clone()));
        let job = gtk_print_job_new(title.as_ptr(), printer, settings.to_glib_none().0, gtk_print_unix_dialog_get_page_setup(dialog));
        if job.is_null() {
            return Err("The print job couldn't be created.".into());
        }
        let file = CString::new(path.as_os_str().as_bytes()).map_err(|err| err.to_string())?;
        let mut error = ptr::null_mut();
        if gtk_print_job_set_source_file(job, file.as_ptr(), &mut error) == glib::ffi::GFALSE {
            glib::gobject_ffi::g_object_unref(job.cast());
            return Err(if error.is_null() { "The document couldn't be sent to the printer.".into() } else { glib::Error::from_glib_full(error).to_string() });
        }
        gtk_print_job_send(job, job_done, Box::into_raw(Box::new(path)).cast(), Some(forget_path));
        Ok(true)
    }
}

unsafe extern "C" fn job_done(job: *mut GtkPrintJob, path: *mut c_void, _error: *const glib::ffi::GError) {
    unsafe {
        let _ = std::fs::remove_file(&*path.cast::<PathBuf>());
        glib::gobject_ffi::g_object_unref(job.cast());
    }
}

unsafe extern "C" fn forget_path(path: *mut c_void) {
    drop(unsafe { Box::from_raw(path.cast::<PathBuf>()) });
}

fn article_operation(webview: &WebView, settings: &PrintSettings) -> PrintOperation {
    let page_setup = PageSetup::new();
    page_setup.set_top_margin(MARKDOWN_MARGIN, Unit::Points);
    page_setup.set_bottom_margin(MARKDOWN_MARGIN, Unit::Points);
    page_setup.set_left_margin(MARKDOWN_MARGIN, Unit::Points);
    page_setup.set_right_margin(MARKDOWN_MARGIN, Unit::Points);
    let operation = PrintOperation::new(webview);
    operation.set_print_settings(settings);
    operation.set_page_setup(&page_setup);
    operation
}

fn file_printer() -> String {
    glib::dgettext(Some("gtk30"), "Print to File").into()
}

pub fn export_webview(webview: &WebView, target: &Path, finished: Sender<bool>) -> Result<String, String> {
    if OPEN.get() {
        return Ok("busy".into());
    }
    let uri = glib::filename_to_uri(target, None).map_err(|err| err.to_string())?;
    let settings = PrintSettings::new();
    settings.set_printer(&file_printer());
    settings.set("output-uri", Some(&uri));
    settings.set("output-file-format", Some("pdf"));
    let operation = article_operation(webview, &settings);
    let failed = finished.clone();
    operation.connect_failed(move |operation, _| end_export(operation, &failed, false));
    operation.connect_finished(move |operation| end_export(operation, &finished, true));
    RUNNING.with_borrow_mut(|running| running.push(operation.clone()));
    operation.print();
    Ok("shown".into())
}

fn end_export(operation: &PrintOperation, finished: &Sender<bool>, success: bool) {
    let _ = finished.send(success);
    RUNNING.with_borrow_mut(|running| running.retain(|kept| kept != operation));
}

pub fn print_webview(webview: &WebView, name: &str, finished: Sender<()>) -> Result<String, String> {
    if OPEN.get() {
        return Ok("busy".into());
    }
    let operation = article_operation(webview, &settings_for(name));
    let ended = move |operation: &PrintOperation| {
        RUNNING.with_borrow_mut(|running| running.retain(|kept| kept != operation));
        let _ = finished.send(());
    };
    let failed = ended.clone();
    operation.connect_finished(ended.clone());
    operation.connect_failed(move |operation, _| failed(operation));
    let parent = webview.toplevel().and_then(|widget| widget.downcast::<gtk::Window>().ok());
    OPEN.set(true);
    let response = operation.run_dialog(parent.as_ref());
    OPEN.set(false);
    if response == PrintOperationResponse::Print {
        if let Some(settings) = operation.print_settings() {
            LAST_SETTINGS.set(Some(settings.clone()));
        }
        RUNNING.with_borrow_mut(|running| running.push(operation));
    } else {
        ended(&operation);
    }
    Ok("shown".into())
}
