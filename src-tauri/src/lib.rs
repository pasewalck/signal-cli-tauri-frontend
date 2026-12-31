use tauri_plugin_sql::{Migration, MigrationKind};
use tauri::Manager;

#[cfg(unix)]
fn restrict_path(path: &std::path::Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    if meta.file_type().is_symlink() {
        return;
    }
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode));
}

#[cfg(unix)]
fn harden_local_data<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        restrict_path(&dir, 0o700);
        restrict_path(&dir.join("settings.json"), 0o600);
    }
    if let Ok(dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&dir);
        restrict_path(&dir, 0o700);
        for name in [
            "signal-cli-hub.db",
            "signal-cli-hub.db-wal",
            "signal-cli-hub.db-shm",
            "signal-cli-hub.db-journal",
        ] {
            restrict_path(&dir.join(name), 0o600);
        }
    }
}

#[cfg(not(unix))]
fn harden_local_data<R: tauri::Runtime>(_app: &tauri::AppHandle<R>) {}

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE,
    name TEXT,
    uuid TEXT,
    kind TEXT NOT NULL DEFAULT 'unknown',
    about TEXT,
    username TEXT
);

CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    identifier TEXT NOT NULL,
    chat_type TEXT NOT NULL CHECK (chat_type IN ('direct', 'group')),
    name TEXT,
    members_json TEXT,
    expiration_time INTEGER,
    removed_from_group INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    UNIQUE(account_id, identifier)
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    signal_timestamp INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
    sender TEXT,
    body TEXT,
    message_type TEXT NOT NULL DEFAULT 'text',
    failed INTEGER NOT NULL DEFAULT 0,
    attachments_json TEXT,
    is_delivered INTEGER NOT NULL DEFAULT 0,
    is_read INTEGER NOT NULL DEFAULT 0,
    reactions_json TEXT NOT NULL DEFAULT '[]',
    expires_at INTEGER,
    UNIQUE(account_id, chat_id, signal_timestamp, direction)
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_time
    ON messages(chat_id, signal_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_messages_account_time
    ON messages(account_id, signal_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_messages_expires_at
    ON messages(expires_at);

CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    identifier TEXT NOT NULL,
    number TEXT,
    uuid TEXT,
    name TEXT,
    profile_name TEXT,
    about TEXT,
    avatar TEXT,
    UNIQUE(account_id, identifier)
);

CREATE INDEX IF NOT EXISTS idx_profiles_number
    ON profiles(account_id, number);
CREATE INDEX IF NOT EXISTS idx_profiles_uuid
    ON profiles(account_id, uuid);
"#;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(unix)]
    unsafe {
        libc::umask(0o077);
    }

    let migrations = vec![Migration {
        version: 1,
        description: "init",
        sql: SCHEMA,
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .setup(|app| {
            harden_local_data(app.handle());
            Ok(())
        })
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:signal-cli-hub.db", migrations)
                .build(),
        ).plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = app.get_webview_window("main")
                       .expect("no main window")
                       .set_focus();
        }))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
