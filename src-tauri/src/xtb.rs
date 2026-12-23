// The 3-D Model window's third tier: conformers re-optimised with GFN2-xTB, the Grimme group's
// semiempirical method. xtb (https://github.com/grimme-lab/xtb) is free software under the GNU
// LGPL 3.0 or later; it isn't shipped with the app. The person installs it (conda-forge, or the
// project's release builds) and the app runs that program, found on PATH or chosen by them.
//
// Only a program called xtb (xtb.exe on Windows) is ever run, with arguments built here, in a
// folder of its own under the system's temporary folder that is removed afterwards.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(serde::Deserialize)]
pub struct XtbJob {
    /// The xtb program: "xtb" to find it on PATH, or a path to it.
    exe: String,
    /// The conformer as an XYZ file (Å).
    xyz: String,
    charge: i32,
    /// Unpaired electrons.
    uhf: u32,
    /// An implicit solvent (ALPB), such as "water" or "thf"; none for the gas phase.
    solvent: Option<String>,
    /// Optimise the geometry (otherwise a single-point energy).
    opt: bool,
}

#[derive(serde::Serialize)]
pub struct XtbResult {
    /// The optimised geometry as an XYZ file (the input's when not optimising).
    xyz: String,
    /// Total energy, in hartree.
    energy: f64,
}

/// The longest one conformer may take.
const LIMIT: Duration = Duration::from_secs(15 * 60);

static NEXT: AtomicU32 = AtomicU32::new(1);

/// The xtb programs the person has confirmed in a window of the app's own this time, by path and
/// by the file's size and time of last change (see `program_stamp`).
/// A page can write a file called xtb.exe anywhere it can write, so a path the page names is
/// never run until the person has said, natively, that it is the program they chose; a program
/// replaced since (a different size or time) is asked about again.
static APPROVED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// Bumped by Stop (xtb_stop): an xtb started before it is ended, not left to run to the end.
static STOP: AtomicU32 = AtomicU32::new(0);

/// Set when the app is closing (see `close`): an xtb started after that is ended at once.
static CLOSING: AtomicBool = AtomicBool::new(false);

/// How many xtb runs (each with its folder) are not finished and cleaned up yet.
static RUNNING: AtomicU32 = AtomicU32::new(0);

/// Counts a run in RUNNING for as long as it is held, however the run ends.
struct Running;

impl Running {
    fn begin() -> Self {
        RUNNING.fetch_add(1, Ordering::SeqCst);
        Running
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Whether a program path names xtb itself (so no other program can be run through this).
fn is_xtb(exe: &str) -> bool {
    // (split on both kinds of slash, so a Windows path reads the same everywhere)
    let name = exe.rsplit(['/', '\\']).next().unwrap_or("").to_lowercase();
    name == "xtb" || name == "xtb.exe"
}

/// The program file's size and when it last changed, as one piece of text ("missing" when it can't
/// be read: it is then asked about again once it is there).
fn program_stamp(exe: &str) -> String {
    match std::fs::metadata(exe) {
        Ok(m) => {
            let ms = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis());
            format!("{}:{ms}", m.len())
        }
        Err(_) => "missing".to_string(),
    }
}

/// Whether the program may be run: "xtb" (found on PATH) always, a path only once confirmed.
/// `stamp` gives `program_stamp` of the file as it is now: an approval holds for that path and that
/// stamp only. `ask` shows the confirmation (true: the person agreed); it is called at most once
/// per program. The file is looked at again after the window is answered: a program replaced while
/// the window was open was not the one agreed to, so the person is asked about the new one.
fn approve(approved: &Mutex<Option<HashSet<String>>>, exe: &str, stamp: impl Fn() -> String, mut ask: impl FnMut() -> bool) -> Result<(), String> {
    // (a bare name is looked up in PATH's folders only, by program_at, never in the app's own folder
    // or the one it happens to be in)
    if !exe.contains(['/', '\\']) {
        return Ok(());
    }
    for _ in 0..3 {
        let asked_about = stamp();
        let key = format!("{exe}\0{asked_about}");
        if approved.lock().map_err(|e| e.to_string())?.get_or_insert_with(HashSet::new).contains(&key) {
            return Ok(());
        }
        if !ask() {
            return Err("That xtb program was not confirmed, so it was not run. Choose it again and say Run to allow it.".into());
        }
        if stamp() == asked_about {
            approved.lock().map_err(|e| e.to_string())?.get_or_insert_with(HashSet::new).insert(key);
            return Ok(());
        }
    }
    Err("That xtb program kept changing while it was being confirmed, so it was not run.".into())
}

/// Ask in a window of the app's own (not the page) before running an xtb program chosen by path.
fn confirm_path(app: &tauri::AppHandle, exe: &str) -> Result<(), String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    approve(&APPROVED, exe, || program_stamp(exe), || {
        app.dialog()
            .message(format!("Chemweave is about to run this program on your computer:\n\n{exe}\n\nOnly continue if it is the xtb program you chose."))
            .title("Run This xtb Program?")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Run".to_string(), "Cancel".to_string()))
            .blocking_show()
    })
}

/// Whether a charge and a number of unpaired electrons are ones xtb is asked for
/// (unsigned_abs: the most negative charge has no positive twin to compare).
fn in_range(charge: i32, uhf: u32) -> bool {
    uhf <= 20 && charge.unsigned_abs() <= 20
}

/// A folder only this user can enter (a new one: an existing folder, or a link planted by
/// another user in the shared temporary folder, is refused rather than used).
fn make_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    b.create(dir)
}

/// Write the input into the private folder, as a new file only this user can read.
fn write_input(path: &Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(path)?.write_all(text.as_bytes())
}

/// An ALPB solvent name as xtb knows them: letters, digits, commas and hyphens only.
fn safe_solvent(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == ',' || c == '-')
}

/// The total energy (hartree) from xtb's output: the "TOTAL ENERGY ... Eh" line of its summary.
pub fn parse_energy(out: &str) -> Option<f64> {
    out.lines()
        .rev()
        .find(|l| l.contains("TOTAL ENERGY") && l.contains("Eh"))
        // (not "NaN" or "inf", which parse as numbers too: a run that gave those has no energy)
        .and_then(|l| l.split_whitespace().find_map(|w| w.parse::<f64>().ok().filter(|v| v.is_finite())))
}

/// The program to run, as a full path: a bare name looked up in PATH's folders, a path as it is.
fn program_at(exe: &str) -> Result<PathBuf, String> {
    if exe.contains(['/', '\\']) {
        return Ok(PathBuf::from(exe));
    }
    crate::on_path::find(exe).ok_or_else(|| "xtb could not be started: it was not found in the folders on your PATH.".to_string())
}

fn command(exe: &Path) -> Command {
    #[allow(unused_mut)] // (changed only on Windows)
    let mut c = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // no console window flashing up
        c.creation_flags(0x0800_0000);
    }
    c
}

/// What is said when a run is stopped for taking too long: the conformer limit is spoken of as
/// that, a shorter one (the check that the chosen program is xtb) is not.
fn too_long(limit: Duration) -> String {
    if limit >= LIMIT {
        "xtb took more than 15 minutes on one conformer, so it was stopped.".to_string()
    } else {
        "That program didn't answer, so it was stopped.".to_string()
    }
}

/// Whether Stop was pressed since `stop_at` was read from STOP, or the app is closing.
fn stopped_since(stop_at: u32) -> bool {
    STOP.load(Ordering::SeqCst) != stop_at || CLOSING.load(Ordering::SeqCst)
}

/// Runs a command to the end (or the time limit, or Stop, or the app closing), returning its
/// standard output. `stop_at` is STOP as it was when the work was asked for, not when the program
/// starts: a Stop pressed in between (while a window asks about the program) counts, and the
/// program is then not started.
fn run_to_end(mut c: Command, limit: Duration, stop_at: u32) -> Result<String, String> {
    let _running = Running::begin();
    if stopped_since(stop_at) {
        return Err("stopped".into());
    }
    let mut child = c.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("xtb could not be started: {e}"))?;
    // both outputs are read as they come: a pipe nobody reads fills (about 64 KB) and xtb then
    // waits on it until the time limit
    fn read_all<R: std::io::Read + Send + 'static>(from: Option<R>) -> std::thread::JoinHandle<String> {
        std::thread::spawn(move || {
            let mut b = Vec::new();
            if let Some(mut o) = from {
                let _ = o.read_to_end(&mut b);
            }
            // (xtb may write a path or a host name in the computer's own code page, which isn't always
            // UTF-8: such a letter is replaced by U+FFFD, and the rest is kept)
            String::from_utf8_lossy(&b).into_owned()
        })
    }
    let reader = read_all(child.stdout.take());
    let errors = read_all(child.stderr.take());
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let text = reader.join().unwrap_or_default();
                let err = errors.join().unwrap_or_default();
                // (a run that failed is a failure even when it printed an energy before it did)
                if !status.success() {
                    // what xtb said about it: its error output, else the end of its output
                    let said = if err.trim().is_empty() { &text } else { &err };
                    let tail: Vec<&str> = said.lines().rev().take(6).collect();
                    return Err(format!("xtb stopped with an error: {}", tail.into_iter().rev().collect::<Vec<_>>().join(" ").trim()));
                }
                return Ok(text);
            }
            Ok(None) => {
                if stopped_since(stop_at) {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("stopped".into());
                }
                if start.elapsed() > limit {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(too_long(limit));
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(format!("xtb could not be watched: {e}")),
        }
    }
}

/// The version line xtb prints, to check the program chosen is xtb and runs.
#[tauri::command]
pub async fn xtb_version(app: tauri::AppHandle, exe: String) -> Result<String, String> {
    crate::test_copy::refuse("other programs")?;
    let stop_at = STOP.load(Ordering::SeqCst);
    if !is_xtb(&exe) {
        return Err("Choose the xtb program itself (xtb, or xtb.exe on Windows).".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        confirm_path(&app, &exe)?;
        let mut c = command(&program_at(&exe)?);
        c.arg("--version");
        let out = run_to_end(c, Duration::from_secs(30), stop_at)?;
        out.lines()
            .find(|l| l.contains("xtb version"))
            .map(|l| l.trim().trim_matches('*').trim().to_string())
            .ok_or_else(|| "That program didn't say it is xtb.".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Stop: ends any xtb running now, or asked for and not started yet (the 3-D Model window's Stop, or the window closed).
#[tauri::command]
pub fn xtb_stop() {
    STOP.fetch_add(1, Ordering::SeqCst);
}

/// Ends any xtb running now and waits until each is gone and its folder removed, `limit` at most.
fn stop_and_wait(limit: Duration) {
    STOP.fetch_add(1, Ordering::SeqCst);
    let start = Instant::now();
    while RUNNING.load(Ordering::SeqCst) > 0 && start.elapsed() < limit {
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The app is closing: a program it started would go on without it, on every core, and leave its
/// folder behind. (A few seconds at most: a run waiting for an answer in a window can't end now.)
pub fn close() {
    CLOSING.store(true, Ordering::SeqCst);
    stop_and_wait(Duration::from_secs(3));
}

/// Does `work` in a new private folder under the system's temporary folder, removed afterwards.
fn in_own_folder<T>(work: impl FnOnce(&Path) -> Result<T, String>) -> Result<T, String> {
    let _running = Running::begin();
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let dir: PathBuf = std::env::temp_dir().join(format!("chem-illustrator-xtb-{}-{}-{stamp}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    make_private_dir(&dir).map_err(|e| format!("Could not make a private folder for xtb: {e}"))?;
    let result = work(&dir);
    let _ = std::fs::remove_dir_all(&dir);
    result
}

/// One conformer through xtb: optimised (or a single point) at GFN2-xTB.
#[tauri::command]
pub async fn xtb_run(app: tauri::AppHandle, job: XtbJob) -> Result<XtbResult, String> {
    crate::test_copy::refuse("other programs")?;
    let stop_at = STOP.load(Ordering::SeqCst);
    if !is_xtb(&job.exe) {
        return Err("Choose the xtb program itself (xtb, or xtb.exe on Windows).".into());
    }
    if let Some(s) = &job.solvent {
        if !safe_solvent(s) {
            return Err(format!("\"{s}\" isn't a solvent name xtb knows."));
        }
    }
    if !in_range(job.charge, job.uhf) {
        return Err("The charge or number of unpaired electrons is out of range.".into());
    }
    tauri::async_runtime::spawn_blocking(move || run_job(&job, stop_at, || confirm_path(&app, &job.exe)))
        .await
        .map_err(|e| e.to_string())?
}

/// The work of `xtb_run`: `confirm` asks about the program (see `confirm_path`), `stop_at` is as in
/// `run_to_end`.
fn run_job(job: &XtbJob, stop_at: u32, confirm: impl Fn() -> Result<(), String>) -> Result<XtbResult, String> {
    confirm()?;
    let program = program_at(&job.exe)?;
    in_own_folder(|dir| {
        write_input(&dir.join("input.xyz"), &job.xyz).map_err(|e| e.to_string())?;
        let mut c = command(&program);
        c.current_dir(dir).arg("input.xyz").args(["--gfn", "2", "--chrg", &job.charge.to_string(), "--uhf", &job.uhf.to_string()]);
        if job.opt {
            c.args(["--opt", "normal"]);
        }
        if let Some(s) = &job.solvent {
            c.args(["--alpb", s]);
        }
        // every core for each run: the app runs conformers one after another
        c.env("OMP_NUM_THREADS", std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).to_string()).env("OMP_STACKSIZE", "1G");
        // (looked at again just before it starts: the program may have been replaced since it was confirmed)
        confirm()?;
        let out = run_to_end(c, LIMIT, stop_at)?;
        let energy = parse_energy(&out).ok_or_else(|| "xtb finished without an energy.".to_string())?;
        let xyz = if job.opt {
            // (read as the outputs are: its comment line is xtb's own text)
            let b = std::fs::read(dir.join("xtbopt.xyz")).map_err(|_| "xtb finished without an optimized geometry.".to_string())?;
            String::from_utf8_lossy(&b).into_owned()
        } else {
            job.xyz.clone()
        };
        Ok(XtbResult { xyz, energy })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Held by each test that runs a program: Stop ends every run there is, another test's too.
    #[cfg(unix)]
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    #[cfg(unix)]
    fn alone() -> std::sync::MutexGuard<'static, ()> {
        ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// STOP as it is: for a run asked for now.
    #[cfg(unix)]
    fn now() -> u32 {
        STOP.load(Ordering::SeqCst)
    }

    #[test]
    fn only_xtb_runs() {
        assert!(is_xtb("xtb"));
        assert!(is_xtb("/opt/xtb/bin/xtb"));
        assert!(is_xtb("C:\\xtb\\bin\\XTB.EXE"));
        assert!(!is_xtb("/bin/sh"));
        assert!(!is_xtb("xtb-helper"));
        assert!(!is_xtb("cmd.exe"));
    }

    #[test]
    fn a_path_is_run_as_it_is_and_a_name_not_on_path_is_not_run() {
        assert_eq!(program_at("/opt/xtb/bin/xtb"), Ok(PathBuf::from("/opt/xtb/bin/xtb")));
        assert_eq!(program_at("C:\\xtb\\xtb.exe"), Ok(PathBuf::from("C:\\xtb\\xtb.exe")));
        // (the 3-D Model window knows this message by its first words)
        assert!(program_at("ci-no-such-program").unwrap_err().starts_with("xtb could not be started"));
    }

    #[test]
    fn solvent_names() {
        assert!(safe_solvent("water"));
        assert!(safe_solvent("ch2cl2"));
        assert!(!safe_solvent("water; rm -rf /"));
        assert!(!safe_solvent(""));
    }

    #[cfg(unix)]
    #[test]
    fn stop_ends_a_run() {
        let _alone = alone();
        let t = std::thread::spawn(|| {
            let mut c = Command::new("sleep");
            c.arg("30");
            run_to_end(c, Duration::from_secs(60), now())
        });
        std::thread::sleep(Duration::from_millis(300));
        let start = Instant::now();
        xtb_stop();
        assert_eq!(t.join().unwrap(), Err("stopped".to_string()));
        assert!(start.elapsed() < Duration::from_secs(5));
    }

    #[cfg(unix)]
    #[test]
    fn stop_while_the_program_is_being_confirmed_keeps_it_from_starting() {
        use std::os::unix::fs::PermissionsExt;
        let _alone = alone();
        // a stand-in xtb that leaves a file beside itself when it runs
        let dir = std::env::temp_dir().join(format!("ci-xtb-stop-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("xtb");
        std::fs::write(&exe, "#!/bin/sh\ntouch \"$0.ran\"\necho ' | TOTAL ENERGY   -5.07 Eh  |'\n").unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o700)).unwrap();
        let job = XtbJob { exe: exe.to_string_lossy().into_owned(), xyz: "1\n\nHe 0 0 0\n".into(), charge: 0, uhf: 0, solvent: None, opt: false };
        // Stop pressed while the window is open, then Run chosen in it
        let got = run_job(&job, now(), || {
            xtb_stop();
            Ok(())
        });
        assert_eq!(got.map(|r| r.energy), Err("stopped".to_string()));
        assert!(!dir.join("xtb.ran").exists(), "xtb was started after Stop");
        // a refinement asked for after that Stop runs
        assert_eq!(run_job(&job, now(), || Ok(())).map(|r| r.energy), Ok(-5.07));
        assert!(dir.join("xtb.ran").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_program_that_does_not_answer_the_version_check_is_not_blamed_on_a_conformer() {
        let _alone = alone();
        let run = || {
            let mut c = Command::new("sleep");
            c.arg("30");
            run_to_end(c, Duration::from_millis(300), now())
        };
        let got = run();
        assert_eq!(got, Err("That program didn't answer, so it was stopped.".to_string()));
        assert!(too_long(LIMIT).contains("15 minutes"));
    }

    #[cfg(unix)]
    #[test]
    fn much_error_output_does_not_stall_a_run() {
        let _alone = alone();
        // 200 KB on stderr, more than a pipe holds; an unread pipe left this waiting for the limit
        let run = || {
            let mut c = Command::new("sh");
            c.args(["-c", "head -c 200000 /dev/zero | tr '\\0' x >&2; echo done"]);
            run_to_end(c, Duration::from_secs(10), now())
        };
        let start = Instant::now();
        let got = run();
        assert_eq!(got.map(|s| s.trim().to_string()), Ok("done".to_string()));
        assert!(start.elapsed() < Duration::from_secs(5));
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_run_says_what_xtb_wrote_to_its_error_output() {
        let _alone = alone();
        let run = || {
            let mut c = Command::new("sh");
            c.args(["-c", "echo normal output; echo 'abnormal termination of xtb' >&2; exit 1"]);
            run_to_end(c, Duration::from_secs(10), now())
        };
        let got = run();
        assert_eq!(got, Err("xtb stopped with an error: abnormal termination of xtb".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_run_is_a_failure_even_with_an_energy_printed() {
        let _alone = alone();
        let run = || {
            let mut c = Command::new("sh");
            c.args(["-c", "echo '  | TOTAL ENERGY             -5.070544440612 Eh   |'; echo 'FAILED TO CONVERGE' >&2; exit 128"]);
            run_to_end(c, Duration::from_secs(10), now())
        };
        let got = run();
        assert_eq!(got, Err("xtb stopped with an error: FAILED TO CONVERGE".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn closing_the_app_ends_a_run_and_removes_its_folder() {
        let _alone = alone();
        let (tell, told) = std::sync::mpsc::channel();
        let t = std::thread::spawn(move || {
            in_own_folder(|dir| {
                let mut c = Command::new("sh");
                // (the shell becomes the sleep, so the number written is the running program's)
                c.current_dir(dir).args(["-c", "echo $$ > pid; exec sleep 30"]);
                tell.send(dir.to_path_buf()).unwrap();
                run_to_end(c, Duration::from_secs(60), now())
            })
        });
        let dir = told.recv().unwrap();
        let start = Instant::now();
        let pid = loop {
            let text = std::fs::read_to_string(dir.join("pid")).unwrap_or_default();
            if text.ends_with('\n') {
                break text.trim().parse::<i32>().unwrap();
            }
            assert!(start.elapsed() < Duration::from_secs(20), "the program never started");
            std::thread::sleep(Duration::from_millis(20));
        };
        let alive = || unsafe { libc::kill(pid, 0) } == 0;
        assert!(alive() && dir.exists());
        // (what close() does; its flag is for good, so it is not set in a test)
        stop_and_wait(Duration::from_secs(20));
        assert!(!alive(), "xtb still runs after the app closed");
        assert!(!dir.exists(), "its folder is still there");
        assert_eq!(t.join().unwrap(), Err("stopped".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn output_that_is_not_utf8_keeps_the_energy_and_the_reason() {
        let _alone = alone();
        // \351 is an accented e in Latin-1 and Windows-1252, and no UTF-8 on its own
        let run = |script: &str| {
            let mut c = Command::new("sh");
            c.args(["-c", script]);
            run_to_end(c, Duration::from_secs(10), now())
        };
        let out = run(r"printf 'program call: caf\351/xtb\n | TOTAL ENERGY   -5.07 Eh  |\n'").unwrap();
        assert_eq!(parse_energy(&out), Some(-5.07));
        let err = run(r"printf 'caf\351: abnormal termination of xtb\n' >&2; exit 1").unwrap_err();
        assert!(err.contains("abnormal termination of xtb"), "{err}");
    }

    #[test]
    fn an_energy_that_is_not_a_number_is_no_energy() {
        assert_eq!(parse_energy("  | TOTAL ENERGY               NaN Eh   |\n"), None);
        assert_eq!(parse_energy("  | TOTAL ENERGY               inf Eh   |\n"), None);
        assert_eq!(parse_energy("  | TOTAL ENERGY             -5.07 Eh   |\n"), Some(-5.07));
    }

    #[test]
    fn the_most_negative_charge_is_out_of_range_not_overflowed() {
        assert!(in_range(0, 0) && in_range(-20, 20) && in_range(20, 0));
        assert!(!in_range(21, 0) && !in_range(-21, 0) && !in_range(0, 21));
        assert!(!in_range(i32::MIN, 0), "i32::MIN.abs() wraps to a negative number and passed the old check");
        assert!(!in_range(i32::MAX, 0));
    }

    #[test]
    fn a_path_is_run_only_once_confirmed() {
        let approved = Mutex::new(None);
        let mut asked = 0;
        let st = |s: &'static str| move || s.to_string();
        // on PATH: no question
        assert!(approve(&approved, "xtb", st("1:1"), || { asked += 1; false }).is_ok());
        assert_eq!(asked, 0);
        // a path the page named: asked, and a "no" is final for that try
        assert!(approve(&approved, "/tmp/x/xtb", st("1:1"), || { asked += 1; false }).is_err());
        assert!(approve(&approved, "/tmp/x/xtb", st("1:1"), || { asked += 1; false }).is_err());
        assert_eq!(asked, 2);
        // a "yes" is remembered for that path only
        assert!(approve(&approved, "/tmp/x/xtb", st("1:1"), || { asked += 1; true }).is_ok());
        assert!(approve(&approved, "/tmp/x/xtb", st("1:1"), || panic!("asked twice")).is_ok());
        assert!(approve(&approved, "/tmp/y/xtb", st("1:1"), || { asked += 1; false }).is_err());
        // the same path with another size or time (the program was replaced): asked again
        assert!(approve(&approved, "/tmp/x/xtb", st("2:1"), || { asked += 1; false }).is_err());
        assert!(approve(&approved, "/tmp/x/xtb", st("1:2"), || { asked += 1; false }).is_err());
        assert!(approve(&approved, "/tmp/x/xtb", st("1:1"), || panic!("asked again for the same program")).is_ok());
        // a folder that merely has xtb.exe in its name is still a path
        assert!(approve(&approved, "./xtb.exe", st("1:1"), || false).is_err());
        assert!(approve(&approved, ".\\xtb.exe", st("1:1"), || false).is_err());
    }

    #[test]
    fn a_program_replaced_while_the_window_was_open_is_asked_about_again() {
        let approved = Mutex::new(None);
        let now = std::cell::RefCell::new("1:1".to_string());
        let mut asked = 0;
        // the program is replaced while the first window is open: "yes" was to the old one, so a second window asks
        let r = approve(&approved, "/tmp/z/xtb", || now.borrow().clone(), || {
            asked += 1;
            if asked == 1 { *now.borrow_mut() = "9:9".into(); }
            true
        });
        assert!(r.is_ok());
        assert_eq!(asked, 2);
        // what was agreed to is the program now there, and only that
        assert!(approve(&approved, "/tmp/z/xtb", || "9:9".to_string(), || panic!("asked again")).is_ok());
        assert!(approve(&approved, "/tmp/z/xtb", || "1:1".to_string(), || false).is_err());
        // a program that never stops changing is not run
        let n = std::cell::Cell::new(0);
        let r = approve(&approved, "/tmp/w/xtb", || { n.set(n.get() + 1); format!("{}:0", n.get()) }, || true);
        assert!(r.is_err());
    }

    #[test]
    fn a_program_replaced_in_place_has_another_stamp() {
        let dir = std::env::temp_dir().join(format!("ci-xtb-stamp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("xtb");
        let path = exe.to_string_lossy().into_owned();
        assert_eq!(program_stamp(&path), "missing");
        std::fs::write(&exe, b"first").unwrap();
        let first = program_stamp(&path);
        assert_eq!(first, program_stamp(&path));
        std::fs::write(&exe, b"a longer program").unwrap();
        assert_ne!(first, program_stamp(&path));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_working_folder_is_new_and_private() {
        let dir = std::env::temp_dir().join(format!("ci-xtb-private-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        make_private_dir(&dir).unwrap();
        // already there (or a link someone put there): refused, not used
        assert!(make_private_dir(&dir).is_err());
        write_input(&dir.join("input.xyz"), "3\n\n").unwrap();
        assert!(write_input(&dir.join("input.xyz"), "x").is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777, 0o700);
            assert_eq!(std::fs::metadata(dir.join("input.xyz")).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn energy_from_the_summary() {
        let out = "  | TOTAL ENERGY             -5.070544440612 Eh   |\n  | GRADIENT NORM               0.000146 Eh/α |\n";
        assert_eq!(parse_energy(out), Some(-5.070544440612));
        assert_eq!(parse_energy("nothing here"), None);
    }
}
