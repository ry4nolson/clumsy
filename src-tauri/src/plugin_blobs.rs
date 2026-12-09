use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;

pub const MAX_DOWNLOAD: usize = 512 * 1024 * 1024;
pub const MAX_HELD: usize = 1024 * 1024 * 1024;
const MAX_BLOBS: usize = 32;

static NEXT: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Handle {
    pub id: String,
    pub size: usize,
    pub sha256: String,
    #[serde(rename = "type")]
    pub content_type: String,
}

#[derive(Default)]
pub struct Blobs {
    held: HashMap<String, Arc<Vec<u8>>>,
    total: usize,
    reserved: usize,
}

impl Blobs {
    pub fn room(&self) -> usize {
        if self.held.len() >= MAX_BLOBS { 0 } else { MAX_DOWNLOAD.min(MAX_HELD.saturating_sub(self.total + self.reserved)) }
    }

    pub fn reserve(&mut self, already: usize, more: usize) -> bool {
        let fits = self.held.len() < MAX_BLOBS && already + more <= MAX_DOWNLOAD && self.total + self.reserved + more <= MAX_HELD;
        if fits {
            self.reserved += more;
        }
        fits
    }

    pub fn release(&mut self, amount: usize) {
        self.reserved = self.reserved.saturating_sub(amount);
    }

    pub fn keep(&mut self, bytes: Vec<u8>) -> Result<String, String> {
        if self.held.len() >= MAX_BLOBS || bytes.len() > self.room() {
            return Err("This plugin is holding too many downloads.".into());
        }
        let id = format!("download-{}", NEXT.fetch_add(1, Ordering::Relaxed));
        self.total += bytes.len();
        self.held.insert(id.clone(), Arc::new(bytes));
        Ok(id)
    }

    pub fn get(&self, id: &str) -> Option<Arc<Vec<u8>>> {
        self.held.get(id).cloned()
    }

    pub fn take(&mut self, id: &str) -> Option<Arc<Vec<u8>>> {
        let bytes = self.held.remove(id)?;
        self.total -= bytes.len();
        Some(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_download_is_taken_once() {
        let mut blobs = Blobs::default();
        let id = blobs.keep(b"%PDF-1.7".to_vec()).unwrap();
        assert_eq!(blobs.get(&id).unwrap().as_slice(), b"%PDF-1.7");
        assert_eq!(blobs.take(&id).unwrap().as_slice(), b"%PDF-1.7");
        assert!(blobs.take(&id).is_none() && blobs.get(&id).is_none());
        assert_eq!(blobs.room(), MAX_DOWNLOAD);
    }

    #[test]
    fn holds_a_limited_number_and_size_of_downloads() {
        let mut blobs = Blobs::default();
        let ids: Vec<String> = (0..MAX_BLOBS).map(|_| blobs.keep(vec![1]).unwrap()).collect();
        assert_eq!(blobs.room(), 0);
        assert!(blobs.keep(vec![1]).is_err());
        blobs.take(&ids[0]);
        assert!(blobs.keep(vec![1]).is_ok());
        let mut full = Blobs { total: MAX_HELD - 10, ..Blobs::default() };
        assert_eq!(full.room(), 10);
        assert!(full.keep(vec![0; 11]).is_err());
        assert!(full.keep(vec![0; 10]).is_ok());
    }

    #[test]
    fn empty_downloads_count_toward_the_limit() {
        let mut blobs = Blobs::default();
        (0..MAX_BLOBS).for_each(|_| drop(blobs.keep(Vec::new()).unwrap()));
        assert!(blobs.keep(Vec::new()).is_err());
    }

    #[test]
    fn downloads_in_flight_share_the_room() {
        let mut blobs = Blobs::default();
        assert!(blobs.reserve(0, MAX_DOWNLOAD) && blobs.reserve(0, MAX_DOWNLOAD));
        assert!(!blobs.reserve(0, 1));
        assert_eq!(blobs.room(), 0);
        blobs.release(MAX_DOWNLOAD);
        assert!(!blobs.reserve(MAX_DOWNLOAD, 1));
        assert!(blobs.reserve(0, 1));
        blobs.release(MAX_DOWNLOAD + 1);
        assert_eq!(blobs.room(), MAX_DOWNLOAD);
    }
}
