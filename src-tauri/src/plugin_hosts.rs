use tauri::Url;

pub fn local_port(host: &str) -> Option<u16> {
    let port = host.strip_prefix("localhost:")?;
    let plain = !port.is_empty() && port.len() <= 5 && !port.starts_with('0') && port.bytes().all(|byte| byte.is_ascii_digit());
    port.parse().ok().filter(|_| plain)
}

pub fn is_local_host(host: &str) -> bool {
    local_port(host).is_some()
}

fn named(url: &Url) -> Option<String> {
    match (url.scheme(), url.host_str(), url.port()) {
        ("https", Some(host), None) => Some(host.to_string()),
        ("http", Some("localhost"), Some(port)) => Some(format!("localhost:{port}")),
        _ => None,
    }
}

pub fn host_approved(url: &Url, hosts: &[String]) -> bool {
    url.username().is_empty() && url.password().is_none() && named(url).is_some_and(|name| hosts.contains(&name))
}

pub fn approved_url(url: &str, hosts: &[String]) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|_| format!("“{url}” isn't an address."))?;
    if named(&parsed).is_none() && parsed.scheme() != "https" {
        return Err("A plugin can only reach https addresses.".into());
    }
    if host_approved(&parsed, hosts) {
        Ok(parsed)
    } else {
        Err(format!("This plugin isn't approved to reach {}.", parsed.host_str().unwrap_or(url)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hosts() -> Vec<String> {
        vec!["api.example.com".into()]
    }

    #[test]
    fn allows_only_https_on_an_approved_host() {
        assert!(approved_url("https://api.example.com/v1/check?x=1", &hosts()).is_ok());
        for refused in [
            "http://api.example.com/",
            "https://example.com/",
            "https://evil.api.example.com/",
            "https://api.example.com.evil.test/",
            "https://api.example.com:8443/",
            "https://user:pass@api.example.com/",
            "https://api.example.com@evil.test/",
            "https://127.0.0.1/",
            "file:///etc/passwd",
            "clumsy://plugin",
            "not a url",
        ] {
            assert!(approved_url(refused, &hosts()).is_err(), "{refused}");
        }
        assert!(approved_url("https://api.example.com/", &[]).is_err());
    }

    #[test]
    fn a_program_on_this_computer_is_reached_only_by_its_exact_port() {
        let local = vec!["localhost:8787".to_string()];
        assert!(approved_url("http://localhost:8787/list?x=1", &local).is_ok());
        for refused in ["http://localhost:8788/", "http://localhost/", "https://localhost:8787/", "http://127.0.0.1:8787/", "http://localhost.evil.test:8787/", "http://user@localhost:8787/", "http://api.example.com:8787/"] {
            assert!(approved_url(refused, &local).is_err(), "{refused}");
        }
        assert!(approved_url("http://localhost:8787/", &hosts()).is_err());
        assert_eq!(local_port("localhost:8787"), Some(8787));
        for bad in ["localhost", "localhost:", "localhost:0", "localhost:080", "localhost:65536", "localhost:80a", "127.0.0.1:80", "example.com:80"] {
            assert!(!is_local_host(bad), "{bad}");
        }
    }

    #[test]
    fn matches_hosts_whatever_their_case_in_the_address() {
        assert!(approved_url("https://API.Example.com/", &hosts()).is_ok());
    }

    #[test]
    fn a_redirect_is_judged_like_a_first_request() {
        assert!(host_approved(&Url::parse("https://api.example.com/next").unwrap(), &hosts()));
        assert!(!host_approved(&Url::parse("https://other.example.com/next").unwrap(), &hosts()));
        assert!(!host_approved(&Url::parse("http://api.example.com/next").unwrap(), &hosts()));
    }
}
