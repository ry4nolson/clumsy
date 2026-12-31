use std::cell::{Cell, RefCell};
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::mpsc::Sender;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject, ProtocolObject};
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_core_foundation::CGSize;
use objc2_foundation::{NSArray, NSData, NSError, NSObjectProtocol, NSString};
use objc2_pdf_kit::PDFDocument;
use objc2_ui_kit::{UIEdgeInsets, UIPrintFormatter, UIPrintInfo, UIPrintInfoOutputType, UIPrintInteractionController, UIPrintInteractionControllerDelegate, UIPrintPaper, UIView};

thread_local! {
    static SHOWING: Cell<bool> = const { Cell::new(false) };
    static CHOOSER: RefCell<Option<Retained<PaperChooser>>> = const { RefCell::new(None) };
}

const MARGIN: f64 = 36.0;

pub struct Paper {
    size: CGSize,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "ClumsyPrintPaper"]
    #[ivars = Paper]
    struct PaperChooser;

    unsafe impl NSObjectProtocol for PaperChooser {}

    unsafe impl UIPrintInteractionControllerDelegate for PaperChooser {
        #[unsafe(method_id(printInteractionController:choosePaper:))]
        fn choose_paper(&self, _controller: &UIPrintInteractionController, papers: &NSArray<UIPrintPaper>) -> Option<Retained<UIPrintPaper>> {
            (papers.count() > 0).then(|| UIPrintPaper::bestPaperForPageSize_withPapersFromArray(self.ivars().size, papers))
        }
    }
);

impl PaperChooser {
    fn new((width, height): (f64, f64), mtm: MainThreadMarker) -> Retained<Self> {
        let size = CGSize::new(width.min(height), width.max(height));
        let this = Self::alloc(mtm).set_ivars(Paper { size });
        unsafe { msg_send![super(this), init] }
    }
}

fn controller(mtm: MainThreadMarker, name: &str) -> Result<Retained<UIPrintInteractionController>, String> {
    if !UIPrintInteractionController::isPrintingAvailable(mtm) {
        return Err("Printing isn't available on this device".into());
    }
    let info = UIPrintInfo::printInfo(mtm);
    info.setJobName(&NSString::from_str(name));
    info.setOutputType(UIPrintInfoOutputType::General);
    let controller = UIPrintInteractionController::sharedPrintController(mtm);
    controller.setPrintInfo(Some(&info));
    controller.setPrintFormatter(None);
    unsafe { controller.setPrintingItem(None) };
    controller.setDelegate(None);
    Ok(controller)
}

fn readable(data: &NSData, mtm: MainThreadMarker) -> bool {
    if !UIPrintInteractionController::canPrintData(data, mtm) {
        return false;
    }
    let Some(document) = (unsafe { PDFDocument::initWithData(PDFDocument::alloc(), data) }) else {
        return false;
    };
    !unsafe { document.isLocked() } && unsafe { document.pageCount() } > 0
}

fn clear(controller: &UIPrintInteractionController) {
    controller.setDelegate(None);
    controller.setPrintFormatter(None);
    unsafe { controller.setPrintingItem(None) };
    CHOOSER.with(|chooser| chooser.take());
    SHOWING.set(false);
}

fn present(controller: &UIPrintInteractionController, finished: Option<Sender<()>>) -> Result<String, String> {
    let done = RcBlock::new(move |controller: NonNull<UIPrintInteractionController>, _completed: Bool, _error: *mut NSError| {
        clear(unsafe { controller.as_ref() });
        if let Some(finished) = &finished {
            let _ = finished.send(());
        }
    });
    SHOWING.set(true);
    if unsafe { controller.presentAnimated_completionHandler(true, RcBlock::as_ptr(&done)) } {
        Ok("shown".into())
    } else {
        clear(controller);
        Err("The print panel didn't open".into())
    }
}

pub fn print(bytes: Vec<u8>, name: &str, page: Option<(f64, f64)>) -> Result<String, String> {
    let mtm = MainThreadMarker::new().ok_or("Printing must start on the main thread")?;
    if SHOWING.get() {
        return Ok("busy".into());
    }
    let data = NSData::from_vec(bytes);
    if !readable(&data, mtm) {
        return Ok("unreadable".into());
    }
    let controller = controller(mtm, name)?;
    let item: &AnyObject = &data;
    unsafe { controller.setPrintingItem(Some(item)) };
    if let Some(page) = page {
        let chooser = PaperChooser::new(page, mtm);
        controller.setDelegate(Some(ProtocolObject::from_ref(&*chooser)));
        CHOOSER.with(|slot| slot.replace(Some(chooser)));
    }
    present(&controller, None)
}

pub fn print_webview(pointer: *mut c_void, name: &str, finished: Sender<()>) -> Result<String, String> {
    let mtm = MainThreadMarker::new().ok_or("Printing must start on the main thread")?;
    if pointer.is_null() {
        return Err("This window can't print".into());
    }
    if SHOWING.get() {
        return Ok("busy".into());
    }
    let view: &UIView = unsafe { &*pointer.cast() };
    let controller = controller(mtm, name)?;
    let formatter = view.viewPrintFormatter();
    formatter.setPerPageContentInsets(UIEdgeInsets { top: MARGIN, left: MARGIN, bottom: MARGIN, right: MARGIN });
    let formatter: &UIPrintFormatter = &formatter;
    controller.setPrintFormatter(Some(formatter));
    present(&controller, Some(finished))
}
