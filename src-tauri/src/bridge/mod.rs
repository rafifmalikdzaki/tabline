use crate::cluster::rules::{canonicalize_url, extract_domain};
use crate::models::{BridgeClientInfo, BridgeStatus, BrowserKind, TabRecord};
use crate::store::AppStore;
use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, RwLock};
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum IncomingBridgeMessage {
    Hello {
        token: String,
        browser: BrowserKind,
        extension_version: String,
    },
    TabsSnapshot {
        browser: BrowserKind,
        tabs: Vec<IncomingTab>,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IncomingTab {
    pub id: String,
    pub window_id: i64,
    pub index: i64,
    pub title: String,
    pub url: String,
    pub active: bool,
    pub pinned: bool,
    pub discarded: bool,
    #[serde(default)]
    pub audible: bool,
    #[serde(default)]
    pub last_accessed_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum OutgoingBridgeCommand {
    RequestTabs,
    DiscardTabs { tab_ids: Vec<String> },
    CloseTabs { tab_ids: Vec<String> },
    GroupTabs { name: String, tab_ids: Vec<String> },
    OpenTabs { urls: Vec<String> },
    FocusTab { tab_id: String },
}

struct ConnectedClient {
    info: BridgeClientInfo,
    tx: mpsc::UnboundedSender<String>,
}

pub struct BridgeState {
    pub listening: bool,
    pub port: u16,
    pub token: String,
    clients: HashMap<BrowserKind, ConnectedClient>,
    pub live_tabs: Vec<TabRecord>,
}

impl BridgeState {
    pub fn new(port: u16) -> Self {
        Self {
            listening: false,
            port,
            token: Uuid::new_v4().simple().to_string()[..12].to_string(),
            clients: HashMap::new(),
            live_tabs: Vec::new(),
        }
    }

    pub fn status(&self) -> BridgeStatus {
        BridgeStatus {
            listening: self.listening,
            port: self.port,
            token: self.token.clone(),
            clients: self.clients.values().map(|c| c.info.clone()).collect(),
        }
    }

    pub fn connected_map(&self) -> HashMap<BrowserKind, bool> {
        self.clients.keys().map(|k| (*k, true)).collect()
    }

    pub fn has_client(&self, browser: BrowserKind) -> bool {
        self.clients.contains_key(&browser)
    }

    pub fn regenerate_token(&mut self) -> String {
        self.token = Uuid::new_v4().simple().to_string()[..12].to_string();
        self.token.clone()
    }

    pub fn send_to_browser(&self, browser: BrowserKind, cmd: &OutgoingBridgeCommand) -> bool {
        let Some(client) = self.clients.get(&browser) else {
            return false;
        };
        let Ok(text) = serde_json::to_string(cmd) else {
            return false;
        };
        client.tx.send(text).is_ok()
    }
}

pub fn spawn_bridge_server(state: Arc<RwLock<BridgeState>>, store: Arc<AppStore>) {
    tokio::spawn(async move {
        let port = state.read().await.port;
        let addr = format!("127.0.0.1:{port}");
        let Ok(listener) = TcpListener::bind(&addr).await else {
            return;
        };
        state.write().await.listening = true;

        while let Ok((stream, _)) = listener.accept().await {
            let shared = Arc::clone(&state);
            let shared_store = Arc::clone(&store);
            tokio::spawn(async move {
                let _ = handle_connection(stream, shared, shared_store).await;
            });
        }
    });
}

async fn handle_connection(
    stream: TcpStream,
    state: Arc<RwLock<BridgeState>>,
    store: Arc<AppStore>,
) -> Result<(), String> {
    let ws_stream = tokio_tungstenite::accept_async(stream)
        .await
        .map_err(|e| e.to_string())?;
    let (mut writer, mut reader) = ws_stream.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if writer.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    let mut authed_browser: Option<BrowserKind> = None;

    while let Some(Ok(msg)) = reader.next().await {
        let Message::Text(text) = msg else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<IncomingBridgeMessage>(&text) else {
            continue;
        };
        match parsed {
            IncomingBridgeMessage::Hello {
                token,
                browser,
                extension_version,
            } => {
                let mut guard = state.write().await;
                if token != guard.token {
                    break;
                }
                authed_browser = Some(browser);
                guard.clients.insert(
                    browser,
                    ConnectedClient {
                        info: BridgeClientInfo {
                            browser,
                            extension_version,
                            tab_count: 0,
                            connected_at: Utc::now().to_rfc3339(),
                        },
                        tx: tx.clone(),
                    },
                );
                drop(guard);
                if let Ok(req) = serde_json::to_string(&OutgoingBridgeCommand::RequestTabs) {
                    let _ = tx.send(req);
                }
            }
            IncomingBridgeMessage::TabsSnapshot { browser, tabs } => {
                if authed_browser != Some(browser) {
                    continue;
                }
                let now_ms = Utc::now().timestamp_millis();
                let normalized: Vec<TabRecord> = tabs
                    .into_iter()
                    .map(|t| {
                        let idle_minutes = if t.last_accessed_ms > 0 {
                            ((now_ms - t.last_accessed_ms).max(0)) / 60_000
                        } else {
                            0
                        };
                        let est_memory_mb = if t.discarded { 4.0 } else { 95.0 };
                        TabRecord {
                            id: format!("{:?}:{}", browser, t.id).to_ascii_lowercase(),
                            browser,
                            window_id: t.window_id,
                            tab_index: t.index,
                            title: t.title,
                            canonical_url: canonicalize_url(&t.url),
                            domain: extract_domain(&t.url),
                            url: t.url,
                            active: t.active,
                            pinned: t.pinned,
                            discarded: t.discarded,
                            audible: t.audible,
                            last_accessed_ms: t.last_accessed_ms,
                            idle_minutes,
                            est_memory_mb,
                            duplicate_of: None,
                            group_name: None,
                        }
                    })
                    .collect();

                let tab_count = normalized.len();
                let _ = store.replace_browser_tabs(browser, &normalized);
                let merged = store.load_live_tabs().unwrap_or(normalized);

                let mut guard = state.write().await;
                if let Some(client) = guard.clients.get_mut(&browser) {
                    client.info.tab_count = tab_count;
                }
                guard.live_tabs = merged;
            }
        }
    }

    if let Some(browser) = authed_browser {
        let _ = store.replace_browser_tabs(browser, &[]);
        let merged = store.load_live_tabs().unwrap_or_default();
        let mut guard = state.write().await;
        guard.clients.remove(&browser);
        guard.live_tabs = merged;
    }

    writer_task.abort();
    Ok(())
}
