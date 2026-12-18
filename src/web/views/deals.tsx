import { useState } from 'react';
import type { Evaluation, Verdict } from '../../core/evaluate.ts';
import { FORMATS, matchesFilters, PRODUCTS, SORTS, sortListings, type Format, type Product, type SortBy } from '../filters.ts';
import { ListingCard } from './card.tsx';

const GROUPS: { id: string; label: string; verdicts: Verdict[] }[] = [
  { id: 'deal', label: 'Deals', verdicts: ['deal'] },
  { id: 'manual', label: 'Check manually', verdicts: ['check_manually'] },
  { id: 'scam', label: 'Possible scams', verdicts: ['possible_scam'] },
  { id: 'bench', label: 'Needs benchmark', verdicts: ['needs_benchmark'] },
  { id: 'no', label: 'Not deals', verdicts: ['no_deal'] },
  { id: 'out', label: 'Filtered out', verdicts: ['excluded', 'not_tracked'] },
];

const SORT_NOTES: Record<SortBy, string> = {
  profit: 'Sorted by eBay profit, highest first.',
  ending: 'Auctions ending first, soonest at the top. Buy It Now listings have no end time, so they follow, best profit first.',
  newest: 'Sorted by when the seller listed the item, newest first.',
};

/** Remembers a choice on this device between visits. Falls back to the default where storage is blocked. */
function useChoice<T extends string>(key: string, allowed: readonly { id: T }[], fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(`deals.${key}`);
      return allowed.some((a) => a.id === saved) ? (saved as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(`deals.${key}`, v);
    } catch {
      /* storage blocked: the choice lasts for this visit only */
    }
  };
  return [value, set];
}

function Choices<T extends string>(p: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  count?: (v: T) => number;
  small?: boolean;
}) {
  return (
    <div className={`seg scroll${p.small ? ' sm' : ''}`} role="group" aria-label={p.label}>
      <span className="lab" aria-hidden="true">{p.label}</span>
      {p.options.map((o) => (
        <button key={o.id} aria-pressed={p.value === o.id} className={p.value === o.id ? 'on' : ''} onClick={() => p.onChange(o.id)}>
          {o.label}
          {p.count && <span className="n">{p.count(o.id)}</span>}
        </button>
      ))}
    </div>
  );
}

export function DealsView({ evals, now, loaded, source }: { evals: Evaluation[]; now: Date; loaded: boolean; source?: string }) {
  const [group, setGroup] = useState('deal');
  const [product, setProduct] = useChoice<Product>('product', PRODUCTS, 'all');
  const [format, setFormat] = useChoice<Format>('format', FORMATS, 'all');
  const [sort, setSort] = useChoice<SortBy>('sort', SORTS, 'profit');
  const current = GROUPS.find((g) => g.id === group)!;

  const inGroup = (e: Evaluation, g = current) => g.verdicts.includes(e.verdict);
  const rows = sortListings(
    evals.filter((e) => inGroup(e) && matchesFilters(e, product, format)),
    sort,
    now,
  );
  const productLabel = PRODUCTS.find((p) => p.id === product)!.label;

  return (
    <section aria-labelledby="deals-h">
      <div className="head">
        <h2 id="deals-h">
          {product === 'all' ? current.label : `${productLabel}: ${current.label.toLowerCase()}`}
        </h2>
        {source && <p className="muted">{source}</p>}
      </div>

      <div className="filters">
        <Choices
          label="Product"
          options={PRODUCTS}
          value={product}
          onChange={setProduct}
          count={(p) => evals.filter((e) => inGroup(e) && matchesFilters(e, p, format)).length}
        />
        <div className="seg scroll" role="tablist" aria-label="Verdict">
          <span className="lab" aria-hidden="true">Verdict</span>
          {GROUPS.map((g) => (
            <button
              key={g.id}
              role="tab"
              aria-selected={group === g.id}
              className={group === g.id ? 'on' : ''}
              onClick={() => setGroup(g.id)}
            >
              {g.label} <span className="n">{evals.filter((e) => inGroup(e, g) && matchesFilters(e, product, format)).length}</span>
            </button>
          ))}
        </div>
        <Choices
          label="Format"
          small
          options={FORMATS}
          value={format}
          onChange={setFormat}
          count={(f) => evals.filter((e) => inGroup(e) && matchesFilters(e, product, f)).length}
        />
        <Choices label="Sort by" small options={SORTS} value={sort} onChange={setSort} />
      </div>

      {!loaded && evals.length === 0 && <p className="empty">Loading listings…</p>}
      {loaded && evals.length === 0 && (
        <p className="empty">No listings yet. Listings appear here once they're loaded from eBay.</p>
      )}
      {evals.length > 0 && rows.length === 0 && <p className="empty">Nothing matches these choices right now.</p>}
      <div className="cards">
        {rows.map((e) => (
          <ListingCard key={e.listing.id ?? e.listing.title} e={e} now={now} />
        ))}
      </div>
      {rows.length > 0 && (
        <p className="muted small">
          {SORT_NOTES[sort]}
          {group === 'deal' && " Max to pay is the most for the item itself after this listing's postage and buyer fee."}
        </p>
      )}
    </section>
  );
}
