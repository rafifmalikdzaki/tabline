use crate::models::{BrowserKind, BrowserProfileInfo};
use std::fs;
use std::path::PathBuf;

fn count_chromium_profiles(dir: &PathBuf) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| {
            if !entry.path().is_dir() {
                return false;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            name == "Default" || name.starts_with("Profile ")
        })
        .count()
}

fn count_firefox_profiles(dir: &PathBuf) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| entry.path().is_dir() && entry.path().join("prefs.js").exists())
        .count()
}

pub fn discover_profiles() -> Vec<BrowserProfileInfo> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };

    let candidates: Vec<(BrowserKind, PathBuf, bool)> = vec![
        (BrowserKind::Chrome, home.join(".config/google-chrome"), false),
        (
            BrowserKind::Brave,
            home.join(".config/BraveSoftware/Brave-Browser"),
            false,
        ),
        (BrowserKind::Chromium, home.join(".config/chromium"), false),
        (
            BrowserKind::Edge,
            home.join(".config/microsoft-edge"),
            false,
        ),
        (BrowserKind::Firefox, home.join(".mozilla/firefox"), true),
        (BrowserKind::Zen, home.join(".zen"), true),
    ];

    candidates
        .into_iter()
        .map(|(browser, path, is_gecko)| {
            let exists = path.exists();
            let profile_count = if !exists {
                0
            } else if is_gecko {
                count_firefox_profiles(&path)
            } else {
                count_chromium_profiles(&path)
            };

            BrowserProfileInfo {
                browser,
                config_dir: path.to_string_lossy().to_string(),
                profile_count,
                exists,
            }
        })
        .collect()
}
