import { invoke } from "@tauri-apps/api/core";
import { useInterfaceStore } from "../store/interfaceStore";
import { usePlayerStore } from "../store/playerStore";
import { useT } from "../translate";
import type { WindowSizeLimits } from "../windowSizeLimits";

const FIELDS = [
  ["minWidth", "settings.window.minWidth"],
  ["minHeight", "settings.window.minHeight"],
  ["maxWidth", "settings.window.maxWidth"],
  ["maxHeight", "settings.window.maxHeight"],
] as const satisfies readonly (readonly [keyof WindowSizeLimits, string])[];

/** Settings -> Window (macOS): the size limits of the window and the button that resets its size. */
export default function WindowSizeSettings() {
  const limits = useInterfaceStore((s) => s.windowLimits);
  const fullscreen = usePlayerStore((s) => s.fullscreen);
  const { t } = useT();

  return (
    <>
      <h3>{t("settings.window")}</h3>
      {FIELDS.map(([key, label]) => (
        <label className="field" key={key}>
          <span>{t(label)}</span>
          {/* Taken over on leaving the field or Enter, so a half-typed number does not resize the window. */}
          <input
            key={limits[key]}
            type="number"
            min={0}
            step={10}
            defaultValue={limits[key]}
            onBlur={(e) => {
              useInterfaceStore.getState().setWindowLimits({ ...limits, [key]: Number(e.target.value) });
              // A corrected value that equals the old one does not redraw the field: show it anyway.
              e.target.value = String(useInterfaceStore.getState().windowLimits[key]);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
      ))}
      <p className="muted">{t("settings.window.hint")}</p>
      <div className="row">
        <button disabled={fullscreen} onClick={() => void invoke("window_reset_size")}>
          {t("settings.window.reset")}
        </button>
      </div>
    </>
  );
}
