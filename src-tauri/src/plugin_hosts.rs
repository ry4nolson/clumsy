use tauri::Url;

pub fn host_approved(url: &Url, hosts: &[String]) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.host_str().is_some_and(|host| hosts.iter().any(|approved| approved == host))
}

pub fn approved_url(url: &str, hosts: &[String]) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|_| format!("“{url}” isn't an address."))?;
    if parsed.scheme() != "https" {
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
