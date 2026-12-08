mod commands;
mod js_parse;
mod masters;

use std::path::PathBuf;

pub fn worlds_dir() -> PathBuf {
    // Debug builds use worldeditor/worlds (the world repos, as submodules); release builds the
    // worlds/ folder next to the exe.
    if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("worlds")
    } else {
        std::env::current_exe()
            .unwrap()
            .parent()
            .unwrap()
            .join("worlds")
    }
}

pub fn base_dir() -> PathBuf {
    worlds_dir().join("_base")
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::list_worlds,
            commands::create_world,
            commands::list_maps,
            commands::read_map,
            commands::write_map,
            commands::get_tilesets,
            commands::get_anchors,
            commands::get_scene_keys,
            commands::list_sprites,
            commands::get_flags,
            commands::put_flags,
            commands::get_items,
            commands::put_items,
            commands::get_pokedex,
            commands::put_pokedex,
            commands::get_gamedef,
            commands::put_gamedef,
            commands::get_sounds,
            commands::put_sounds,
            commands::upload_file,
            commands::get_object_types,
            commands::get_paths,
            masters::list_masters,
            masters::read_master,
            masters::write_master,
            masters::get_master_tilesets,
            masters::rebuild_master,
        ])
        .setup(|_app| {
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
