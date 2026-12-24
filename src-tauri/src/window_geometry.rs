//! macOS: the main window's size and position, remembered between starts (settings/window.json in the app data folder) and kept inside the
//! size limits from the general settings. It is restored here, before the window is shown, so the window never jumps.
//!
//! Sizes and positions are in points, the unit in which all screens share one coordinate system.

use std::fs;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, State, WebviewWindow, WindowEvent};

use crate::app_data;

const DEFAULT_SIZE: (f64, f64) = (1280.0, 800.0);
/// The smallest minimum that can be set, so the window cannot become unusable.
const LOWEST_MINIMUM: (u32, u32) = (320, 240);
/// Stands for "no limit" on a side when only the other side has a maximum.
const UNLIMITED: f64 = 100_000.0;

/// The "window" part of the general settings. A maximum of 0 means no limit.
#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Limits {
    min_width: u32,
    min_height: u32,
    max_width: u32,
    max_height: u32,
}

impl Default for Limits {
    fn default() -> Self {
        Self { min_width: 600, min_height: 400, max_width: 0, max_height: 0 }
    }
}

impl Limits {
    /// A minimum is never below the lowest one, and a maximum never below its minimum.
    fn checked(mut self) -> Self {
        self.min_width = self.min_width.max(LOWEST_MINIMUM.0);
        self.min_height = self.min_height.max(LOWEST_MINIMUM.1);
        if self.max_width > 0 {
            self.max_width = self.max_width.max(self.min_width);
        }
        if self.max_height > 0 {
            self.max_height = self.max_height.max(self.min_height);
        }
        self
    }

    fn min(&self) -> LogicalSize<f64> {
        LogicalSize::new(self.min_width.into(), self.min_height.into())
    }

    fn max(&self) -> Option<LogicalSize<f64>> {
        let side = |v: u32| if v > 0 { f64::from(v) } else { UNLIMITED };
        (self.max_width > 0 || self.max_height > 0).then(|| LogicalSize::new(side(self.max_width), side(self.max_height)))
    }

    fn clamp(&self, (width, height): (f64, f64)) -> (f64, f64) {
        let max = self.max().unwrap_or(LogicalSize::new(UNLIMITED, UNLIMITED));
        let min = self.min();
        (width.min(max.width).max(min.width), height.min(max.height).max(min.height))
    }
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Geometry {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Default)]
struct Inner {
    limits: Limits,
    /// The maximum is taken off while the window is full screen (it would keep it from filling the screen).
    max_lifted: bool,
    /// The last geometry that is not yet written to disk.
    unsaved: Option<Geometry>,
}

#[derive(Default)]
pub struct WindowGeometry(Mutex<Inner>);

fn read_json(app: &AppHandle, name: &str) -> Option<serde_json::Value> {
    let text = fs::read_to_string(app_data::settings_file(app, name).ok()?).ok()?;
    serde_json::from_str(&text).ok()
}

/// Restore the saved size and position, apply the limits, show the window and start following its changes.
pub fn restore_and_show(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let limits = read_json(app, "settings")
        .and_then(|s| serde_json::from_value::<Limits>(s.get("window")?.clone()).ok())
        .unwrap_or_default()
        .checked();
    app.state::<WindowGeometry>().0.lock().unwrap().limits = limits;
    let _ = window.set_min_size(Some(limits.min()));
    let _ = window.set_max_size(limits.max());

    let saved = read_json(app, "window").and_then(|v| serde_json::from_value::<Geometry>(v).ok());
    match saved {
        // A position on a screen that is gone would leave the window out of reach: it is centred then.
        Some(g) if on_a_screen(&window, &g) => {
            // Size first: the position set afterwards is then the final one.
            let (width, height) = limits.clamp((g.width, g.height));
            let _ = window.set_size(LogicalSize::new(width, height));
            let _ = window.set_position(LogicalPosition::new(g.x, g.y));
        }
        saved => set_centred(&window, &limits, saved.map_or(DEFAULT_SIZE, |g| (g.width, g.height))),
    }
    let _ = window.show();
    let _ = window.set_focus();

    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) => {
            follow_full_screen(&handle);
            remember(&handle);
        }
        WindowEvent::Moved(_) => remember(&handle),
        WindowEvent::CloseRequested { .. } => flush(&handle),
        _ => {}
    });
}

/// Whether enough of the window's top edge (where it is dragged) is on one of the screens.
fn on_a_screen(window: &WebviewWindow, g: &Geometry) -> bool {
    window.available_monitors().unwrap_or_default().iter().any(|m| {
        let position = m.position().to_logical::<f64>(m.scale_factor());
        let size = m.size().to_logical::<f64>(m.scale_factor());
        (g.x + g.width).min(position.x + size.width) - g.x.max(position.x) >= 100.0
            && g.y >= position.y - 10.0
            && g.y <= position.y + size.height - 40.0
    })
}

/// Give the window this size (within the limits and the screen) in the middle of its screen.
fn set_centred(window: &WebviewWindow, limits: &Limits, mut size: (f64, f64)) {
    if let Ok(Some(monitor)) = window.current_monitor() {
        let screen = monitor.size().to_logical::<f64>(monitor.scale_factor());
        size = (size.0.min(screen.width), size.1.min(screen.height));
    }
    let (width, height) = limits.clamp(size);
    let _ = window.set_size(LogicalSize::new(width, height));
    let _ = window.center();
}

fn follow_full_screen(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let full = window.is_fullscreen().unwrap_or(false);
    let (limits, lifted) = {
        let state = app.state::<WindowGeometry>();
        let mut inner = state.0.lock().unwrap();
        if inner.limits.max().is_none() || full == inner.max_lifted {
            return;
        }
        inner.max_lifted = full;
        (inner.limits, full)
    };
    let _ = window.set_max_size(if lifted { None } else { limits.max() });
}

/// Note the window's geometry and write it shortly after (a drag sends many events: one write covers them).
fn remember(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    // Full screen and minimized are passing states: the window comes back to what was saved before.
    if window.is_fullscreen().unwrap_or(true) || window.is_minimized().unwrap_or(true) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let (Ok(position), Ok(size), Ok(scale)) = (window.outer_position(), window.inner_size(), window.scale_factor()) else { return };
    let position = position.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    let first = app.state::<WindowGeometry>().0.lock().unwrap().unsaved.replace(Geometry { x: position.x, y: position.y, width: size.width, height: size.height }).is_none();
    if first {
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            flush(&handle);
        });
    }
}

/// Write the noted geometry now, if there is one.
pub fn flush(app: &AppHandle) {
    let Some(state) = app.try_state::<WindowGeometry>() else { return };
    // The lock is held while writing, so two writers cannot mix their temporary files.
    let mut inner = state.0.lock().unwrap();
    let Some(geometry) = inner.unsaved.take() else { return };
    if let (Ok(path), Ok(text)) = (app_data::settings_file(app, "window"), serde_json::to_string(&geometry)) {
        if let Err(e) = app_data::write_atomic(&path, text.as_bytes()) {
            eprintln!("{e}");
        }
    }
}

/// New size limits from the Settings dialog; a window outside them is resized.
#[tauri::command]
pub fn window_set_limits(limits: Limits, window: WebviewWindow, state: State<'_, WindowGeometry>) -> Result<(), String> {
    let limits = limits.checked();
    let full = window.is_fullscreen().map_err(|e| e.to_string())?;
    {
        let mut inner = state.0.lock().unwrap();
        inner.limits = limits;
        inner.max_lifted = full;
    }
    window.set_min_size(Some(limits.min())).map_err(|e| e.to_string())?;
    window.set_max_size(if full { None } else { limits.max() }).map_err(|e| e.to_string())?;
    if !full {
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let size = window.inner_size().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
        let (width, height) = limits.clamp((size.width, size.height));
        if (width, height) != (size.width, size.height) {
            window.set_size(LogicalSize::new(width, height)).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Called just before the page asks for full screen: a maximum size would get in its way.
#[tauri::command]
pub fn window_lift_max_size(window: WebviewWindow, state: State<'_, WindowGeometry>) {
    state.0.lock().unwrap().max_lifted = true;
    let _ = window.set_max_size(None::<LogicalSize<f64>>);
}

/// Settings -> Reset window size: the default size, in the middle of the screen.
#[tauri::command]
pub fn window_reset_size(window: WebviewWindow, state: State<'_, WindowGeometry>) {
    if window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let _ = window.unmaximize();
    let limits = state.0.lock().unwrap().limits;
    set_centred(&window, &limits, DEFAULT_SIZE);
}
