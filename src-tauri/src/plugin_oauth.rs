use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Deserialize;
use tauri::Url;

use crate::plugin_package::{Auth, label};
use crate::plugin_vault::Credential;

const MAX_TOKEN_RESPONSE: usize = 64 * 1024;
const MAX_TOKEN: usize = 16 * 1024;
const MAX_CALLBACK: usize = 8 * 1024;
const CALLBACK_WAIT: Duration = Duration::from_secs(2);
const PAGE_STYLE: &str = "*{box-sizing:border-box}html{color-scheme:dark light}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:2rem;background:#0b0a0d;color:#f7f3f1;font:16px/1.5 -apple-system,BlinkMacSystemFont,\"Segoe UI\",system-ui,sans-serif}main{width:100%;max-width:26rem;padding:2.5rem 2rem;text-align:center;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:14px}.mark{width:56px;height:56px;margin:0 auto 1.25rem;border-radius:50%;display:grid;place-items:center;background:linear-gradient(135deg,#ffb04a,#ff7a4d 50%,#e8456b)}.mark.quiet{background:rgba(255,255,255,.1)}h1{margin:0 0 .5rem;font-size:1.375rem;font-weight:650;letter-spacing:-.01em}p{margin:0;color:#b8aeb3}p+p{margin-top:.75rem}.brand{margin-top:2rem;font-size:.8125rem;font-weight:600;letter-spacing:.02em;color:#82777d}@media (prefers-color-scheme:light){body{background:#f6f4f2;color:#1b1719}main{background:#fff;border-color:rgba(0,0,0,.08);box-shadow:0 10px 30px rgba(0,0,0,.06)}.mark.quiet{background:rgba(0,0,0,.08)}p{color:#5d5458}.brand{color:#8a8085}}";
const CHECK: &str = "<svg width=\"28\" height=\"28\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg>";
const CROSS: &str = "<svg width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6L6 18\"/></svg>";

enum Page<'a> {
    SignedIn,
    Refused(&'a str),
    Other,
}

pub fn random_token(bytes: usize) -> Result<String, String> {
    use ring::rand::SecureRandom;
    let mut buffer = vec![0u8; bytes];
    ring::rand::SystemRandom::new().fill(&mut buffer).map_err(|_| "Clumsy couldn't make a random value for signing in.".to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

pub fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, verifier.as_bytes()))
}

pub fn form(pairs: &[(&str, &str)]) -> String {
    let mut carrier = Url::parse("https://form.invalid/").expect("a fixed address");
    carrier.query_pairs_mut().extend_pairs(pairs);
    carrier.query().unwrap_or_default().to_string()
}

pub fn redirect_address(port: u16) -> String {
    format!("http://127.0.0.1:{port}/callback")
}

pub fn authorize_address(auth: &Auth, redirect: &str, state: &str, challenge: &str) -> Result<Url, String> {
    let mut url = Url::parse(auth.authorize_url.as_deref().ok_or("This plugin's sign-in has no address to open.")?).map_err(|err| err.to_string())?;
    let scope = auth.scopes.join(" ");
    {
        let mut query = url.query_pairs_mut();
        query
            .append_pair("response_type", "code")
            .append_pair("client_id", auth.client_id.as_deref().unwrap_or_default())
            .append_pair("redirect_uri", redirect)
            .append_pair("state", state)
            .append_pair("code_challenge", challenge)
            .append_pair("code_challenge_method", "S256");
        if !scope.is_empty() {
            query.append_pair("scope", &scope);
        }
    }
    Ok(url)
}

#[derive(Debug, PartialEq)]
pub enum Callback {
    Code(String),
    Refused(String),
    Other,
}

pub fn read_callback(request_line: &str, state: &str) -> Callback {
    let mut words = request_line.split(' ');
    let (Some("GET"), Some(target)) = (words.next(), words.next()) else {
        return Callback::Other;
    };
    let Ok(url) = Url::parse(&format!("http://127.0.0.1{target}")) else {
        return Callback::Other;
    };
    let value = |name: &str| url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
    if url.path() != "/callback" || state.is_empty() || value("state").as_deref() != Some(state) {
        return Callback::Other;
    }
    match (value("code"), value("error")) {
        (Some(code), None) if !code.is_empty() => Callback::Code(code),
        (_, Some(error)) => Callback::Refused(refusal_text(&error, value("error_description").as_deref())),
        _ => Callback::Refused("The sign-in page didn't return a code.".into()),
    }
}

fn refusal_text(error: &str, description: Option<&str>) -> String {
    if error == "access_denied" {
        return "Sign-in was cancelled.".into();
    }
    match description.and_then(|text| label(text, 200)) {
        Some(text) => format!("The sign-in page refused: {text}"),
        None => format!("The sign-in page refused ({}).", label(error, 60).unwrap_or_default()),
    }
}

fn escaped(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn page(kind: &Page) -> String {
    let (mark, title, lines) = match kind {
        Page::SignedIn => (format!("<div class=\"mark\">{CHECK}</div>"), "You're signed in", vec!["Clumsy has it from here.".to_string(), "You can close this tab.".to_string()]),
        Page::Refused(reason) => (format!("<div class=\"mark quiet\">{CROSS}</div>"), "Sign-in didn't finish", vec![escaped(reason), "You can close this tab and try again from Clumsy.".to_string()]),
        Page::Other => (format!("<div class=\"mark quiet\">{CROSS}</div>"), "Nothing here", vec!["This address only finishes a sign-in that Clumsy started.".to_string()]),
    };
    let text: String = lines.iter().map(|line| format!("<p>{line}</p>")).collect();
    format!("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{title} \u{2013} Clumsy</title><style>{PAGE_STYLE}</style><main>{mark}<h1>{title}</h1>{text}<div class=\"brand\">Clumsy</div></main></html>")
}

fn answer(stream: &mut TcpStream, status: &str, kind: Page) {
    let body = page(&kind);
    let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes());
}

fn request_line(stream: &mut TcpStream) -> String {
    let _ = stream.set_nonblocking(false);
    let until = Instant::now() + CALLBACK_WAIT;
    let mut seen = Vec::new();
    let mut buffer = [0u8; 1024];
    while !seen.contains(&b'\n') && seen.len() < MAX_CALLBACK {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() || stream.set_read_timeout(Some(left)).is_err() {
            break;
        }
        match stream.read(&mut buffer) {
            Ok(count) if count > 0 => seen.extend_from_slice(&buffer[..count]),
            _ => break,
        }
    }
    String::from_utf8_lossy(&seen).lines().next().unwrap_or_default().to_string()
}

pub fn wait_for_code(listener: &TcpListener, state: &str, deadline: Instant, wanted: &dyn Fn() -> bool, returned: &dyn Fn()) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|err| err.to_string())?;
    loop {
        if !wanted() {
            return Err("Sign-in was cancelled.".into());
        }
        if Instant::now() >= deadline {
            return Err("Sign-in took too long, so Clumsy stopped waiting.".into());
        }
        let Ok((mut stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        match read_callback(&request_line(&mut stream), state) {
            Callback::Code(code) => {
                answer(&mut stream, "200 OK", Page::SignedIn);
                returned();
                return Ok(code);
            }
            Callback::Refused(reason) => {
                answer(&mut stream, "200 OK", Page::Refused(&reason));
                returned();
                return Err(reason);
            }
            Callback::Other => answer(&mut stream, "404 Not Found", Page::Other),
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum TokenError {
    Refused(String),
    Failed(String),
}

impl TokenError {
    pub fn text(self) -> String {
        match self {
            TokenError::Refused(text) | TokenError::Failed(text) => text,
        }
    }
}

#[derive(Deserialize, Default)]
struct TokenAnswer {
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    token_type: Option<String>,
    #[serde(default)]
    expires_in: Option<serde_json::Value>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

fn sendable(token: &str) -> bool {
    !token.is_empty() && token.len() <= MAX_TOKEN && token.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
}

pub fn credential_from(status: u16, body: &[u8], now: u64) -> Result<Credential, TokenError> {
    let answer: TokenAnswer = serde_json::from_slice(body).unwrap_or_default();
    if !(200..300).contains(&status) {
        let detail = answer.error_description.as_deref().and_then(|text| label(text, 200)).map(|text| format!(" {text}")).unwrap_or_default();
        return Err(match answer.error.as_deref() {
            Some("invalid_grant" | "access_denied" | "unauthorized_client" | "invalid_client") => TokenError::Refused(format!("The sign-in service refused.{detail}")),
            _ => TokenError::Failed(format!("The sign-in service answered {status}.{detail}")),
        });
    }
    let access = answer.access_token.filter(|token| sendable(token)).ok_or(TokenError::Failed("The sign-in service didn't return a token Clumsy can use.".into()))?;
    if answer.token_type.as_deref().is_some_and(|kind| !kind.eq_ignore_ascii_case("bearer")) {
        return Err(TokenError::Failed("The sign-in service returned a kind of token Clumsy can't use.".into()));
    }
    let seconds = answer.expires_in.and_then(|value| value.as_f64().or_else(|| value.as_str().and_then(|text| text.trim().parse().ok())));
    let expires = seconds.filter(|seconds| seconds.is_finite() && *seconds > 0.0).map(|seconds| now.saturating_add(seconds.min(3.2e9) as u64));
    Ok(Credential { access, refresh: answer.refresh_token.filter(|token| sendable(token)), expires })
}

pub fn token_client() -> Result<reqwest::Client, String> {
    crate::plugin_http::ensure_tls();
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Clumsy")
        .build()
        .map_err(|err| err.to_string())
}

pub async fn exchange(client: &reqwest::Client, token_url: &str, body: String, now: u64) -> Result<Credential, TokenError> {
    let unreachable = |_| TokenError::Failed("Clumsy couldn't reach the sign-in service.".into());
    let mut response = client
        .post(token_url)
        .header("content-type", "application/x-www-form-urlencoded")
        .header("accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(unreachable)?;
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(unreachable)? {
        if bytes.len() + chunk.len() > MAX_TOKEN_RESPONSE {
            return Err(TokenError::Failed("The sign-in service's answer was too large.".into()));
        }
        bytes.extend_from_slice(&chunk);
    }
    credential_from(status, &bytes, now)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use super::*;

    fn auth() -> Auth {
        Auth { kind: "oauth-pkce".into(), authorize_url: Some("https://id.example.com/authorize?tenant=a".into()), token_url: "https://id.example.com/token".into(), client_id: Some("clumsy".into()), scopes: vec!["documents.write".into(), "offline_access".into()], hosts: vec!["api.example.com".into()] }
    }

    #[test]
    fn makes_the_challenge_the_way_the_standard_says() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let (first, second) = (random_token(32).unwrap(), random_token(32).unwrap());
        assert_eq!(first.len(), 43);
        assert_ne!(first, second);
    }

    #[test]
    fn builds_the_sign_in_address_and_form_bodies() {
        let url = authorize_address(&auth(), &redirect_address(51234), "st ate", "chal").unwrap();
        assert_eq!(
            url.as_str(),
            "https://id.example.com/authorize?tenant=a&response_type=code&client_id=clumsy&redirect_uri=http%3A%2F%2F127.0.0.1%3A51234%2Fcallback&state=st+ate&code_challenge=chal&code_challenge_method=S256&scope=documents.write+offline_access"
        );
        assert_eq!(form(&[("grant_type", "password"), ("password", "p&ss=wörd+ %")]), "grant_type=password&password=p%26ss%3Dw%C3%B6rd%2B+%25");
    }

    #[test]
    fn takes_a_code_only_from_its_own_callback() {
        assert_eq!(read_callback("GET /callback?code=abc&state=s1 HTTP/1.1", "s1"), Callback::Code("abc".into()));
        for other in ["GET /callback?code=abc&state=wrong HTTP/1.1", "GET /callback?code=abc HTTP/1.1", "GET /favicon.ico HTTP/1.1", "GET /other?code=abc&state=s1 HTTP/1.1", "POST /callback?code=abc&state=s1 HTTP/1.1", "", "GET"] {
            assert_eq!(read_callback(other, "s1"), Callback::Other, "{other}");
        }
        assert_eq!(read_callback("GET /callback?code=abc&state= HTTP/1.1", ""), Callback::Other);
        assert_eq!(read_callback("GET /callback?error=access_denied&state=s1 HTTP/1.1", "s1"), Callback::Refused("Sign-in was cancelled.".into()));
        assert_eq!(read_callback("GET /callback?error=server_error&error_description=Try%0Alater&state=s1 HTTP/1.1", "s1"), Callback::Refused("The sign-in page refused: Try later".into()));
        assert_eq!(read_callback("GET /callback?state=s1 HTTP/1.1", "s1"), Callback::Refused("The sign-in page didn't return a code.".into()));
    }

    #[test]
    fn reads_a_token_answer() {
        let kept = credential_from(200, br#"{"access_token":"abc","token_type":"Bearer","expires_in":3600,"refresh_token":"r1"}"#, 1000).ok().unwrap();
        assert!(kept == Credential { access: "abc".into(), refresh: Some("r1".into()), expires: Some(4600) });
        let texted = credential_from(200, br#"{"access_token":"abc","expires_in":"3600"}"#, 1000).ok().unwrap();
        assert!(texted.expires == Some(4600));
        let odd = credential_from(200, br#"{"access_token":"abc","expires_in":{"soon":true}}"#, 1000).ok().unwrap();
        assert!(odd.expires.is_none());
        let plain = credential_from(200, br#"{"access_token":"abc"}"#, 1000).ok().unwrap();
        assert!(plain == Credential { access: "abc".into(), refresh: None, expires: None });
        for unusable in [&br#"{"access_token":""}"#[..], br#"{"access_token":"a b"}"#, br#"{"access_token":"a\r\nHost: x"}"#, br#"{"access_token":"abc","token_type":"mac"}"#, b"<html>", br#"{}"#] {
            assert!(matches!(credential_from(200, unusable, 0), Err(TokenError::Failed(_))), "{}", String::from_utf8_lossy(unusable));
        }
        assert_eq!(credential_from(400, br#"{"error":"invalid_grant","error_description":"Bad\u202e password"}"#, 0).err(), Some(TokenError::Refused("The sign-in service refused. Bad password".into())));
        assert_eq!(credential_from(503, b"down", 0).err(), Some(TokenError::Failed("The sign-in service answered 503.".into())));
    }

    fn get(port: u16, target: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes()).unwrap();
        let mut text = String::new();
        let _ = stream.read_to_string(&mut text);
        text
    }

    #[test]
    fn waits_through_stray_requests_for_the_one_with_its_state() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            assert!(get(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
            assert!(get(port, "/callback?code=stolen&state=guess").starts_with("HTTP/1.1 404"));
            get(port, "/callback?code=real&state=s1")
        });
        let returned = AtomicBool::new(false);
        assert_eq!(wait_for_code(&listener, "s1", Instant::now() + Duration::from_secs(10), &|| true, &|| returned.store(true, Ordering::SeqCst)), Ok("real".into()));
        assert!(returned.load(Ordering::SeqCst));
        let page = browser.join().unwrap();
        assert!(page.contains("You're signed in") && page.contains("Content-Security-Policy: default-src 'none'"));
    }

    #[test]
    fn a_refusal_shows_its_reason_escaped() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || get(port, "/callback?error=server_error&error_description=%3Cb%3Eno%3C%2Fb%3E&state=s1"));
        let returned = AtomicBool::new(false);
        assert!(wait_for_code(&listener, "s1", Instant::now() + Duration::from_secs(10), &|| true, &|| returned.store(true, Ordering::SeqCst)).is_err());
        assert!(returned.load(Ordering::SeqCst));
        let page = browser.join().unwrap();
        assert!(page.contains("&lt;b&gt;no&lt;/b&gt;") && !page.contains("<b>"));
    }

    #[test]
    fn a_connection_that_never_finishes_its_request_is_dropped() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let dripping = std::thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            for _ in 0..8 {
                if stream.write_all(b"G").is_err() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(700));
            }
        });
        let started = Instant::now();
        let wanted = move || started.elapsed() < Duration::from_millis(200);
        assert_eq!(wait_for_code(&listener, "s1", Instant::now() + Duration::from_secs(60), &wanted, &|| {}), Err("Sign-in was cancelled.".into()));
        assert!(started.elapsed() < CALLBACK_WAIT + Duration::from_secs(2));
        dripping.join().unwrap();
    }

    #[test]
    fn stops_waiting_when_cancelled_or_late() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let wanted = AtomicBool::new(false);
        assert_eq!(wait_for_code(&listener, "s1", Instant::now() + Duration::from_secs(10), &|| wanted.load(Ordering::SeqCst), &|| {}), Err("Sign-in was cancelled.".into()));
        assert!(wait_for_code(&listener, "s1", Instant::now(), &|| true, &|| {}).unwrap_err().contains("too long"));
    }

    fn token_server(status: &'static str, body: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = format!("http://127.0.0.1:{}/token", listener.local_addr().unwrap().port());
        let served = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut buffer = [0u8; 2048];
            loop {
                let count = stream.read(&mut buffer).unwrap();
                seen.extend_from_slice(&buffer[..count]);
                let text = String::from_utf8_lossy(&seen).into_owned();
                if let Some((head, sent)) = text.split_once("\r\n\r\n") {
                    let length: usize = head.lines().find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length: ").map(|value| value.trim().parse().unwrap())).unwrap_or(0);
                    if sent.len() >= length {
                        break;
                    }
                }
            }
            stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).unwrap();
            String::from_utf8_lossy(&seen).into_owned()
        });
        (address, served)
    }

    #[test]
    fn trades_a_code_for_a_token_and_reports_a_refusal() {
        let (address, served) = token_server("200 OK", r#"{"access_token":"abc","expires_in":60,"refresh_token":"r1"}"#);
        let body = form(&[("grant_type", "authorization_code"), ("code", "c1"), ("code_verifier", "v1")]);
        let kept = tauri::async_runtime::block_on(exchange(&token_client().unwrap(), &address, body, 10)).ok().unwrap();
        assert!(kept == Credential { access: "abc".into(), refresh: Some("r1".into()), expires: Some(70) });
        let request = served.join().unwrap();
        assert!(request.starts_with("POST /token HTTP/1.1"));
        assert!(request.to_ascii_lowercase().contains("content-type: application/x-www-form-urlencoded"));
        assert!(request.ends_with("grant_type=authorization_code&code=c1&code_verifier=v1"));

        let (address, served) = token_server("400 Bad Request", r#"{"error":"invalid_grant"}"#);
        let refused = tauri::async_runtime::block_on(exchange(&token_client().unwrap(), &address, String::new(), 10));
        assert_eq!(refused.err(), Some(TokenError::Refused("The sign-in service refused.".into())));
        served.join().unwrap();
    }
}
