import { useState } from 'react';
import type { Evaluation, Verdict } from '../../core/evaluate.ts';
import { ListingCard } from './card.tsx';

const GROUPS: { id: string; label: string; verdicts: Verdict[] }[] = [
  { id: 'deal', label: 'Deals', verdicts: ['deal'] },
  { id: 'manual', label: 'Check manually', verdicts: ['check_manually'] },
  { id: 'scam', label: 'Possible scams', verdicts: ['possible_scam'] },
  { id: 'bench', label: 'Needs benchmark', verdicts: ['needs_benchmark'] },
  { id: 'no', label: 'Not deals', verdicts: ['no_deal'] },
  { id: 'out', label: 'Filtered out', verdicts: ['excluded', 'not_tracked'] },
];

const byProfit = (a: Evaluation, b: Evaluation) =>
  (b.ebayProfit ?? -Infinity) - (a.ebayProfit ?? -Infinity) ||
  (b.listing.listedAt ?? '').localeCompare(a.listing.listedAt ?? '');

export function DealsView({ evals, now, loaded, source }: { evals: Evaluation[]; now: Date; loaded: boolean; source?: string }) {
  const [group, setGroup] = useState('deal');
  const current = GROUPS.find((g) => g.id === group)!;
  const rows = evals.filter((e) => current.verdicts.includes(e.verdict)).sort(byProfit);

  return (
    <section aria-labelledby="deals-h">
      <div className="head">
        <h2 id="deals-h">{current.label}</h2>
        {source && <p className="muted">{source}</p>}
      </div>
      <div className="seg scroll" role="tablist" aria-label="Filter listings">
        {GROUPS.map((g) => {
          const n = evals.filter((e) => g.verdicts.includes(e.verdict)).length;
          return (
            <button
              key={g.id}
              role="tab"
              aria-selected={group === g.id}
              className={group === g.id ? 'on' : ''}
              onClick={() => setGroup(g.id)}
            >
              {g.label} <span className="n">{n}</span>
            </button>
          );
        })}
      </div>
      {!loaded && evals.length === 0 && <p className="empty">Loading listings…</p>}
      {loaded && evals.length === 0 && (
        <p className="empty">No listings yet. Listings appear here once they're loaded from eBay.</p>
      )}
      {evals.length > 0 && rows.length === 0 && <p className="empty">Nothing in this list right now.</p>}
      <div className="cards">
        {rows.map((e) => (
          <ListingCard key={e.listing.id ?? e.listing.title} e={e} now={now} />
        ))}
      </div>
      {group === 'deal' && rows.length > 0 && (
        <p className="muted small">Sorted by eBay profit. Max to pay is the most for the item itself after this listing's postage and buyer fee.</p>
      )}
    </section>
  );
}
