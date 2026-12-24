const FIT_TOLERANCE: f64 = 0.5;
const PAPER_TOLERANCE: f64 = 2.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placement {
    pub turned: bool,
    pub scale: f64,
    pub x: f64,
    pub y: f64,
}

const EDGE: f64 = 1e-6;

pub fn pages_in(bottom: f64, top: f64, page_height: f64, count: usize) -> std::ops::Range<usize> {
    if page_height <= 0.0 || top <= bottom {
        return 0..0;
    }
    let first = (bottom / page_height + EDGE).floor().max(0.0) as usize;
    let last = ((top / page_height - EDGE).ceil().max(0.0) as usize).min(count);
    first.min(last)..last
}

pub fn upright_size(width: f64, height: f64, rotation: i64) -> (f64, f64) {
    let (width, height) = (width.abs(), height.abs());
    if rotation.rem_euclid(180) == 90 { (height, width) } else { (width, height) }
}

fn fits(width: f64, height: f64, paper: (f64, f64)) -> bool {
    width <= paper.0 + FIT_TOLERANCE && height <= paper.1 + FIT_TOLERANCE
}

pub fn place(page: (f64, f64), paper: (f64, f64), printable: Rect) -> Placement {
    let (width, height) = page;
    if fits(width, height, paper) {
        return Placement { turned: false, scale: 1.0, x: (paper.0 - width) / 2.0, y: (paper.1 - height) / 2.0 };
    }
    if fits(height, width, paper) {
        return Placement { turned: true, scale: 1.0, x: (paper.0 - height) / 2.0, y: (paper.1 - width) / 2.0 };
    }
    let upright = (printable.width / width).min(printable.height / height);
    let sideways = (printable.width / height).min(printable.height / width);
    let turned = sideways > upright;
    let scale = if turned { sideways } else { upright };
    let (across, down) = if turned { (height * scale, width * scale) } else { (width * scale, height * scale) };
    Placement { turned, scale, x: printable.x + (printable.width - across) / 2.0, y: printable.y + (printable.height - down) / 2.0 }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PaperMatch {
    pub index: usize,
    pub landscape: bool,
}

pub fn matching_paper(page: (f64, f64), papers: &[(f64, f64)]) -> Option<PaperMatch> {
    if page.0 <= 0.0 || page.1 <= 0.0 {
        return None;
    }
    let close = |a: f64, b: f64| (a - b).abs() <= PAPER_TOLERANCE;
    papers
        .iter()
        .position(|paper| close(page.0, paper.0) && close(page.1, paper.1))
        .map(|index| PaperMatch { index, landscape: false })
        .or_else(|| papers.iter().position(|paper| close(page.0, paper.1) && close(page.1, paper.0)).map(|index| PaperMatch { index, landscape: true }))
}

pub fn paper_for(region: Option<&str>) -> (f64, f64) {
    if matches!(region, None | Some("US" | "CA" | "MX")) { (612.0, 792.0) } else { (595.0, 842.0) }
}

#[cfg(test)]
mod tests {
    use super::{PaperMatch, Placement, Rect, matching_paper, pages_in, place, upright_size};

    const LABEL_PRINTER: [(f64, f64); 3] = [(144.0, 288.0), (288.0, 288.0), (288.0, 432.0)];

    #[test]
    fn picks_the_printers_paper_that_matches_the_page() {
        assert_eq!(matching_paper((288.0, 432.0), &LABEL_PRINTER), Some(PaperMatch { index: 2, landscape: false }));
        assert_eq!(matching_paper((288.7, 431.2), &LABEL_PRINTER), Some(PaperMatch { index: 2, landscape: false }));
        assert_eq!(matching_paper((297.64, 419.53), &[(612.0, 792.0), (297.6, 419.5)]), Some(PaperMatch { index: 1, landscape: false }));
    }

    #[test]
    fn turns_the_paper_for_a_landscape_page() {
        assert_eq!(matching_paper((432.0, 288.0), &LABEL_PRINTER), Some(PaperMatch { index: 2, landscape: true }));
        assert_eq!(matching_paper((288.0, 288.0), &LABEL_PRINTER), Some(PaperMatch { index: 1, landscape: false }));
    }

    #[test]
    fn keeps_the_current_paper_when_the_printer_has_no_match() {
        assert_eq!(matching_paper((612.0, 792.0), &LABEL_PRINTER), None);
        assert_eq!(matching_paper((290.5, 432.0), &LABEL_PRINTER), None);
        assert_eq!(matching_paper((0.0, 0.0), &[(0.0, 0.0)]), None);
        assert_eq!(matching_paper((288.0, 432.0), &[]), None);
    }

    #[test]
    fn draws_only_the_pages_the_dirty_rect_covers() {
        assert_eq!(pages_in(792.0, 1584.0, 792.0, 25), 1..2);
        assert_eq!(pages_in(0.0, 792.0 * 25.0, 792.0, 25), 0..25);
        assert_eq!(pages_in(800.0, 900.0, 792.0, 25), 1..2);
        assert_eq!(pages_in(700.0, 900.0, 792.0, 25), 0..2);
        assert_eq!(pages_in(792.0 * 24.0, 792.0 * 30.0, 792.0, 25), 24..25);
        assert_eq!(pages_in(-50.0, 10.0, 792.0, 25), 0..1);
        assert_eq!(pages_in(10.0, 10.0, 792.0, 25), 0..0);
        assert_eq!(pages_in(0.0, 792.0, 0.0, 25), 0..0);
        assert_eq!(pages_in(792.0 * 0.1 * 3.0, 792.0 * 0.1 * 6.0, 792.0 * 0.1, 25), 3..6);
    }

    const LETTER: (f64, f64) = (612.0, 792.0);
    const BROTHER: Rect = Rect { x: 18.0, y: 40.0, width: 576.0, height: 734.0 };

    #[test]
    fn prints_a_page_that_fits_at_actual_size_centered_on_the_sheet() {
        assert_eq!(place(LETTER, LETTER, BROTHER), Placement { turned: false, scale: 1.0, x: 0.0, y: 0.0 });
        assert_eq!(place((500.0, 700.0), LETTER, BROTHER), Placement { turned: false, scale: 1.0, x: 56.0, y: 46.0 });
        assert_eq!(place((612.4, 792.3), LETTER, BROTHER).scale, 1.0);
    }

    #[test]
    fn turns_a_landscape_page_that_only_fits_sideways() {
        assert_eq!(place((792.0, 612.0), LETTER, BROTHER), Placement { turned: true, scale: 1.0, x: 0.0, y: 0.0 });
    }

    #[test]
    fn shrinks_a_page_too_big_for_the_sheet_into_the_printable_area() {
        let a4 = place((595.0, 842.0), LETTER, BROTHER);
        assert!(!a4.turned);
        assert!((a4.scale - 734.0 / 842.0).abs() < 1e-9);
        assert!((a4.x - (18.0 + (576.0 - 595.0 * a4.scale) / 2.0)).abs() < 1e-9);
        assert_eq!(a4.y, 40.0);
    }

    #[test]
    fn turns_a_page_when_that_shrinks_it_less() {
        let label = (288.0, 432.0);
        let printable = Rect { x: 0.0, y: 0.0, width: 288.0, height: 432.0 };
        let upright = place(LETTER, label, printable);
        assert!(!upright.turned);
        assert!((upright.scale - 288.0 / 612.0).abs() < 1e-9);
        let tabloid = place((1224.0, 792.0), LETTER, BROTHER);
        assert!(tabloid.turned);
        assert!((tabloid.scale - 734.0 / 1224.0).abs() < 1e-9);
    }

    #[test]
    fn measures_pages_the_way_they_are_shown() {
        assert_eq!(upright_size(612.0, 792.0, 0), (612.0, 792.0));
        assert_eq!(upright_size(612.0, 792.0, 90), (792.0, 612.0));
        assert_eq!(upright_size(612.0, 792.0, -90), (792.0, 612.0));
        assert_eq!(upright_size(612.0, 792.0, 180), (612.0, 792.0));
        assert_eq!(upright_size(-612.0, 792.0, 270), (792.0, 612.0));
    }
}
