// Updating a copy installed from the .rpm. The updater's own way runs `rpm -U`, which newer Fedora
// versions (45 on) refuse for a package without an OpenPGP signature. The system's package manager,
// dnf, takes a package file the person chose to install, brings what the new version needs with it,
// and leaves the system's settings as they are. So where there is dnf, the downloaded package (its
// signature checked against the app's own key by the updater) is handed to dnf, which asks for the
// password once. Elsewhere (openSUSE, say) the updater installs it as before.

use std::path::{Path, PathBuf};

const DNF: &str = "/usr/bin/dnf";

/// Whether this copy was installed from the .rpm, on a system with dnf.
#[tauri::command]
pub fn updates_with_dnf() -> bool {
    cfg!(target_os = "linux") && matches!(tauri::utils::platform::bundle_type(), Some(tauri::utils::config::BundleType::Rpm)) && Path::new(DNF).exists()
}

/// Install the downloaded package. (Reasons are said after "The update didn't install: ":
/// lowercase, no full stop.)
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn install(package: &[u8]) -> Result<(), String> {
    let folder = private_folder().map_err(|e| format!("no temporary folder could be made ({e})"))?;
    let file = folder.join("chemweave-update.rpm");
    let result = std::fs::write(&file, package).map_err(|e| format!("the download could not be saved ({e})")).and_then(|()| {
        // (pkexec shows the system's own password window)
        let out = std::process::Command::new("pkexec")
            .args([DNF, "install", "-y"])
            .arg(&file)
            .stdin(std::process::Stdio::null())
            .output()
            .map_err(|e| format!("the system's password window could not be opened ({e})"))?;
        outcome(out.status.code(), &String::from_utf8_lossy(&out.stderr))
    });
    let _ = std::fs::remove_dir_all(&folder);
    result
}

/// What pkexec's exit code means: 126 when the person closed the password window, 127 when they
/// were not allowed (or no window could be shown), and otherwise dnf's own.
fn outcome(code: Option<i32>, said: &str) -> Result<(), String> {
    match code {
        Some(0) => Ok(()),
        Some(126) => Err("the password window was closed".into()),
        Some(127) => Err("the system did not give permission to install it".into()),
        _ => {
            let last = said.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("no reason given").trim_end_matches('.');
            Err(format!("dnf could not install it ({last})"))
        }
    }
}

/// A new folder that only this person can open, so nothing else can change the package between
/// its check and its installation.
fn private_folder() -> std::io::Result<PathBuf> {
    let base = std::env::temp_dir();
    let mut last = std::io::Error::from(std::io::ErrorKind::AlreadyExists);
    for n in 0..100 {
        let folder = base.join(format!("chemweave-update-{}-{n}", std::process::id()));
        let mut make = std::fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700);
        match make.create(&folder) {
            Ok(()) => return Ok(folder),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => last = e,
            Err(e) => return Err(e),
        }
    }
    Err(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_why_an_update_was_not_installed() {
        assert_eq!(outcome(Some(0), "warning: something"), Ok(()));
        assert_eq!(outcome(Some(126), "").unwrap_err(), "the password window was closed");
        assert!(outcome(Some(127), "").unwrap_err().contains("permission"));
        assert_eq!(outcome(Some(1), "Updating\nFailed to resolve the transaction.\n\n").unwrap_err(), "dnf could not install it (Failed to resolve the transaction)");
        assert_eq!(outcome(None, "").unwrap_err(), "dnf could not install it (no reason given)");
    }

    #[test]
    fn a_copy_not_installed_from_the_rpm_does_not_use_dnf() {
        assert!(!updates_with_dnf());
    }

    #[cfg(unix)]
    #[test]
    fn the_package_waits_in_a_folder_of_its_own() {
        use std::os::unix::fs::PermissionsExt;
        let (a, b) = (private_folder().unwrap(), private_folder().unwrap());
        assert_ne!(a, b);
        assert_eq!(std::fs::metadata(&a).unwrap().permissions().mode() & 0o777, 0o700);
        for f in [a, b] {
            std::fs::remove_dir(f).unwrap();
        }
    }
}
