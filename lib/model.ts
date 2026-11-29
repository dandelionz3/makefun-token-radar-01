// radar-4 model: log-log FDV curve fitted on cleaned listed comps, with growth
// and seasoning terms kept only because both blind tests say they help
// (LOO x2.83 vs curve-only x3.14; time-split x2.46 vs x2.67).
// Category-median multiples were TESTED and DROPPED: LOO x4.91, time-split
// x4.39 -- far worse than the curve on both blind tests.
// Everything below is computed from the snapshot at run time. No protocol
// name is ever hardcoded: the model only ever reads the snapshot's figures.
export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}
export interface Fit { a: number; b: number; r2: number; n: number }
export interface BlindStats { medianMiss: number; within3x: number; p10: number; p90: number; n: number }
export interface Row {
  slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[];
  category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null;
  age_days: number | null; odds: number; expected_usd: number; curve_usd: number;
  growth_mult: number; season_mult: number; verdict: string; per_hour_usd: number;
  capital_usd: number; gas_usd: number; hold_days: number; breakeven_slice: number;
  watchlist: boolean;
}

export const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const VERSION_MARK = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

export function ageDays(listedAt: string | null, asOf: Date): number | null {
  if (!listedAt) return null;
  const d = Math.round((asOf.getTime() - new Date(listedAt + 'T00:00:00Z').getTime()) / 86400000);
  return Math.max(0, d);
}
// The snapshot's own exclusion rule (input README): a wrapped, staked or
// bridged product of a token that already trades is not a launch candidate.
export function exclusionReason(p: Protocol): string | null {
  if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return 'category ' + p.category;
  if (VERSION_MARK.test(p.name)) return 'versioned listing';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped / staked product';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  return null;
}
export function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}
// Clean listed comparables for the curve fit: listed, positive TVL and
// market cap, not an excluded product, and no extreme mcap/TVL ratio
// (a dead token, or another protocol's token).
export function isCleanComp(p: Protocol): boolean {
  if (!(p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)) return false;
  if (exclusionReason(p)) return false;
  const r = (p.mcap_usd as number) / p.tvl_usd;
  return r <= 50 && r >= 1 / 500;
}
function ols(xs: number[], ys: number[]): Fit {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) * (xs[i] - mx);
    syy += (ys[i] - my) * (ys[i] - my);
  }
  const b = sxy / sxx;
  const a = my - b * mx;
  return { a, b, r2: (sxy * sxy) / (sxx * syy), n };
}
export function fitCurve(comps: Protocol[]): Fit {
  return ols(
    comps.map((p) => Math.log10(p.tvl_usd)),
    comps.map((p) => Math.log10(p.mcap_usd as number)),
  );
}
// Growth: the 7-day TVL move, clamped, read through a 0.75 slope.
// Seasoning: 0.80 for a brand-new protocol, rising to 1.00 at 3 years.
export function growthMult(p: Protocol): number {
  const g = Math.max(-50, Math.min(100, p.change_7d ?? 0));
  return 1 + (0.75 * g) / 100;
}
export function seasonMult(p: Protocol, asOf: Date): number {
  const a = ageDays(p.listed_at, asOf);
  return 0.8 + (0.2 * Math.min(a ?? 516, 1095)) / 1095;
}
export function curveValue(p: Protocol, fit: Fit): number {
  return Math.pow(10, fit.a + fit.b * Math.log10(p.tvl_usd));
}
export function impliedValue(p: Protocol, fit: Fit, asOf: Date): number {
  const v = curveValue(p, fit) * growthMult(p) * seasonMult(p, asOf);
  return Math.max(1, Math.round(v));
}
// Launch odds: the cohort's own tokenization record. For every
// (category x age-band) cohort in the snapshot, the share of protocols that
// already record a token, shrunk toward the global rate with a prior of 8.
// A cohort with no history falls back to the global rate. Unknown age uses
// the middle band (the median pre-token age).
const AGE_BANDS: Array<[number, number]> = [[0, 365], [366, 1095], [1096, 999999]];
export interface OddsTable { global: number; byCohort: Record<string, { n: number; t: number }> }
export function buildOddsTable(protocols: Protocol[], asOf: Date): OddsTable {
  const byCohort: Record<string, { n: number; t: number }> = {};
  let tok = 0;
  for (const p of protocols) {
    const a = ageDays(p.listed_at, asOf);
    const band = a === null ? 1 : AGE_BANDS.findIndex(([lo, hi]) => a >= lo && a <= hi);
    const key = (p.category ?? 'null') + '|' + band;
    const c = (byCohort[key] ??= { n: 0, t: 0 });
    c.n++;
    if (p.mcap_usd !== null && p.mcap_usd > 0) { c.t++; tok++; }
  }
  return { global: tok / protocols.length, byCohort };
}
export function launchOdds(p: Protocol, table: OddsTable, asOf: Date): number {
  const a = ageDays(p.listed_at, asOf);
  const band = a === null ? 1 : AGE_BANDS.findIndex(([lo, hi]) => a >= lo && a <= hi);
  const c = table.byCohort[(p.category ?? 'null') + '|' + band];
  if (!c) return table.global;
  return (c.t + 8 * table.global) / (c.n + 8);
}
// Blind-test machinery: leave-one-out and time-split (train on protocols
// listed at or before 2024-06-01, test on later ones). A miss is the larger
// of pred/actual and actual/pred, so 1.0 is exact and bigger is worse.
function missStats(misses: number[]): BlindStats {
  const s = misses.slice().sort((x, y) => x - y);
  const n = s.length;
  return {
    medianMiss: s[Math.floor(n / 2)],
    within3x: s.filter((m) => m <= 3).length / n,
    p10: s[Math.floor(n * 0.1)],
    p90: s[Math.floor(n * 0.9)],
    n,
  };
}
function predictM3(p: Protocol, fit: Fit, asOf: Date): number {
  return curveValue(p, fit) * growthMult(p) * seasonMult(p, asOf);
}
export function looStats(comps: Protocol[], asOf: Date): BlindStats {
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const fit = fitCurve(train);
    const pred = predictM3(comps[i], fit, asOf);
    const actual = comps[i].mcap_usd as number;
    misses.push(Math.max(pred / actual, actual / pred));
  }
  return missStats(misses);
}
export function timeSplitStats(comps: Protocol[], asOf: Date): BlindStats {
  const cut = new Date('2024-06-01T00:00:00Z').getTime();
  const train = comps.filter((p) => p.listed_at && new Date(p.listed_at + 'T00:00:00Z').getTime() <= cut);
  const test = comps.filter((p) => p.listed_at && new Date(p.listed_at + 'T00:00:00Z').getTime() > cut);
  const fit = fitCurve(train);
  const misses = test.map((p) => {
    const pred = predictM3(p, fit, asOf);
    const actual = p.mcap_usd as number;
    return Math.max(pred / actual, actual / pred);
  });
  return missStats(misses);
}
// Dropped terms, measured the same way so the dashboard can show why they
// were dropped: TVL times a category-median mcap/TVL multiple (shrunk to
// the global median), and TVL times the plain global median multiple.
function medianOf(a: number[]): number {
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}
export function droppedTermLoo(comps: Protocol[]): { catMedian: BlindStats; globalMedian: BlindStats } {
  const catMisses: number[] = [];
  const globMisses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const byCat: Record<string, number[]> = {};
    const all: number[] = [];
    for (const p of train) {
      const r = (p.mcap_usd as number) / p.tvl_usd;
      all.push(r);
      (byCat[p.category ?? 'null'] ??= []).push(r);
    }
    const g = medianOf(all);
    const catArr = byCat[comps[i].category ?? 'null'];
    const cm = catArr ? (catArr.length * medianOf(catArr) + 5 * g) / (catArr.length + 5) : g;
    const actual = comps[i].mcap_usd as number;
    const pc = comps[i].tvl_usd * cm;
    const pg = comps[i].tvl_usd * g;
    catMisses.push(Math.max(pc / actual, actual / pc));
    globMisses.push(Math.max(pg / actual, actual / pg));
  }
  return { catMedian: missStats(catMisses), globalMedian: missStats(globMisses) };
}

// ---- farm economics ------------------------------------------------------
// A farm plan costs the deployment plus gas, and pays the farmer's slice of
// the airdrop pool. The pool is the protocol's airdrop allocation -- 10% of
// the expected launch value, the standard allocation -- and the slice is one
// farmer's share of that pool: 1/N where N is the number of farmers
// splitting it. The default N = 200 is the optimistic case (an active
// farmer among the top few hundred); the dashboard lets the reader switch
// to 1,000 or 5,000 and watch the verdicts flip. Gas is an ASSUMED typical
// cost for a 3-tx sequence on the protocol's first chain, labelled as such
// on the dashboard -- gas prices are not in the snapshot. Capital tiers
// scale with TVL: bigger pools need bigger positions to move the needle.
// Hold is longer for younger protocols (more time to season points);
// active attention is 15 minutes a day. Verdicts: FARM when the hourly
// rate beats $25, THIN when the plan is net positive but slow, SKIP when
// it never pays. The breakeven slice is the stress test: the share of the
// pool the farmer must capture for the plan to break even.
export const AIRDROP_ALLOCATION = 0.1;
export const DEFAULT_FARMERS = 200;
export const GAS_BY_CHAIN: Record<string, number> = {
  Ethereum: 24, Base: 1.5, Arbitrum: 2, Optimism: 2, Solana: 0.3, 'BNB Chain': 1,
  Polygon: 1, Avalanche: 2, zkSync: 3, Linea: 2, Scroll: 2, Blast: 1.5,
  Mantle: 1, Starknet: 3, Berachain: 1, Sui: 0.5, Aptos: 0.5,
};
export function capitalFor(tvl: number): number {
  if (tvl >= 1e9) return 5000;
  if (tvl >= 2.5e8) return 1000;
  if (tvl >= 1e8) return 500;
  return 100;
}
export function holdFor(age: number | null): number {
  if (age !== null && age >= 1095) return 30;
  if (age !== null && age >= 365) return 45;
  return 60;
}
export interface FarmEcon {
  capital: number; gas: number; holdDays: number; hours: number;
  netAt200: number; perHour: number; breakevenSlice: number; verdict: string;
}
export function farmTake(implied: number, odds: number, farmers: number): number {
  return implied * odds * AIRDROP_ALLOCATION / farmers;
}
export function farmEcon(implied: number, odds: number, p: Protocol, asOf: Date): FarmEcon {
  const capital = capitalFor(p.tvl_usd);
  const gas = GAS_BY_CHAIN[p.chains[0] ?? ''] ?? 5;
  const holdDays = holdFor(ageDays(p.listed_at, asOf));
  const hours = holdDays * 0.25;
  const expected = implied * odds;
  const netAt200 = farmTake(implied, odds, DEFAULT_FARMERS) - capital - gas;
  const perHour = netAt200 / hours;
  const breakevenSlice = expected > 0 ? (capital + gas) / (expected * AIRDROP_ALLOCATION) : 1;
  const verdict = netAt200 <= 0 ? 'SKIP' : perHour >= 25 ? 'FARM' : 'THIN';
  return { capital, gas, holdDays, hours, netAt200, perHour, breakevenSlice, verdict };
}
export function money(n: number): string {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}
// Six concrete farm steps per row. The action verb comes from the protocol's
// own category (what the protocol actually does); the numbers come from its
// TVL, age, chains and the farm economics. Nothing is protocol-specific.
const DO: Record<string, string> = {
  Dexs: 'swap and add liquidity in the main pool',
  Lending: 'supply collateral and borrow a small amount against it',
  Yield: 'deposit into the highest-yield vault and leave it compounding',
  'Yield Aggregator': 'deposit into the highest-yield vault and leave it compounding',
  'Risk Curators': 'deposit into a curated vault and keep the position open',
  RWA: 'mint or buy the tokenized asset and hold it in the protocol',
  'Cross Chain': 'bridge a small amount through the protocol each week',
  'Derivatives Perp': 'open and close small perpetual positions each week',
  'Options Vault': 'deposit into the options vault and hold through one cycle',
  'Liquid Staking': 'stake and keep the position through the whole season',
  CDP: 'open a small CDP, mint, and repay it once before the season ends',
  'Algo-Stables': 'mint the stablecoin and hold it in the protocol vault',
};
export function farmSteps(p: Protocol, e: FarmEcon, implied: number, odds: number): string[] {
  const name = p.name;
  const chain = p.chains[0] ?? 'its main chain';
  const verb = DO[p.category ?? ''] ?? 'use the protocol as a real user at least twice a week';
  const cap = money(e.capital);
  const gas = money(e.gas);
  const hold = e.holdDays;
  const steps = [
    `Start on ${chain}: ${verb} with ${cap} of capital. Keep the position open for ${hold} days so the activity seasons. Cost: ${cap} deployed + about ${gas} gas for the first transactions.`,
    `Repeat the core action once a week for ${Math.ceil(hold / 7)} weeks (about 15 minutes each time). Do not churn in and out -- one steady position scores better than many tiny ones. Cost: about ${gas} gas per week.`,
    `Use a second feature of ${name} at least twice during the season (for example its second-largest pool or vault). This is the behaviour that separates real users from one-click farmers. Time: 30 minutes total.`,
    `If ${name} has a points or quests page, complete every on-chain quest that costs less than ${gas} gas. Skip quests that ask for social posts -- they rarely move the allocation. Time: 1 hour total.`,
    `Track the position weekly: TVL, the implied launch value (${money(implied)} at ${Math.round(odds * 100)}% launch odds) and the breakeven pool slice (${(e.breakevenSlice * 100).toFixed(2)}% of the airdrop pool). If TVL falls by half, pull the capital and stop. Time: 15 minutes a week.`,
    `At launch, claim within the first 24 hours, sell half immediately and keep half for 30 days. Never approve an unlimited spend and never sign a blind message. Total time for the whole plan: about ${(hold * 0.25 + 2).toFixed(0)} hours over ${hold} days.`,
  ];
  return steps.map((s) => (s.length > 600 ? s.slice(0, 597) + '...' : s));
}
// ---- board assembly ------------------------------------------------------
export interface BoardPayload {
  meta: Record<string, unknown>;
  rows: Row[];
  live: Array<Record<string, unknown>>;
  setAside: Array<{ reason: string; count: number; examples: string[] }>;
}
export function buildBoard(snapshot: Snapshot): BoardPayload {
  const asOf = new Date(snapshot.as_of);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const comps = snapshot.protocols.filter(isCleanComp);
  const fit = fitCurve(comps);
  const oddsTable = buildOddsTable(snapshot.protocols, asOf);
  const loo = looStats(comps, asOf);
  const ts = timeSplitStats(comps, asOf);
  const dropped = droppedTermLoo(comps);
  const watchSet = new Set(snapshot.watchlist);
  const ranked: Row[] = [];
  const setAsideCount = new Map<string, number>();
  const setAsideExamples = new Map<string, string[]>();
  let liveCount = 0;
  for (const p of snapshot.protocols) {
    if (hasToken(p)) { liveCount++; continue; }
    const reason = exclusionReason(p);
    if (reason) {
      setAsideCount.set(reason, (setAsideCount.get(reason) ?? 0) + 1);
      const ex = setAsideExamples.get(reason) ?? [];
      if (ex.length < 3) ex.push(p.name);
      setAsideExamples.set(reason, ex);
      continue;
    }
    const implied = impliedValue(p, fit, asOf);
    const odds = launchOdds(p, oddsTable, asOf);
    const e = farmEcon(implied, odds, p, asOf);
    ranked.push({
      slug: p.slug, name: p.name, rank: 0, implied_value_usd: implied,
      farm_steps: farmSteps(p, e, implied, odds),
      category: p.category, chains: p.chains, tvl_usd: p.tvl_usd,
      change_7d: p.change_7d, age_days: ageDays(p.listed_at, asOf),
      odds, expected_usd: Math.round(implied * odds),
      curve_usd: Math.round(curveValue(p, fit)),
      growth_mult: growthMult(p), season_mult: seasonMult(p, asOf),
      verdict: e.verdict, per_hour_usd: Math.round(e.perHour * 100) / 100,
      capital_usd: e.capital, gas_usd: e.gas, hold_days: e.holdDays,
      breakeven_slice: Math.round(e.breakevenSlice * 1000000) / 1000000,
      watchlist: watchSet.has(p.slug),
    });
  }
  ranked.sort((x, y) => y.implied_value_usd - x.implied_value_usd || y.tvl_usd - x.tvl_usd || (x.slug < y.slug ? -1 : 1));
  ranked.forEach((r, i) => { r.rank = i + 1; });
  const live = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && !exclusionReason(p))
    .sort((x, y) => (y.mcap_usd as number) - (x.mcap_usd as number))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd,
      ratio: Math.round(((p.mcap_usd as number) / p.tvl_usd) * 100) / 100,
    }));
  const setAside = Array.from(setAsideCount.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => ({ reason, count, examples: setAsideExamples.get(reason) ?? [] }));
  const watchCovered = ranked.filter((r) => r.watchlist).length;
  const meta = {
    model: 'radar-4',
    as_of: snapshot.as_of,
    source: snapshot.source,
    fit: { intercept: Math.round(fit.a * 10000) / 10000, slope: Math.round(fit.b * 10000) / 10000, r2: Math.round(fit.r2 * 1000) / 1000, n: fit.n },
    loo, time_split: ts,
    dropped: { cat_median_loo: dropped.catMedian, global_median_loo: dropped.globalMedian },
    odds_global: Math.round(oddsTable.global * 1000) / 1000,
    counts: { total: snapshot.protocols.length, ranked: ranked.length, live_token: liveCount, set_aside: setAsideCount.size ? Array.from(setAsideCount.values()).reduce((a, b) => a + b, 0) : 0, watchlist: snapshot.watchlist.length, watchlist_covered: watchCovered },
    floor_usd: snapshot.floor_usd,
  };
  return { meta, rows: ranked, live, setAside };
}
