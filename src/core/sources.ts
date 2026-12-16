import type { Source } from './types.ts';

/** Every site the finder knows about, in the order the forms list them. */
export const SOURCES: readonly { id: Source; label: string; short: string }[] = [
  { id: 'facebook', label: 'Facebook Marketplace', short: 'Facebook' },
  { id: 'gumtree', label: 'Gumtree', short: 'Gumtree' },
  { id: 'vinted', label: 'Vinted', short: 'Vinted' },
  { id: 'reddit', label: 'Reddit (r/HardwareSwapUK)', short: 'Reddit' },
  { id: 'cex', label: 'CeX', short: 'CeX' },
  { id: 'ocuk', label: 'Overclockers UK forum', short: 'OcUK forum' },
  { id: 'backmarket', label: 'Back Market', short: 'Back Market' },
  { id: 'ebay', label: 'eBay', short: 'eBay' },
  { id: 'other', label: 'Other', short: 'Other' },
];

export function sourceLabel(id: string, form: 'label' | 'short' = 'short'): string {
  const found = SOURCES.find((s) => s.id === id);
  return found ? found[form] : id;
}
