// Launch Radar model — comps-calibrated, snapshot-only, deterministic.
//
// Idea: a pre-token protocol is priced the way the snapshot's own traded
// protocols are priced. From every protocol that already has a token we take
// mcap/TVL multiples, shrink each category's median multiple toward the
// global median (small categories borrow strength), then adjust for 7-day
// momentum, time tracked without a token, and chain breadth. No protocol
// name is special-cased; the same function prices every row. The board
// carries every rankable pre-token protocol in the snapshot (the 40-protocol
// watchlist plus all smaller ones), so coverage is total, not sampled.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: Protocol[]; watchlist: string[];
}

const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const DAY = 86_400_000;

export const isPreToken = (p: Protocol): boolean =>
  p.mcap_usd === null && p.gecko_id === null && p.symbol === null;

// Rankable = records no token and is not a wrapped/staked/bridged product of
// one that trades (mirrors the watchlist rule, without its $50M floor).
export const isRankable = (p: Protocol): boolean =>
  isPreToken(p) && !EXCLUDED.has(p.category ?? '') &&
  !VERSIONED.test(p.name) && !WRAPPED.test(p.name);

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(asOf + 'T00:00:00Z');
  const b = Date.parse(listedAt + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY));
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));
const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

export interface Calibration {
  comps: number;              // traded protocols used to price the board
  global_multiple: number;    // median mcap/TVL across comps
  loglog_slope: number;       // OLS of ln(mcap) on ln(TVL), diagnostic
  loglog_r2: number;
  median_fold_error: number;  // typical miss of the log-log fit, as a factor
  category_multiples: Record<string, { n: number; multiple: number }>;
}

// Price calibration from the snapshot's traded protocols only.
export function calibrate(snap: Snapshot): Calibration {
  const comps = snap.protocols.filter(
    (p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd >= 5_000_000 && p.category !== 'CEX');
  const multiples = comps.map((p) => p.mcap_usd! / p.tvl_usd);
  const global = median(multiples);

  const byCat = new Map<string, number[]>();
  for (const p of comps) {
    const key = p.category ?? 'Uncategorised';
    byCat.set(key, [...(byCat.get(key) ?? []), p.mcap_usd! / p.tvl_usd]);
  }
  // Shrinkage: a category with n comps keeps n/(n+6) of its own median.
  const category_multiples: Calibration['category_multiples'] = {};
  for (const [cat, xs] of [...byCat.entries()].sort()) {
    const w = xs.length / (xs.length + 6);
    const blended = Math.exp(w * Math.log(median(xs)) + (1 - w) * Math.log(global));
    category_multiples[cat] = { n: xs.length, multiple: round4(clamp(blended, 0.02, 1.5)) };
  }

  const xs = comps.map((p) => Math.log(p.tvl_usd));
  const ys = comps.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let cov = 0, varx = 0, ssr = 0, sst = 0;
  const slope0 = xs.reduce((acc, x, i) => acc + (x - mx) * (ys[i]! - my), 0) /
    xs.reduce((acc, x) => acc + (x - mx) ** 2, 0);
  const intercept = my - slope0 * mx;
  xs.forEach((x, i) => {
    cov += (x - mx) * (ys[i]! - my); varx += (x - mx) ** 2;
    ssr += (ys[i]! - (intercept + slope0 * x)) ** 2; sst += (ys[i]! - my) ** 2;
  });
  const fold = median(ys.map((y, i) => Math.abs(y - (intercept + slope0 * xs[i]!))));
  return {
    comps: comps.length,
    global_multiple: round4(global),
    loglog_slope: round4(cov / varx),
    loglog_r2: round4(1 - ssr / sst),
    median_fold_error: round4(Math.exp(fold)),
    category_multiples,
  };
}

export interface Priced {
  implied: number; multiple: number; momentum: number;
  maturity: number; breadth: number; age: number | null;
  low: number; high: number; farm_score: number;
}

export function price(p: Protocol, snap: Snapshot, cal: Calibration): Priced {
  const cat = cal.category_multiples[p.category ?? 'Uncategorised'];
  const multiple = cat ? cat.multiple : cal.global_multiple;
  const age = ageDays(snap.as_of, p.listed_at);
  // Momentum: tanh keeps a one-week spike from dominating the price.
  const momentum = 1 + 0.18 * Math.tanh((p.change_7d ?? 0) / 40);
  // Maturity: longer tracked with no token = more launch-ready, capped.
  const maturity = 0.72 + 0.28 * Math.min((age ?? 365) / 1095, 1);
  // Breadth: multi-chain presence, logarithmic so 15 chains != 15x value.
  const breadth = 1 + 0.05 * Math.log1p(Math.max(0, p.chains.length - 1));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * maturity * breadth));
  const fold = Math.max(1.5, cal.median_fold_error);
  // Farm score (0-100): value density, accessibility, momentum, maturity.
  const density = clamp(Math.log10(implied / Math.max(p.tvl_usd, 1) + 0.01) + 2, 0, 1);
  const access = clamp(p.chains.length / 8, 0, 1);
  const mom = clamp(0.5 + (p.change_7d ?? 0) / 80, 0, 1);
  const farm = Math.round(100 * (0.4 * density + 0.25 * access + 0.2 * mom + 0.15 * (maturity - 0.72) / 0.28));
  return {
    implied, multiple, momentum: round4(momentum), maturity: round4(maturity),
    breadth: round4(breadth), age,
    low: Math.max(1, Math.round(implied / fold)), high: Math.round(implied * fold),
    farm_score: clamp(farm, 1, 99),
  };
}

// Category-specific farm action: what a reader actually does, with capital
// scaled to protocol size. Derived from the record, never a name list.
function action(p: Protocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (/lend|cdp|collateral/.test(c)) return `Supply $${capital} of USDC to ${n} on ${chain}, then borrow a small amount against it and repay after a week so both sides of the market record activity.`;
  if (/dex|yield|farm/.test(c)) return `Add $${capital} to a main ${n} pool on ${chain} (stable pair if offered), claim any emissions weekly and restake them instead of selling.`;
  if (/curator|allocator/.test(c)) return `Deposit $${capital} into a ${n} vault on ${chain} and keep the vault shares; add a second small deposit in a later week.`;
  if (/rwa/.test(c)) return `Mint or buy $${capital} of ${n}'s yield asset on ${chain} through its own app and hold it in the same wallet.`;
  if (/stable/.test(c)) return `Mint $${capital} of ${n}'s stable asset on ${chain} and use it in one partner pool rather than leaving it idle.`;
  if (/perpetual|derivative|basis/.test(c)) return `Deposit $${capital} of margin on ${n} (${chain}) and run one small delta-neutral hedge; volume, not leverage, is the point.`;
  if (/insurance/.test(c)) return `Buy $${capital} of cover through ${n} on ${chain} and keep the policy active for its full term.`;
  if (/restak|staking/.test(c)) return `Stake $${capital} through ${n} on ${chain}, delegate to an operator if asked, and keep the receipt token.`;
  if (/chain/.test(c)) return `Bridge $${capital} onto ${n} and use two native apps there (a swap and a lend) so the wallet is active on-chain.`;
  if (/payment/.test(c)) return `Route $${capital} through ${n} on ${chain} in two separate payments a week apart.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open, topping up once in a later week.`;
}

export function farmSteps(p: Protocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = p.tvl_usd >= 1e9 ? 250 : p.tvl_usd >= 1e8 ? 150 : p.tvl_usd >= 2e7 ? 100 : 50;
  const hold = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const gas = capital >= 150 ? 8 : 4;
  return [
    `Start with a fresh wallet funded only for this farm; write its seed phrase on paper, offline, and never type it into a website. Cost: under $3 of gas. Time: 5 minutes.`,
    `${action(p, capital, chain)} Cost: $${capital} of capital plus about $${gas} of gas. Time: 15 minutes to set up.`,
    `Repeat one qualifying action each week on ${chain} (deposit, swap, borrow or vote) so activity spans several snapshots. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Hold the position at least ${hold} days; withdrawing early usually forfeits points, and a rushed exit can cost more in slippage than the farm earns. Cost: the $${capital} stays deployed. Time: ${hold} days.`,
    `Check eligibility only from links ${p.name} itself publishes; a real claim never asks for your seed phrase or a payment to unlock. Cost: nothing to check. Time: 10 minutes.`,
    `Log wallet, dates, amounts and transaction hashes; if no token or points appear after ${hold + 30} days, unwind in one transaction and redeploy. Cost: about $${gas} of gas to exit. Time: 10 minutes.`,
  ];
}

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: null; listed_at: string | null; gecko_id: null; symbol: null;
  token_status: 'pre-token'; watchlist: boolean; age_days: number | null;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  farm_score: number;
  model: { multiple: number; momentum: number; maturity: number; breadth: number };
  farm_steps: string[];
}

export function buildBoard(snap: Snapshot, cal: Calibration): BoardRow[] {
  const watch = new Set(snap.watchlist);
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Protocol>();
  for (const slug of snap.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosen.set(slug, p);
  }
  for (const p of snap.protocols) if (isRankable(p)) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => ({ p, v: price(p, snap, cal) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map(({ p, v }, i) => ({
    rank: i + 1, slug: p.slug, name: p.name, category: p.category,
    chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d,
    mcap_usd: null, listed_at: p.listed_at, gecko_id: null, symbol: null,
    token_status: 'pre-token', watchlist: watch.has(p.slug), age_days: v.age,
    implied_value_usd: v.implied, implied_low_usd: v.low, implied_high_usd: v.high,
    farm_score: v.farm_score,
    model: { multiple: v.multiple, momentum: v.momentum, maturity: v.maturity, breadth: v.breadth },
    farm_steps: farmSteps(p, v.age),
  }));
}

export function boardIssue(board: BoardRow[], snap: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `missing watchlist: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `only ${board.length} rows`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank gap at ${i + 1}`;
    if (i && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `value rises at rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad value ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps ${r.slug}`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `step length ${r.slug}: ${s.length}`;
  }
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols) ||
      !Array.isArray(raw.watchlist)) throw new Error('snapshot shape not recognised');
  const protocols = (raw.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug), name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: Number(p.tvl_usd),
    change_7d: typeof p.change_7d === 'number' ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: raw.as_of, source: String(raw.source ?? ''),
    floor_usd: Number(raw.floor_usd ?? 0), protocols,
    watchlist: raw.watchlist as string[],
  };
}

// Dashboard payload: board rows plus calibration and the traded comps, so the
// page can show its working and separate live tokens from pre-token rows.
export function radarData(snap: Snapshot, cal: Calibration, board: BoardRow[]): unknown {
  const live = snap.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && (p.mcap_usd ?? 0) > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({ name: p.name, category: p.category, tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd, multiple: round4(p.mcap_usd! / Math.max(p.tvl_usd, 1)) }));
  return {
    as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd,
    universe: snap.protocols.length, watchlist_size: snap.watchlist.length,
    board_size: board.length, calibration: cal, rows: board, live,
  };
}
