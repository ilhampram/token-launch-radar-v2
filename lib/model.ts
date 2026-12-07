// Token Radar model "radar-7": one sealed snapshot in, one ranked board out.
//
// The board ranks the protocols that record no token yet, by what a launch
// would be worth if the protocol's record stayed as it is. The value model
// is computed entirely from the snapshot's own figures: the category
// multiple is the median market-cap-to-TVL ratio of the protocols that
// already trade in the same category, so no number in the model is a guess
// written by hand. No protocol name is ever special-cased.
//
//   category_multiple = median(mcap_usd / tvl_usd) of tokenized protocols
//                       in the same category, clamped to [0.15, 2.5];
//                       the global median when the category has < 3 samples
//   growth_factor     = clamp(1 + (change_7d ?? 0) / 100 * 0.6, 0.75, 1.45)
//   maturity_factor   = listed_at null ? 1.0
//                       : clamp(0.85 + min(days_live, 730) / 730 * 0.35, 0.85, 1.20)
//   chain_factor      = 1 + min(chains.length - 1, 5) * 0.04
//   implied_value_usd = max(100000,
//                       round(tvl * cat * growth * maturity * chain))
//
// The board always covers the snapshot's whole watchlist (the floor), then
// adds the 160 largest pre-token protocols below it as the early radar. An
// early row must be a protocol that could plausibly launch a token of its
// own, so the house's own exclusion reasons apply: no exchange (CEX), no
// bridge, no versioned pool of another protocol, no name carrying a whole
// word wrapped, staked or staking, and no name beginning with an exchange's
// name. A liquid-staking protocol that is itself a protocol stays eligible:
// the rule removes wrapped products of tokens that already trade (WBTC,
// Binance staked ETH), not staking as an activity.
//
// Every factor is rounded to 4 decimals before the multiplication, so the
// breakdown the dashboard shows multiplies out to the implied value it
// prints. All dates come from snapshot.as_of; nothing here reads the clock,
// and nothing is random, so two runs write identical bytes.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  multiple_floor: number;
  multiple_cap: number;
  multiple_min_sample: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  chain_step: number;
  chain_max_extra: number;
  implied_floor_usd: number;
}

export const MODEL: ModelConstants = {
  multiple_floor: 0.15,
  multiple_cap: 2.5,
  multiple_min_sample: 3,
  growth_weight: 0.6,
  growth_floor: 0.75,
  growth_cap: 1.45,
  maturity_floor: 0.85,
  maturity_range: 0.35,
  maturity_days: 730,
  chain_step: 0.04,
  chain_max_extra: 5,
  implied_floor_usd: 100_000,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-7';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the dashboard's Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  tier: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_factor: number;
    maturity_factor: number;
    chain_factor: number;
    days_live: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with its farm plan attached. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  tier: 'watchlist' | 'early';
  capital_usd: number;
  model: {
    category_multiple: number;
    growth_factor: number;
    maturity_factor: number;
    chain_factor: number;
    days_live: number | null;
  };
  farm: FarmStep[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  ratio: number;
}

/** One category's market comparable: the median FDV/TVL of its traded protocols. */
export interface CategoryComparable {
  category: string;
  n: number;
  median_ratio: number;
}

/** Everything the dashboard needs: the board, the live set, and the comparables. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  global_median_ratio: number;
  comparables: CategoryComparable[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp `n` into [`lo`, `hi`]. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Round to 4 decimals (the factors the dashboard shows are the factors used). */
function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** The median of a non-empty list; null when empty. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all (no CoinGecko id and no symbol). */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Categories that are not a launch of their own: an exchange, or a bridge. */
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge']);

/** Whether a category names a bridge in any form (Bridge, Canonical Bridge, Cross Chain Bridge). */
function isBridgeCategory(category: string | null): boolean {
  if (category === null) return false;
  return EXCLUDED_CATEGORIES.has(category) || category.toLowerCase().includes('bridge');
}
/** Exchange names a protocol must not begin with. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether a protocol is one the early radar may rank: pre-token, and not
 * an exchange, a bridge, a versioned pool, or a wrapped/staked product of a
 * token that already trades. The watchlist's own slugs are never filtered:
 * the watchlist is the floor and its coverage is the gate's row.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (isBridgeCategory(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  const firstWord = p.name.split(' ')[0];
  if (firstWord !== undefined && EXCHANGE_NAMES.includes(firstWord)) return false;
  return true;
}

/**
 * The category multiples: for every category, the median mcap/TVL of the
 * protocols that already trade there, clamped to the model's band; a
 * category with fewer than `multiple_min_sample` traded protocols falls
 * back to the global median. Returns the per-category map, the global
 * median, and the per-category sample counts for the dashboard.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): {
  byCategory: Map<string, number>;
  globalMedian: number;
  comparables: CategoryComparable[];
} {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Uncategorized';
    const list = byCat.get(key);
    if (list === undefined) byCat.set(key, [ratio]);
    else list.push(ratio);
  }
  const globalMedian = clamp(median(all) ?? 1, model.multiple_floor, model.multiple_cap);
  const byCategory = new Map<string, number>();
  const comparables: CategoryComparable[] = [];
  for (const [key, ratios] of [...byCat.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const med = median(ratios);
    const multiple = ratios.length >= model.multiple_min_sample && med !== null
      ? clamp(med, model.multiple_floor, model.multiple_cap)
      : globalMedian;
    byCategory.set(key, multiple);
    comparables.push({ category: key, n: ratios.length, median_ratio: round4(multiple) });
  }
  return { byCategory, globalMedian, comparables };
}

/** The four multipliers and the implied value one protocol gets. Factors are rounded to 4 decimals first, so the dashboard's breakdown multiplies out exactly. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: Map<string, number>,
  model: ModelConstants = MODEL,
): {
  implied: number;
  categoryMultiple: number;
  growthFactor: number;
  maturityFactor: number;
  chainFactor: number;
  age: number | null;
} {
  const key = protocol.category ?? 'Uncategorized';
  const categoryMultiple = round4(multiples.get(key) ?? 1);
  const growthFactor = round4(clamp(1 + (finite(protocol.change_7d, 0) / 100) * model.growth_weight, model.growth_floor, model.growth_cap));
  const age = ageDays(asOf, protocol.listed_at);
  const maturityFactor = round4(
    age === null
      ? 1.0
      : clamp(model.maturity_floor + (Math.min(age, model.maturity_days) / model.maturity_days) * model.maturity_range, model.maturity_floor, 1.2),
  );
  const chainFactor = round4(1 + Math.min(protocol.chains.length - 1, model.chain_max_extra) * model.chain_step);
  const implied = Math.max(
    model.implied_floor_usd,
    Math.round(protocol.tvl_usd * categoryMultiple * growthFactor * maturityFactor * chainFactor),
  );
  return { implied, categoryMultiple, growthFactor, maturityFactor, chainFactor, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { byCategory } = categoryMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, { p: SnapshotProtocol; tier: 'watchlist' | 'early' }>();
  // The watchlist is the floor: every slug on it, whatever its size.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, { p, tier: 'watchlist' });
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped.
  // Only rankable ones: no exchange, bridge, versioned pool or wrapped product.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, { p, tier: 'early' });

  const scored = [...chosen.values()].map(({ p, tier }) => {
    const v = impliedValue(p, snapshot.as_of, byCategory, model);
    return { p, tier, ...v };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => {
    const farm = farmSteps(s.p, s.age);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      tier: s.tier,
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        category_multiple: s.categoryMultiple,
        growth_factor: s.growthFactor,
        maturity_factor: s.maturityFactor,
        chain_factor: s.chainFactor,
        days_live: s.age,
      },
      farm_steps: farm.map(stepText),
    };
  });
}

/** A step as one string: its action, then its cost and time, within 60..240 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 240) {
    const cut = s.slice(0, 237);
    const at = cut.lastIndexOf(' ');
    s = `${cut.slice(0, at > 120 ? at : 237)}...`;
  }
  if (s.length < 60) s = `${s} Keep the position open and log every transaction for the farm record.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Gas and bridge estimates for a chain, from the chain's own fee level. */
function gasFor(chain: string): { gas: string; bridge: string; weekly: string } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { gas: '$8–$20 per transaction', bridge: '$50', weekly: '$30 a month' };
  if (c === 'solana') return { gas: 'about $0.05 per transaction', bridge: '$5', weekly: 'under $1 a month' };
  if (c === 'bitcoin' || c === 'tron' || c === 'bnb chain' || c === 'bsc') return { gas: 'about $0.50 per transaction', bridge: '$10', weekly: 'about $2 a month' };
  return { gas: 'about $0.50 per transaction', bridge: '$10', weekly: 'about $2 a month' };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 200_000_000) return 200;
  if (p.tvl_usd >= 50_000_000) return 150;
  return 100;
}

/** The category's one core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('dex') || c.includes('amm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('yield aggregator') || c.includes('yield') || c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stablecoin') || c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('liquid staking') || c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: four steps, each an action with a cost and a time.
 * Every step names its own cost and time, and every step is built from the
 * protocol's own record (category, chains, TVL, 7d change), never from a
 * hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const action = actionFor(p, capital, chain);
  const change = p.change_7d;
  const changeText =
    change === null ? 'flat over 7 days' : change >= 0 ? `up ${change.toFixed(1)}% over 7 days` : `down ${Math.abs(change).toFixed(1)}% over 7 days`;
  const holdDays = age === null ? 30 : age < 180 ? 60 : age < 365 ? 45 : 30;
  return [
    {
      text: `Set up a fresh wallet on ${chain} and bridge ${gas.bridge} in for gas; keep the seed phrase offline.`,
      cost: gas.gas,
      time: 'about 10 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital plus ${gas.gas}`,
      time: 'about 15 minutes',
    },
    {
      text: `Repeat one qualifying action each week — a deposit, a swap or a vote — so the wallet stays active on ${chain}.`,
      cost: gas.weekly,
      time: 'about 5 minutes a week',
    },
    {
      text: `Review the position monthly; TVL is ${changeText}, so halve the position if it falls another 20% in a week, and hold at least ${holdDays} days.`,
      cost: 'free to check',
      time: 'about 5 minutes a month',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.category !== 'CEX' && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }));
}

/** A board row's compact form for z-data.js, with the farm plan attached. */
export function radarRow(row: BoardRow): RadarRow {
  const proto: SnapshotProtocol = {
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    gecko_id: row.gecko_id,
    symbol: row.symbol,
  };
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    tier: row.tier,
    capital_usd: capitalFor(proto),
    model: row.model,
    farm: farmSteps(proto, row.age_days),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { globalMedian, comparables } = categoryMultiples(snapshot, model);
  const early = board.filter((r) => r.tier === 'early').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: 'DefiLlama public API, protocols endpoint',
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    global_median_ratio: round4(globalMedian),
    comparables,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data script: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
