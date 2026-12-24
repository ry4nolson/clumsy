use std::cell::Cell;
use std::ffi::c_void;
use std::path::Path;
use std::sync::mpsc::Sender;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject};
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSGraphicsContext, NSPaperOrientation, NSPrintAllPages, NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintPanelOptions, NSPrintSaveJob, NSPrintScalingFactor, NSPrintingPaginationMode, NSView, NSWindow,
};
use objc2_core_graphics::CGContext;
use objc2_foundation::{NSCopying, NSData, NSInteger, NSLocale, NSNumber, NSPoint, NSRange, NSRect, NSSize, NSString, NSURL};
use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPage};
use objc2_web_kit::WKWebView;
use tauri::Window;

use crate::print_layout::{Rect, pages_in, paper_for, place, upright_size};
use crate::print_paper::choose_paper;

const LETTER: NSSize = NSSize { width: 612.0, height: 792.0 };
const PAGE_MARGIN: f64 = 36.0;

type Report = Box<dyn FnOnce(bool)>;

pub struct Finished {
    report: Cell<Option<Report>>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "ClumsyPrintDelegate"]
    #[ivars = Finished]
    pub struct PrintDelegate;

    impl PrintDelegate {
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn did_run(&self, _operation: &NSPrintOperation, success: Bool, context: *mut c_void) {
            if let Some(report) = self.ivars().report.take() {
                report(success.as_bool());
            }
            if let Some(this) = unsafe { Retained::from_raw(context.cast::<PrintDelegate>()) } {
                let _ = Retained::autorelease_return(this);
            }
        }
    }
);

impl PrintDelegate {
    fn new(report: Report, mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Finished { report: Cell::new(Some(report)) });
        unsafe { msg_send![super(this), init] }
    }
}

pub struct Pages {
    document: Retained<PDFDocument>,
}

define_class!(
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "ClumsyPrintView"]
    #[ivars = Pages]
    pub struct PrintView;

    impl PrintView {
        #[unsafe(method(knowsPageRange:))]
        fn knows_page_range(&self, range: *mut NSRange) -> bool {
            let count = self.page_count();
            let paper = self.paper();
            self.setFrameSize(NSSize::new(paper.width, paper.height * count.max(1) as f64));
            if !range.is_null() {
                unsafe { range.write(NSRange::new(1, count)) };
            }
            true
        }

        #[unsafe(method(rectForPage:))]
        fn rect_for_page(&self, number: NSInteger) -> NSRect {
            self.slot(number - 1)
        }

        #[unsafe(method(drawRect:))]
        fn draw_rect(&self, dirty: NSRect) {
            let Some(context) = NSGraphicsContext::currentContext() else {
                return;
            };
            let context = context.CGContext();
            let paper = self.paper();
            let printable = self.printable(paper);
            for index in pages_in(dirty.min().y, dirty.max().y, paper.height, self.page_count()) {
                if let Some(page) = unsafe { self.ivars().document.pageAtIndex(index) } {
                    let slot = NSRect::new(NSPoint::new(0.0, paper.height * index as f64), paper);
                    draw_page(&context, &page, slot, printable);
                }
            }
        }
    }
);

impl PrintView {
    fn new(document: Retained<PDFDocument>, mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Pages { document });
        unsafe { msg_send![super(this), initWithFrame: NSRect::ZERO] }
    }

    fn page_count(&self) -> usize {
        unsafe { self.ivars().document.pageCount() }
    }

    fn print_info(&self) -> Option<Retained<NSPrintInfo>> {
        NSPrintOperation::currentOperation(self.mtm()).map(|operation| operation.printInfo())
    }

    fn paper(&self) -> NSSize {
        self.print_info().map(|info| info.paperSize()).filter(|size| size.width > 0.0 && size.height > 0.0).unwrap_or(LETTER)
    }

    fn slot(&self, index: NSInteger) -> NSRect {
        let paper = self.paper();
        NSRect::new(NSPoint::new(0.0, paper.height * index.max(0) as f64), paper)
    }

    fn printable(&self, paper: NSSize) -> Rect {
        let area = self
            .print_info()
            .map(|info| info.imageablePageBounds())
            .filter(|area| area.size.width > 0.0 && area.size.height > 0.0)
            .unwrap_or(NSRect::new(NSPoint::ZERO, paper));
        Rect { x: area.origin.x, y: area.origin.y, width: area.size.width, height: area.size.height }
    }
}

fn shown_size(page: &PDFPage) -> (f64, f64) {
    let bounds = unsafe { page.boundsForBox(PDFDisplayBox::CropBox) }.size;
    upright_size(bounds.width, bounds.height, unsafe { page.rotation() } as i64)
}

fn draw_page(context: &CGContext, page: &PDFPage, slot: NSRect, printable: Rect) {
    let (width, height) = shown_size(page);
    if width <= 0.0 || height <= 0.0 {
        return;
    }
    let placement = place((width, height), (slot.size.width, slot.size.height), printable);
    CGContext::save_g_state(Some(context));
    CGContext::translate_ctm(Some(context), slot.origin.x + placement.x, slot.origin.y + placement.y);
    if placement.turned {
        CGContext::translate_ctm(Some(context), height * placement.scale, 0.0);
        CGContext::rotate_ctm(Some(context), std::f64::consts::FRAC_PI_2);
    }
    CGContext::scale_ctm(Some(context), placement.scale, placement.scale);
    unsafe { page.drawWithBox_toContext(PDFDisplayBox::CropBox, context) };
    CGContext::restore_g_state(Some(context));
}

pub fn print(window: &Window, bytes: Vec<u8>, name: &str) -> Result<String, String> {
    let mtm = MainThreadMarker::new().ok_or("Printing must start on the main thread")?;
    let pointer = window.ns_window().map_err(|err| err.to_string())?;
    if pointer.is_null() {
        return Err("This window can't print".into());
    }
    let ns_window: &NSWindow = unsafe { &*pointer.cast() };
    if ns_window.attachedSheet().is_some() {
        return Ok("busy".into());
    }
    let data = NSData::from_vec(bytes);
    let Some(document) = (unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }) else {
        return Ok("unreadable".into());
    };
    if unsafe { document.isLocked() } || unsafe { document.pageCount() } == 0 {
        return Ok("unreadable".into());
    }
    let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
    if let Some(first) = unsafe { document.pageAtIndex(0) } {
        choose_paper(&info, shown_size(&first));
    }
    info.setLeftMargin(0.0);
    info.setRightMargin(0.0);
    info.setTopMargin(0.0);
    info.setBottomMargin(0.0);
    info.setHorizontallyCentered(true);
    info.setVerticallyCentered(true);
    let view = PrintView::new(document, mtm);
    let operation = NSPrintOperation::printOperationWithView_printInfo(&view, &info);
    present(&operation, name);
    unsafe { operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(ns_window, None, None, std::ptr::null_mut()) };
    Ok("shown".into())
}

pub fn print_webview(pointer: *mut c_void, name: &str, finished: Sender<()>) -> Result<String, String> {
    let mtm = MainThreadMarker::new().ok_or("Printing must start on the main thread")?;
    let Some((webview, ns_window)) = free_webview(pointer)? else {
        return Ok("busy".into());
    };
    let info = article_info();
    let operation = article_operation(webview, &info);
    present(&operation, name);
    run_article(&operation, &ns_window, mtm, Box::new(move |_| finished.send(()).unwrap_or_default()));
    Ok("shown".into())
}

pub fn export_webview(pointer: *mut c_void, name: &str, target: &Path, finished: Sender<bool>) -> Result<String, String> {
    let mtm = MainThreadMarker::new().ok_or("Exporting must start on the main thread")?;
    let Some((webview, ns_window)) = free_webview(pointer)? else {
        return Ok("busy".into());
    };
    let url = NSURL::from_file_path(target).ok_or("The PDF has nowhere to go")?;
    let info = article_info();
    info.setOrientation(NSPaperOrientation::Portrait);
    info.setPaperSize(local_paper());
    info.setHorizontalPagination(NSPrintingPaginationMode::Automatic);
    info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
    let settings = unsafe { info.dictionary() };
    unsafe {
        info.setJobDisposition(NSPrintSaveJob);
        settings.insert(NSPrintJobSavingURL, &url);
        settings.insert(NSPrintScalingFactor, &NSNumber::new_f64(1.0));
        settings.insert(NSPrintAllPages, &NSNumber::new_bool(true));
    }
    let operation = article_operation(webview, &info);
    operation.setJobTitle(Some(&NSString::from_str(name)));
    operation.setShowsPrintPanel(false);
    operation.setShowsProgressPanel(false);
    run_article(&operation, &ns_window, mtm, Box::new(move |success| finished.send(success).unwrap_or_default()));
    Ok("shown".into())
}

fn free_webview<'a>(pointer: *mut c_void) -> Result<Option<(&'a WKWebView, Retained<NSWindow>)>, String> {
    if pointer.is_null() {
        return Err("This window can't print".into());
    }
    let webview: &WKWebView = unsafe { &*pointer.cast() };
    let ns_window = webview.window().ok_or("This window can't print")?;
    Ok(ns_window.attachedSheet().is_none().then_some((webview, ns_window)))
}

fn article_info() -> Retained<NSPrintInfo> {
    let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
    info.setLeftMargin(PAGE_MARGIN);
    info.setRightMargin(PAGE_MARGIN);
    info.setTopMargin(PAGE_MARGIN);
    info.setBottomMargin(PAGE_MARGIN);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    info
}

fn local_paper() -> NSSize {
    let region = NSLocale::currentLocale().regionCode().map(|code| code.to_string());
    let (width, height) = paper_for(region.as_deref());
    NSSize::new(width, height)
}

fn article_operation(webview: &WKWebView, info: &NSPrintInfo) -> Retained<NSPrintOperation> {
    let operation = unsafe { webview.printOperationWithPrintInfo(info) };
    if let Some(view) = operation.view() {
        view.setFrame(webview.bounds());
    }
    operation
}

fn run_article(operation: &NSPrintOperation, ns_window: &NSWindow, mtm: MainThreadMarker, report: Report) {
    let delegate = Retained::into_raw(PrintDelegate::new(report, mtm));
    let target: &AnyObject = unsafe { &*delegate.cast() };
    unsafe {
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            ns_window,
            Some(target),
            Some(sel!(printOperationDidRun:success:contextInfo:)),
            delegate.cast(),
        )
    };
}

fn present(operation: &NSPrintOperation, name: &str) {
    operation.setJobTitle(Some(&NSString::from_str(name)));
    operation.setShowsPrintPanel(true);
    operation.setShowsProgressPanel(true);
    let panel = operation.printPanel();
    panel.setOptions(panel.options() | NSPrintPanelOptions::ShowsPaperSize | NSPrintPanelOptions::ShowsOrientation | NSPrintPanelOptions::ShowsPreview);
}
