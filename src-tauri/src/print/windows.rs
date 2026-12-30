use std::path::Path;
use std::sync::mpsc::Sender;

use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT, ICoreWebView2_7, ICoreWebView2_9, ICoreWebView2Controller, ICoreWebView2Environment, ICoreWebView2Environment6, ICoreWebView2PrintSettings};
use webview2_com::{IsDefaultDownloadDialogOpenChangedEventHandler, PrintToPdfCompletedHandler};
use windows::Win32::Globalization::GetUserDefaultGeoName;
use windows::core::{BOOL, HSTRING, Interface, Result as WindowsResult};

use crate::print_layout::paper_for;

const MARGIN_INCHES: f64 = 0.5;
const POINTS_PER_INCH: f64 = 72.0;
const TOO_OLD: &str = "This version of WebView2 can't export PDFs. Use Print, then Save as PDF.";

pub fn export_webview(controller: &ICoreWebView2Controller, environment: &ICoreWebView2Environment, target: &Path, finished: Sender<bool>) -> Result<String, String> {
    let webview: ICoreWebView2_7 = unsafe { controller.CoreWebView2() }.and_then(|webview| webview.cast()).map_err(|_| TOO_OLD.to_string())?;
    let environment: ICoreWebView2Environment6 = environment.cast().map_err(|_| TOO_OLD.to_string())?;
    let settings = print_settings(&environment).map_err(|err| err.message())?;
    let done = PrintToPdfCompletedHandler::create(Box::new(move |outcome, success| {
        let _ = finished.send(outcome.is_ok() && success);
        Ok(())
    }));
    unsafe { webview.PrintToPdf(&HSTRING::from(target.as_os_str()), &settings, &done) }.map_err(|err| err.message())?;
    Ok("shown".into())
}

pub fn hide_downloads(controller: &ICoreWebView2Controller) -> WindowsResult<()> {
    let webview: ICoreWebView2_9 = unsafe { controller.CoreWebView2() }?.cast()?;
    let handler = IsDefaultDownloadDialogOpenChangedEventHandler::create(Box::new(|sender, _| {
        let Some(webview) = sender else {
            return Ok(());
        };
        let webview: ICoreWebView2_9 = webview.cast()?;
        let mut open = BOOL::default();
        unsafe { webview.IsDefaultDownloadDialogOpen(&mut open) }?;
        if open.as_bool() { unsafe { webview.CloseDefaultDownloadDialog() } } else { Ok(()) }
    }));
    unsafe { webview.add_IsDefaultDownloadDialogOpenChanged(&handler, &mut 0) }
}

fn print_settings(environment: &ICoreWebView2Environment6) -> WindowsResult<ICoreWebView2PrintSettings> {
    let (width, height) = paper_for(region().as_deref());
    unsafe {
        let settings = environment.CreatePrintSettings()?;
        settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
        settings.SetScaleFactor(1.0)?;
        settings.SetPageWidth(width / POINTS_PER_INCH)?;
        settings.SetPageHeight(height / POINTS_PER_INCH)?;
        settings.SetMarginTop(MARGIN_INCHES)?;
        settings.SetMarginBottom(MARGIN_INCHES)?;
        settings.SetMarginLeft(MARGIN_INCHES)?;
        settings.SetMarginRight(MARGIN_INCHES)?;
        settings.SetShouldPrintBackgrounds(true)?;
        settings.SetShouldPrintHeaderAndFooter(false)?;
        settings.SetShouldPrintSelectionOnly(false)?;
        Ok(settings)
    }
}

fn region() -> Option<String> {
    let mut name = [0u16; 16];
    let length = unsafe { GetUserDefaultGeoName(&mut name) };
    let end = usize::try_from(length).ok()?.checked_sub(1)?;
    String::from_utf16(name.get(..end)?).ok()
}
