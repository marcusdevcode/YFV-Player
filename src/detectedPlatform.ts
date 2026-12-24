/** Which system the app runs on. Some window features exist only on macOS. */
export const IS_MAC = navigator.userAgent.includes("Mac");

// For styles that differ by system (src/styles.css).
document.documentElement.dataset.platform = IS_MAC ? "mac" : "other";
