use crate::bridge::{BridgeState, OutgoingBridgeCommand};
use crate::models::BrowserKind;
use crate::store::AppStore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use uuid::Uuid;

pub const DEFAULT_CONTROL_PORT: u16 = 47822;
const RUNTIME_FILE: &str = "runtime.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControlAction {
    FocusTab {
        tab_id: String,
        browser: BrowserKind,
    },
    OpenTabNew {
        url: String,
        browser: BrowserKind,
    },
    GroupTabs {
        name: String,
        tab_ids: Vec<String>,
    },
    DiscardTabs {
        tab_ids: Vec<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ControlRequest {
    token: String,
    action: ControlAction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlResponse {
    pub ok: bool,
    pub affected_tabs: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RuntimeInfo {
    port: u16,
    token: String,
    pid: u32,
}

fn runtime_path(data_dir: &Path) -> PathBuf {
    data_dir.join(RUNTIME_FILE)
}

fn write_runtime_info(data_dir: &Path, info: &RuntimeInfo) -> Result<(), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let path = runtime_path(data_dir);
    let json = serde_json::to_string(info).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn read_runtime_info(data_dir: &Path) -> Option<RuntimeInfo> {
    let raw = std::fs::read_to_string(runtime_path(data_dir)).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn spawn_control_server(
    data_dir: PathBuf,
    bridge: Arc<RwLock<BridgeState>>,
    store: Arc<AppStore>,
    rt_handle: tokio::runtime::Handle,
) {
    let listener = TcpListener::bind(("127.0.0.1", DEFAULT_CONTROL_PORT))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)));
    let Ok(listener) = listener else {
        return;
    };
    let Ok(local_addr) = listener.local_addr() else {
        return;
    };
    let token = Uuid::new_v4().simple().to_string()[..16].to_string();
    let info = RuntimeInfo {
        port: local_addr.port(),
        token: token.clone(),
        pid: std::process::id(),
    };
    if write_runtime_info(&data_dir, &info).is_err() {
        return;
    }

    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else {
                break;
            };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
            let resp = handle_client(&stream, &token, &bridge, &store, &rt_handle);
            if let Ok(line) = serde_json::to_string(&resp) {
                let mut writer = stream;
                let _ = writeln!(writer, "{line}");
                let _ = writer.flush();
            }
        }
    });
}

fn handle_client(
    stream: &TcpStream,
    expected_token: &str,
    bridge: &Arc<RwLock<BridgeState>>,
    store: &Arc<AppStore>,
    rt_handle: &tokio::runtime::Handle,
) -> ControlResponse {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
        return ControlResponse {
            ok: false,
            affected_tabs: 0,
            message: "Empty control request.".to_string(),
        };
    }

    let Ok(req) = serde_json::from_str::<ControlRequest>(line.trim()) else {
        return ControlResponse {
            ok: false,
            affected_tabs: 0,
            message: "Invalid control request JSON.".to_string(),
        };
    };
    if req.token != expected_token {
        return ControlResponse {
            ok: false,
            affected_tabs: 0,
            message: "Unauthorized control token.".to_string(),
        };
    }

    rt_handle.block_on(dispatch_action(req.action, bridge, store))
}

async fn dispatch_action(
    action: ControlAction,
    bridge: &Arc<RwLock<BridgeState>>,
    store: &Arc<AppStore>,
) -> ControlResponse {
    match action {
        ControlAction::FocusTab { tab_id, browser } => {
            let raw_id = tab_id.split(':').nth(1).unwrap_or(&tab_id).to_string();
            let sent = bridge
                .read()
                .await
                .send_to_browser(browser, &OutgoingBridgeCommand::FocusTab { tab_id: raw_id });
            if sent {
                let _ = store.mark_tab_active(&tab_id, browser);
                if let Ok(reloaded) = store.load_live_tabs() {
                    bridge.write().await.live_tabs = reloaded;
                }
            }
            ControlResponse {
                ok: sent,
                affected_tabs: if sent { 1 } else { 0 },
                message: if sent {
                    format!("Focused existing {} tab.", browser.display_name())
                } else {
                    format!(
                        "{} extension is not currently connected to tabline.",
                        browser.display_name()
                    )
                },
            }
        }
        ControlAction::OpenTabNew { url, browser } => {
            let sent = bridge.read().await.send_to_browser(
                browser,
                &OutgoingBridgeCommand::OpenTabs { urls: vec![url] },
            );
            ControlResponse {
                ok: sent,
                affected_tabs: if sent { 1 } else { 0 },
                message: if sent {
                    format!("Opened new tab in {}.", browser.display_name())
                } else {
                    format!(
                        "{} extension is not currently connected to tabline.",
                        browser.display_name()
                    )
                },
            }
        }
        ControlAction::GroupTabs { name, tab_ids } => {
            let persisted = store.update_tab_group(&tab_ids, Some(&name)).unwrap_or(0);
            let mut by_browser: HashMap<BrowserKind, Vec<String>> = HashMap::new();
            let mut forwarded = 0usize;
            {
                let mut guard = bridge.write().await;
                if let Ok(reloaded) = store.load_live_tabs() {
                    guard.live_tabs = reloaded;
                }
                for tab in &guard.live_tabs {
                    if tab_ids.contains(&tab.id) {
                        if let Some(raw_id) = tab.id.split(':').nth(1) {
                            by_browser
                                .entry(tab.browser)
                                .or_default()
                                .push(raw_id.to_string());
                        }
                    }
                }
                for (browser, ids) in by_browser {
                    if guard.send_to_browser(
                        browser,
                        &OutgoingBridgeCommand::GroupTabs {
                            name: name.clone(),
                            tab_ids: ids.clone(),
                        },
                    ) {
                        forwarded += ids.len();
                    }
                }
            }
            ControlResponse {
                ok: persisted > 0 || forwarded > 0,
                affected_tabs: persisted.max(forwarded),
                message: format!(
                    "Grouped {} tabs under '{name}' ({forwarded} forwarded to connected browsers).",
                    persisted.max(forwarded)
                ),
            }
        }
        ControlAction::DiscardTabs { tab_ids } => {
            let (persisted, saved_mb) = store.mark_tabs_discarded(&tab_ids).unwrap_or((0, 0.0));
            let mut by_browser: HashMap<BrowserKind, Vec<String>> = HashMap::new();
            let mut forwarded = 0usize;
            {
                let mut guard = bridge.write().await;
                for tab in &guard.live_tabs {
                    if tab_ids.contains(&tab.id) {
                        if let Some(raw_id) = tab.id.split(':').nth(1) {
                            by_browser
                                .entry(tab.browser)
                                .or_default()
                                .push(raw_id.to_string());
                        }
                    }
                }
                if let Ok(reloaded) = store.load_live_tabs() {
                    guard.live_tabs = reloaded;
                }
                for (browser, ids) in by_browser {
                    if guard.send_to_browser(
                        browser,
                        &OutgoingBridgeCommand::DiscardTabs {
                            tab_ids: ids.clone(),
                        },
                    ) {
                        forwarded += ids.len();
                    }
                }
            }
            ControlResponse {
                ok: persisted > 0 || forwarded > 0,
                affected_tabs: persisted.max(forwarded),
                message: format!(
                    "Suspended {} tabs (est. {:.0} MB saved, {forwarded} forwarded to connected browsers).",
                    persisted.max(forwarded),
                    saved_mb
                ),
            }
        }
    }
}

pub fn send_control_action(data_dir: &Path, action: ControlAction) -> Option<ControlResponse> {
    let info = read_runtime_info(data_dir)?;
    let addr = SocketAddr::from(([127, 0, 0, 1], info.port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(1)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let req = ControlRequest {
        token: info.token,
        action,
    };
    let line = serde_json::to_string(&req).ok()?;
    writeln!(stream, "{line}").ok()?;
    stream.flush().ok()?;

    let mut reader = BufReader::new(stream);
    let mut resp_line = String::new();
    reader.read_line(&mut resp_line).ok()?;
    serde_json::from_str(resp_line.trim()).ok()
}
