fn main() {
    for entry in std::fs::read_dir("icons").into_iter().flatten() {
        if let Ok(e) = entry {
            println!("cargo:rerun-if-changed={}", e.path().display());
        }
    }
    tauri_build::build()
}
