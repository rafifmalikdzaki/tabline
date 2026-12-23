use crate::models::{GroupRule, TabRecord};
use regex::Regex;
use std::collections::HashMap;
use url::Url;

const TRACKING_PARAMS: &[&str] = &[
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "ref",
    "source",
];

const TWO_PART_TLDS: &[&str] = &[
    "co.uk", "ac.uk", "org.uk", "co.id", "ac.id", "or.id", "go.id", "com.au", "co.jp", "github.io",
];

pub fn canonicalize_url(raw: &str) -> String {
    let Ok(mut parsed) = Url::parse(raw) else {
        return raw.trim().to_ascii_lowercase();
    };

    parsed.set_fragment(None);
    let kept: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(key, _)| {
            let k = key.to_ascii_lowercase();
            !TRACKING_PARAMS.contains(&k.as_str())
        })
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    if kept.is_empty() {
        parsed.set_query(None);
    } else {
        let mut ser = parsed.query_pairs_mut();
        ser.clear();
        for (k, v) in kept {
            ser.append_pair(&k, &v);
        }
    }

    let mut out = parsed.to_string();
    if let Some(stripped) = out.strip_suffix('/') {
        if parsed.path() == "/" && parsed.query().is_none() {
            out = stripped.to_string();
        }
    }
    out.to_ascii_lowercase()
}

pub fn extract_domain(raw: &str) -> String {
    let Ok(parsed) = Url::parse(raw) else {
        return "local".to_string();
    };
    let Some(host) = parsed.host_str() else {
        return "local".to_string();
    };
    let host = host.trim_start_matches("www.").to_ascii_lowercase();
    let parts: Vec<&str> = host.split('.').collect();
    if parts.len() <= 2 {
        return host;
    }
    let last_two = format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]);
    if TWO_PART_TLDS.contains(&last_two.as_str()) && parts.len() >= 3 {
        format!(
            "{}.{}.{}",
            parts[parts.len() - 3],
            parts[parts.len() - 2],
            parts[parts.len() - 1]
        )
    } else {
        last_two
    }
}

pub fn mark_duplicates(tabs: &mut [TabRecord]) {
    let mut seen: HashMap<String, String> = HashMap::new();
    for tab in tabs.iter_mut() {
        if tab.canonical_url.is_empty() {
            tab.canonical_url = canonicalize_url(&tab.url);
        }
        if tab.domain.is_empty() {
            tab.domain = extract_domain(&tab.url);
        }
        if let Some(origin) = seen.get(&tab.canonical_url) {
            tab.duplicate_of = Some(origin.clone());
        } else {
            tab.duplicate_of = None;
            seen.insert(tab.canonical_url.clone(), tab.id.clone());
        }
    }
}

fn glob_to_regex(pattern: &str) -> Option<Regex> {
    let escaped = regex::escape(pattern.trim());
    let wildcard = escaped.replace(r"\*", ".*");
    Regex::new(&format!("(?i){wildcard}")).ok()
}

pub fn match_rule<'a>(tab: &TabRecord, rules: &'a [GroupRule]) -> Option<&'a GroupRule> {
    let target = format!(
        "{} {}",
        tab.url.to_ascii_lowercase(),
        tab.title.to_ascii_lowercase()
    );
    let mut ordered: Vec<&GroupRule> = rules.iter().filter(|r| r.enabled).collect();
    ordered.sort_by(|a, b| b.priority.cmp(&a.priority));

    for rule in ordered {
        for subpattern in rule.pattern.split('|') {
            let trimmed = subpattern.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(re) = glob_to_regex(trimmed) {
                if re.is_match(&target) {
                    return Some(rule);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonicalizes_tracking_params_and_fragments() {
        let a = canonicalize_url("https://github.com/rusqlite/rusqlite?utm_source=hn#readme");
        let b = canonicalize_url("https://github.com/rusqlite/rusqlite");
        assert_eq!(a, b);
    }

    #[test]
    fn extracts_etld_plus_one() {
        assert_eq!(extract_domain("https://v2.tauri.app/develop/calling-rust/"), "tauri.app");
        assert_eq!(extract_domain("https://www.bbc.co.uk/news"), "bbc.co.uk");
        assert_eq!(extract_domain("https://docs.rs/sysinfo/latest/"), "docs.rs");
    }
}
