#![cfg_attr(mobile, allow(dead_code, unused_imports))]

use std::collections::BTreeMap;

use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Window};
use tauri::ipc::Request;

use crate::{header, plugins, uploads};

const MAX_RESPONSE: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
const BLOCKED_HEADERS: [&str; 6] = ["host", "content-length", "transfer-encoding", "connection", "upgrade", "proxy-authorization"];
const METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

#[derive(Deserialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum Part {
    File { name: String, filename: String, size: usize },
    Field { name: String, value: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    url: String,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    #[serde(default)]
    multipart: Option<Vec<Part>>,
}

#[derive(Serialize)]
pub struct HttpResponse {
    status: u16,
    headers: BTreeMap<String, String>,
    body: String,
}

pub fn method_name(method: Option<&str>) -> Result<&'static str, String> {
    let wanted = method.unwrap_or("GET").to_ascii_uppercase();
    METHODS.iter().copied().find(|known| *known == wanted).ok_or_else(|| format!("“{wanted}” isn't a method a plugin can use."))
}

pub fn checked_headers(headers: &BTreeMap<String, String>) -> Result<Vec<(String, String)>, String> {
    headers
        .iter()
        .map(|(name, value)| {
            let lower = name.to_ascii_lowercase();
            let plain = !lower.is_empty() && lower.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte));
            if !plain || BLOCKED_HEADERS.contains(&lower.as_str()) || value.bytes().any(|byte| byte == b'\r' || byte == b'\n') {
                Err(format!("A plugin can't set the “{name}” header."))
            } else {
                Ok((lower, value.clone()))
            }
        })
        .collect()
}

fn quoted(text: &str) -> String {
    text.chars().filter(|ch| !ch.is_control()).collect::<String>().replace('\\', "\\\\").replace('"', "\\\"")
}

pub fn multipart_body(parts: &[Part], files: &[u8], boundary: &str) -> Result<Vec<u8>, String> {
    let mut body = Vec::with_capacity(files.len() + parts.len() * 160);
    let mut offset = 0usize;
    for part in parts {
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        match part {
            Part::Field { name, value } => {
                body.extend_from_slice(format!("Content-Disposition: form-data; name=\"{}\"\r\n\r\n{value}\r\n", quoted(name)).as_bytes());
            }
            Part::File { name, filename, size } => {
                let end = offset.checked_add(*size).filter(|end| *end <= files.len()).ok_or("The request's files don't match its description.")?;
                body.extend_from_slice(
                    format!("Content-Disposition: form-data; name=\"{}\"; filename=\"{}\"\r\nContent-Type: application/octet-stream\r\n\r\n", quoted(name), quoted(filename)).as_bytes(),
                );
                body.extend_from_slice(&files[offset..end]);
                body.extend_from_slice(b"\r\n");
                offset = end;
            }
        }
    }
    if offset != files.len() {
        return Err("The request's files don't match its description.".into());
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    Ok(body)
}

#[cfg(mobile)]
#[tauri::command]
pub async fn plugin_http_request(_app: AppHandle) -> Result<HttpResponse, String> {
    Err("Plugins aren't available on this device".into())
}

#[cfg(desktop)]
fn boundary() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_nanos());
    format!("clumsy-{nanos:x}-{:x}", std::process::id())
}

#[cfg(desktop)]
fn client(hosts: Vec<String>) -> Result<reqwest::Client, String> {
    use std::time::Duration;
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let redirects = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if crate::plugin_hosts::host_approved(attempt.url(), &hosts) {
            attempt.follow()
        } else {
            attempt.error("the server redirected to an address this plugin isn't approved to reach")
        }
    });
    reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .connect_timeout(Duration::from_secs(15))
        .redirect(redirects)
        .user_agent("Clumsy")
        .build()
        .map_err(|err| err.to_string())
}

#[cfg(desktop)]
fn failure(err: reqwest::Error) -> String {
    use std::error::Error;
    if err.is_timeout() {
        return "The request timed out.".into();
    }
    let cause = err.source().map(|source| source.to_string()).unwrap_or_default();
    if cause.is_empty() { format!("The request failed: {}", err.without_url()) } else { format!("The request failed: {cause}") }
}

#[cfg(desktop)]
#[tauri::command]
pub async fn plugin_http_request(app: AppHandle, window: Window, request: Request<'_>) -> Result<HttpResponse, String> {
    let id = header(&request, "x-plugin").ok_or("Missing plugin id")?.to_string();
    plugins::grant(&app, &id)?;
    let _requesting = crate::plugin_runs::requesting(&app, &window, &id)?;
    let encoded = header(&request, "x-request").ok_or("Missing request")?;
    let decoded = percent_decode_str(encoded).decode_utf8().map_err(|err| err.to_string())?;
    let described: HttpRequest = serde_json::from_str(&decoded).map_err(|err| err.to_string())?;
    let bytes = if header(&request, "x-body") == Some("none") { Vec::new() } else { uploads::body(&app, &request)?.into_owned() };

    let granted = plugins::grant(&app, &id)?;
    let sends_file = described.multipart.iter().flatten().any(|part| matches!(part, Part::File { .. }));
    if sends_file && !granted.permissions.iter().any(|permission| permission == "document.send") {
        return Err("This plugin doesn't have the “document.send” permission.".into());
    }
    let hosts = granted.hosts;
    let url = crate::plugin_hosts::approved_url(&described.url, &hosts)?;
    let method = method_name(described.method.as_deref())?;
    let mut builder = client(hosts)?.request(reqwest::Method::from_bytes(method.as_bytes()).map_err(|err| err.to_string())?, url);
    for (name, value) in checked_headers(&described.headers)? {
        builder = builder.header(name, value);
    }
    let builder = match &described.multipart {
        Some(parts) => {
            let boundary = boundary();
            builder.header("content-type", format!("multipart/form-data; boundary={boundary}")).body(multipart_body(parts, &bytes, &boundary)?)
        }
        None if bytes.is_empty() => builder,
        None => builder.body(bytes),
    };
    let mut response = builder.send().await.map_err(failure)?;
    let status = response.status().as_u16();
    let headers = response.headers().iter().filter_map(|(name, value)| Some((name.as_str().to_string(), value.to_str().ok()?.to_string()))).collect();
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(failure)? {
        if body.len() + chunk.len() > MAX_RESPONSE {
            return Err("The response was larger than 8 MB.".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(HttpResponse { status, headers, body: String::from_utf8_lossy(&body).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_methods() {
        assert_eq!(method_name(None), Ok("GET"));
        assert_eq!(method_name(Some("post")), Ok("POST"));
        assert!(method_name(Some("CONNECT")).is_err());
        assert!(method_name(Some("TRACE")).is_err());
    }

    #[test]
    fn refuses_headers_that_change_where_a_request_goes() {
        let headers = |name: &str, value: &str| BTreeMap::from([(name.to_string(), value.to_string())]);
        assert_eq!(checked_headers(&headers("Content-Type", "application/json")).unwrap(), [("content-type".to_string(), "application/json".to_string())]);
        assert!(checked_headers(&headers("Host", "evil.test")).is_err());
        assert!(checked_headers(&headers("X-Note", "a\r\nHost: evil.test")).is_err());
        assert!(checked_headers(&headers("X Note", "a")).is_err());
    }

    #[test]
    fn builds_multipart_bodies_from_fields_and_file_slices() {
        let parts: Vec<Part> = serde_json::from_str(r#"[{"name":"title","value":"Plan"},{"name":"file","filename":"a \"b\".pdf","size":4},{"name":"second","filename":"c.pdf","size":2}]"#).unwrap();
        let body = String::from_utf8(multipart_body(&parts, b"%PDFxy", "B").unwrap()).unwrap();
        assert!(body.starts_with("--B\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\nPlan\r\n--B\r\n"));
        assert!(body.contains("filename=\"a \\\"b\\\".pdf\"\r\nContent-Type: application/octet-stream\r\n\r\n%PDF\r\n"));
        assert!(body.contains("filename=\"c.pdf\"\r\nContent-Type: application/octet-stream\r\n\r\nxy\r\n--B--\r\n"));
        assert!(multipart_body(&parts, b"%PDF", "B").is_err());
        assert!(multipart_body(&parts, b"%PDFxyz", "B").is_err());
    }
}
