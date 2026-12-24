/** Smallest and largest size of the window, in points (macOS). A maximum of 0 means no limit. The "window" part of the general settings. */
export interface WindowSizeLimits {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

/** The same values as in src-tauri/src/window_geometry.rs, which applies them to the window. */
export const DEFAULT_WINDOW_LIMITS: WindowSizeLimits = { minWidth: 600, minHeight: 400, maxWidth: 0, maxHeight: 0 };
const LOWEST_MINIMUM = { width: 320, height: 240 };

/** A minimum is never below the lowest one, and a maximum never below its minimum. */
export function checkedWindowLimits(limits: WindowSizeLimits): WindowSizeLimits {
  const whole = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  const minWidth = Math.max(LOWEST_MINIMUM.width, whole(limits.minWidth));
  const minHeight = Math.max(LOWEST_MINIMUM.height, whole(limits.minHeight));
  const maximum = (v: number, min: number) => (whole(v) > 0 ? Math.max(min, whole(v)) : 0);
  return { minWidth, minHeight, maxWidth: maximum(limits.maxWidth, minWidth), maxHeight: maximum(limits.maxHeight, minHeight) };
}
