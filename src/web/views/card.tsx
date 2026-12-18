import { VERDICT_LABELS, type Evaluation } from '../../core/evaluate.ts';
import { SOURCES } from '../../core/sources.ts';
import { ago, gbp, pct, safeUrl, until, when } from '../format.ts';

const SOURCE: Record<string, string> = Object.fromEntries(SOURCES.map((s) => [s.id, s.short]));

export function ListingCard({ e, now, compact }: { e: Evaluation; now: Date; compact?: boolean }) {
  const l = e.listing;
  const url = safeUrl(l.url);
  const scored = e.ebayProfit !== undefined;
  return (
    <article className={`card v-${e.verdict}`}>
      <div className="badges">
        <span className={`badge b-${e.verdict}`}>{VERDICT_LABELS[e.verdict]}</span>
        {e.isAuction && (
          <span className="badge b-auction">
            Auction · {l.bidCount ?? 0} bids · {until(l.endsAt, now)}
          </span>
        )}
        <span className="src">{SOURCE[l.source] ?? l.source}</span>
      </div>
      <h3>{url ? <a href={url}>{l.title}</a> : l.title}</h3>
      <p className="times">
        <span>
          Listed {l.listedAt ? `${when(l.listedAt)} (${ago(l.listedAt, now)} ago)` : 'date not given'}
        </span>
        {e.isAuction && l.endsAt && <span>Ends {when(l.endsAt)}</span>}
      </p>

      <dl className="nums">
        <div>
          <dt>{e.isAuction ? 'Current bid' : 'Price'}</dt>
          <dd>
            {gbp(l.price)}
            <small> + {gbp(l.postage)} post{e.buyerFee > 0 ? ` + ${gbp(e.buyerFee)} fee` : ''}</small>
          </dd>
        </div>
        <div>
          <dt>Total cost</dt>
          <dd>{gbp(e.totalBuyCost)}</dd>
        </div>
        {scored && (
          <>
            <div className="big">
              <dt>eBay profit</dt>
              <dd className={(e.ebayProfit ?? 0) < 0 ? 'neg' : ''}>{gbp(e.ebayProfit)}</dd>
            </div>
            <div>
              <dt>Local profit</dt>
              <dd>{gbp(e.localProfit)}</dd>
            </div>
            <div className="max">
              <dt>{e.isAuction ? 'Max bid' : 'Max to pay'}</dt>
              <dd>
                {gbp(e.maxItemPrice)}
                <small> ({gbp(e.maxTotalBuyCost)} all in)</small>
              </dd>
            </div>
            <div>
              <dt>Below benchmark</dt>
              <dd>{pct(e.discount)}</dd>
            </div>
          </>
        )}
      </dl>

      {e.benchmark && (
        <p className={`bench${e.benchmark.stale ? ' stale' : ''}`}>
          Matched {e.benchmark.label}
          {e.benchmark.price !== null ? ` · benchmark ${gbp(e.benchmark.price)}` : ''}
          {e.benchmark.ageDays !== null ? ` · checked ${e.benchmark.ageDays === 0 ? 'today' : `${e.benchmark.ageDays}d ago`}` : ''}
        </p>
      )}

      {!compact && l.source === 'ebay' && (
        <p className="meta">
          {l.sellerUsername ?? 'Seller'}
          {l.sellerFeedbackScore !== undefined && ` · feedback ${l.sellerFeedbackScore.toLocaleString('en-GB')}`}
          {l.sellerFeedbackPercent !== undefined && ` (${l.sellerFeedbackPercent}%)`}
          {l.sellerType && l.sellerType !== 'unknown' && ` · ${l.sellerType} seller`}
        </p>
      )}

      {(e.reasons.length > 0 || e.warnings.length > 0) && (
        <ul className="why">
          {e.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
          {e.warnings.map((w) => (
            <li key={w} className="w">
              {w}
            </li>
          ))}
          {e.buyerFee > 0 && <li className="muted">{e.buyerFeeLabel}</li>}
        </ul>
      )}
    </article>
  );
}
