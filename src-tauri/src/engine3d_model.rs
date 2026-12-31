// The built-in 3-D engine's network run natively (src/engine3d.rs calls it): energies and energy
// gradients of one molecule's shapes. The shapes are shared out over a few copies of the network,
// one thread each, as many small runs side by side finish much sooner than one run on every core.
// Relaxing a shape is done by the page (src/chem/engine3d.ts). No Tauri here, so it can be checked
// on its own.

use crate::engine3d::{Answer, Job};
use ort::environment::Environment;
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Mutex;

/// The network this version of the app was tested with. Any other file is refused.
pub const SHA256: &str = "b70d912519cd3a71af1850635d4ef768c07f05cdab3e1f812ca7a244139c9edd";
/// How many copies of the network run side by side: one core is left for the window.
fn copies() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get()).saturating_sub(1).clamp(1, 8)
}

pub struct Engine {
    runs: Vec<Mutex<Session>>,
}

fn session(env: &Environment, bytes: &[u8]) -> Result<Session, String> {
    let err = |e: String| format!("The 3-D engine could not be loaded: {e}");
    Session::builder(env)
        .map_err(|e| err(e.to_string()))?
        .with_optimization_level(GraphOptimizationLevel::All)
        .map_err(|e| err(e.to_string()))?
        .with_intra_threads(1)
        .map_err(|e| err(e.to_string()))?
        .commit_from_memory(bytes)
        .map_err(|e| err(e.to_string()))
}

/// The engine's file, if it is the one this version was tested with.
fn checked(path: &Path) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(path).map_err(|_| format!("This copy of the app has no 3-D engine (in {}).", path.display()))?;
    let sum: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if sum != SHA256 {
        return Err(format!("The 3-D engine's file ({}) is damaged or from another version.", path.display()));
    }
    Ok(bytes)
}

impl Engine {
    pub fn load(env: &Environment, path: &Path) -> Result<Engine, String> {
        let bytes = checked(path)?;
        let runs = (0..copies()).map(|_| session(env, &bytes).map(Mutex::new)).collect::<Result<_, _>>()?;
        Ok(Engine { runs })
    }

    /// Every shape's energy and gradient. Safe to call from several threads at once.
    pub fn run(&self, job: &Job) -> Result<Answer, String> {
        job.check()?;
        let next = std::sync::atomic::AtomicUsize::new(0);
        let done: Mutex<Vec<Option<(f64, Vec<f32>)>>> = Mutex::new(vec![None; job.shapes.len()]);
        let work = || -> Result<(), String> {
            loop {
                let k = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let Some(shape) = job.shapes.get(k) else { return Ok(()) };
                let got = self.one(job, shape)?;
                done.lock().unwrap_or_else(|p| p.into_inner())[k] = Some(got);
            }
        };
        let threads = self.runs.len().min(job.shapes.len());
        if threads == 1 {
            work()?;
        } else {
            std::thread::scope(|s| {
                let all: Vec<_> = (0..threads).map(|_| s.spawn(work)).collect();
                all.into_iter().try_for_each(|t| t.join().map_err(|_| "The 3-D engine stopped.".to_string())?)
            })?;
        }
        let mut out = Answer { energies: vec![], gradients: vec![] };
        for got in done.into_inner().unwrap_or_else(|p| p.into_inner()) {
            let (e, g) = got.ok_or("The 3-D engine left a shape out.")?;
            out.energies.push(e);
            out.gradients.push(g);
        }
        Ok(out)
    }

    /// One shape on a copy that is free, or else on the first to be.
    fn one(&self, job: &Job, shape: &[f32]) -> Result<(f64, Vec<f32>), String> {
        static TURN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let mut run = match self.runs.iter().find_map(|r| r.try_lock().ok()) {
            Some(r) => r,
            None => {
                let k = TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed) % self.runs.len();
                self.runs[k].lock().unwrap_or_else(|p| p.into_inner())
            }
        };
        let n = job.z.len();
        let err = |e: ort::Error| format!("The 3-D engine failed: {e}");
        let mut eye = vec![0f32; n * n];
        for i in 0..n {
            eye[i * n + i] = 1.0;
        }
        let out = run
            .run(ort::inputs![
                "Z" => Tensor::from_array(([n], job.z.clone())).map_err(err)?,
                "R" => Tensor::from_array(([1usize, n, 3], shape.to_vec())).map_err(err)?,
                "eye" => Tensor::from_array(([n, n], eye)).map_err(err)?,
                "Q" => Tensor::from_array(([1usize], vec![job.charge + 1])).map_err(err)?
            ])
            .map_err(err)?;
        let (_, e) = out.get("E").ok_or("The 3-D engine gave no energy.")?.try_extract_tensor::<f32>().map_err(err)?;
        let (_, f) = out.get("F").ok_or("The 3-D engine gave no forces.")?.try_extract_tensor::<f32>().map_err(err)?;
        let e = *e.first().ok_or("The 3-D engine gave no energy.")? as f64;
        if f.len() != 3 * n || !e.is_finite() || f.iter().any(|v| !v.is_finite()) {
            return Err("The 3-D engine gave an energy that is not a number.".into());
        }
        Ok((e, f.iter().map(|v| -v).collect()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// With the engine's file and ONNX Runtime at hand (they are not in the repository):
    /// CHEMWEAVE_ENGINE3D=engine3d-v1.onnx CHEMWEAVE_ORT=src-tauri/ort cargo test engine3d -- --nocapture
    #[test]
    fn the_gradient_is_the_slope_of_the_energy_and_shapes_keep_their_order() {
        let (Ok(file), Ok(ort)) = (std::env::var("CHEMWEAVE_ENGINE3D"), std::env::var("CHEMWEAVE_ORT")) else { return };
        let env = crate::recognise_native::load_from(Path::new(&ort)).unwrap();
        let engine = Engine::load(&env, Path::new(&file)).unwrap();
        // water, bent and with one O-H stretched step by step
        let water = |x: f32| vec![0.0, 0.0, 0.0, x, 0.0, 0.0, -0.24, 0.93, 0.0];
        let shapes: Vec<Vec<f32>> = (0..40).map(|k| water(0.9 + 0.01 * k as f32)).collect();
        let job = Job { z: vec![8, 1, 1], charge: 0, shapes: shapes.clone() };
        let all = engine.run(&job).unwrap();
        for k in [0usize, 7, 39] {
            let one = engine.run(&Job { z: vec![8, 1, 1], charge: 0, shapes: vec![shapes[k].clone()] }).unwrap();
            assert!((one.energies[0] - all.energies[k]).abs() < 1e-3);
        }
        for k in 1..39 {
            let slope = (all.energies[k + 1] - all.energies[k - 1]) / 0.02;
            assert!((slope - all.gradients[k][3] as f64).abs() < 1.0, "{k}: {slope} and {}", all.gradients[k][3]);
        }
    }

    #[test]
    fn another_file_is_refused() {
        let path = std::env::temp_dir().join("chemweave-not-the-engine.onnx");
        std::fs::write(&path, b"not it").unwrap();
        let e = checked(&path).unwrap_err();
        assert!(e.contains("damaged or from another version"), "{e}");
        let _ = std::fs::remove_file(&path);
        assert!(checked(&path).unwrap_err().starts_with("This copy of the app has no 3-D engine"));
    }
}
