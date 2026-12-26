//! Master maps: a world's `master/maps/*.json`, which the per-zone maps in `maps/` are generated
//! from, and the run of `worlds/_mapbuild/update_maps.py` that generates them after a save. The web server's
//! equivalents are in `server/worldsApi.js`; see `docs/master-maps.md`.

use crate::commands::{resolve_lexical, safe_path, tilesets_for, TilesetInfo};
use crate::worlds_dir;
use serde::Serialize;
use serde_json::Value;
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::Hasher;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::Manager;

const REBUILD_TIMEOUT: Duration = Duration::from_secs(10 * 60);

fn masters_dir(world: &str) -> PathBuf {
    worlds_dir().join(world).join("master").join("maps")
}

fn check_file_name(file: &str) -> Result<(), String> {
    let ok = file.ends_with(".json")
        && !file.is_empty()
        && file.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
        && !file.starts_with('.');
    if ok { Ok(()) } else { Err(format!("Bad master file name \"{}\"", file)) }
}

/// Opaque version of a file's contents: a save is refused if the file changed since it was read.
/// (The web server uses SHA-1; the client only compares stamps from the same backend.)
fn stamp_of(bytes: &[u8]) -> String {
    let mut h = DefaultHasher::new();
    h.write(bytes);
    format!("{:016x}-{}", h.finish(), bytes.len())
}

fn is_tiled_map(map: &Value) -> bool {
    map["type"].as_str() == Some("map") && map["layers"].is_array()
}

#[derive(Serialize)]
pub struct Zone {
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Serialize)]
pub struct MasterInfo {
    pub file: String,
    pub width: Value,
    pub height: Value,
    pub tilewidth: Value,
    pub tileheight: Value,
    pub zones: Vec<Zone>,
}

/// The location rectangles in a master's `maps` object layer: one per generated zone map.
fn master_zones(map: &Value) -> Vec<Zone> {
    let empty = vec![];
    let layer = map["layers"].as_array().unwrap_or(&empty).iter().find(|l| {
        l["type"].as_str() == Some("objectgroup") && l["name"].as_str() == Some("maps")
    });
    let Some(layer) = layer else { return vec![] };
    layer["objects"]
        .as_array()
        .unwrap_or(&empty)
        .iter()
        .filter(|o| o["type"].as_str().or_else(|| o["class"].as_str()) == Some("location"))
        .filter_map(|o| {
            let name = o["name"].as_str().filter(|n| !n.is_empty())?;
            Some(Zone {
                name: name.to_string(),
                x: o["x"].as_f64().unwrap_or(0.0),
                y: o["y"].as_f64().unwrap_or(0.0),
                width: o["width"].as_f64().unwrap_or(0.0),
                height: o["height"].as_f64().unwrap_or(0.0),
            })
        })
        .collect()
}

#[tauri::command]
pub fn list_masters(world: String) -> Result<Vec<MasterInfo>, String> {
    let dir = masters_dir(&world);
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut files: Vec<String> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|f| check_file_name(f).is_ok())
        .collect();
    files.sort();
    let mut out = Vec::new();
    for file in files {
        let Ok(text) = fs::read_to_string(dir.join(&file)) else { continue };
        let Ok(map) = serde_json::from_str::<Value>(&text) else { continue };
        if !is_tiled_map(&map) {
            continue;
        }
        out.push(MasterInfo {
            zones: master_zones(&map),
            width: map["width"].clone(),
            height: map["height"].clone(),
            tilewidth: map["tilewidth"].clone(),
            tileheight: map["tileheight"].clone(),
            file,
        });
    }
    Ok(out)
}

#[derive(Serialize)]
pub struct MasterText {
    pub text: String,
    pub stamp: String,
}

#[tauri::command]
pub fn read_master(world: String, file: String) -> Result<MasterText, String> {
    check_file_name(&file)?;
    let path = safe_path(&masters_dir(&world), &file)?;
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let stamp = stamp_of(&bytes);
    let text = String::from_utf8(bytes).map_err(|e| e.to_string())?;
    Ok(MasterText { text, stamp })
}

#[derive(Serialize, Debug)]
pub struct WriteResult {
    pub ok: bool,
    pub stamp: String,
}

/// Writes the text the client formatted (`utils/tiledJson.js`), after checking it is a map and
/// that the file on disk is still the version the client read.
#[tauri::command]
pub fn write_master(world: String, file: String, text: String, stamp: String) -> Result<WriteResult, String> {
    check_file_name(&file)?;
    let path = safe_path(&masters_dir(&world), &file)?;
    let map: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if !is_tiled_map(&map) {
        return Err("not a Tiled map".into());
    }
    let on_disk = fs::read(&path).map_err(|e| e.to_string())?;
    if stamp_of(&on_disk) != stamp {
        return Err(format!("{} changed on disk since it was opened. Reload it before saving.", file));
    }
    fs::write(&path, text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(WriteResult { ok: true, stamp: stamp_of(text.as_bytes()) })
}

#[tauri::command]
pub fn get_master_tilesets(world: String, file: String) -> Result<Vec<TilesetInfo>, String> {
    check_file_name(&file)?;
    safe_path(&masters_dir(&world), &file)?;
    tilesets_for(&resolve_lexical(&masters_dir(&world), &file))
}

// ── Rebuild hook ────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct RebuildResult {
    pub ran: bool,
    pub ok: bool,
    pub code: Option<i32>,
    pub log: String,
}

/// The interpreter inside a python-build-standalone `python/` folder.
fn python_in(dir: &Path) -> PathBuf {
    if cfg!(windows) { dir.join("python.exe") } else { dir.join("bin").join("python3") }
}

/// Python for the map pipeline, first found of: `WORLDEDITOR_PYTHON`; the bundled runtime in the
/// app's resources (`python/`); a `python/` folder next to the executable (the Windows exe is
/// copied without an installer); `python3` / `python` on the PATH.
fn find_python(app: &tauri::AppHandle) -> String {
    if let Ok(p) = std::env::var("WORLDEDITOR_PYTHON") {
        if !p.is_empty() {
            return p;
        }
    }
    let mut dirs = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        dirs.push(res.join("python"));
    }
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)) {
        dirs.push(exe_dir.join("python"));
    }
    for d in dirs {
        let py = python_in(&d);
        if py.is_file() {
            return py.to_string_lossy().to_string();
        }
    }
    if cfg!(windows) { "python".into() } else { "python3".into() }
}

/// Master files the map pipeline builds from: <name>.json, <name>_inside.json, <name>_dungeons.json.
const PIPELINE_SUFFIXES: [&str; 3] = ["", "_inside", "_dungeons"];

/// Why a saved master needs no pipeline run, or None when `update_maps.py <world>` should run.
/// Err when the world's mapbuild.json can't be read.
fn not_built_reason(worlds: &Path, world: &str, file: &str) -> Result<Option<String>, String> {
    let config = worlds.join(world).join("master").join("maps").join("mapbuild.json");
    if !config.is_file() {
        return Ok(Some(format!(
            "{} has no map pipeline (master/maps/mapbuild.json): no maps are generated from {}.",
            world, file
        )));
    }
    let parsed: Value = fs::read_to_string(&config)
        .map_err(|e| e.to_string())
        .and_then(|t| serde_json::from_str(&t).map_err(|e| e.to_string()))
        .map_err(|e| format!("{}/master/maps/mapbuild.json: {}", world, e))?;
    let name = parsed["name"].as_str().ok_or_else(|| format!("{}/master/maps/mapbuild.json has no name", world))?;
    let built: Vec<String> = PIPELINE_SUFFIXES.iter().map(|s| format!("{}{}.json", name, s)).collect();
    if built.iter().any(|b| b == file) {
        return Ok(None);
    }
    Ok(Some(format!(
        "{}'s map pipeline builds from {}, not {}: no maps were regenerated.",
        world,
        built.join(", "),
        file
    )))
}

fn run_pipeline(python: String, world: String, file: String) -> RebuildResult {
    let worlds = worlds_dir();
    let failed = |log: String| RebuildResult { ran: false, ok: false, code: None, log };
    match not_built_reason(&worlds, &world, &file) {
        Err(e) => return failed(e),
        Ok(Some(reason)) => return RebuildResult { ran: false, ok: true, code: None, log: reason },
        Ok(None) => {}
    }
    let script = worlds.join("_mapbuild").join("update_maps.py");
    if !script.is_file() {
        return failed(format!("{} not found.", script.display()));
    }
    let root = worlds.parent().map(Path::to_path_buf).unwrap_or_else(|| worlds.clone());
    let mut cmd = Command::new(&python);
    cmd.arg(&script).arg(&world);
    cmd.current_dir(&root)
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUNBUFFERED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashing up
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return RebuildResult { ran: false, ok: false, code: None, log: format!("Could not start {}: {}", python, e) };
        }
    };
    let drain = |mut r: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = r.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).to_string()
        })
    };
    let out = drain(Box::new(child.stdout.take().unwrap()));
    let err = drain(Box::new(child.stderr.take().unwrap()));
    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if started.elapsed() > REBUILD_TIMEOUT => {
                let _ = child.kill();
                timed_out = true;
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => break None,
        }
    };
    let mut log = out.join().unwrap_or_default();
    let stderr = err.join().unwrap_or_default();
    if !stderr.is_empty() {
        if !log.is_empty() && !log.ends_with('\n') {
            log.push('\n');
        }
        log.push_str(&stderr);
    }
    if timed_out {
        log.push_str(&format!("\nTimed out after {}s.", REBUILD_TIMEOUT.as_secs()));
    }
    let code = status.and_then(|s| s.code());
    RebuildResult { ran: true, ok: code == Some(0), code, log }
}

/// After `file` (a master of `world`) was saved, runs `worlds/_mapbuild/update_maps.py <world>` (every stage,
/// then postBuild) from the project root, off the UI thread (see docs/master-maps.md). A master the
/// pipeline doesn't build from is not an error: `ran` is false and `ok` true.
#[tauri::command]
pub async fn rebuild_master(app: tauri::AppHandle, world: String, file: String) -> Result<RebuildResult, String> {
    check_file_name(&file)?;
    if world.contains(['/', '\\']) || world.starts_with('.') {
        return Err("Bad world name".into());
    }
    let python = find_python(&app);
    tauri::async_runtime::spawn_blocking(move || run_pipeline(python, world, file))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Debug builds read worldeditor/worlds: Kanto's masters and their zones.
    #[test]
    fn kanto_masters_are_listed_with_zones() {
        let masters = list_masters("kanto".into()).unwrap();
        let names: Vec<_> = masters.iter().map(|m| m.file.as_str()).collect();
        assert!(names.contains(&"kanto.json"), "{:?}", names);
        assert!(!names.contains(&"gid_map.json"), "{:?}", names);
        let kanto = masters.iter().find(|m| m.file == "kanto.json").unwrap();
        assert!(kanto.zones.iter().any(|z| z.name == "PalletTown"));
    }

    #[test]
    fn master_reads_and_refuses_a_stale_save() {
        let m = read_master("kanto".into(), "kanto_inside.json".into()).unwrap();
        assert!(!m.text.is_empty());
        let err = write_master("kanto".into(), "kanto_inside.json".into(), m.text, "stale".into()).unwrap_err();
        assert!(err.contains("changed on disk"), "{}", err);
        assert!(read_master("kanto".into(), "../maps/pallet.json".into()).is_err());
        assert!(get_master_tilesets("kanto".into(), "kanto.json".into()).unwrap().iter().all(|t| t.error.is_none()));
    }

    #[test]
    fn only_pipeline_masters_are_rebuilt() {
        let worlds = worlds_dir();
        for f in ["kanto.json", "kanto_inside.json", "kanto_dungeons.json"] {
            assert_eq!(not_built_reason(&worlds, "kanto", f), Ok(None), "{}", f);
        }
        assert!(not_built_reason(&worlds, "kanto", "other.json").unwrap().is_some());
        // Johto's master is built by its own script; nothing is generated from it.
        assert!(not_built_reason(&worlds, "johto", "johto.json").unwrap().unwrap().contains("no map pipeline"));
    }
}
