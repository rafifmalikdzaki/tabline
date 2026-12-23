pub mod bridge;
pub mod browsers;
pub mod cluster;
pub mod control;
pub mod env;
pub mod fixtures;
pub mod gemini;
pub mod ipc;
pub mod mcp;
pub mod models;
pub mod monitor;
pub mod providers;
pub mod search;
pub mod store;

use bridge::{spawn_bridge_server, BridgeState};
use env::load_env_config;
use fixtures::sample_tabs;
use ipc::AppState;
use monitor::ProcessMonitor;
use std::sync::Arc;
use store::AppStore;
use tokio::sync::RwLock;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = dirs::data_local_dir()
        .unwrap_or_else(|| std::env::temp_dir())
        .join("tabline");
    let db_path = data_dir.join("tabline.db");
    let store = Arc::new(AppStore::open(db_path).expect("failed to initialize SQLite store"));
    let settings = store.get_settings().unwrap_or_default();

    let bridge = Arc::new(RwLock::new(BridgeState::new(settings.bridge_port)));
    let monitor = Arc::new(RwLock::new(ProcessMonitor::default()));
    let demo_tabs = Arc::new(RwLock::new(sample_tabs()));
    let env = Arc::new(load_env_config());

    let app_state = AppState {
        store: Arc::clone(&store),
        monitor,
        bridge: Arc::clone(&bridge),
        demo_tabs,
        env,
    };

    tauri::Builder::default()
        .manage(app_state)
        .setup(move |_app| {
            let b = Arc::clone(&bridge);
            let s = Arc::clone(&store);
            let d = data_dir.clone();
            tauri::async_runtime::spawn(async move {
                let rt_handle = tokio::runtime::Handle::current();
                spawn_bridge_server(Arc::clone(&b), Arc::clone(&s));
                control::spawn_control_server(d, b, s, rt_handle);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ipc::get_overview,
            ipc::get_tabs,
            ipc::get_browsers,
            ipc::get_profiles,
            ipc::cluster_tabs,
            ipc::get_integration_status,
            ipc::index_search_tabs,
            ipc::search_tabs,
            ipc::run_decisions_triage,
            ipc::suggest_group_name,
            ipc::focus_tab,
            ipc::open_tab_new,
            ipc::discard_tabs,
            ipc::close_tabs,
            ipc::apply_group,
            ipc::save_snapshot,
            ipc::list_snapshots,
            ipc::delete_snapshot,
            ipc::list_rules,
            ipc::upsert_rule,
            ipc::delete_rule,
            ipc::get_settings,
            ipc::update_settings,
            ipc::get_bridge_status,
            ipc::regenerate_bridge_token,
            ipc::reset_demo_tabs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tabline");
}
