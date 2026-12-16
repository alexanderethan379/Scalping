import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { evaluateListing, type Evaluation } from '../core/evaluate.ts';
import { staleBenchmarks } from '../core/benchmarks.ts';
import { allowanceStatus } from '../core/tradingAllowance.ts';
import type { Benchmark, Config, Listing } from '../core/types.ts';
import { DEFAULT_BENCHMARKS, DEFAULT_CONFIG, mergeDefaults, type Trade } from './model.ts';
import { useCollection, useDb, useDocument, type Db } from './store.ts';
import { DealsView } from './views/deals.tsx';
import { CheckView } from './views/check.tsx';
import { LogView } from './views/log.tsx';
import { BenchmarksView } from './views/benchmarks.tsx';
import { SettingsView } from './views/settings.tsx';
import { gbp } from './format.ts';
import { startWhenReady } from './hot.ts';

const ROUTES = [
  ['deals', 'Deals'],
  ['check', 'Check a listing'],
  ['log', 'Bought and sold'],
  ['benchmarks', 'Benchmarks'],
  ['settings', 'Settings'],
] as const;
type Route = (typeof ROUTES)[number][0];

function useRoute(): Route {
  const read = () => {
    const h = location.hash.slice(1);
    return (ROUTES.some(([r]) => r === h) ? h : 'deals') as Route;
  };
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

function useNow(ms = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export interface AppData {
  db?: Db;
  live: boolean;
  config: Config;
  configLoaded: boolean;
  benchmarks: Benchmark[];
  benchmarksLoaded: boolean;
  trades: (Trade & { id: string })[];
  tradesLoaded: boolean;
  now: Date;
}

type StoredListing = Listing & { mock?: boolean; fetchedAt?: string };

function App() {
  const dbState = useDb();
  const db = dbState?.db;
  const route = useRoute();
  const now = useNow();

  const configDoc = useDocument<{ config: Config }>(db, 'settings/config');
  const benchDoc = useDocument<{ items: Benchmark[] }>(db, 'settings/benchmarks');
  const listings = useCollection<StoredListing>(db, 'listings');
  const trades = useCollection<Trade>(db, 'trades');

  const config = useMemo(() => mergeDefaults(DEFAULT_CONFIG, configDoc.value?.config), [configDoc.value]);
  const benchmarks = benchDoc.value?.items ?? DEFAULT_BENCHMARKS;

  const evals = useMemo(
    () => listings.value.map((l) => evaluateListing(l, benchmarks, config, now)),
    [listings.value, benchmarks, config, now],
  );
  const stale = staleBenchmarks(benchmarks, now, config.benchmarkMaxAgeDays);
  const sold = trades.value.filter((t) => t.soldAt && t.salePrice !== undefined) as { soldAt: string; salePrice: number }[];
  const allowance = allowanceStatus(sold, config, now);
  const deals = evals.filter((e) => e.verdict === 'deal');
  const best = deals.reduce<Evaluation | undefined>((b, e) => (!b || (e.ebayProfit ?? 0) > (b.ebayProfit ?? 0) ? e : b), undefined);

  const data: AppData = {
    db,
    live: dbState?.mode === 'live',
    config,
    configLoaded: configDoc.loaded,
    benchmarks,
    benchmarksLoaded: benchDoc.loaded,
    trades: trades.value,
    tradesLoaded: trades.loaded,
    now,
  };

  const anyMock = listings.value.some((l) => l.mock);
  const lastFetch = listings.value.map((l) => l.fetchedAt).filter(Boolean).sort().pop();

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <h1>Deal finder</h1>
            <p>Used graphics cards and RAM, UK. You make every purchase.</p>
          </div>
          <nav className="tabs scroll" aria-label="Sections">
            {ROUTES.map(([r, label]) => (
              <a key={r} href={`#${r}`} aria-current={route === r ? 'page' : undefined}>
                {label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <section className="figures">
        <div className="wrap figs">
          <Figure label="Deals now" value={String(deals.length)} accent={deals.length > 0} />
          <Figure label="Best eBay profit" value={best ? gbp(best.ebayProfit) : '–'} sub={best?.benchmark?.label} />
          <Figure
            label={`Sales since ${new Date(allowance.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}
            value={gbp(allowance.grossSales)}
            sub={`of ${gbp(allowance.limit)} trading allowance`}
            meter={allowance.usedFraction}
            warn={allowance.over}
          />
          <Figure label="Check manually" value={String(evals.filter((e) => e.verdict === 'check_manually').length)} />
        </div>
      </section>

      <main className="wrap">
        {!dbState && <p className="note">Connecting to your saved data…</p>}
        {dbState && !data.live && (
          <p className="note warn">This view can't save. Open the page on claude.ai to keep your log, benchmarks and settings.</p>
        )}
        {(listings.slow || configDoc.slow) && <p className="note warn">Your saved data hasn't loaded yet. What you see may be out of date.</p>}
        {stale.length > 0 && (
          <div className="note warn" role="status">
            <strong>Benchmarks need checking.</strong>
            <ul>
              {stale.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <a href="#benchmarks">Update benchmarks</a>
          </div>
        )}

        {route === 'deals' && (
          <DealsView
            evals={evals}
            now={now}
            loaded={listings.loaded}
            source={
              listings.value.length === 0
                ? undefined
                : `${anyMock ? 'Mock eBay listings for testing, not live' : 'Live eBay listings'}${lastFetch ? `, updated ${new Date(lastFetch).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}`
            }
          />
        )}
        {route === 'check' && <CheckView data={data} />}
        {route === 'log' && <LogView data={data} allowance={allowance} />}
        {route === 'benchmarks' && <BenchmarksView data={data} />}
        {route === 'settings' && <SettingsView data={data} />}
      </main>
      <footer className="wrap foot">
        Never buys, bids or messages sellers. Fees: eBay UK business rates for Computers, Tablets &amp; Networking, checked 16 Dec 2026.
      </footer>
    </>
  );
}

function Figure(p: { label: string; value: string; sub?: string; accent?: boolean; meter?: number; warn?: boolean }): ReactNode {
  return (
    <div className={`fig${p.accent ? ' accent' : ''}${p.warn ? ' over' : ''}`}>
      <span className="fl">{p.label}</span>
      <span className="fv">{p.value}</span>
      {p.sub && <span className="fs">{p.sub}</span>}
      {p.meter !== undefined && (
        <span className="meter" aria-hidden="true">
          <span style={{ width: `${Math.min(100, p.meter * 100)}%` }} />
        </span>
      )}
    </div>
  );
}

startWhenReady(() => createRoot(document.getElementById('app')!).render(<App />));
