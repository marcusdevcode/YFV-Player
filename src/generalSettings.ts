import { invoke } from "@tauri-apps/api/core";
import settingsSchema from "../schemas/settings.schema.json";
import { LOCALES } from "./locales";
import { IS_MAC } from "./detectedPlatform";
import { DEFAULT_WINDOW_LIMITS, checkedWindowLimits, type WindowSizeLimits } from "./windowSizeLimits";
import { validate } from "./jsonSchemaValidator";
import { tr } from "./translate";
import { usePlaylistLibraryStore } from "./store/playlistLibraryStore";
import { usePlayerStore } from "./store/playerStore";
import { useThemeStore } from "./store/themeStore";
import { useInterfaceStore } from "./store/interfaceStore";
import { currentDownloadSettings, useDownloadSettingsStore, type DownloadSettings } from "./store/downloadSettingsStore";

/** The general settings file: settings/settings.json in the app data folder (schemas/settings.schema.json). */
const FILE = "settings";

interface Settings {
  schemaVersion: 1;
  language: string;
  theme: string;
  sidebar: { open: boolean; side: "left" | "right" };
  window: WindowSizeLimits;
  player: { volume: number; muted: boolean; pauseVideoInBackground: boolean };
  downloads: DownloadSettings;
}

function current(): Settings {
  const ui = useInterfaceStore.getState();
  const player = usePlayerStore.getState();
  return {
    schemaVersion: 1,
    language: ui.language,
    theme: useThemeStore.getState().selected,
    sidebar: { open: ui.sidebarOpen, side: ui.sidebarSide },
    window: ui.windowLimits,
    player: { volume: player.volume, muted: player.muted, pauseVideoInBackground: player.pauseVideoInBackground },
    downloads: currentDownloadSettings(),
  };
}

function apply(s: Partial<Settings>) {
  const ui: Record<string, unknown> = {};
  if (s.language && LOCALES[s.language]) ui.language = s.language;
  if (s.sidebar?.open !== undefined) ui.sidebarOpen = s.sidebar.open;
  if (s.sidebar?.side) ui.sidebarSide = s.sidebar.side;
  if (s.window) ui.windowLimits = checkedWindowLimits({ ...DEFAULT_WINDOW_LIMITS, ...s.window });
  useInterfaceStore.setState(ui);
  if (s.player?.volume !== undefined) usePlayerStore.setState({ volume: s.player.volume });
  if (s.player?.muted !== undefined) usePlayerStore.setState({ muted: s.player.muted });
  if (s.player?.pauseVideoInBackground !== undefined) usePlayerStore.setState({ pauseVideoInBackground: s.player.pauseVideoInBackground });
  // The first floating themes were called "experimental" and "experimental-dark".
  const renamedThemes: Record<string, string> = { experimental: "studio", "experimental-dark": "studio-dark" };
  if (s.theme) useThemeStore.setState({ selected: renamedThemes[s.theme] ?? s.theme });
  if (s.downloads) useDownloadSettingsStore.setState(s.downloads);
}

/** The download engine (Rust) needs a few of the settings; it starts the queue once it has them. */
export function sendDownloadEngineConfig() {
  const d = currentDownloadSettings();
  void invoke("downloads_configure", {
    config: { delaySeconds: d.delayBetweenVideos, speedLimitKbps: d.speedLimitKbps, cookiesBrowser: d.cookiesBrowser, autoResume: d.autoResume },
  }).catch(() => {});
}

/** Settings saved by earlier versions (one file per store), so nothing is lost on update. */
async function readOldSettings(): Promise<Partial<Settings>> {
  const old: Partial<Settings> = {};
  const read = async (name: string) => {
    try {
      const text = await invoke<string | null>("settings_get", { name: `${__APP_ID__}:${name}` });
      return text ? (JSON.parse(text).state as Record<string, any>) : null;
    } catch {
      return null;
    }
  };
  const ui = await read("ui");
  if (ui) {
    old.language = ui.language;
    old.sidebar = { open: ui.sidebarOpen ?? true, side: ui.sidebarSide === "right" ? "right" : "left" };
  }
  const player = await read("player");
  if (player && typeof player.volume === "number") old.player = { volume: player.volume, muted: !!player.muted, pauseVideoInBackground: true };
  return old;
}

let writing = false;
let again = false;
async function save() {
  if (writing) {
    again = true;
    return;
  }
  writing = true;
  try {
    do {
      again = false;
      await invoke("settings_set", { name: FILE, value: JSON.stringify(current(), null, 2) });
    } while (again);
  } catch (e) {
    usePlaylistLibraryStore.getState().setNotice(tr("notice.saveFailed", { error: String(e) }));
  } finally {
    writing = false;
  }
}

/** Read the general settings into the stores (English, the system theme and a visible panel if there is no file yet). */
export async function loadSettings(): Promise<void> {
  try {
    const text = await invoke<string | null>("settings_get", { name: FILE });
    if (text) {
      const data = JSON.parse(text);
      const errors = validate(settingsSchema, data);
      if (errors.length) {
        usePlaylistLibraryStore.getState().setNotice(tr("settings.invalidFile", { problems: errors.slice(0, 3).join("; ") }));
      } else {
        apply(data as Settings);
      }
    } else {
      apply(await readOldSettings());
    }
  } catch (e) {
    usePlaylistLibraryStore.getState().setNotice(tr("notice.loadFailed", { error: String(e) }));
  }
}

/** From now on, every change of a general setting is written to the settings file. */
let started = false;
export function startSavingSettings() {
  if (started) return; // React may run the startup effect twice in development
  started = true;
  useInterfaceStore.subscribe((s, p) => {
    const limitsChanged = s.windowLimits !== p.windowLimits;
    // The window itself is handled in Rust (it also reads the limits from the settings file at startup).
    if (limitsChanged && IS_MAC) {
      void invoke("window_set_limits", { limits: s.windowLimits }).catch((e) => usePlaylistLibraryStore.getState().setNotice(String(e)));
    }
    if (limitsChanged || s.language !== p.language || s.sidebarOpen !== p.sidebarOpen || s.sidebarSide !== p.sidebarSide) void save();
  });
  usePlayerStore.subscribe((s, p) => {
    if (s.volume !== p.volume || s.muted !== p.muted || s.pauseVideoInBackground !== p.pauseVideoInBackground) void save();
  });
  useThemeStore.subscribe((s, p) => {
    if (s.selected !== p.selected) void save();
  });
  useDownloadSettingsStore.subscribe(() => {
    void save();
    sendDownloadEngineConfig();
  });
  sendDownloadEngineConfig();
  void save(); // writes the file for the first time (and migrates old settings)
}

const REOPEN_THEMES_KEY = "reopenThemesDialog";

/** True once, right after a reload that was asked to bring the Themes dialog back. */
export function takeReopenThemesRequest(): boolean {
  try {
    const yes = sessionStorage.getItem(REOPEN_THEMES_KEY) === "yes";
    sessionStorage.removeItem(REOPEN_THEMES_KEY);
    return yes;
  } catch {
    return false;
  }
}

/**
 * Write the general settings now, then reload the page. Used after another theme is picked: the web view sometimes refuses to
 * play a video after the whole theme changed under it, and a fresh page does not. The saved settings bring the page back
 * with the new theme, and the open video returns paused at its saved position.
 */
export async function saveSettingsAndReload(options: { reopenThemes?: boolean } = {}): Promise<void> {
  // The Themes dialog closes with the page: remember to open it again once the page is back.
  if (options.reopenThemes) {
    try {
      sessionStorage.setItem(REOPEN_THEMES_KEY, "yes");
    } catch {
      /* the dialog then stays closed after the reload */
    }
  }
  try {
    await invoke("settings_set", { name: FILE, value: JSON.stringify(current(), null, 2) });
  } catch {
    /* a failed save is reported by the normal saving; the reload still happens */
  }
  window.location.reload();
}
