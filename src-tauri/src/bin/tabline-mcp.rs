use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::Arc;
use tabline_lib::env::load_env_config;
use tabline_lib::mcp::protocol::{JsonRpcRequest, JsonRpcResponse, ERR_PARSE};
use tabline_lib::mcp::server::McpServer;
use tabline_lib::store::AppStore;

struct CliArgs {
    db_path: Option<PathBuf>,
    demo: bool,
    show_help: bool,
    show_version: bool,
}

fn parse_args() -> Result<CliArgs, String> {
    let mut args = std::env::args().skip(1);
    let mut db_path: Option<PathBuf> = None;
    let mut demo = false;
    let mut show_help = false;
    let mut show_version = false;

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--demo" => demo = true,
            "--help" | "-h" => show_help = true,
            "--version" | "-V" => show_version = true,
            "--db" => {
                let value = args
                    .next()
                    .ok_or_else(|| "Missing path argument after --db".to_string())?;
                db_path = Some(PathBuf::from(value));
            }
            other => return Err(format!("Unknown argument: {other}")),
        }
    }

    Ok(CliArgs {
        db_path,
        demo,
        show_help,
        show_version,
    })
}

fn default_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("tabline")
}

#[tokio::main]
async fn main() {
    let cli = match parse_args() {
        Ok(parsed) => parsed,
        Err(err) => {
            eprintln!("tabline-mcp: {err}");
            std::process::exit(2);
        }
    };

    if cli.show_help {
        eprintln!(
            "tabline-mcp {}\n\nUsage:\n  tabline-mcp [--db <path>] [--demo]\n\nOptions:\n  --db <path>   Override SQLite database path (default: TABLINE_DB_PATH or ~/.local/share/tabline/tabline.db)\n  --demo        Serve the deterministic sample dataset instead of live_tabs\n  -V, --version Print version\n  -h, --help    Show this help message",
            env!("CARGO_PKG_VERSION")
        );
        return;
    }

    if cli.show_version {
        eprintln!("tabline-mcp {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let db_path = cli
        .db_path
        .or_else(|| std::env::var_os("TABLINE_DB_PATH").map(PathBuf::from))
        .unwrap_or_else(|| default_data_dir().join("tabline.db"));

    let data_dir = db_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(default_data_dir);

    let store = match AppStore::open(db_path.clone()) {
        Ok(store) => Arc::new(store),
        Err(err) => {
            eprintln!("tabline-mcp: failed to open SQLite store at {}: {err}", db_path.display());
            std::process::exit(1);
        }
    };

    let env = Arc::new(load_env_config());
    let server = McpServer::new(store, env, data_dir, cli.demo);

    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let reader = BufReader::new(stdin.lock());
    let mut writer = stdout.lock();

    for line_result in reader.lines() {
        let Ok(line) = line_result else {
            break;
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<JsonRpcRequest>(trimmed) {
            Ok(req) => server.handle_request(req).await,
            Err(err) => Some(JsonRpcResponse::err(
                serde_json::Value::Null,
                ERR_PARSE,
                format!("Parse error: {err}"),
            )),
        };

        if let Some(resp) = response {
            if let Ok(serialized) = serde_json::to_string(&resp) {
                if writeln!(writer, "{serialized}").is_err() {
                    break;
                }
                if writer.flush().is_err() {
                    break;
                }
            }
        }
    }
}
