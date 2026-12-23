use crate::browsers::discover_profiles;
use crate::models::{
    BrowserKind, BrowserMemoryPoint, BrowserProcessSummary, MemorySample, ProcessEntry,
};
use chrono::Utc;
use std::collections::{HashMap, VecDeque};
use sysinfo::{ProcessRefreshKind, RefreshKind, System, UpdateKind};

pub fn classify_browser_name(name: &str, cmdline: &str) -> Option<BrowserKind> {
    let lower_name = name.to_ascii_lowercase();
    let lower_cmd = cmdline.to_ascii_lowercase();

    if lower_name.contains("crashpad")
        || lower_name.contains("update")
        || lower_name.contains("helper") && !lower_cmd.contains("browser")
    {
        if lower_name.contains("brave") {
            return Some(BrowserKind::Brave);
        }
        if lower_name.contains("chrome") {
            return Some(BrowserKind::Chrome);
        }
        if lower_name.contains("chromium") {
            return Some(BrowserKind::Chromium);
        }
    }

    if lower_name.contains("brave") || lower_cmd.contains("/brave-browser/") {
        Some(BrowserKind::Brave)
    } else if lower_name.contains("msedge")
        || lower_name.contains("microsoft edge")
        || lower_cmd.contains("microsoft-edge")
    {
        Some(BrowserKind::Edge)
    } else if lower_name.contains("chromium") || lower_cmd.contains("/chromium") {
        Some(BrowserKind::Chromium)
    } else if lower_name == "chrome"
        || lower_name.contains("google chrome")
        || lower_cmd.contains("/google/chrome/")
        || lower_cmd.contains("google-chrome")
    {
        Some(BrowserKind::Chrome)
    } else if lower_name.contains("zen-bin") || lower_name == "zen" || lower_cmd.contains("/zen/") {
        Some(BrowserKind::Zen)
    } else if lower_name.contains("firefox") || lower_cmd.contains("/firefox") {
        Some(BrowserKind::Firefox)
    } else if lower_name.contains("arc") && lower_cmd.contains("arc.app") {
        Some(BrowserKind::Arc)
    } else {
        None
    }
}

pub fn infer_process_role(cmdline: &str) -> &'static str {
    let lower = cmdline.to_ascii_lowercase();
    if lower.contains("--type=renderer") || lower.contains(" web content") || lower.contains("tab") {
        "renderer"
    } else if lower.contains("--type=gpu-process") || lower.contains(" gpu") {
        "gpu"
    } else if lower.contains("--type=utility") || lower.contains("network") || lower.contains("rdd") {
        "utility"
    } else if lower.contains("--type=zygote") {
        "zygote"
    } else if lower.contains("--type=crashpad") {
        "crashpad"
    } else {
        "browser"
    }
}

pub struct ProcessMonitor {
    system: System,
    history: VecDeque<MemorySample>,
    max_samples: usize,
}

impl Default for ProcessMonitor {
    fn default() -> Self {
        Self::new(36)
    }
}

impl ProcessMonitor {
    pub fn new(max_samples: usize) -> Self {
        let mut system = System::new_with_specifics(
            RefreshKind::nothing().with_processes(
                ProcessRefreshKind::nothing()
                    .with_memory()
                    .with_cpu()
                    .with_cmd(UpdateKind::OnlyIfNotSet),
            ),
        );
        system.refresh_processes_specifics(
            sysinfo::ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .with_memory()
                .with_cpu()
                .with_cmd(UpdateKind::OnlyIfNotSet),
        );
        Self {
            system,
            history: VecDeque::with_capacity(max_samples),
            max_samples,
        }
    }

    pub fn sample(
        &mut self,
        tab_counts: &HashMap<BrowserKind, usize>,
        connected_browsers: &HashMap<BrowserKind, bool>,
    ) -> (Vec<BrowserProcessSummary>, MemorySample) {
        self.system.refresh_processes_specifics(
            sysinfo::ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .with_memory()
                .with_cpu()
                .with_cmd(UpdateKind::OnlyIfNotSet),
        );

        let profiles = discover_profiles();
        let mut profile_map: HashMap<BrowserKind, usize> = HashMap::new();
        for p in profiles {
            profile_map.insert(p.browser, p.profile_count);
        }

        let mut grouped: HashMap<BrowserKind, Vec<ProcessEntry>> = HashMap::new();

        for (pid, proc_info) in self.system.processes() {
            let name = proc_info.name().to_string_lossy().to_string();
            let cmdline = proc_info
                .cmd()
                .iter()
                .map(|part| part.to_string_lossy())
                .collect::<Vec<_>>()
                .join(" ");

            let Some(kind) = classify_browser_name(&name, &cmdline) else {
                continue;
            };

            let role = infer_process_role(&cmdline).to_string();
            let memory_mb = (proc_info.memory() as f64) / (1024.0 * 1024.0);
            let cpu_pct = proc_info.cpu_usage();

            grouped.entry(kind).or_default().push(ProcessEntry {
                pid: pid.as_u32(),
                parent_pid: proc_info.parent().map(|p| p.as_u32()),
                name,
                role,
                memory_mb: (memory_mb * 10.0).round() / 10.0,
                cpu_pct: (cpu_pct * 10.0).round() / 10.0,
            });
        }

        let order = [
            BrowserKind::Chrome,
            BrowserKind::Brave,
            BrowserKind::Chromium,
            BrowserKind::Firefox,
            BrowserKind::Edge,
            BrowserKind::Zen,
            BrowserKind::Arc,
        ];

        let mut summaries = Vec::new();
        let mut total_mb = 0.0;
        let mut by_browser = Vec::new();

        for kind in order {
            let procs = grouped.remove(&kind).unwrap_or_default();
            let running = !procs.is_empty();
            let profile_count = *profile_map.get(&kind).unwrap_or(&0);
            let open_tabs = *tab_counts.get(&kind).unwrap_or(&0);
            let extension_connected = *connected_browsers.get(&kind).unwrap_or(&false);

            if !running && profile_count == 0 && open_tabs == 0 {
                continue;
            }

            let mut memory_mb = 0.0;
            let mut cpu_pct = 0.0_f32;
            let mut renderer_count = 0usize;
            let mut gpu_count = 0usize;
            let mut utility_count = 0usize;
            let mut root_pid = None;

            for entry in &procs {
                memory_mb += entry.memory_mb;
                cpu_pct += entry.cpu_pct;
                match entry.role.as_str() {
                    "renderer" => renderer_count += 1,
                    "gpu" => gpu_count += 1,
                    "utility" => utility_count += 1,
                    "browser" if root_pid.is_none() => root_pid = Some(entry.pid),
                    _ => {}
                }
            }

            if root_pid.is_none() {
                root_pid = procs.first().map(|p| p.pid);
            }

            let mut top_processes = procs;
            top_processes.sort_by(|a, b| {
                b.memory_mb
                    .partial_cmp(&a.memory_mb)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            let process_count = top_processes.len();
            top_processes.truncate(8);

            let rounded_mb = (memory_mb * 10.0).round() / 10.0;
            total_mb += rounded_mb;
            by_browser.push(BrowserMemoryPoint {
                browser: kind,
                memory_mb: rounded_mb,
            });

            summaries.push(BrowserProcessSummary {
                browser: kind,
                label: kind.display_name().to_string(),
                running,
                root_pid,
                process_count,
                renderer_count,
                gpu_count,
                utility_count,
                memory_mb: rounded_mb,
                cpu_pct: (cpu_pct * 10.0).round() / 10.0,
                open_tabs,
                profile_count,
                extension_connected,
                top_processes,
            });
        }

        summaries.sort_by(|a, b| {
            b.memory_mb
                .partial_cmp(&a.memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        let now = Utc::now();
        let active_mb = ((total_mb * 0.62) * 10.0).round() / 10.0;
        let idle_mb = ((total_mb - active_mb) * 10.0).round() / 10.0;
        let sample = MemorySample {
            ts: now.timestamp_millis(),
            label: now.format("%H:%M:%S").to_string(),
            total_mb: (total_mb * 10.0).round() / 10.0,
            active_mb,
            idle_mb,
            by_browser,
        };

        if self.history.len() >= self.max_samples {
            self.history.pop_front();
        }
        self.history.push_back(sample.clone());

        (summaries, sample)
    }

    pub fn history(&self) -> Vec<MemorySample> {
        self.history.iter().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_common_browsers() {
        assert_eq!(
            classify_browser_name("chrome", "/opt/google/chrome/chrome --type=renderer"),
            Some(BrowserKind::Chrome)
        );
        assert_eq!(
            classify_browser_name("brave", "/opt/brave.com/brave/brave-browser"),
            Some(BrowserKind::Brave)
        );
        assert_eq!(
            classify_browser_name("firefox", "/usr/lib/firefox/firefox"),
            Some(BrowserKind::Firefox)
        );
        assert_eq!(classify_browser_name("bash", "/bin/bash"), None);
    }

    #[test]
    fn infers_process_roles() {
        assert_eq!(infer_process_role("chrome --type=renderer --lang=en"), "renderer");
        assert_eq!(infer_process_role("chrome --type=gpu-process"), "gpu");
        assert_eq!(infer_process_role("chrome --type=utility"), "utility");
        assert_eq!(infer_process_role("chrome --restore-last-session"), "browser");
    }
}
