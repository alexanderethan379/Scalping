/**
 * Lower-case, strip punctuation and split letters from digits, so that
 * "RTX3080Ti 12GB" and "rtx 3080 ti 12 gb" read the same. The result is
 * padded with spaces so phrases can be found with includes(' x ').
 */
export function normalise(title: string): string {
  const text = title
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return ` ${text} `;
}

export function has(text: string, phrase: string): boolean {
  return text.includes(` ${phrase} `);
}

export function firstPhrase(text: string, phrases: readonly string[]): string | undefined {
  return phrases.find((p) => has(text, p));
}

export function tokens(text: string): string[] {
  return text.trim().split(' ').filter(Boolean);
}
