import { gpuName } from '../core/match/gpu.ts';
import type { Benchmark } from '../core/types.ts';
import { localToday, num } from './format.ts';

export interface NewItem {
  kind: 'nvidia' | 'amd' | 'ram';
  model: string;
  variant: string;
  vram: string;
  generation: 'DDR4' | 'DDR5';
  total: string;
  sticks: string;
  formFactor: 'desktop' | 'laptop';
  price: string;
}
export const NEW: NewItem = { kind: 'nvidia', model: '', variant: '', vram: '', generation: 'DDR5', total: '', sticks: '2', formFactor: 'desktop', price: '' };

export const VARIANTS: Record<'nvidia' | 'amd', { id: string; label: string }[]> = {
  nvidia: [
    { id: '', label: 'Standard' },
    { id: 'ti', label: 'Ti' },
    { id: 'super', label: 'Super' },
    { id: 'ti super', label: 'Ti Super' },
  ],
  amd: [
    { id: '', label: 'Standard' },
    { id: 'xt', label: 'XT' },
    { id: 'xtx', label: 'XTX' },
    { id: 'gre', label: 'GRE' },
  ],
};

export function buildItem(n: NewItem): Benchmark | string {
  const price = n.price.trim() === '' ? null : num(n.price);
  if (price === undefined) return 'Price must be a number, or blank for needs benchmark.';
  const today = localToday();
  if (n.kind !== 'ram') {
    const brand = n.kind;
    const vram = num(n.vram);
    const model = n.model.trim();
    if (!/^\d{4}$/.test(model) || vram === undefined) {
      return `Enter a 4-digit model number (e.g. ${brand === 'amd' ? '7800' : '4070'}) and the memory size in GB.`;
    }
    const variant = VARIANTS[brand].some((v) => v.id === n.variant) ? n.variant : '';
    return {
      id: `${brand === 'amd' ? 'rx' : 'rtx'}-${model}${variant ? `-${variant.replace(/ /g, '-')}` : ''}-${vram}gb`,
      kind: 'gpu',
      brand,
      label: `${gpuName(brand, model, variant)} ${vram}GB`,
      model,
      variant,
      vramGb: vram,
      price,
      lastUpdated: price === null ? null : today,
    };
  }
  const total = num(n.total);
  const sticks = num(n.sticks);
  if (total === undefined || sticks === undefined || sticks < 1) return 'Enter the total GB and number of sticks.';
  const per = total / sticks;
  return {
    id: `${n.generation.toLowerCase()}-${total}gb-${sticks}x${per}${n.formFactor === 'laptop' ? '-sodimm' : ''}`,
    kind: 'ram',
    label: `${total}GB ${n.generation} (${sticks}x${per}GB)${n.formFactor === 'laptop' ? ' SO-DIMM' : ''}`,
    generation: n.generation,
    totalGb: total,
    sticks,
    formFactor: n.formFactor,
    price,
    lastUpdated: price === null ? null : today,
  };
}
