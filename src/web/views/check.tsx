import { useEffect, useState } from 'react';
import { evaluateListing } from '../../core/evaluate.ts';
import type { Listing, Source } from '../../core/types.ts';
import { localToday, num } from '../format.ts';
import { hotState } from '../hot.ts';
import type { AppData } from '../main.tsx';
import { ListingCard } from './card.tsx';

interface Form {
  source: Source;
  title: string;
  price: string;
  postage: string;
  fee: string;
  auction: boolean;
  sellerType: 'private' | 'business' | 'unknown';
}

const EMPTY: Form = { source: 'facebook', title: '', price: '', postage: '0', fee: '', auction: false, sellerType: 'unknown' };

const EXAMPLES: { label: string; form: Partial<Form> }[] = [
  { label: 'RTX 3080 on Facebook, £270 collected', form: { source: 'facebook', title: 'RTX 3080 10GB Gigabyte Gaming OC', price: '270', postage: '0' } },
  { label: 'RTX 3060 on Vinted, £185 + £4.50', form: { source: 'vinted', title: 'MSI RTX 3060 12GB', price: '185', postage: '4.5' } },
];

export function CheckView({ data }: { data: AppData }) {
  const [form, setForm] = useState<Form>(() => ({ ...EMPTY, ...((hotState.check as Partial<Form>) ?? {}) }));
  const [logged, setLogged] = useState<string>();
  useEffect(() => {
    hotState.check = form;
  }, [form]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setLogged(undefined);
    setForm((f) => ({ ...f, [k]: v }));
  };

  const price = num(form.price);
  const listing: Listing | undefined =
    form.title.trim() && price !== undefined
      ? {
          source: form.source,
          title: form.title.trim(),
          price,
          postage: num(form.postage) ?? 0,
          buyingOption: form.source === 'ebay' && form.auction ? 'AUCTION' : 'FIXED_PRICE',
          ...(form.source === 'ebay' ? { sellerType: form.sellerType } : {}),
          ...(num(form.fee) !== undefined ? { buyerFeeOverride: num(form.fee) } : {}),
        }
      : undefined;
  const e = listing ? evaluateListing(listing, data.benchmarks, data.config, data.now) : undefined;

  async function logBought() {
    if (!data.db || !e) return;
    const ref = data.db.collection('trades').doc();
    await ref.set({
      item: e.benchmark?.label ? `${e.benchmark.label}: ${e.listing.title}` : e.listing.title,
      boughtFrom: form.source,
      boughtAt: localToday(),
      buyCost: e.totalBuyCost,
      createdAt: new Date().toISOString(),
    });
    setLogged('Added to your bought and sold log.');
  }

  return (
    <section className="split" aria-labelledby="check-h">
      <form className="panel" onSubmit={(ev) => ev.preventDefault()}>
        <h2 id="check-h">Check a listing</h2>
        <p className="muted">For Facebook Marketplace, Gumtree and Vinted. Enter what the listing says and get the same verdict as eBay deals.</p>
        <div className="row">
          <label>
            Site
            <select id="chk-source" value={form.source} onChange={(ev) => set('source', ev.target.value as Source)}>
              <option value="facebook">Facebook Marketplace</option>
              <option value="gumtree">Gumtree</option>
              <option value="vinted">Vinted</option>
              <option value="ebay">eBay</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        <label>
          Listing title
          <input id="chk-title" value={form.title} placeholder="e.g. RTX 3080 10GB Founders Edition" onChange={(ev) => set('title', ev.target.value)} />
        </label>
        <div className="row">
          <label>
            Price (£)
            <input id="chk-price" inputMode="decimal" value={form.price} onChange={(ev) => set('price', ev.target.value)} />
          </label>
          <label>
            Postage to you (£)
            <input id="chk-postage" inputMode="decimal" value={form.postage} onChange={(ev) => set('postage', ev.target.value)} />
          </label>
        </div>
        <label>
          Buyer fee (£, optional)
          <input
            id="chk-fee"
            inputMode="decimal"
            value={form.fee}
            placeholder={form.source === 'vinted' ? 'Leave blank to estimate; enter the fee from checkout' : 'Leave blank to use the usual fee'}
            onChange={(ev) => set('fee', ev.target.value)}
          />
        </label>
        {form.source === 'ebay' && (
          <div className="row">
            <label>
              Seller
              <select id="chk-seller" value={form.sellerType} onChange={(ev) => set('sellerType', ev.target.value as Form['sellerType'])}>
                <option value="unknown">Not sure (assume private)</option>
                <option value="private">Private</option>
                <option value="business">Business</option>
              </select>
            </label>
            <label className="check">
              <input id="chk-auction" type="checkbox" checked={form.auction} onChange={(ev) => set('auction', ev.target.checked)} />
              Auction (price is the current bid)
            </label>
          </div>
        )}
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setForm(EMPTY)}>
            Clear
          </button>
          {EXAMPLES.map((x) => (
            <button key={x.label} type="button" className="ghost" onClick={() => setForm({ ...EMPTY, ...x.form })}>
              Try: {x.label}
            </button>
          ))}
        </div>
      </form>

      <div className="result" aria-live="polite">
        {!e && <p className="empty">Type a title and price to see the verdict.</p>}
        {e && <ListingCard e={e} now={data.now} compact />}
        {e && (
          <div className="actions">
            <button type="button" onClick={logBought} disabled={!data.db || !data.tradesLoaded}>
              I bought it: add to log
            </button>
            {logged && <span className="ok">{logged}</span>}
          </div>
        )}
      </div>
    </section>
  );
}
