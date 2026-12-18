import { has, firstPhrase, tokens } from './text.ts';

export type GpuBrand = 'nvidia' | 'amd';

/** VRAM sizes each desktop card was sold with. Used to catch impossible titles and fill in a missing size. */
export const KNOWN_VRAM: Readonly<Record<GpuBrand, Readonly<Record<string, readonly number[]>>>> = {
  nvidia: {
    '2060': [6, 12], '2060 super': [8], '2070': [8], '2070 super': [8], '2080': [8], '2080 super': [8], '2080 ti': [11],
    '3050': [6, 8], '3060': [8, 12], '3060 ti': [8], '3070': [8], '3070 ti': [8],
    '3080': [10, 12], '3080 ti': [12], '3090': [24], '3090 ti': [24],
    '4060': [8], '4060 ti': [8, 16], '4070': [12], '4070 super': [12], '4070 ti': [12], '4070 ti super': [16],
    '4080': [16], '4080 super': [16], '4090': [24],
    '5050': [8], '5060': [8], '5060 ti': [8, 16], '5070': [12], '5070 ti': [16], '5080': [16], '5090': [32],
  },
  amd: {
    '6600': [8], '6600 xt': [8], '6650 xt': [8], '6700': [10], '6700 xt': [12], '6750 xt': [12],
    '6800': [16], '6800 xt': [16], '6900 xt': [16], '6950 xt': [16],
    '7600': [8], '7600 xt': [16], '7700 xt': [12], '7800 xt': [16], '7900 gre': [16], '7900 xt': [20], '7900 xtx': [24],
    '9060 xt': [8, 16], '9070': [16], '9070 xt': [16],
  },
};

const modelNumbers = (brand: GpuBrand) => new Set(Object.keys(KNOWN_VRAM[brand]).map((k) => k.split(' ')[0]));
const MODEL_NUMBERS: Readonly<Record<GpuBrand, Set<string | undefined>>> = { nvidia: modelNumbers('nvidia'), amd: modelNumbers('amd') };
const VARIANT_WORDS: Readonly<Record<GpuBrand, readonly string[]>> = { nvidia: ['ti', 'super'], amd: ['xt', 'xtx', 'gre'] };
const VRAM_SIZES = new Set([2, 3, 4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48]);

const LAPTOP_PHRASES = ['laptop', 'notebook', 'mobile', 'max q', 'maxq', 'mxm', 'mobility'];
/** AMD model numbers (6600, 7800...) also appear as RAM speeds, so they only count next to an AMD word. */
const AMD_PHRASES = ['radeon', 'rx', 'amd'];
const NVIDIA_PHRASES = ['rtx', 'gtx', 'geforce', 'nvidia'];
const CPU_PHRASES = ['ryzen', 'intel', 'i 5', 'i 7', 'i 9', 'core i 5', 'core i 7', 'core i 9', 'threadripper', 'xeon'];
const MULTI_PHRASES = ['job lot', 'joblot', 'bundle', 'lot of', 'pair of', 'qty 2', 'quantity 2', 'two cards', '2 cards'];
/** "RTX 3080 x2", "10GB x 2", "2 x RTX 3080". Not "iChill X4" or "Ventus 2X", which are product names. */
const QUANTITY_PATTERNS = [/ (?:\d{4}|ti|super|xt|xtx|gre|gb|g) x [2-9] /, / [2-9] x (?:rtx|gtx|geforce|nvidia|rx|radeon) /];

/** "RTX 3080 Ti" or "RX 7900 XTX". */
export function gpuName(brand: GpuBrand, model: string, variant: string): string {
  const v = variant
    ? ` ${variant.split(' ').map((w) => (w === 'ti' ? 'Ti' : w === 'super' ? 'Super' : w.toUpperCase())).join(' ')}`
    : '';
  return `${brand === 'amd' ? 'RX' : 'RTX'} ${model}${v}`;
}

export interface GpuParse {
  brand?: GpuBrand;
  model?: string;
  variant: string;
  vramGb?: number;
  vramInferred: boolean;
  laptop: boolean;
  /** Reasons a person should check this listing by hand. */
  doubts: string[];
  /** Set when the listing is not a single desktop card we can price. */
  excludedReason?: string;
  notes: string[];
}

function amdContext(text: string): boolean {
  return Boolean(firstPhrase(text, AMD_PHRASES));
}

export function looksLikeGpu(text: string): boolean {
  const words = tokens(text);
  if (words.some((t) => MODEL_NUMBERS.nvidia.has(t))) return true;
  if (amdContext(text) && words.some((t) => MODEL_NUMBERS.amd.has(t))) return true;
  return [...NVIDIA_PHRASES, 'radeon', 'gpu', 'graphics card', 'video card'].some((p) => has(text, p));
}

function readVariant(brand: GpuBrand, words: string[], i: number): string {
  const next = words[i + 1];
  const after = words[i + 2];
  if (brand === 'amd') return next === 'xt' || next === 'xtx' || next === 'gre' ? next : '';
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

  const found = new Map<string, { brand: GpuBrand; model: string; variant: string }>();
  const amdOk = amdContext(text);
  words.forEach((w, i) => {
    // A speed such as "6600 MHz" is RAM, not a card.
    if (words[i + 1] === 'mhz' || words[i + 1] === 'mt') return;
    const brand: GpuBrand | undefined = MODEL_NUMBERS.nvidia.has(w) ? 'nvidia' : amdOk && MODEL_NUMBERS.amd.has(w) ? 'amd' : undefined;
    if (!brand) return;
    const variant = readVariant(brand, words, i);
    found.set(`${brand}|${w}|${variant}`, { brand, model: w, variant });
  });

  if (found.size === 0) {
    result.excludedReason = has(text, 'arc') || has(text, 'intel')
      ? 'Not tracked: Intel card'
      : 'Not tracked: no graphics card model number in title';
    return result;
  }
  if (found.size > 1) {
    const names = [...found.values()].map((f) => gpuName(f.brand, f.model, f.variant));
    result.doubts.push(`Title names more than one card: ${names.join(', ')}`);
  }

  const first = [...found.values()][0]!;
  result.brand = first.brand;
  result.model = first.model;
  result.variant = first.variant;
  const name = gpuName(first.brand, first.model, first.variant);

  // A stray "Ti" or "XT" away from the model number, e.g. "RTX 3080 10GB (not Ti)".
  if (result.variant === '') {
    for (const v of VARIANT_WORDS[first.brand]) {
      if (words.includes(v)) result.doubts.push(`"${v}" appears in the title but not next to the model number`);
    }
  }

  const key = result.variant ? `${result.model} ${result.variant}` : result.model;
  const known = KNOWN_VRAM[first.brand][key] ?? [];
  const sizes = readVram(words);
  if (sizes.length > 1) {
    result.doubts.push(`Title lists more than one memory size: ${sizes.map((s) => `${s}GB`).join(', ')}`);
  } else if (sizes.length === 1) {
    result.vramGb = sizes[0];
    if (known.length > 0 && !known.includes(sizes[0]!)) {
      result.doubts.push(`${name} was never sold with ${sizes[0]}GB`);
    }
  } else if (known.length === 1) {
    result.vramGb = known[0];
    result.vramInferred = true;
    result.notes.push(`Memory size not in title; ${name} only comes in ${known[0]}GB`);
  } else if (known.length === 0) {
    result.doubts.push(`Memory size not in title, and ${name} is not a model the finder knows`);
  } else {
    result.doubts.push(`Memory size not in title, and ${name} comes in ${known.map((s) => `${s}GB`).join(' or ')}`);
  }

  const cpu = firstPhrase(text, CPU_PHRASES);
  if (cpu) result.doubts.push(`Mentions a CPU ("${cpu.replace(/ /g, '')}"), so it may be a full PC`);

  const multi = firstPhrase(text, MULTI_PHRASES) ?? (QUANTITY_PATTERNS.some((r) => r.test(text)) ? 'quantity' : undefined);
  if (multi) result.doubts.push(`May be more than one card ("${multi}")`);

  if (has(text, 'mining') || has(text, 'mined')) result.notes.push('Used for mining');
  if (has(text, 'lhr')) result.notes.push('LHR version');

  return result;
}
