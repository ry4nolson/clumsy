use std::ffi::c_void;

use objc2_app_kit::{NSPaperOrientation, NSPrintInfo};

use crate::print_layout::matching_paper;

type Opaque = *mut c_void;

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn PMSessionGetCurrentPrinter(session: Opaque, printer: *mut Opaque) -> i32;
    fn PMPrinterGetPaperList(printer: Opaque, papers: *mut Opaque) -> i32;
    fn PMPaperGetWidth(paper: Opaque, width: *mut f64) -> i32;
    fn PMPaperGetHeight(paper: Opaque, height: *mut f64) -> i32;
    fn PMCreatePageFormatWithPMPaper(format: *mut Opaque, paper: Opaque) -> i32;
    fn PMCopyPageFormat(from: Opaque, to: Opaque) -> i32;
    fn PMSessionValidatePageFormat(session: Opaque, format: Opaque, changed: *mut u8) -> i32;
    fn PMRelease(object: Opaque) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFArrayGetCount(array: Opaque) -> isize;
    fn CFArrayGetValueAtIndex(array: Opaque, index: isize) -> Opaque;
}

fn printer_paper(session: Opaque, page: (f64, f64)) -> Option<(Opaque, bool)> {
    let mut printer: Opaque = std::ptr::null_mut();
    let mut list: Opaque = std::ptr::null_mut();
    if unsafe { PMSessionGetCurrentPrinter(session, &mut printer) } != 0 || printer.is_null() {
        return None;
    }
    if unsafe { PMPrinterGetPaperList(printer, &mut list) } != 0 || list.is_null() {
        return None;
    }
    let papers: Vec<Opaque> = (0..unsafe { CFArrayGetCount(list) }).map(|index| unsafe { CFArrayGetValueAtIndex(list, index) }).collect();
    let sizes: Vec<(f64, f64)> = papers
        .iter()
        .map(|&paper| {
            let (mut width, mut height) = (0.0, 0.0);
            unsafe {
                PMPaperGetWidth(paper, &mut width);
                PMPaperGetHeight(paper, &mut height);
            }
            (width, height)
        })
        .collect();
    matching_paper(page, &sizes).map(|found| (papers[found.index], found.landscape))
}

pub fn choose_paper(info: &NSPrintInfo, page: (f64, f64)) {
    let session = info.PMPrintSession().as_ptr();
    let Some((paper, landscape)) = printer_paper(session, page) else {
        return;
    };
    let mut format: Opaque = std::ptr::null_mut();
    if unsafe { PMCreatePageFormatWithPMPaper(&mut format, paper) } != 0 || format.is_null() {
        return;
    }
    let target = info.PMPageFormat().as_ptr();
    if unsafe { PMCopyPageFormat(format, target) } == 0 && unsafe { PMSessionValidatePageFormat(session, target, std::ptr::null_mut()) } == 0 {
        info.updateFromPMPageFormat();
        info.setOrientation(if landscape { NSPaperOrientation::Landscape } else { NSPaperOrientation::Portrait });
    }
    unsafe { PMRelease(format) };
}
