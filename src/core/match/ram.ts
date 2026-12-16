import { firstPhrase, has, tokens } from './text.ts';

const STICK_SIZES = new Set([2, 4, 8, 16, 24, 32, 48, 64, 96, 128]);
const LAPTOP_PHRASES = ['so dimm', 'sodimm', 'laptop', 'notebook'];
const SERVER_PHRASES = ['ecc', 'rdimm', 'lrdimm', 'registered', 'server', 'buffered'];
const SINGLE_PHRASES = ['single stick', 'single module', 'single dimm', '1 stick', 'one stick', '1 module'];

export interface RamParse {
  generation?: 'DDR4' | 'DDR5';
  totalGb?: number;
  sticks?: number;
  formFactor: 'desktop' | 'laptop' | 'server';
  speedMhz?: number;
  doubts: string[];
  excludedReason?: string;
  notes: string[];
}

export function looksLikeRam(text: string): boolean {
  return / ddr \d /.test(text) || ['ram', 'memory', 'dimm', 'udimm', 'sodimm', 'so dimm'].some((p) => has(text, p));
}

function readKit(words: string[]): { sticks: number; size: number }[] {
  const kits: { sticks: number; size: number }[] = [];
  for (let i = 0; i < words.length; i++) {
    const a = Number(words[i]);
    const x = words[i + 1];
    const b = Number(words[i + 2]);
    // "2 x 16 gb" or "2 x 16"
    if (Number.isInteger(a) && a >= 1 && a <= 8 && x === 'x' && Number.isInteger(b) && STICK_SIZES.has(b)) {
      kits.push({ sticks: a, size: b });
      continue;
    }
    // "16 gb x 2"
    const unit = words[i + 1];
    const x2 = words[i + 2];
    const c = Number(words[i + 3]);
    if (Number.isInteger(a) && STICK_SIZES.has(a) && unit === 'gb' && x2 === 'x' && Number.isInteger(c) && c >= 1 && c <= 8) {
      kits.push({ sticks: c, size: a });
    }
  }
  return kits;
}

function readSizes(words: string[]): number[] {
  const sizes = new Set<number>();
  for (let i = 0; i < words.length - 1; i++) {
    const n = Number(words[i]);
    if (Number.isInteger(n) && STICK_SIZES.has(n) && words[i + 1] === 'gb') sizes.add(n);
  }
  return [...sizes];
}

export function parseRam(text: string): RamParse {
  const words = tokens(text);
  const result: RamParse = { formFactor: 'desktop', doubts: [], notes: [] };

  const gens = new Set<string>();
  words.forEach((w, i) => {
    if (w === 'ddr' && /^\d$/.test(words[i + 1] ?? '')) gens.add(`DDR${words[i + 1]}`);
  });
  if (gens.size === 0) {
    result.doubts.push('No DDR generation in title');
  } else if (gens.size > 1) {
    result.doubts.push(`Title names more than one generation: ${[...gens].join(', ')}`);
  } else {
    const gen = [...gens][0]!;
    if (gen !== 'DDR4' && gen !== 'DDR5') {
      result.excludedReason = `Not tracked: ${gen}`;
      return result;
    }
    result.generation = gen;
  }

  if (firstPhrase(text, LAPTOP_PHRASES)) result.formFactor = 'laptop';
  const server = firstPhrase(text, SERVER_PHRASES);
  if (server && !(server === 'ecc' && has(text, 'non ecc'))) result.formFactor = 'server';

  const kits = readKit(words);
  const distinctKits = new Map(kits.map((k) => [`${k.sticks}x${k.size}`, k]));
  const sizes = readSizes(words);

  if (distinctKits.size > 1) {
    result.doubts.push(`Title lists more than one kit layout: ${[...distinctKits.keys()].join(', ')}`);
  } else if (distinctKits.size === 1) {
    const kit = [...distinctKits.values()][0]!;
    result.sticks = kit.sticks;
    result.totalGb = kit.sticks * kit.size;
    const odd = sizes.filter((s) => s !== kit.size && s !== result.totalGb);
    if (odd.length > 0) {
      result.doubts.push(`Sizes in title don't add up: ${kit.sticks}x${kit.size}GB but also ${odd.map((s) => `${s}GB`).join(', ')}`);
    }
  } else if (sizes.length === 1) {
    result.totalGb = sizes[0];
    if (firstPhrase(text, SINGLE_PHRASES)) {
      result.sticks = 1;
    } else {
      result.doubts.push(`Can't tell if ${sizes[0]}GB is one stick or a kit`);
    }
  } else if (sizes.length > 1) {
    result.doubts.push(`Title lists more than one size: ${sizes.map((s) => `${s}GB`).join(', ')}`);
  } else {
    result.doubts.push('No capacity in title');
  }

  for (let i = 0; i < words.length - 1; i++) {
    const n = Number(words[i]);
    if (Number.isInteger(n) && n >= 1600 && n <= 9000 && (words[i + 1] === 'mhz' || words[i + 1] === 'mt')) {
      result.speedMhz = n;
      break;
    }
  }
  if (result.speedMhz) result.notes.push(`${result.speedMhz}MHz`);

  return result;
}
