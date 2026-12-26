use crate::{base_dir, js_parse, worlds_dir};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

fn world_dir(world: &str) -> PathBuf {
    worlds_dir().join(world)
}

fn maps_dir(world: &str) -> PathBuf {
    world_dir(world).join("maps")
}

pub(crate) fn safe_path(base: &Path, child: &str) -> Result<PathBuf, String> {
    let p = base.join(child);
    let canonical_base = base.canonicalize().map_err(|e| e.to_string())?;
    let canonical_p = p.canonicalize().map_err(|e| e.to_string())?;
    if !canonical_p.starts_with(&canonical_base) {
        return Err("Path traversal".to_string());
    }
    Ok(canonical_p)
}

// ── Worlds ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_worlds() -> Result<Vec<String>, String> {
    let dir = worlds_dir();
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut worlds = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        // Every folder is a world (as in worlds/manifest.js), with or without maps (johto has only
        // masters, hoenn only items). `_base`, `_mapbuild` and other `_`/`.` folders are not.
        if name.starts_with('_') || name.starts_with('.') {
            continue;
        }
        if entry.file_type().map_err(|e| e.to_string())?.is_dir() {
            worlds.push(name);
        }
    }
    worlds.sort();
    Ok(worlds)
}

#[tauri::command]
pub fn create_world(name: String) -> Result<(), String> {
    let dir = worlds_dir().join(&name);
    if dir.exists() {
        return Err("World already exists".to_string());
    }
    for sub in &["maps", "scenes", "tilesets", "characters/sprites", "characters/battle", "bgm", "soundfx"] {
        fs::create_dir_all(dir.join(sub)).map_err(|e| e.to_string())?;
    }
    let empty_export = "export default {\n\n};\n";
    fs::write(dir.join("flags.js"), empty_export).map_err(|e| e.to_string())?;
    fs::write(dir.join("items.js"), EMPTY_ITEMS_JS).map_err(|e| e.to_string())?;
    fs::write(dir.join("pokedex.js"), empty_export).map_err(|e| e.to_string())?;
    fs::write(dir.join("sounds.json"), "{}\n").map_err(|e| e.to_string())?;
    let gamedef = format!(
        "import {{ GAMES }} from '@spriteworld/data';\n\nexport default {{\n  id: {:?},\n  name: {:?},\n}};\n",
        name, name
    );
    fs::write(dir.join("gameDef.js"), gamedef).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Maps ────────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_maps(world: String) -> Result<Vec<String>, String> {
    let dir = maps_dir(&world);
    if !dir.exists() {
        return Ok(vec![]); // a world with no maps yet
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(".json") {
            files.push(name);
        }
    }
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn read_map(world: String, file: String) -> Result<Value, String> {
    let path = safe_path(&maps_dir(&world), &file)?;
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_map(world: String, file: String, data: Value) -> Result<(), String> {
    let dir = maps_dir(&world);
    let path = dir.join(&file);
    if !path.starts_with(&dir) {
        return Err("Path traversal".to_string());
    }
    let content = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Tilesets ────────────────────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TilesetInfo {
    pub firstgid: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_abs_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tilecount: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tilewidth: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tileheight: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imagewidth: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imageheight: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// `rel` (with `/` or `\\` separators) resolved against `base` by its text, as Node's `path.resolve`
/// does on the web server: `..` drops the previous component and symlinks are not followed. The OS
/// would instead resolve `..` after the symlink (worlds/kanto -> ../../worlds/world-kanto, so
/// `kanto/maps/../../_base` is not worlds/_base), and on Windows not at all in a `\\?\` path.
pub(crate) fn resolve_lexical(base: &Path, rel: &str) -> PathBuf {
    use std::path::Component;
    let rel = PathBuf::from(rel.replace('\\', "/"));
    let mut out = if rel.is_absolute() { PathBuf::new() } else { base.to_path_buf() };
    for c in rel.components() {
        match c {
            Component::ParentDir => { out.pop(); }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// The URL the client loads a tileset image from, as the web server gives it: `/tileset/...` under
/// `_base/tileset`, `/worlds-assets/...` under the worlds dir (`assets.js` `assetUrl` maps both to files).
/// `abs_img` comes from `resolve_lexical` under `worlds_dir()`, so the prefixes are compared as they are,
/// not canonicalized (that would follow the world symlinks out of `worlds/`).
fn tileset_image_url(abs_img: &Path) -> Option<String> {
    if !abs_img.is_file() {
        return None;
    }
    let to_url = |rel: &Path| {
        rel.components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("/")
    };
    if let Ok(rel) = abs_img.strip_prefix(base_dir().join("tileset")) {
        return Some(format!("/tileset/{}", to_url(rel)));
    }
    let rel = abs_img.strip_prefix(worlds_dir()).ok()?;
    Some(format!("/worlds-assets/{}", to_url(rel)))
}

#[tauri::command]
pub fn get_tilesets(world: String, file: String) -> Result<Vec<TilesetInfo>, String> {
    safe_path(&maps_dir(&world), &file)?;
    tilesets_for(&resolve_lexical(&maps_dir(&world), &file))
}

/// The tilesets a map file uses, with image URLs as the client loads them. `map_path` must not be
/// canonicalized (see `resolve_lexical`): pass the path under `worlds_dir()`, after `safe_path` checked it.
pub(crate) fn tilesets_for(map_path: &Path) -> Result<Vec<TilesetInfo>, String> {
    let content = fs::read_to_string(&map_path).map_err(|e| e.to_string())?;
    let map_data: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    let map_dir = map_path.parent().unwrap();

    let mut result = Vec::new();
    let empty_arr = vec![];
    let tilesets = map_data["tilesets"].as_array().unwrap_or(&empty_arr);

    for ts in tilesets {
        let firstgid = ts["firstgid"].as_u64().unwrap_or(0) as u32;
        let source = match ts["source"].as_str() {
            Some(s) => s,
            None => continue,
        };

        let abs_ts = resolve_lexical(map_dir, source);
        if !abs_ts.exists() {
            result.push(TilesetInfo {
                firstgid,
                error: Some("not found".to_string()),
                image_url: None,
                image_abs_path: None,
                columns: None,
                tilecount: None,
                tilewidth: None,
                tileheight: None,
                imagewidth: None,
                imageheight: None,
            });
            continue;
        }

        let ts_content = fs::read_to_string(&abs_ts).map_err(|e| e.to_string())?;
        let ts_data: Value = serde_json::from_str(&ts_content).map_err(|e| e.to_string())?;
        let image_name = ts_data["image"].as_str().unwrap_or("");
        let abs_img = resolve_lexical(abs_ts.parent().unwrap(), image_name);
        let image_url = tileset_image_url(&abs_img);
        let abs_img_str = abs_img.to_string_lossy().to_string();

        result.push(TilesetInfo {
            firstgid,
            error: if image_url.is_none() { Some(format!("image not found: {}", image_name)) } else { None },
            image_url,
            image_abs_path: Some(abs_img_str),
            columns: ts_data["columns"].as_u64().map(|v| v as u32),
            tilecount: ts_data["tilecount"].as_u64().map(|v| v as u32),
            tilewidth: ts_data["tilewidth"].as_u64().map(|v| v as u32),
            tileheight: ts_data["tileheight"].as_u64().map(|v| v as u32),
            imagewidth: ts_data["imagewidth"].as_u64().map(|v| v as u32),
            imageheight: ts_data["imageheight"].as_u64().map(|v| v as u32),
        });
    }

    Ok(result)
}

// ── Anchors ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_anchors(world: String, file: String) -> Result<Vec<String>, String> {
    let path = safe_path(&maps_dir(&world), &file)?;
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let map_data: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;

    let mut anchors = Vec::new();
    let empty = vec![];
    for layer in map_data["layers"].as_array().unwrap_or(&empty) {
        if layer["type"].as_str() != Some("objectgroup") {
            continue;
        }
        for obj in layer["objects"].as_array().unwrap_or(&empty) {
            let t = obj["type"]
                .as_str()
                .or_else(|| obj["class"].as_str())
                .unwrap_or("");
            if t == "warpLocation" || t == "location-anchor" {
                anchors.push(obj["name"].as_str().unwrap_or("").to_string());
            }
        }
    }

    Ok(anchors)
}

// ── Scene Keys ──────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_scene_keys(world: String) -> Result<Value, String> {
    let index_path = world_dir(&world).join("index.js");
    if !index_path.exists() {
        return Err("Not found".to_string());
    }
    let src = fs::read_to_string(&index_path).map_err(|e| e.to_string())?;

    let import_re = regex::Regex::new(r#"import\s+(\w+)\s+from\s+['"]([^'"]+)['"]"#).unwrap();
    let mut import_map = std::collections::HashMap::new();
    for caps in import_re.captures_iter(&src) {
        import_map.insert(caps[1].to_string(), caps[2].to_string());
    }

    let scene_re = regex::Regex::new(r"'([^']+)':\s*(\w+Map)").unwrap();
    let mut mapping = serde_json::Map::new();
    for caps in scene_re.captures_iter(&src) {
        let scene_key = &caps[1];
        let var_name = &caps[2];
        if let Some(import_path) = import_map.get(&var_name.to_string()) {
            if let Some(fname) = import_path.split('/').last() {
                mapping.insert(
                    scene_key.to_string(),
                    Value::String(fname.to_string()),
                );
            }
        }
    }

    Ok(Value::Object(mapping))
}

// ── Sprites ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct SpriteLists {
    pub game: Vec<String>,
    pub world: Vec<String>,
}

fn list_png_names(dir: &Path) -> Vec<String> {
    if !dir.exists() {
        return vec![];
    }
    let mut names = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.ends_with(".png") {
                names.push(name.trim_end_matches(".png").to_string());
            }
        }
    }
    names.sort();
    names
}

#[tauri::command]
pub fn list_sprites(world: String, kind: String) -> Result<SpriteLists, String> {
    let base = base_dir();
    let (game_dir, world_subdir) = if kind == "overworld" {
        (
            base.join("characters/sprites"),
            world_dir(&world).join("characters/sprites"),
        )
    } else {
        (
            base.join("characters/trainer"),
            world_dir(&world).join("characters/battle"),
        )
    };

    Ok(SpriteLists {
        game: list_png_names(&game_dir),
        world: list_png_names(&world_subdir),
    })
}

// ── Flags ───────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct FlagsResponse {
    pub categories: Vec<js_parse::FlagCategory>,
}

#[tauri::command]
pub fn get_flags(world: String) -> Result<FlagsResponse, String> {
    let path = world_dir(&world).join("flags.js");
    if !path.exists() {
        return Ok(FlagsResponse {
            categories: vec![],
        });
    }
    let src = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let categories = js_parse::parse_flags_file(&src);
    Ok(FlagsResponse { categories })
}

#[tauri::command]
pub fn put_flags(world: String, categories: Vec<js_parse::FlagCategory>) -> Result<(), String> {
    let path = world_dir(&world).join("flags.js");
    let src = js_parse::serialize_flags_file(&categories);
    fs::write(&path, src).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Items ───────────────────────────────────────────────────────────────────

/// A new world's items.js: the standard layout (utils/itemsSource.js generateItemsSource({})).
const EMPTY_ITEMS_JS: &str = "import { Items, ITEM_IDS } from '@spriteworld/data';\n\nconst entries = [\n];\n\n// Each entry is keyed at registration by its string id (instance.getId()),\n// e.g. 'potion' \u{2014} see ITEM_IDS in @spriteworld/data.\nconst items = entries.map(({ cls, ...overrides }) => ({ instance: new cls(), ...overrides }));\n\nexport default {\n  items,\n};\n";

/// Raw sources; the client parses and patches them (utils/itemsSource.js) so comments survive.
#[derive(Serialize)]
pub struct ItemsResponse {
    pub source: Option<String>,
    /// World item classes, items/<Name>.js → text.
    pub classes: std::collections::BTreeMap<String, String>,
    /// The world's index.js imports items.js (otherwise the game never loads it).
    pub wired: bool,
}

fn is_class_file(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".js") else { return false };
    let mut chars = stem.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' || c == '$' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

#[tauri::command]
pub fn get_items(world: String) -> Result<ItemsResponse, String> {
    let dir = world_dir(&world);
    let path = dir.join("items.js");
    let source = if path.exists() {
        Some(fs::read_to_string(&path).map_err(|e| e.to_string())?)
    } else {
        None
    };
    let mut classes = std::collections::BTreeMap::new();
    let class_dir = dir.join("items");
    if class_dir.is_dir() {
        for entry in fs::read_dir(&class_dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            if is_class_file(&name) {
                classes.insert(name, fs::read_to_string(entry.path()).map_err(|e| e.to_string())?);
            }
        }
    }
    let index = fs::read_to_string(dir.join("index.js")).unwrap_or_default();
    let wired = index.contains("from './items.js'")
        || index.contains("from \"./items.js\"")
        || index.contains("from './items'")
        || index.contains("from \"./items\"");
    Ok(ItemsResponse { source, classes, wired })
}

/// Write items.js and world item classes; a `None` class deletes its file.
#[tauri::command]
pub fn put_items(
    world: String,
    source: String,
    classes: Option<std::collections::BTreeMap<String, Option<String>>>,
) -> Result<(), String> {
    let dir = world_dir(&world);
    let classes = classes.unwrap_or_default();
    if let Some(bad) = classes.keys().find(|f| !is_class_file(f)) {
        return Err(format!("Bad item class file name \"{}\"", bad));
    }
    let class_dir = dir.join("items");
    for (file, text) in &classes {
        let fp = class_dir.join(file);
        match text {
            None => {
                if fp.exists() {
                    fs::remove_file(&fp).map_err(|e| e.to_string())?;
                }
            }
            Some(t) => {
                fs::create_dir_all(&class_dir).map_err(|e| e.to_string())?;
                fs::write(&fp, t).map_err(|e| e.to_string())?;
            }
        }
    }
    fs::write(dir.join("items.js"), source).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Pokedex ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct PokedexResponse {
    pub overrides: Value,
}

#[tauri::command]
pub fn get_pokedex(world: String) -> Result<PokedexResponse, String> {
    let path = world_dir(&world).join("pokedex.js");
    if !path.exists() {
        return Ok(PokedexResponse {
            overrides: Value::Object(serde_json::Map::new()),
        });
    }
    let src = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let overrides = js_parse::parse_js_default(&src);
    Ok(PokedexResponse { overrides })
}

#[tauri::command]
pub fn put_pokedex(world: String, overrides: Value) -> Result<(), String> {
    let path = world_dir(&world).join("pokedex.js");
    let json = serde_json::to_string_pretty(&overrides).map_err(|e| e.to_string())?;
    let content = format!("export default {};\n", json);
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(())
}

// ── GameDef ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct GameDefResponse {
    pub gamedef: Option<Value>,
    /// Raw gameDef.js; the client parses and patches it (utils/jsSource.js) so comments survive a save.
    pub source: Option<String>,
}

#[tauri::command]
pub fn get_gamedef(world: String) -> Result<GameDefResponse, String> {
    let path = world_dir(&world).join("gameDef.js");
    if !path.exists() {
        return Ok(GameDefResponse { gamedef: None, source: None });
    }
    let src = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let gamedef = js_parse::parse_gamedef_file(&src);
    Ok(GameDefResponse { gamedef, source: Some(src) })
}

#[tauri::command]
pub fn put_gamedef(world: String, gamedef: Option<Value>, source: Option<String>) -> Result<(), String> {
    let path = world_dir(&world).join("gameDef.js");
    // `source` is the client-patched file (comments kept); otherwise generate a fresh one.
    let src = match source {
        Some(s) => s,
        None => js_parse::serialize_gamedef_file(&gamedef.unwrap_or(Value::Null)),
    };
    fs::write(&path, src).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Sounds ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct SoundsResponse {
    pub base: Value,
    pub world: Value,
}

#[tauri::command]
pub fn get_sounds(world: String) -> Result<SoundsResponse, String> {
    let base_path = base_dir().join("sounds.json");
    let world_path = world_dir(&world).join("sounds.json");
    let base = if base_path.exists() {
        let src = fs::read_to_string(&base_path).map_err(|e| e.to_string())?;
        serde_json::from_str(&src).unwrap_or(Value::Object(serde_json::Map::new()))
    } else {
        serde_json::json!({ "bgm": {}, "se": {} })
    };
    let world_val = if world_path.exists() {
        let src = fs::read_to_string(&world_path).map_err(|e| e.to_string())?;
        serde_json::from_str(&src).unwrap_or(Value::Object(serde_json::Map::new()))
    } else {
        Value::Object(serde_json::Map::new())
    };
    Ok(SoundsResponse { base, world: world_val })
}

#[tauri::command]
pub fn put_sounds(world: String, sounds: Value) -> Result<(), String> {
    let path = world_dir(&world).join("sounds.json");
    let json = serde_json::to_string_pretty(&sounds).map_err(|e| e.to_string())?;
    fs::write(&path, format!("{}\n", json)).map_err(|e| e.to_string())?;
    Ok(())
}

// ── Upload ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct UploadResponse {
    pub ok: bool,
    pub filename: String,
}

#[tauri::command]
pub fn upload_file(world: String, kind: String, filename: String, bytes: Vec<u8>) -> Result<UploadResponse, String> {
    let dir = match kind.as_str() {
        "sprites" => world_dir(&world).join("characters/sprites"),
        "battle"  => world_dir(&world).join("characters/battle"),
        "bgm"     => world_dir(&world).join("bgm"),
        "soundfx" => world_dir(&world).join("soundfx"),
        _ => return Err(format!("Unknown upload kind: {}", kind)),
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe_name: String = filename.chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' }).collect();
    let path = dir.join(&safe_name);
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(UploadResponse { ok: true, filename: safe_name })
}

// ── Object Types ────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_object_types() -> Result<Value, String> {
    let path = base_dir().join("tileset/objecttypes.json");
    if !path.exists() {
        return Err("objecttypes.json not found in _base".to_string());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

// ── Paths ──────────────────────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathsResponse {
    pub base_dir: String,
    pub worlds_dir: String,
}

#[tauri::command]
pub fn get_paths() -> PathsResponse {
    PathsResponse {
        base_dir: base_dir().to_string_lossy().to_string(),
        worlds_dir: worlds_dir().to_string_lossy().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Debug builds read worldeditor/worlds. Every Kanto map's tilesets resolve, to the URLs the web
    /// server serves: `/tileset/...` for `_base`, `/worlds-assets/kanto/...` for the world's own. (Which
    /// tilesets a map uses changes when the maps are rebuilt, so no map is assumed to use either.)
    #[test]
    fn tileset_urls_match_the_web_server() {
        let maps = list_maps("kanto".into()).unwrap();
        assert!(!maps.is_empty());
        for map in maps {
            let ts = get_tilesets("kanto".into(), map.clone()).unwrap();
            for t in &ts {
                assert!(t.error.is_none(), "{}: {:?}", map, t.error);
                let url = t.image_url.as_deref().unwrap_or_default();
                assert!(url.starts_with("/tileset/") || url.starts_with("/worlds-assets/kanto/"), "{}: {}", map, url);
            }
        }
    }

    /// `..` is resolved by the text, not after following a symlink; `\\` separators are accepted.
    #[test]
    fn relative_paths_resolve_by_their_text() {
        let base = Path::new("/w/kanto/master/maps");
        assert_eq!(resolve_lexical(base, "../../../_base/tileset/a.json"), Path::new("/w/_base/tileset/a.json"));
        assert_eq!(resolve_lexical(base, "./x\\..\\b.json"), Path::new("/w/kanto/master/maps/b.json"));
    }

    /// Game sprites come from _base/characters/{sprites,trainer}, as on the web server.
    /// Worlds without a maps/ folder (johto: masters only, hoenn: items only) are listed; the
    /// pipeline's and shared folders are not.
    #[test]
    fn every_world_folder_is_listed() {
        let worlds = list_worlds().unwrap();
        for w in ["gavworld", "hoenn", "johto", "kanto", "roguelike"] {
            assert!(worlds.contains(&w.to_string()), "{} missing from {:?}", w, worlds);
        }
        assert!(worlds.iter().all(|w| !w.starts_with('_')), "{:?}", worlds);
        assert_eq!(list_maps("hoenn".into()).unwrap(), Vec::<String>::new());
    }

    #[test]
    fn game_sprite_lists_are_found() {
        assert!(!list_sprites("kanto".into(), "overworld".into()).unwrap().game.is_empty());
        assert!(!list_sprites("kanto".into(), "battle".into()).unwrap().game.is_empty());
    }
}
