// The built-in 3-D engine (3-D Model ▸ Refine, and the Newman Projection window's energies): a
// small neural network run in the ONNX Runtime the structure reader also uses. Its file,
// engine3d-v1.onnx, is looked for beside the app (engine3d/) and then in the app's data folder
// (engine3d/); a copy of the app without it, or without ONNX Runtime, says so and nothing else changes.

/// The most atoms, and the most shapes in one call (memory grows with atoms squared).
pub const MOST_ATOMS: usize = 150;
pub const MOST_SHAPES: usize = 512;

#[derive(serde::Deserialize)]
pub struct Job {
    /// Atomic numbers.
    pub z: Vec<i64>,
    pub charge: i64,
    /// Each shape: x, y, z of every atom (Å).
    pub shapes: Vec<Vec<f32>>,
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Answer {
    /// kcal/mol, relative to the elements' own reference energies: only differences mean anything.
    pub energies: Vec<f64>,
    /// dE/dx (kcal/mol/Å), as the shapes are laid out.
    pub gradients: Vec<Vec<f32>>,
}

impl Job {
    pub fn check(&self) -> Result<(), String> {
        let n = self.z.len();
        if !(2..=MOST_ATOMS).contains(&n) {
            return Err(format!("The 3-D engine takes 2 to {MOST_ATOMS} atoms, not {n}."));
        }
        if self.z.iter().any(|z| !(1..100).contains(z)) {
            return Err("The 3-D engine was given an atom that is no element it knows.".into());
        }
        if !(-1..=1).contains(&self.charge) {
            return Err("The 3-D engine takes a charge of −1, 0 or +1.".into());
        }
        if self.shapes.is_empty() || self.shapes.len() > MOST_SHAPES {
            return Err(format!("The 3-D engine takes 1 to {MOST_SHAPES} shapes at a time."));
        }
        if self.shapes.iter().any(|s| s.len() != 3 * n || s.iter().any(|v| !v.is_finite())) {
            return Err("The 3-D engine was given a shape with missing positions.".into());
        }
        Ok(())
    }
}

/// Whether the engine can run here: loads it the first time. An error says why not.
#[tauri::command]
pub async fn engine3d_ready(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || desktop::engine(&app).map(|_| ()))
        .await
        .map_err(|e| format!("The 3-D engine stopped: {e}"))?
}

/// The energies and gradients of one molecule's shapes.
#[tauri::command]
pub async fn engine3d_run(app: tauri::AppHandle, job: Job) -> Result<Answer, String> {
    tauri::async_runtime::spawn_blocking(move || desktop::engine(&app)?.run(&job))
        .await
        .map_err(|e| format!("The 3-D engine stopped: {e}"))?
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop {
    use crate::engine3d_model::Engine;
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};
    use tauri::Manager;

    const FILE: &str = "engine3d-v1.onnx";
    /// Kept once loaded. (A failure isn't: the file may be put in place while the app runs.)
    static ENGINE: Mutex<Option<Arc<Engine>>> = Mutex::new(None);

    /// Where the file is: beside the app if it is there, else the app's data folder.
    fn file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
        if let Ok(dir) = app.path().resource_dir() {
            let beside = dir.join("engine3d").join(FILE);
            if beside.is_file() {
                return Ok(beside);
            }
        }
        let root = match crate::portable::settings_folder() {
            Some(dir) => dir.to_path_buf(),
            None => app.path().app_local_data_dir().map_err(|e| format!("No data folder: {e}"))?,
        };
        Ok(root.join("engine3d").join(FILE))
    }

    pub fn engine(app: &tauri::AppHandle) -> Result<Arc<Engine>, String> {
        let mut slot = ENGINE.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(e) = slot.as_ref() {
            return Ok(e.clone());
        }
        let env = crate::recognise_native::runtime(app)?;
        let e = Arc::new(Engine::load(&env, &file(app)?)?);
        *slot = Some(e.clone());
        Ok(e)
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod desktop {
    pub struct Engine;
    impl Engine {
        pub fn run(&self, _: &super::Job) -> Result<super::Answer, String> {
            Err("The 3-D engine is only in the desktop app.".into())
        }
    }
    pub fn engine(_: &tauri::AppHandle) -> Result<Engine, String> {
        Err("The 3-D engine is only in the desktop app.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(n: usize) -> Job {
        Job { z: vec![1; n], charge: 0, shapes: vec![vec![0.0; 3 * n]] }
    }

    #[test]
    fn what_it_cannot_take_is_refused_before_it_runs() {
        assert!(job(2).check().is_ok());
        assert!(job(1).check().is_err());
        assert!(job(MOST_ATOMS + 1).check().is_err());
        assert!(Job { charge: 2, ..job(2) }.check().is_err());
        assert!(Job { z: vec![1, 0], ..job(2) }.check().is_err());
        assert!(Job { shapes: vec![], ..job(2) }.check().is_err());
        assert!(Job { shapes: vec![vec![0.0; 5]], ..job(2) }.check().is_err());
        assert!(Job { shapes: vec![vec![f32::NAN; 6]], ..job(2) }.check().is_err());
    }
}
