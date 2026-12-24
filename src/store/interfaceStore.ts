import { create } from "zustand";
import { DEFAULT_LANGUAGE, LOCALES, defaultSidebarSide, type SidebarSide } from "../locales";
import { DEFAULT_WINDOW_LIMITS, checkedWindowLimits, type WindowSizeLimits } from "../windowSizeLimits";

export type { SidebarSide };

interface InterfaceState {
  /** The playlist panel (badges + track list) is shown. */
  sidebarOpen: boolean;
  /** Which edge of the window the panel sits on; it slides in from and out to that edge. */
  sidebarSide: SidebarSide;
  /** Language code: the name of a file in src/locales. */
  language: string;
  /** Smallest and largest window size (macOS). */
  windowLimits: WindowSizeLimits;
  settingsOpen: boolean;
  /** The Themes dialog (View -> Themes…). */
  themesOpen: boolean;
  /** The download manager (View -> Downloads…). */
  downloadsOpen: boolean;
  toggleSidebar: () => void;
  /** The user places the panel by hand: it stays there (until the language is changed). */
  setSidebarSide: (side: SidebarSide) => void;
  /** Changing the language puts the panel back to that language's default side. */
  setLanguage: (language: string) => void;
  setWindowLimits: (limits: WindowSizeLimits) => void;
  setSettingsOpen: (open: boolean) => void;
  setThemesOpen: (open: boolean) => void;
  setDownloadsOpen: (open: boolean) => void;
}

// Not persisted here: src/generalSettings.ts saves language and panel state in the general settings file.
export const useInterfaceStore = create<InterfaceState>()((set) => ({
  sidebarOpen: true,
  sidebarSide: defaultSidebarSide(DEFAULT_LANGUAGE), // first launch only; afterwards the saved side wins
  language: DEFAULT_LANGUAGE, // English until the user picks another (then it is remembered)
  windowLimits: DEFAULT_WINDOW_LIMITS,
  settingsOpen: false,
  themesOpen: false,
  downloadsOpen: false,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  // Moving it to the other side also opens it, so the change is visible.
  setSidebarSide: (sidebarSide) => set({ sidebarSide, sidebarOpen: true }),
  setLanguage: (language) => {
    if (LOCALES[language]) set({ language, sidebarSide: defaultSidebarSide(language), sidebarOpen: true });
  },
  setWindowLimits: (limits) =>
    set((s) => {
      const next = checkedWindowLimits(limits);
      const same = (Object.keys(next) as (keyof WindowSizeLimits)[]).every((k) => next[k] === s.windowLimits[k]);
      return same ? s : { windowLimits: next };
    }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setThemesOpen: (themesOpen) => set({ themesOpen }),
  setDownloadsOpen: (downloadsOpen) => set({ downloadsOpen }),
}));
