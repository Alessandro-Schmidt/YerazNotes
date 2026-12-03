// The desktop shell (ARCHITECTURE.md §10): the same web build in a Tauri window. The only
// native code is the GitHub token in the OS keychain (§9), which src/store/token.ts calls,
// and Families in folders (folder.rs, issue #64).
// ponytail: printing uses the webview's window.print(); if a platform's webview can't
// print (§11 risk), add a command that calls the webview's native print here.

const SERVICE: &str = "io.yeraz.app";
const ACCOUNT: &str = "github-token";

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

// The keychain commands are async so Tauri runs them off the main thread: on Linux without a
// keyring, D-Bus takes 25 s to give up, and the window must not freeze meanwhile.
#[tauri::command]
async fn get_token() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn set_token(token: String) -> Result<(), String> {
    entry()?.set_password(&token).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_token() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// A web page's HTML, for a bookmark's title and description: https only, 8 s, 512 KB at most.
/// The app reads text out of it and never shows it as HTML.
#[tauri::command]
async fn fetch_page(url: String) -> Result<String, String> {
    if !url.starts_with("https://") {
        return Err("Only https pages".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        let response = ureq::get(&url)
            .timeout(std::time::Duration::from_secs(8))
            .call()
            .map_err(|e| e.to_string())?;
        let mut body = Vec::new();
        response
            .into_reader()
            .take(512 * 1024)
            .read_to_end(&mut body)
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&body).into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

mod folder;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// A note taken out of Yeraz (src/read/float.ts): a small window of the app's own, at
/// `#/float?…`, on top of every other window and on every desktop, so it stays when the main
/// window is minimized. The webview has no always-on-top window of its own (Document
/// Picture-in-Picture is Chromium's). One at a time: a new one replaces it.
#[tauri::command]
async fn float_note(app: tauri::AppHandle, hash: String) -> Result<(), String> {
    let Some(route) = hash.strip_prefix("#/float?") else {
        return Err("Not a floating note".into());
    };
    let main = app.get_webview_window("main").ok_or("No main window")?;
    let mut url = main.url().map_err(|e| e.to_string())?;
    url.set_fragment(Some(&format!("/float?{route}")));
    if let Some(old) = app.get_webview_window("float") {
        old.destroy().map_err(|e| e.to_string())?;
    }
    WebviewWindowBuilder::new(&app, "float", WebviewUrl::External(url))
        .title("Yeraz")
        .inner_size(400.0, 560.0)
        .min_inner_size(280.0, 200.0)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The floating note goes back: its window closes, the main one comes forward.
#[tauri::command]
async fn put_back(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
    if let Some(float) = app.get_webview_window("float") {
        float.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // WebKitGTK's DMA-BUF renderer draws a blank window where there is no GPU (virtual
    // machines, the AppImage catalog's test) and on some drivers. Unless the user set it.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let file = app
                .path()
                .app_data_dir()
                .ok()
                .map(|d| d.join("folders.txt"));
            app.manage(folder::Allowed::load(file));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_token,
            set_token,
            delete_token,
            fetch_page,
            float_note,
            put_back,
            folder::pick_folder,
            folder::pick_parent,
            folder::allow_folder,
            folder::new_folder,
            folder::list_folder,
            folder::read_file,
            folder::write_file,
            folder::remove_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Yeraz");
}
