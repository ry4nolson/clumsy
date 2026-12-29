use crate::plugin_hosts::is_local_host;
use crate::plugin_package::Summary;

pub(crate) fn listed(hosts: &[String]) -> String {
    match hosts {
        [] => String::new(),
        [only] => only.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

pub fn sign_in_line(plugin: &Summary) -> Option<String> {
    let auth = plugin.auth.as_ref().filter(|_| plugin.permissions.iter().any(|permission| permission == "auth"))?;
    let as_you = format!("make requests as you to {}", listed(&auth.hosts));
    Some(if auth.asks_password() {
        format!("Ask for your user name and password, send them to {}, and {as_you}", auth.token_host())
    } else {
        format!("Sign you in at {} and {as_you}", listed(&auth.sign_in_hosts()))
    })
}

pub fn grant_lines(plugin: &Summary) -> Vec<String> {
    let Summary { permissions, hosts, .. } = plugin;
    let has = |name: &str| permissions.iter().any(|permission| permission == name);
    let to_hosts = if hosts.is_empty() { String::new() } else { format!(" to {}", listed(hosts)) };
    let mut lines = Vec::new();
    if has("document.send") {
        lines.push(format!("Send your open documents{to_hosts}"));
    }
    if has("document.fingerprint") {
        lines.push(format!("Send a fingerprint of your open documents{to_hosts}"));
    }
    if has("document.read") {
        lines.push("Read the names of your open documents".into());
    }
    if has("sources") {
        let from: Vec<String> = hosts.iter().filter(|host| !is_local_host(host)).cloned().collect();
        let place = if from.is_empty() { String::new() } else { format!(" from {}", listed(&from)) };
        lines.push(format!("Open documents{place} in Clumsy, and save them back"));
    }
    if has("links") {
        lines.push("Be opened by clumsy:// links on web pages, after you allow it once".into());
    }
    let signed: &[String] = plugin.auth.as_ref().filter(|_| has("auth")).map_or(&[], |auth| &auth.hosts);
    let unsigned: Vec<String> = hosts.iter().filter(|host| !signed.contains(host) && !is_local_host(host)).cloned().collect();
    if !unsigned.is_empty() && !has("document.send") && !has("document.fingerprint") && !has("sources") {
        lines.push(format!("Connect to {}", listed(&unsigned)));
    }
    let local: Vec<String> = hosts.iter().filter(|host| is_local_host(host)).cloned().collect();
    if !local.is_empty() {
        lines.push(format!("Talk to a program on this computer ({})", listed(&local)));
    }
    lines.extend(sign_in_line(plugin));
    if has("ui") {
        lines.push("Show messages and forms".into());
    }
    if has("storage") {
        lines.push("Keep its own settings on this computer".into());
    }
    lines.push("Add commands to the Plugins menu".into());
    lines
}

pub fn new_lines(before: &Summary, after: &Summary) -> Vec<String> {
    let old = grant_lines(before);
    grant_lines(after).into_iter().filter(|line| !old.contains(line)).collect()
}

pub fn bullets(lines: &[String]) -> String {
    lines.iter().map(|line| format!("• {line}")).collect::<Vec<_>>().join("\n")
}

const TRUST_NOTE: &str = "Clumsy doesn't review plugins and can't check who made one. Only install one from people you trust.";

pub fn install_prompt(plugin: &Summary, installed: Option<&Summary>) -> String {
    match installed {
        None => format!(
            "Install “{}” {}?\n\nIt says it comes from {}.\n\nThis plugin will be able to:\n{}\n\n{TRUST_NOTE}",
            plugin.name,
            plugin.version,
            plugin.publisher,
            bullets(&grant_lines(plugin))
        ),
        Some(current) => {
            let added = new_lines(current, plugin);
            let resigned = sign_in_line(plugin).filter(|line| plugin.auth != current.auth && !added.contains(line));
            let mut changes = Vec::new();
            if !added.is_empty() {
                changes.push(format!("This version also asks to:\n{}", bullets(&added)));
            }
            if let Some(line) = resigned {
                changes.push(format!("It changed how it signs in and asks again to:\n{}", bullets(&[line])));
            }
            let change = if changes.is_empty() { "It asks for nothing new.".to_string() } else { changes.join("\n\n") };
            let versions = if current.version == plugin.version { format!("Replace “{}” {} with this copy?", plugin.name, plugin.version) } else { format!("Update “{}” from {} to {}?", plugin.name, current.version, plugin.version) };
            let source = if current.publisher == plugin.publisher { String::new() } else { format!("\n\nThis copy says it comes from {}. The one you have says {}, and what that one saved is removed.", plugin.publisher, current.publisher) };
            format!("{versions}{source}\n\n{change}\n\n{TRUST_NOTE}")
        }
    }
}
