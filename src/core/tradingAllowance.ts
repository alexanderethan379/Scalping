import { roundPence } from './money.ts';
import type { Config } from './types.ts';

/** Start of the UK tax year containing `date` (6 April by default). */
export function taxYearStart(date: Date, config: Config): Date {
  const { taxYearStartMonth: m, taxYearStartDay: d } = config.tradingAllowance;
  const year = date.getUTCFullYear();
  const thisYear = new Date(Date.UTC(year, m - 1, d));
  return date.getTime() >= thisYear.getTime() ? thisYear : new Date(Date.UTC(year - 1, m - 1, d));
}

export interface AllowanceStatus {
  since: string;
  grossSales: number;
  limit: number;
  remaining: number;
  usedFraction: number;
  over: boolean;
}

/** Gross sales (not profit) since the start of the tax year, against the trading allowance. */
export function allowanceStatus(
  sales: readonly { soldAt: string; salePrice: number }[],
  config: Config,
  now: Date = new Date(),
): AllowanceStatus {
  const start = taxYearStart(now, config);
  const grossSales = roundPence(
    sales.filter((s) => new Date(s.soldAt).getTime() >= start.getTime()).reduce((sum, s) => sum + s.salePrice, 0),
  );
  const limit = config.tradingAllowance.limit;
  return {
    since: start.toISOString().slice(0, 10),
    grossSales,
    limit,
    remaining: roundPence(Math.max(0, limit - grossSales)),
    usedFraction: limit > 0 ? grossSales / limit : 1,
    over: grossSales > limit,
  };
}
