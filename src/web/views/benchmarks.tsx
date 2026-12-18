import { useEffect, useState } from 'react';
import { benchmarkAge } from '../../core/benchmarks.ts';
import type { Benchmark } from '../../core/types.ts';
import { gbp, localToday, num } from '../format.ts';
import type { AppData } from '../main.tsx';
import { DEFAULT_BENCHMARKS } from '../model.ts';
import { saveDoc, toJsonBody } from '../store.ts';

interface NewItem {
  kind: 'gpu' | 'ram';
  model: string;
  variant: string;
  vram: string;
  generation: 'DDR4' | 'DDR5';
  total: string;
  sticks: string;
  formFactor: 'desktop' | 'laptop';
  price: string;
}
const NEW: NewItem = { kind: 'gpu', model: '', variant: '', vram: '', generation: 'DDR5', total: '', sticks: '2', formFactor: 'desktop', price: '' };

function buildItem(n: NewItem): Benchmark | string {
  const price = n.price.trim() === '' ? null : num(n.price);
  if (price === undefined) return 'Price must be a number, or blank for needs benchmark.';
  const today = localToday();
  if (n.kind === 'gpu') {
    const vram = num(n.vram);
    if (!/^\d{4}$/.test(n.model.trim()) || vram === undefined) return 'Enter a 4-digit model number (e.g. 4070) and the memory size in GB.';
    const variant = n.variant;
    const vLabel = variant ? ` ${variant.replace('ti', 'Ti').replace('super', 'Super')}` : '';
    return {
      id: `rtx-${n.model}${variant ? `-${variant.replace(' ', '-')}` : ''}-${vram}gb`,
      kind: 'gpu',
      label: `RTX ${n.model}${vLabel} ${vram}GB`,
      model: n.model.trim(),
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

export function BenchmarksView({ data }: { data: AppData }) {
  const [items, setItems] = useState<Benchmark[]>(data.benchmarks);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [adding, setAdding] = useState<NewItem>();
  const [addError, setAddError] = useState<string>();
  // Prices as typed, so "29." can become "29.5".
  const [priceText, setPriceText] = useState<Record<string, string>>({});

  // Follow saved data until there are unsaved edits.
  useEffect(() => {
    if (!dirty) {
      setItems(data.benchmarks);
      setPriceText({});
    }
  }, [data.benchmarks, dirty]);

  const change = (id: string, patch: Partial<Benchmark>) => {
    setItems((xs) => xs.map((b) => (b.id === id ? ({ ...b, ...patch } as Benchmark) : b)));
    setDirty(true);
    setStatus(undefined);
  };

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const body = toJsonBody({ items, updatedAt: new Date().toISOString() });
    const r = await saveDoc(data.dbState, (db) => db.doc('settings/benchmarks').set(body));
    setSaving(false);
    if (!r.ok) return setError(r.message);
    setDirty(false);
    setStatus('Saved. Deals are re-scored with the new prices, and the hourly eBay scan uses them from its next run.');
  }

  function add() {
    if (!adding) return;
    const item = buildItem(adding);
    if (typeof item === 'string') return setAddError(item);
    if (items.some((b) => b.id === item.id)) return setAddError(`${item.label} is already in the list.`);
    setItems((xs) => [...xs, item]);
    setDirty(true);
    setAdding(undefined);
    setAddError(undefined);
  }

  const canSave = dirty && !saving && Boolean(data.db) && data.benchmarksLoaded;

  return (
    <section aria-labelledby="bench-h">
      <div className="head">
        <h2 id="bench-h">Benchmarks</h2>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setAdding(NEW)}>
            Add an item
          </button>
          <button type="button" onClick={save} disabled={!canSave}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
      <p className="muted">
        Typical used sold price, from eBay sold listings. The eBay API has no sold prices, so these are yours to keep current. Anything over{' '}
        {data.config.benchmarkMaxAgeDays} days old is flagged. Leave the price blank to mark an item as needs benchmark: it is then never scored.
      </p>
      {!data.benchmarksLoaded && data.db && <p className="muted">Waiting for your saved benchmarks to load before you can save.</p>}
      {dirty && <p className="note">You have unsaved changes.</p>}
      {status && <p className="ok" role="status">{status}</p>}
      {error && <p className="note warn" role="alert">{error}</p>}

      {adding && (
        <form className="panel editor" onSubmit={(e) => (e.preventDefault(), add())}>
          <h3>Add an item</h3>
          <div className="row">
            <label>
              Type
              <select id="nb-kind" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as NewItem['kind'] })}>
                <option value="gpu">NVIDIA graphics card</option>
                <option value="ram">RAM</option>
              </select>
            </label>
            {adding.kind === 'gpu' ? (
              <>
                <label>
                  Model
                  <input id="nb-model" value={adding.model} placeholder="4070" onChange={(e) => setAdding({ ...adding, model: e.target.value })} />
                </label>
                <label>
                  Version
                  <select id="nb-variant" value={adding.variant} onChange={(e) => setAdding({ ...adding, variant: e.target.value })}>
                    <option value="">Standard</option>
                    <option value="ti">Ti</option>
                    <option value="super">Super</option>
                    <option value="ti super">Ti Super</option>
                  </select>
                </label>
                <label>
                  Memory (GB)
                  <input id="nb-vram" inputMode="numeric" value={adding.vram} onChange={(e) => setAdding({ ...adding, vram: e.target.value })} />
                </label>
              </>
            ) : (
              <>
                <label>
                  Generation
                  <select id="nb-gen" value={adding.generation} onChange={(e) => setAdding({ ...adding, generation: e.target.value as NewItem['generation'] })}>
                    <option>DDR5</option>
                    <option>DDR4</option>
                  </select>
                </label>
                <label>
                  Total (GB)
                  <input id="nb-total" inputMode="numeric" value={adding.total} onChange={(e) => setAdding({ ...adding, total: e.target.value })} />
                </label>
                <label>
                  Sticks
                  <input id="nb-sticks" inputMode="numeric" value={adding.sticks} onChange={(e) => setAdding({ ...adding, sticks: e.target.value })} />
                </label>
                <label>
                  Fits
                  <select id="nb-ff" value={adding.formFactor} onChange={(e) => setAdding({ ...adding, formFactor: e.target.value as NewItem['formFactor'] })}>
                    <option value="desktop">Desktop</option>
                    <option value="laptop">Laptop (SO-DIMM)</option>
                  </select>
                </label>
              </>
            )}
            <label>
              Price (£)
              <input id="nb-price" inputMode="decimal" value={adding.price} placeholder="Blank = needs benchmark" onChange={(e) => setAdding({ ...adding, price: e.target.value })} />
            </label>
          </div>
          {addError && <p className="neg">{addError}</p>}
          <div className="actions">
            <button type="submit">Add</button>
            <button type="button" className="ghost" onClick={() => setAdding(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="scroll">
        <table className="stack bench-t">
          <thead>
            <tr>
              <th>Item</th>
              <th>Price (£)</th>
              <th>Last updated</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((b) => {
              const age = benchmarkAge(b, data.now, data.config.benchmarkMaxAgeDays);
              const status =
                b.price === null ? 'Needs benchmark' : age.stale ? (age.ageDays === null ? 'No date' : `${age.ageDays} days old`) : age.ageDays === 0 ? 'Checked today' : `${age.ageDays}d old`;
              return (
                <tr key={b.id} className={b.price === null || age.stale ? 'flag' : ''}>
                  <td>{b.label}</td>
                  <td>
                    <input
                      id={`bp-${b.id}`}
                      aria-label={`${b.label} price`}
                      inputMode="decimal"
                      className="num"
                      value={priceText[b.id] ?? (b.price === null ? '' : String(b.price))}
                      placeholder="blank"
                      onChange={(e) => {
                        const t = e.target.value;
                        setPriceText((p) => ({ ...p, [b.id]: t }));
                        change(b.id, { price: t.trim() === '' ? null : (num(t) ?? b.price) });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      id={`bd-${b.id}`}
                      aria-label={`${b.label} last updated`}
                      type="date"
                      value={b.lastUpdated ?? ''}
                      onChange={(e) => change(b.id, { lastUpdated: e.target.value || null })}
                    />
                  </td>
                  <td className={b.price === null || age.stale ? 'warnc' : 'muted'}>{status}</td>
                  <td className="acts">
                    <button type="button" className="ghost" onClick={() => change(b.id, { lastUpdated: localToday() })}>
                      Checked today
                    </button>
                    {!DEFAULT_BENCHMARKS.some((d) => d.id === b.id) && (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => {
                          setItems((xs) => xs.filter((x) => x.id !== b.id));
                          setDirty(true);
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Starting prices: RTX 3060 12GB {gbp(299)}, 3070 8GB {gbp(289)}, 3080 10GB {gbp(400)}, 3080 Ti 12GB {gbp(500)}, 3090 24GB {gbp(1180)}.
      </p>
    </section>
  );
}
