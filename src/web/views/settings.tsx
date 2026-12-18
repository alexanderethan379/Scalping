import { useEffect, useState } from 'react';
import type { Config } from '../../core/types.ts';
import { ebaySellingFees } from '../../core/fees.ts';
import { gbp, num } from '../format.ts';
import type { AppData } from '../main.tsx';
import { DEFAULT_CONFIG } from '../model.ts';
import { saveDoc, toJsonBody } from '../store.ts';

type Field = { key: string; label: string; get: (c: Config) => number; put: (c: Config, v: number) => void; pct?: boolean; help?: string };

const FIELDS: { group: string; fields: Field[] }[] = [
  {
    group: 'eBay selling fees',
    fields: [
      { key: 'fvf', label: 'Final value fee', pct: true, get: (c) => c.selling.finalValueFeeRate, put: (c, v) => (c.selling.finalValueFeeRate = v) },
      { key: 'rof', label: 'Regulatory operating fee', pct: true, get: (c) => c.selling.regulatoryOperatingFeeRate, put: (c, v) => (c.selling.regulatoryOperatingFeeRate = v) },
      { key: 'pof', label: 'Per-order fee (£)', get: (c) => c.selling.perOrderFee, put: (c, v) => (c.selling.perOrderFee = v) },
      { key: 'vat', label: 'VAT on fees', pct: true, get: (c) => c.selling.vatRate, put: (c, v) => (c.selling.vatRate = v) },
      {
        key: 'pcb',
        label: 'Postage you charge buyers (£)',
        get: (c) => c.selling.postageChargedToBuyer,
        put: (c, v) => (c.selling.postageChargedToBuyer = v),
        help: 'eBay charges fees on this too. 0 means you offer free postage.',
      },
      { key: 'out', label: 'Your postage cost to send (£)', get: (c) => c.selling.outboundPostage, put: (c, v) => (c.selling.outboundPostage = v) },
    ],
  },
  {
    group: 'Deal rules',
    fields: [
      { key: 'disc', label: 'At least this far below benchmark', pct: true, get: (c) => c.dealRules.minDiscount, put: (c, v) => (c.dealRules.minDiscount = v) },
      { key: 'prof', label: 'And at least this eBay profit (£)', get: (c) => c.dealRules.minEbayProfit, put: (c, v) => (c.dealRules.minEbayProfit = v) },
      { key: 'scam', label: 'Possible scam if more than this below', pct: true, get: (c) => c.dealRules.scamDiscount, put: (c, v) => (c.dealRules.scamDiscount = v) },
      { key: 'age', label: 'Benchmark warning after (days)', get: (c) => c.benchmarkMaxAgeDays, put: (c, v) => (c.benchmarkMaxAgeDays = v) },
    ],
  },
  {
    group: 'Buyer fees',
    fields: [
      { key: 'vf', label: 'Vinted fee: fixed (£)', get: (c) => c.buying.vintedBuyerFee.fixed, put: (c, v) => (c.buying.vintedBuyerFee.fixed = v) },
      { key: 'vr', label: 'Vinted fee: percentage', pct: true, get: (c) => c.buying.vintedBuyerFee.rate, put: (c, v) => (c.buying.vintedBuyerFee.rate = v) },
    ],
  },
  {
    group: 'Trading allowance',
    fields: [{ key: 'lim', label: 'Limit (£)', get: (c) => c.tradingAllowance.limit, put: (c, v) => (c.tradingAllowance.limit = v) }],
  },
];

const show = (f: Field, c: Config) => String(f.pct ? Math.round(f.get(c) * 10000) / 100 : f.get(c));

export function SettingsView({ data }: { data: AppData }) {
  const fromConfig = (c: Config) => Object.fromEntries(FIELDS.flatMap((g) => g.fields).map((f) => [f.key, show(f, c)]));
  const [vals, setVals] = useState<Record<string, string>>(() => fromConfig(data.config));
  const [sellerType, setSellerType] = useState(data.config.selling.sellerType);
  const [assumePrivate, setAssumePrivate] = useState(data.config.buying.ebayBuyerProtection.assumePrivateWhenUnknown);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (dirty) return;
    setVals(fromConfig(data.config));
    setSellerType(data.config.selling.sellerType);
    setAssumePrivate(data.config.buying.ebayBuyerProtection.assumePrivateWhenUnknown);
  }, [data.config, dirty]);

  function build(): Config | string {
    const c = structuredClone(data.config);
    for (const f of FIELDS.flatMap((g) => g.fields)) {
      const n = num(vals[f.key] ?? '');
      if (n === undefined || n < 0) return `${f.label} must be a number.`;
      f.put(c, f.pct ? n / 100 : n);
    }
    c.selling.sellerType = sellerType;
    c.buying.ebayBuyerProtection.assumePrivateWhenUnknown = assumePrivate;
    return c;
  }
  const preview = build();

  async function save(config: Config) {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    const body = toJsonBody({ config, updatedAt: new Date().toISOString() });
    const r = await saveDoc(data.dbState, (db) => db.doc('settings/config').set(body));
    setSaving(false);
    if (!r.ok) return setError(r.message);
    setDirty(false);
    setStatus('Saved. Every listing is re-scored with these settings, and the hourly eBay scan uses them from its next run.');
  }

  const touch = () => (setDirty(true), setStatus(undefined), setError(undefined));
  const canSave = dirty && !saving && typeof preview !== 'string' && Boolean(data.db) && data.configLoaded;

  return (
    <section aria-labelledby="set-h">
      <div className="head">
        <h2 id="set-h">Settings</h2>
        <div className="actions">
          {confirmReset ? (
            <>
              <button type="button" className="danger" onClick={() => (setConfirmReset(false), void save(structuredClone(DEFAULT_CONFIG)))}>
                Reset all settings
              </button>
              <button type="button" className="ghost" onClick={() => setConfirmReset(false)}>
                Keep mine
              </button>
            </>
          ) : (
            <button type="button" className="ghost" onClick={() => setConfirmReset(true)} disabled={!data.db || !data.configLoaded}>
              Reset to defaults…
            </button>
          )}
          <button type="button" onClick={() => typeof preview !== 'string' && void save(preview)} disabled={!canSave}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
      {!data.configLoaded && data.db && <p className="muted">Waiting for your saved settings to load before you can save.</p>}
      {status && <p className="ok" role="status">{status}</p>}
      {error && <p className="note warn" role="alert">{error}</p>}
      {typeof preview === 'string' && <p className="neg">{preview}</p>}
      {typeof preview !== 'string' && (
        <p className="note">
          With these settings, selling at {gbp(400)} costs {gbp(ebaySellingFees(400, preview).total)} in eBay fees.
        </p>
      )}

      <form className="settings" onSubmit={(e) => e.preventDefault()}>
        <fieldset className="panel">
          <legend>Who you sell as</legend>
          <label>
            Seller type
            <select id="set-seller" value={sellerType} onChange={(e) => (setSellerType(e.target.value as Config['selling']['sellerType']), touch())}>
              <option value="business">Business seller (fees apply)</option>
              <option value="private">Private seller (no selling fees)</option>
            </select>
          </label>
          <label className="check">
            <input id="set-assume" type="checkbox" checked={assumePrivate} onChange={(e) => (setAssumePrivate(e.target.checked), touch())} />
            When eBay doesn't say, assume the seller is private and add the Buyer Protection fee
          </label>
        </fieldset>
        {FIELDS.map((g) => (
          <fieldset key={g.group} className="panel">
            <legend>{g.group}</legend>
            <div className="grid">
              {g.fields.map((f) => (
                <label key={f.key}>
                  {f.label}
                  {f.pct ? ' (%)' : ''}
                  <input id={`set-${f.key}`} inputMode="decimal" value={vals[f.key] ?? ''} onChange={(e) => (setVals({ ...vals, [f.key]: e.target.value }), touch())} />
                  {f.help && <small className="muted">{f.help}</small>}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </form>
      <p className="muted small">
        eBay Buyer Protection on private sellers: £0.10 + 7% up to £20, 4% from £20 to £300, 2% from £300 to £4,000. Change these in the repo's config file
        if eBay changes them.
      </p>
    </section>
  );
}
