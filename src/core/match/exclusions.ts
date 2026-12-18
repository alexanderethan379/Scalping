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
      'faulty', 'broken', 'spares', 'spare', 'for parts', 'parts only', 'parts', 'for repair', 'repair',
      'dead', 'not working', 'doesnt work', 'does not work',
      'artifacting', 'artefacting', 'artifacts', 'artefacts',
      'fault', 'faults', 'intermittent', 'no display', 'no image', 'no signal', 'no video', 'no output',
      'black screen', 'code 43', 'error 43', 'overheating', 'overheats', 'crashing', 'crashes',
      'damaged', 'damage', 'cracked', 'burnt', 'burned', 'water damage', 'surge damaged',
      'non functional', 'nonfunctional', 'not functional', 'non working', 'nonworking',
    ],
  },
  {
    reason: 'chips missing (board or shell only)',
    phrases: [
      'no chip', 'no chips', 'no core', 'no gpu', 'no vram', 'no memory chips', 'without core', 'without chip',
      'chip missing', 'chips missing', 'core missing', 'vram missing', 'gpu missing', 'missing core', 'missing chip',
      'missing chips', 'missing vram', 'missing gpu', 'pcb only', 'board only',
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
  { reason: 'case, shell or bare board, not a working card', phrases: ['case', 'shell', 'empty', 'pcb'] },
  { reason: 'water block', phrases: ['water block', 'waterblock', 'water cooling block', 'ek block'] },
];

/** Words that cancel the phrase after them: "no artifacts", "not faulty". */
const NEGATIONS = new Set(['no', 'not', 'never', 'zero', 'without', 'non']);

/** Words that cancel the phrase before them: "fault free", "no display issues". */
const CANCELLED_BY_NEXT = new Set(['free', 'issue', 'issues', 'problem', 'problems']);

/** True if the phrase appears at least once without a negation in front of it or a cancelling word after it. */
export function hasUnnegated(text: string, phrase: string): boolean {
  const words = tokens(text);
  const target = phrase.split(' ');
  for (let i = 0; i + target.length <= words.length; i++) {
    if (target.every((w, j) => words[i + j] === w)) {
      const before = words[i - 1];
      const after = words[i + target.length];
      const negated = before !== undefined && NEGATIONS.has(before);
      const cancelled = after !== undefined && CANCELLED_BY_NEXT.has(after);
      if (!negated && !cancelled) return true;
    }
  }
  return false;
}

/** Titles that point to the description, where sellers often put faults. Misspellings such as "discription" count. */
const READ_DESCRIPTION: readonly RegExp[] = [
  / (?:read|see|check) (?:the |full )?(?:desc|disc|descr|discr)\w* /,
  / please read /,
  / read (?:the )?(?:listing|details|notes|info) /,
  / sold as seen /,
];

export function readDescriptionDoubt(text: string): string | undefined {
  for (const re of READ_DESCRIPTION) {
    const hit = text.match(re);
    if (hit) return `Title says "${hit[0].trim()}": sellers often put faults in the description, so read it before buying`;
  }
  return undefined;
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
