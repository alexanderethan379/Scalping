import { has, firstPhrase, tokens } from './text.ts';

/** VRAM sizes each NVIDIA desktop card was sold with. Used to catch impossible titles and fill in a missing size. */
export const KNOWN_VRAM: Readonly<Record<string, readonly number[]>> = {
  '2060': [6, 12], '2060 super': [8], '2070': [8], '2070 super': [8], '2080': [8], '2080 super': [8], '2080 ti': [11],
  '3050': [6, 8], '3060': [8, 12], '3060 ti': [8], '3070': [8], '3070 ti': [8],
  '3080': [10, 12], '3080 ti': [12], '3090': [24], '3090 ti': [24],
  '4060': [8], '4060 ti': [8, 16], '4070': [12], '4070 super': [12], '4070 ti': [12], '4070 ti super': [16],
  '4080': [16], '4080 super': [16], '4090': [24],
  '5060': [8], '5060 ti': [8, 16], '5070': [12], '5070 ti': [16], '5080': [16], '5090': [32],
};

const MODEL_NUMBERS = new Set(Object.keys(KNOWN_VRAM).map((k) => k.split(' ')[0]));
const VRAM_SIZES = new Set([2, 3, 4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48]);

const LAPTOP_PHRASES = ['laptop', 'notebook', 'mobile', 'max q', 'maxq', 'mxm', 'mobility'];
const AMD_PHRASES = ['radeon', 'rx', 'amd'];
const CPU_PHRASES = ['ryzen', 'intel', 'i 5', 'i 7', 'i 9', 'core i 5', 'core i 7', 'core i 9', 'threadripper', 'xeon'];
const MULTI_PHRASES = ['job lot', 'joblot', 'bundle', 'lot of', 'pair of', 'qty 2', 'quantity 2', 'two cards', '2 cards'];
/** "RTX 3080 x2", "10GB x 2", "2 x RTX 3080". Not "iChill X4" or "Ventus 2X", which are product names. */
const QUANTITY_PATTERNS = [/ (?:\d{4}|ti|super|gb|g) x [2-9] /, / [2-9] x (?:rtx|gtx|geforce|nvidia) /];

export interface GpuParse {
  model?: string;
  variant: string;
  vramGb?: number;
  vramInferred: boolean;
  laptop: boolean;
  /** Reasons a person should check this listing by hand. */
  doubts: string[];
  /** Set when the listing is not a single NVIDIA desktop card we can price. */
  excludedReason?: string;
  notes: string[];
}

export function looksLikeGpu(text: string): boolean {
  if (tokens(text).some((t) => MODEL_NUMBERS.has(t))) return true;
  return ['rtx', 'gtx', 'geforce', 'gpu', 'graphics card', 'video card'].some((p) => has(text, p));
}

function readVariant(words: string[], i: number): string {
  const next = words[i + 1];
  const after = words[i + 2];
  if (next === 'ti' && after === 'super') return 'ti super';
  if (next === 'ti') return 'ti';
  if (next === 'super') return 'super';
  return '';
}

function readVram(words: string[]): number[] {
  const sizes = new Set<number>();
  for (let i = 0; i < words.length - 1; i++) {
    const n = Number(words[i]);
    const unit = words[i + 1];
    if (Number.isInteger(n) && VRAM_SIZES.has(n) && (unit === 'gb' || unit === 'g')) sizes.add(n);
  }
  return [...sizes];
}

export function parseGpu(text: string): GpuParse {
  const words = tokens(text);
  const result: GpuParse = { variant: '', vramInferred: false, laptop: false, doubts: [], notes: [] };

  const laptopHit = firstPhrase(text, LAPTOP_PHRASES);
  if (laptopHit) {
    result.laptop = true;
    result.excludedReason = `Excluded: laptop GPU ("${laptopHit}")`;
    return result;
  }

  const found = new Map<string, string>();
  words.forEach((w, i) => {
    if (MODEL_NUMBERS.has(w)) {
      const variant = readVariant(words, i);
      found.set(`${w}|${variant}`, variant);
    }
  });

  if (found.size === 0) {
    const amd = firstPhrase(text, AMD_PHRASES);
    result.excludedReason = amd ? 'Not tracked: AMD card' : 'Not tracked: no NVIDIA model number in title';
    return result;
  }
  if (found.size > 1) {
    const names = [...found.keys()].map((k) => k.replace('|', ' ').trim().toUpperCase());
    result.doubts.push(`Title names more than one card: ${names.join(', ')}`);
  }

  const [firstKey, firstVariant] = [...found.entries()][0]!;
  result.model = firstKey.split('|')[0]!;
  result.variant = firstVariant;

  // A stray "Ti" or "Super" away from the model number, e.g. "RTX 3080 10GB (not Ti)".
  if (result.variant === '') {
    for (const v of ['ti', 'super']) {
      if (words.includes(v)) result.doubts.push(`"${v}" appears in the title but not next to the model number`);
    }
  }

  const key = result.variant ? `${result.model} ${result.variant}` : result.model;
  const known = KNOWN_VRAM[key] ?? [];
  const sizes = readVram(words);
  if (sizes.length > 1) {
    result.doubts.push(`Title lists more than one memory size: ${sizes.map((s) => `${s}GB`).join(', ')}`);
  } else if (sizes.length === 1) {
    result.vramGb = sizes[0];
    if (known.length > 0 && !known.includes(sizes[0]!)) {
      result.doubts.push(`RTX ${key.toUpperCase()} was never sold with ${sizes[0]}GB`);
    }
  } else if (known.length === 1) {
    result.vramGb = known[0];
    result.vramInferred = true;
    result.notes.push(`Memory size not in title; RTX ${key.toUpperCase()} only comes in ${known[0]}GB`);
  } else {
    result.doubts.push(
      `Memory size not in title, and RTX ${key.toUpperCase()} comes in ${known.map((s) => `${s}GB`).join(' or ')}`,
    );
  }

  const cpu = firstPhrase(text, CPU_PHRASES);
  if (cpu) result.doubts.push(`Mentions a CPU ("${cpu.replace(/ /g, '')}"), so it may be a full PC`);

  const multi = firstPhrase(text, MULTI_PHRASES) ?? (QUANTITY_PATTERNS.some((r) => r.test(text)) ? 'quantity' : undefined);
  if (multi) result.doubts.push(`May be more than one card ("${multi}")`);

  if (has(text, 'mining') || has(text, 'mined')) result.notes.push('Used for mining');
  if (has(text, 'lhr')) result.notes.push('LHR version');

  return result;
}
