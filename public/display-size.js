const defaultDisplaySize = 100;

export function normalizeDisplaySize(value) {
  const percent = Number(value ?? defaultDisplaySize);
  return Number.isFinite(percent) ? Math.min(150, Math.max(50, Math.round(percent))) : defaultDisplaySize;
}

// Every specimen is drawn at one scale whatever the number in its tank, so the size set for it keeps
// it in proportion to the others, as the specimens are in life.
export const tankScale = .44;
