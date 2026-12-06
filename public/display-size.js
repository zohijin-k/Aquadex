const defaultDisplaySize = 100;

export function normalizeDisplaySize(value) {
  const percent = Number(value ?? defaultDisplaySize);
  return Number.isFinite(percent) ? Math.min(150, Math.max(50, Math.round(percent))) : defaultDisplaySize;
}

export function populationScale(count) {
  return count >= 10 ? .32 : count >= 5 ? .44 : .68;
}
