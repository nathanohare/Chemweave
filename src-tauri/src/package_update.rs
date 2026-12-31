// Updating a copy installed from the .rpm or the .deb. The updater's own way runs `rpm -U` or
// `dpkg -i`. Newer Fedora versions (45 on) refuse the first for a package without an OpenPGP
// signature, neither brings in anything new the app needs, and a password window that is closed is
// followed by a second one. The system's package manager, dnf or apt, takes a package file the
// person chose to install and leaves the system's settings as they are. So where there is one, the
// downloaded package (its signature checked against the app's own key by the updater) is handed to
// it, and the password is asked for once. Elsewhere (openSUSE, say) the updater installs it as before.

use std::path::{Path, PathBuf};
use tauri::utils::config::BundleType;

/// A kind of package, and the program that installs it.
struct Kind {
    ending: &'static str,
    /// What every such file starts with.
    start: &'static [u8],
    program: &'static str,
    name: &'static str,
}

/// Runs a program as the administrator, once the system's own window has asked for the password.
const PKEXEC: &str = "/usr/bin/pkexec";
const RPM: Kind = Kind { ending: "rpm", start: &[0xed, 0xab, 0xee, 0xdb], program: "/usr/bin/dnf", name: "dnf" };
const DEB: Kind = Kind { ending: "deb", start: b"!<arch>\n", program: "/usr/bin/apt-get", name: "apt" };

fn kind_of(bundle: Option<BundleType>) -> Option<&'static Kind> {
    match bundle {
        Some(BundleType::Rpm) => Some(&RPM),
        Some(BundleType::Deb) => Some(&DEB),
        _ => None,
    }
}

/// How this copy was installed, when that was from a package whose program is on this system.
fn kind() -> Option<&'static Kind> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    kind_of(tauri::utils::platform::bundle_type()).filter(|k| Path::new(k.program).exists() && Path::new(PKEXEC).exists())
}

/// Whether this copy updates through the system's package manager.
#[tauri::command]
pub fn updates_as_package() -> bool {
    kind().is_some()
}

/// Install the downloaded package. (Reasons are said after "The update didn't install: ":
/// lowercase, no full stop.)
#[cfg_attr(mobile, allow(dead_code))]
pub fn install(package: &[u8]) -> Result<(), String> {
    let kind = kind().ok_or("this copy was not installed from a package")?;
    if !package.starts_with(kind.start) {
        return Err(format!("the download is not a .{} package", kind.ending));
    }
    // (Fedora Silverblue and the like: the system can't be changed while it runs)
    if Path::new("/run/ostree-booted").exists() {
        return Err("this system installs packages with rpm-ostree. Download the new .rpm and install it that way".into());
    }
    let folder = save(package, &format!("chemweave-update.{}", kind.ending)).map_err(|e| format!("the download could not be saved ({e})"))?;
    let result = run(kind, &folder);
    let _ = std::fs::remove_dir_all(&folder);
    result
}

fn run(kind: &Kind, folder: &Path) -> Result<(), String> {
    // (into a file, not a pipe: closing the app meanwhile must not break the installation off)
    let said = folder.join("messages.txt");
    let messages = std::fs::File::create(&said).map_err(|e| format!("the download could not be saved ({e})"))?;
    let status = std::process::Command::new(PKEXEC)
        .args([kind.program, "install", "-y"])
        .arg(folder.join(format!("chemweave-update.{}", kind.ending)))
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(messages)
        .status()
        .map_err(|e| format!("the system’s password window could not be opened ({e})"))?;
    outcome(kind.name, status.code(), &String::from_utf8_lossy(&std::fs::read(&said).unwrap_or_default()))
}

/// What pkexec's exit code means: 126 when the person closed the password window, 127 when they
/// were not allowed (or no window could be shown), and otherwise the package manager's own.
fn outcome(name: &str, code: Option<i32>, said: &str) -> Result<(), String> {
    match code {
        Some(0) => Ok(()),
        Some(126) => Err("the password window was closed".into()),
        Some(127) => Err("the system did not give permission, or could not show its password window".into()),
        _ => Err(format!("{name} could not install it ({})", reason(said))),
    }
}

/// The line that says what went wrong: dnf and apt end with hints for the command line, so the
/// first line that names a problem comes before the last one.
fn reason(said: &str) -> &str {
    let lines = || said.lines().map(str::trim).filter(|l| !l.is_empty());
    ["Problem:", "E:", "Error", "Failed"]
        .iter()
        .find_map(|start| lines().find(|l| l.starts_with(start)))
        .or_else(|| lines().last())
        .unwrap_or("no reason given")
        .trim_end_matches(['.', ':'])
}

/// Write the package into a new folder that no other person on the computer can open: the
/// temporary folder, or the person's cache folder when that one is full.
fn save(package: &[u8], name: &str) -> std::io::Result<PathBuf> {
    let cache = std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache"));
    let mut failed = std::io::Error::from(std::io::ErrorKind::NotFound);
    // (absolute only: pkexec starts in another folder)
    for base in [Some(std::env::temp_dir()), cache].into_iter().flatten().filter(|b| b.is_absolute()) {
        match private_folder(&base) {
            Ok(folder) => match std::fs::write(folder.join(name), package) {
                Ok(()) => return Ok(folder),
                Err(e) => {
                    let _ = std::fs::remove_dir_all(&folder);
                    failed = e;
                }
            },
            Err(e) => failed = e,
        }
    }
    Err(failed)
}

fn private_folder(base: &Path) -> std::io::Result<PathBuf> {
    let mut last = std::io::Error::from(std::io::ErrorKind::AlreadyExists);
    for n in 0..100 {
        let folder = base.join(format!("chemweave-update-{}-{n}", std::process::id()));
        #[cfg(unix)]
        let made = std::os::unix::fs::DirBuilderExt::mode(&mut std::fs::DirBuilder::new(), 0o700).create(&folder);
        #[cfg(not(unix))]
        let made = std::fs::create_dir(&folder);
        match made {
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
    fn each_kind_of_package_goes_to_its_own_program() {
        assert_eq!(kind_of(Some(BundleType::Rpm)).unwrap().name, "dnf");
        assert_eq!(kind_of(Some(BundleType::Deb)).unwrap().name, "apt");
        assert!(kind_of(Some(BundleType::AppImage)).is_none());
        assert!(kind_of(None).is_none());
        // (a copy that was built here was not installed from a package)
        assert!(!updates_as_package());
        assert!(install(b"anything").is_err());
    }

    #[test]
    fn says_why_an_update_was_not_installed() {
        assert_eq!(outcome("dnf", Some(0), "Warning: skipped OpenPGP checks for 1 package"), Ok(()));
        assert_eq!(outcome("dnf", Some(126), "").unwrap_err(), "the password window was closed");
        assert!(outcome("dnf", Some(127), "").unwrap_err().contains("permission"));
        assert_eq!(outcome("dnf", None, "").unwrap_err(), "dnf could not install it (no reason given)");
    }

    // what dnf 5 (Fedora 45) and apt (Debian 13) print when something the package needs is missing
    #[test]
    fn gives_the_problem_rather_than_the_hint_after_it() {
        let dnf = "Updating and loading repositories:\nRepositories loaded.\nFailed to resolve the transaction:\nProblem: package a requires b, but none of the providers can be installed\n  - conflicting requests\nYou can try to add to command line:\n  --skip-broken to skip uninstallable packages\n";
        assert_eq!(reason(dnf), "Problem: package a requires b, but none of the providers can be installed");
        let apt = "debconf: falling back\nE: Unable to correct problems, you have held broken packages.\nE: The following information may provide additional context:\n      [no choices]\n";
        assert_eq!(reason(apt), "E: Unable to correct problems, you have held broken packages");
        assert_eq!(reason("Repositories loaded.\nsomething else.\n"), "something else");
    }

    #[cfg(unix)]
    #[test]
    fn the_package_waits_in_a_folder_of_its_own() {
        use std::os::unix::fs::PermissionsExt;
        let (a, b) = (save(b"one", "x.rpm").unwrap(), save(b"two", "x.rpm").unwrap());
        assert_ne!(a, b);
        assert_eq!(std::fs::metadata(&a).unwrap().permissions().mode() & 0o777, 0o700);
        assert_eq!(std::fs::read(b.join("x.rpm")).unwrap(), b"two");
        for f in [a, b] {
            std::fs::remove_dir_all(f).unwrap();
        }
    }
}
