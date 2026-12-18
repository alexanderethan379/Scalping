import { useState } from 'react';
import { saveDoc, toJsonBody } from '../store.ts';
import { SOURCES } from '../../core/sources.ts';
import { ebaySellingFees } from '../../core/fees.ts';
import type { AllowanceStatus } from '../../core/tradingAllowance.ts';
import { gbp, localToday, num } from '../format.ts';
import type { AppData } from '../main.tsx';
import { tradeProfit, type Trade } from '../model.ts';

const PLACES = SOURCES.map((s) => s.id);
const PLACE_LABEL: Record<string, string> = Object.fromEntries(SOURCES.map((s) => [s.id, s.short]));

type Row = Trade & { id: string };

interface Draft {
  item: string;
  boughtFrom: string;
  boughtAt: string;
  buyCost: string;
  sold: boolean;
  soldAt: string;
  soldOn: string;
  salePrice: string;
  saleFees: string;
  salePostage: string;
  notes: string;
}

const toDraft = (t?: Trade): Draft => ({
  item: t?.item ?? '',
  boughtFrom: t?.boughtFrom ?? 'facebook',
  boughtAt: t?.boughtAt ?? localToday(),
  buyCost: t?.buyCost?.toString() ?? '',
  sold: t?.salePrice !== undefined,
  soldAt: t?.soldAt ?? localToday(),
  soldOn: t?.soldOn ?? 'ebay',
  salePrice: t?.salePrice?.toString() ?? '',
  saleFees: t?.saleFees?.toString() ?? '',
  salePostage: t?.salePostage?.toString() ?? '',
  notes: t?.notes ?? '',
});

export function LogView({ data, allowance }: { data: AppData; allowance: AllowanceStatus }) {
  const [editing, setEditing] = useState<string | 'new' | undefined>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const [deleteError, setDeleteError] = useState<string>();
  const rows = [...data.trades].sort((a, b) => (b.soldAt ?? b.boughtAt).localeCompare(a.soldAt ?? a.boughtAt));
  const soldRows = rows.filter((t) => t.salePrice !== undefined);
  const realised = soldRows.reduce((s, t) => s + (tradeProfit(t) ?? 0), 0);
  const stock = rows.filter((t) => t.salePrice === undefined).reduce((s, t) => s + t.buyCost, 0);
  const canWrite = Boolean(data.db) && data.tradesLoaded;

  return (
    <section aria-labelledby="log-h">
      <div className="head">
        <h2 id="log-h">Bought and sold</h2>
        <button type="button" onClick={() => setEditing('new')} disabled={!canWrite}>
          Add a purchase
        </button>
      </div>

      {deleteError && (
        <p className="note warn" role="alert">
          {deleteError}
        </p>
      )}
      <div className="allow panel">
        <div>
          <span className="fl">Gross sales since {new Date(allowance.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <span className="fv">
            {gbp(allowance.grossSales)} <small>of {gbp(allowance.limit)}</small>
          </span>
          <span className="meter big" aria-hidden="true">
            <span style={{ width: `${Math.min(100, allowance.usedFraction * 100)}%` }} />
          </span>
          <span className={allowance.over ? 'neg' : 'muted'}>
            {allowance.over
              ? `Over the limit by ${gbp(allowance.grossSales - allowance.limit)}`
              : `${gbp(allowance.remaining)} left before the limit`}
          </span>
        </div>
        <AllowanceLimit data={data} />
        <div className="mini">
          <span className="fl">Actual profit</span>
          <span className={`fv ${realised < 0 ? 'neg' : ''}`}>{gbp(realised)}</span>
          <span className="fl">Unsold stock at cost</span>
          <span className="fv">{gbp(stock)}</span>
        </div>
      </div>
      <p className="muted small">The trading allowance counts gross sales, not profit. This is a tracker, not tax advice.</p>

      {editing === 'new' && <TradeEditor data={data} onDone={() => setEditing(undefined)} />}

      {data.tradesLoaded && rows.length === 0 && editing !== 'new' && (
        <p className="empty">Nothing logged yet. Use "Add a purchase", or "I bought it" on the checker.</p>
      )}

      <div className="scroll">
        <table className="stack log">
          {rows.length > 0 && (
            <thead>
              <tr>
                <th>Item</th>
                <th>Bought</th>
                <th>Cost</th>
                <th>Sold</th>
                <th>Sale</th>
                <th>Fees + post</th>
                <th>Profit</th>
                <th />
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((t: Row) =>
              editing === t.id ? (
                <tr key={t.id} className="editing">
                  <td colSpan={8}>
                    <TradeEditor data={data} trade={t} onDone={() => setEditing(undefined)} />
                  </td>
                </tr>
              ) : (
                <tr key={t.id}>
                  <td>{t.item}</td>
                  <td>
                    {t.boughtAt} · {PLACE_LABEL[t.boughtFrom] ?? t.boughtFrom}
                  </td>
                  <td>{gbp(t.buyCost)}</td>
                  <td>{t.soldAt && t.salePrice !== undefined ? `${t.soldAt} · ${PLACE_LABEL[t.soldOn ?? ''] ?? t.soldOn ?? ''}` : 'Not sold'}</td>
                  <td>{gbp(t.salePrice)}</td>
                  <td>{t.salePrice !== undefined ? gbp((t.saleFees ?? 0) + (t.salePostage ?? 0)) : '–'}</td>
                  <td className={(tradeProfit(t) ?? 0) < 0 ? 'neg' : 'pos'}>{gbp(tradeProfit(t))}</td>
                  <td className="acts">
                    <button type="button" className="ghost" onClick={() => setEditing(t.id)} disabled={!canWrite}>
                      {t.salePrice === undefined ? 'Record sale' : 'Edit'}
                    </button>
                    {confirmDelete === t.id ? (
                      <>
                        <button type="button" className="danger" onClick={async () => {
                            const r = await saveDoc(data.dbState, (db) => db.collection('trades').doc(t.id).delete());
                            setDeleteError(r.ok ? undefined : r.message.replace('Not saved', 'Not deleted'));
                            setConfirmDelete(undefined);
                          }}
                        >
                          Delete
                        </button>
                        <button type="button" className="ghost" onClick={() => setConfirmDelete(undefined)}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button type="button" className="ghost" onClick={() => setConfirmDelete(t.id)} disabled={!canWrite}>
                        Delete…
                      </button>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AllowanceLimit({ data }: { data: AppData }) {
  const [value, setValue] = useState(String(data.config.tradingAllowance.limit));
  const [saved, setSaved] = useState(false);
  const n = num(value);
  const changed = n !== undefined && n !== data.config.tradingAllowance.limit;
  const [error, setError] = useState<string>();
  async function save() {
    if (!data.db || n === undefined) return;
    const config = structuredClone(data.config);
    config.tradingAllowance.limit = n;
    const body = toJsonBody({ config, updatedAt: new Date().toISOString() });
    const r = await saveDoc(data.dbState, (db) => db.doc('settings/config').set(body));
    setSaved(r.ok);
    setError(r.ok ? undefined : r.message);
  }
  return (
    <form className="limit" onSubmit={(e) => (e.preventDefault(), void save())}>
      <label>
        Allowance limit (£)
        <input id="allow-limit" inputMode="decimal" value={value} onChange={(e) => (setValue(e.target.value), setSaved(false))} />
      </label>
      <button type="submit" disabled={!changed || !data.configLoaded || !data.db}>
        Save limit
      </button>
      {saved && <span className="ok">Saved</span>}
      {error && <span className="warnc" role="alert">{error}</span>}
    </form>
  );
}

function TradeEditor({ data, trade, onDone }: { data: AppData; trade?: Row; onDone: () => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(trade));
  const [error, setError] = useState<string>();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const sale = num(d.salePrice);
  const suggestedFees = sale !== undefined && d.soldOn === 'ebay' ? ebaySellingFees(sale, data.config).total : undefined;

  async function save() {
    const buyCost = num(d.buyCost);
    if (!d.item.trim() || buyCost === undefined) return setError('Enter the item and what it cost you in total.');
    if (d.sold && sale === undefined) return setError('Enter the sale price, or untick "Sold".');
    const body: Trade = {
      item: d.item.trim(),
      boughtFrom: d.boughtFrom,
      boughtAt: d.boughtAt,
      buyCost,
      createdAt: trade?.createdAt ?? new Date().toISOString(),
      ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
      ...(d.sold && sale !== undefined
        ? {
            soldAt: d.soldAt,
            soldOn: d.soldOn,
            salePrice: sale,
            saleFees: num(d.saleFees) ?? suggestedFees ?? 0,
            salePostage: num(d.salePostage) ?? (d.soldOn === 'ebay' ? data.config.selling.outboundPostage : 0),
          }
        : {}),
    };
    const json = toJsonBody(body);
    // One id per save, so a retried write can't create a second copy.
    const ref = data.db && (trade ? data.db.collection('trades').doc(trade.id) : data.db.collection('trades').doc());
    const r = await saveDoc(data.dbState, () => ref!.set(json));
    if (!r.ok) return setError(r.message);
    onDone();
  }

  return (
    <form className="panel editor" onSubmit={(e) => (e.preventDefault(), void save())}>
      <h3>{trade ? 'Edit entry' : 'Add a purchase'}</h3>
      <label>
        Item
        <input id="tr-item" value={d.item} placeholder="e.g. RTX 3080 10GB Founders Edition" onChange={(e) => set('item', e.target.value)} />
      </label>
      <div className="row">
        <label>
          Bought from
          <select id="tr-from" value={d.boughtFrom} onChange={(e) => set('boughtFrom', e.target.value)}>
            {PLACES.map((p) => (
              <option key={p} value={p}>
                {PLACE_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date bought
          <input id="tr-at" type="date" value={d.boughtAt} onChange={(e) => set('boughtAt', e.target.value)} />
        </label>
        <label>
          Total cost (£)
          <input id="tr-cost" inputMode="decimal" value={d.buyCost} placeholder="Price + postage + fees" onChange={(e) => set('buyCost', e.target.value)} />
        </label>
      </div>
      <label className="check">
        <input id="tr-sold" type="checkbox" checked={d.sold} onChange={(e) => set('sold', e.target.checked)} />
        Sold
      </label>
      {d.sold && (
        <div className="row">
          <label>
            Sold on
            <select id="tr-on" value={d.soldOn} onChange={(e) => set('soldOn', e.target.value)}>
              {PLACES.map((p) => (
                <option key={p} value={p}>
                  {PLACE_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date sold
            <input id="tr-sold-at" type="date" value={d.soldAt} onChange={(e) => set('soldAt', e.target.value)} />
          </label>
          <label>
            Sale price (£)
            <input id="tr-price" inputMode="decimal" value={d.salePrice} onChange={(e) => set('salePrice', e.target.value)} />
          </label>
          <label>
            Selling fees (£)
            <input
              id="tr-fees"
              inputMode="decimal"
              value={d.saleFees}
              placeholder={suggestedFees !== undefined ? `eBay fees: ${suggestedFees.toFixed(2)}` : '0'}
              onChange={(e) => set('saleFees', e.target.value)}
            />
          </label>
          <label>
            Postage you paid (£)
            <input
              id="tr-post"
              inputMode="decimal"
              value={d.salePostage}
              placeholder={d.soldOn === 'ebay' ? String(data.config.selling.outboundPostage) : '0'}
              onChange={(e) => set('salePostage', e.target.value)}
            />
          </label>
        </div>
      )}
      <label>
        Notes
        <input id="tr-notes" value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>
      {d.sold && <p className="muted small">Blank fees and postage use the eBay fee formula and your outbound postage for eBay sales, and £0 for local sales.</p>}
      {error && <p className="neg">{error}</p>}
      <div className="actions">
        <button type="submit">Save</button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
