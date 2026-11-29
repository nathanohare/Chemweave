// Prevents an extra console window on Windows in release builds. Do not remove.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    nouveau_safe_rendering();
    chem_illustrator_lib::run();
}

/// On NVIDIA cards run by the open-source nouveau driver, a maximized window at 4K faulted the
/// GPU inside the desktop's compositor and took the whole desktop down (GTX 970, KDE Plasma,
/// Wayland). Turning off only WebKitGTK's buffer sharing (WEBKIT_DMABUF_RENDERER_FORCE_SHM) did not
/// stop it; turning off its DMA-BUF renderer did. That makes WebKitGTK draw without the GPU, slower
/// but safe, so it applies only when nouveau drives the screen (not an idle second card).
/// Someone who has set the variable keeps their choice (0 turns the GPU path back on).
/// Must run before any thread starts (setting the environment is not thread-safe).
#[cfg(target_os = "linux")]
fn nouveau_safe_rendering() {
    const VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    if std::env::var_os(VAR).is_none() && nouveau_drives_screen(std::path::Path::new("/sys/class/drm")) {
        // (first thing in main, before any other thread exists)
        std::env::set_var(VAR, "1");
    }
}

/// Whether the GPU the system booted on (its boot_vga is 1) is run by nouveau. `drm` is
/// /sys/class/drm, or a stand-in in the tests.
#[cfg(target_os = "linux")]
fn nouveau_drives_screen(drm: &std::path::Path) -> bool {
    std::fs::read_dir(drm).into_iter().flatten().flatten().any(|e| {
        let dev = e.path().join("device");
        e.file_name().to_string_lossy().starts_with("renderD")
            && std::fs::read_to_string(dev.join("boot_vga")).is_ok_and(|v| v.trim() == "1")
            && std::fs::read_link(dev.join("driver")).is_ok_and(|d| d.file_name().is_some_and(|n| n == "nouveau"))
    })
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::nouveau_drives_screen;
    use std::os::unix::fs::symlink;

    /// A stand-in /sys/class/drm laid out as sysfs does: renderD<n>/device points at the card,
    /// whose driver link names its driver and whose boot_vga says whether it drives the screen.
    fn drm(name: &str, cards: &[(&str, &str)]) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!("cw-drm-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for (i, (driver, boot)) in cards.iter().enumerate() {
            let card = root.join(format!("pci{i}"));
            let drv = root.join("drivers").join(driver);
            let node = root.join(format!("renderD{}", 128 + i));
            std::fs::create_dir_all(&card).unwrap();
            std::fs::create_dir_all(&drv).unwrap();
            std::fs::create_dir_all(&node).unwrap();
            std::fs::write(card.join("boot_vga"), boot).unwrap();
            symlink(&drv, card.join("driver")).unwrap();
            symlink(&card, node.join("device")).unwrap();
        }
        root
    }

    #[test]
    fn nouveau_on_the_screen() {
        assert!(nouveau_drives_screen(&drm("on", &[("nouveau", "1\n")])));
    }

    #[test]
    fn other_drivers_and_idle_second_cards_are_left_alone() {
        assert!(!nouveau_drives_screen(&drm("nvidia", &[("nvidia", "1\n")])));
        assert!(!nouveau_drives_screen(&drm("hybrid", &[("i915", "1\n"), ("nouveau", "0\n")])));
        assert!(!nouveau_drives_screen(std::path::Path::new("/no/such/drm")));
    }
}
