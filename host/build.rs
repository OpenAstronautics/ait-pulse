fn main() {
    println!("cargo:rerun-if-env-changed=PULSE_PRODUCT");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["pulse"])),
    )
    .unwrap();
}
