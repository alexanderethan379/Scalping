import type { Benchmark, GpuBenchmark, RamBenchmark } from '../types.ts';
import { commonExclusion, gpuExclusion, readDescriptionDoubt } from './exclusions.ts';
import { gpuName, looksLikeGpu, parseGpu, type GpuParse } from './gpu.ts';
import { looksLikeRam, parseRam, type RamParse } from './ram.ts';
import { normalise } from './text.ts';

export type MatchResult =
  | { status: 'matched'; benchmark: Benchmark; notes: string[]; parsed: GpuParse | RamParse }
  | { status: 'excluded'; reason: string }
  | { status: 'check_manually'; reasons: string[]; notes: string[]; parsed?: GpuParse | RamParse }
  | { status: 'not_tracked'; reason: string; parsed?: GpuParse | RamParse };

function describeGpu(p: GpuParse): string {
  return `${gpuName(p.brand ?? 'nvidia', p.model ?? '?', p.variant)}${p.vramGb ? ` ${p.vramGb}GB` : ''}`;
}

function describeRam(p: RamParse): string {
  const layout = p.sticks && p.totalGb ? ` (${p.sticks}x${p.totalGb / p.sticks}GB)` : '';
  return `${p.totalGb ?? '?'}GB ${p.generation ?? 'DDR?'}${layout}${p.formFactor === 'desktop' ? '' : ` ${p.formFactor}`}`;
}

function matchGpu(text: string, catalogue: readonly Benchmark[]): MatchResult {
  const excluded = gpuExclusion(text);
  if (excluded) return { status: 'excluded', reason: excluded };
  const parsed = parseGpu(text);
  if (parsed.excludedReason) {
    return parsed.excludedReason.startsWith('Excluded')
      ? { status: 'excluded', reason: parsed.excludedReason }
      : { status: 'not_tracked', reason: parsed.excludedReason, parsed };
  }
  if (parsed.doubts.length > 0) {
    return { status: 'check_manually', reasons: parsed.doubts, notes: parsed.notes, parsed };
  }
  // Every attribute must match exactly: 3080 is not 3080 Ti, 7900 XT is not 7900 XTX, 10GB is not 12GB.
  const hit = catalogue.find(
    (b): b is GpuBenchmark =>
      b.kind === 'gpu' &&
      (b.brand ?? 'nvidia') === parsed.brand &&
      b.model === parsed.model &&
      b.variant === parsed.variant &&
      b.vramGb === parsed.vramGb,
  );
  if (!hit) return { status: 'not_tracked', reason: `Not tracked: ${describeGpu(parsed)} has no benchmark entry`, parsed };
  return { status: 'matched', benchmark: hit, notes: parsed.notes, parsed };
}

function matchRam(text: string, catalogue: readonly Benchmark[]): MatchResult {
  const parsed = parseRam(text);
  if (parsed.excludedReason) return { status: 'not_tracked', reason: parsed.excludedReason, parsed };
  if (parsed.doubts.length > 0) {
    return { status: 'check_manually', reasons: parsed.doubts, notes: parsed.notes, parsed };
  }
  // DDR4 is not DDR5, a single 32GB stick is not a 2x16GB kit, laptop SO-DIMMs are not desktop DIMMs.
  const hit = catalogue.find(
    (b): b is RamBenchmark =>
      b.kind === 'ram' &&
      b.generation === parsed.generation &&
      b.totalGb === parsed.totalGb &&
      b.sticks === parsed.sticks &&
      b.formFactor === parsed.formFactor,
  );
  if (!hit) return { status: 'not_tracked', reason: `Not tracked: ${describeRam(parsed)} has no benchmark entry`, parsed };
  return { status: 'matched', benchmark: hit, notes: parsed.notes, parsed };
}

/** Read a listing title and find the one benchmark item it is, or say why not. */
export function matchTitle(title: string, catalogue: readonly Benchmark[]): MatchResult {
  const text = normalise(title);
  const excluded = commonExclusion(text);
  if (excluded) return { status: 'excluded', reason: excluded };

  const result = matchKind(text, catalogue);
  // A tracked item whose title points at the description is never scored automatically.
  const doubt = readDescriptionDoubt(text);
  if (doubt && result.status === 'matched') {
    return { status: 'check_manually', reasons: [doubt], notes: result.notes, parsed: result.parsed };
  }
  if (doubt && result.status === 'check_manually') return { ...result, reasons: [...result.reasons, doubt] };
  return result;
}

export type ProductKind = 'gpu' | 'ram' | 'both' | 'neither';

/** Whether a normalised title reads as a graphics card, RAM, both (a bundle or PC) or neither. */
export function productKind(text: string): ProductKind {
  const gpu = looksLikeGpu(text);
  const ram = / ddr \d /.test(text) || (!gpu && looksLikeRam(text));
  return gpu && ram ? 'both' : gpu ? 'gpu' : ram ? 'ram' : 'neither';
}

function matchKind(text: string, catalogue: readonly Benchmark[]): MatchResult {
  const kind = productKind(text);
  if (kind === 'both') {
    return {
      status: 'check_manually',
      reasons: ['Title mentions both a graphics card and RAM, so it may be a bundle or a full PC'],
      notes: [],
    };
  }
  if (kind === 'gpu') return matchGpu(text, catalogue);
  if (kind === 'ram') return matchRam(text, catalogue);
  return { status: 'not_tracked', reason: 'Not tracked: not a graphics card or RAM listing' };
}

export { normalise };
