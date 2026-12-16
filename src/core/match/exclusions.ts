import { tokens } from './text.ts';

interface Rule {
  reason: string;
  phrases: readonly string[];
}

/** Excluded for every kind of item. Phrases are in normalised form (see text.ts). */
const COMMON_RULES: readonly Rule[] = [
  {
    reason: 'faulty or for spares',
    phrases: [
      'faulty', 'broken', 'spares', 'spare', 'for parts', 'parts only', 'for repair', 'repair',
      'dead', 'not working', 'doesnt work', 'does not work',
      'artifacting', 'artefacting', 'artifacts', 'artefacts',
    ],
  },
  { reason: 'untested', phrases: ['untested', 'not tested', 'unable to test', 'cant test', 'cannot test'] },
  {
    reason: 'box or packaging only',
    phrases: ['box only', 'empty box', 'only box', 'packaging only', 'original box only', 'retail box only'],
  },
  { reason: 'photo or listing only', phrases: ['photo only', 'picture only', 'image only'] },
  {
    reason: 'full PC, not a single part',
    phrases: [
      'full pc', 'gaming pc', 'desktop pc', 'pc build', 'custom pc', 'complete pc', 'prebuilt', 'pre built',
      'gaming computer', 'gaming rig', 'mining rig', 'complete system', 'full system', 'gaming tower', 'pc tower',
      'tower pc',
    ],
  },
  { reason: 'wanted ad, not for sale', phrases: ['wanted', 'wtb', 'looking for'] },
];

/** Excluded for graphics cards only: parts sold without the card. */
const GPU_RULES: readonly Rule[] = [
  {
    reason: 'cooler or part only, not a card',
    phrases: [
      'cooler', 'heatsink', 'heat sink', 'shroud', 'fan only', 'fans only', 'replacement fan', 'replacement fans',
      'fan replacement', 'bracket only', 'support bracket',
    ],
  },
  { reason: 'backplate', phrases: ['backplate', 'back plate'] },
  { reason: 'water block', phrases: ['water block', 'waterblock', 'water cooling block', 'ek block'] },
];

/** Words that cancel the phrase after them: "no artifacts", "not faulty". */
const NEGATIONS = new Set(['no', 'not', 'never', 'zero', 'without', 'non']);

/** True if the phrase appears at least once without a negation in front of it. */
export function hasUnnegated(text: string, phrase: string): boolean {
  const words = tokens(text);
  const target = phrase.split(' ');
  for (let i = 0; i + target.length <= words.length; i++) {
    if (target.every((w, j) => words[i + j] === w)) {
      const before = words[i - 1];
      if (before === undefined || !NEGATIONS.has(before)) return true;
    }
  }
  return false;
}

function check(text: string, rules: readonly Rule[]): string | undefined {
  for (const rule of rules) {
    const hit = rule.phrases.find((p) => hasUnnegated(text, p));
    if (hit) return `Excluded: ${rule.reason} ("${hit}")`;
  }
  return undefined;
}

export function commonExclusion(text: string): string | undefined {
  return check(text, COMMON_RULES);
}

export function gpuExclusion(text: string): string | undefined {
  return check(text, GPU_RULES);
}
