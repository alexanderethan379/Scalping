/** Round to the nearest penny. The epsilon stops 49.679999... rounding down. */
export function roundPence(value: number): number {
  return Math.round((value + Math.sign(value) * 1e-9) * 100) / 100;
}

/** Round down to the penny, for prices you should not exceed. */
export function floorPence(value: number): number {
  return Math.floor(value * 100 + 1e-6) / 100;
}

export function formatGbp(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}£${Math.abs(value).toFixed(2)}`;
}
