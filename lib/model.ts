// Token launch radar — the value model and the board builder.
//
// The board ranks protocols that record no token yet by what a token would be
// worth if the protocol's record stayed as it is. Every number comes from the
// snapshot's own fields: TVL, seven-day TVL change, the day DefiLlama began
// tracking the protocol, its chains and its category. No protocol name is
// special-cased anywhere: one function scores every row.
//
// The value model, radar-4:
//   implied = TVL x categoryMultiple x chainFactor x sizeFactor x growthFactor
//             x maturityFactor x breadthFactor
// - categoryMultiple is calibrated from the snapshot itself: the median
//   market-cap/TVL ratio of the category's live-token protocols, shrunk toward
//   the global median by the peer count, then clamped. A category with no live
//   peers takes the global median. Radar-3 shrinks less than radar-2 did
//   (2 pseudo-peers, not 4): the grade log's sweep found the stronger shrink
//   was diluting real per-category signal (GRADELOG.md, iteration 2).
// - chainFactor is the same calibration one level down: the median ratio of
//   live-token protocols whose primary chain is this protocol's primary
//   chain, shrunk the same way and expressed as a multiple of the global
//   median, clamped to [0.5, 2]. Where a protocol lives carries its own
//   valuation pattern, and the grade log found it improves both halves of
//   the split under both the standard and a leave-one-out grade.
// - sizeFactor makes the TVL term sublinear: (TVL / $100M)^-0.15. It is 1 at
//   $100M of TVL, above 1 for a smaller base and below 1 for a larger one, so
//   doubling TVL does not quite double the claim. The snapshot's live-token
//   protocols price smaller TVL bases at richer market-cap/TVL ratios than
//   the largest bases; the final audit found this one factor improves both
//   halves under both the standard and leave-one-out grades (GRADELOG.md,
//   final pass).
// - growthFactor rewards a protocol whose TVL is growing this week and
//   discounts a shrinking one, with the raw change clamped first.
// - maturityFactor rises with the protocol's age: a launch years in the making
//   is a different claim from last month's pool.
// - breadthFactor is 1 for every row: a per-chain-count premium was tested
//   against the local grade and dropped (GRADELOG.md, step 3) — it made the
//   model's implied values worse on both halves of the live-token split.
//   The chainFactor is a different mechanism (which chain, not how many).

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
  shrink_peers: number;
  chain_shrink_peers: number;
  chain_multiple_floor: number;
  chain_multiple_cap: number;
  size_reference_usd: number;
  size_exponent: number;
  growth_weight: number;
  growth_min_pct: number;
  growth_max_pct: number;
  growth_floor: number;
  unknown_growth_factor: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_factor: number;
  breadth_per_chain: number;
  breadth_max_extra: number;
}

export const MODEL: ModelConstants = {
  multiple_floor: 0.04,
  multiple_cap: 1.25,
  shrink_peers: 2,
  chain_shrink_peers: 8,
  chain_multiple_floor: 0.5,
  chain_multiple_cap: 2,
  size_reference_usd: 100_000_000,
  size_exponent: -0.15,
  growth_weight: 0.6,
  growth_min_pct: -50,
  growth_max_pct: 100,
  growth_floor: 0.55,
  unknown_growth_factor: 1,
  maturity_base: 0.68,
  maturity_span: 0.32,
  maturity_days: 1460,
  unknown_age_factor: 0.85,
  breadth_per_chain: 0,
  breadth_max_extra: 5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-4';

/** How many early (below-floor) protocols the board adds to the watchlist's 40. */
export const EARLY_ROWS = 180;

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 30;

/** Calibrated multiples: one global median, one shrunk median per category, one shrunk ratio per primary chain. */
export interface Calibration {
  global_multiple: number;
  by_category: Map<string, { multiple: number; peers: number }>;
  by_chain: Map<string, { multiple: number; peers: number }>;
}

let calibration: Calibration | null = null;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  return s.length % 2 === 1 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Whether a protocol records a token: a CoinGecko id, a symbol, or a market cap. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return !recordsToken(p);
}

/**
 * Calibrate the multiples from the snapshot's live-token protocols: each one
 * with a real market cap and TVL contributes its mcap/TVL ratio to its
 * category's pool and to the global pool. Ratios outside [0.005, 20] are
 * dropped as record noise (a stale cap on a drained pool is not a valuation).
 */
export function calibrate(snapshot: Snapshot): Calibration {
  const global: number[] = [];
  const pools = new Map<string, number[]>();
  const chainPools = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (!recordsToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (ratio < 0.005 || ratio > 20) continue;
    global.push(ratio);
    if (p.category !== null) {
      const pool = pools.get(p.category) ?? [];
      pool.push(ratio);
      pools.set(p.category, pool);
    }
    const primary = p.chains.length > 0 ? p.chains[0]! : null;
    if (primary !== null) {
      const pool = chainPools.get(primary) ?? [];
      pool.push(ratio);
      chainPools.set(primary, pool);
    }
  }
  const globalMed = median(global) || 0.2;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, pool] of pools) {
    const shrunk = (pool.length * median(pool) + MODEL.shrink_peers * globalMed) / (pool.length + MODEL.shrink_peers);
    byCategory.set(category, {
      multiple: clamp(shrunk, MODEL.multiple_floor, MODEL.multiple_cap),
      peers: pool.length,
    });
  }
  const byChain = new Map<string, { multiple: number; peers: number }>();
  for (const [chain, pool] of chainPools) {
    const shrunk = (pool.length * median(pool) + MODEL.chain_shrink_peers * globalMed) / (pool.length + MODEL.chain_shrink_peers);
    byChain.set(chain, {
      multiple: clamp(shrunk / globalMed, MODEL.chain_multiple_floor, MODEL.chain_multiple_cap),
      peers: pool.length,
    });
  }
  calibration = {
    global_multiple: clamp(globalMed, MODEL.multiple_floor, MODEL.multiple_cap),
    by_category: byCategory,
    by_chain: byChain,
  };
  return calibration;
}

/** The category multiple one protocol gets, and how many live peers priced it. */
export function categoryMultiple(p: SnapshotProtocol, cal: Calibration): { multiple: number; peers: number } {
  if (p.category !== null) {
    const hit = cal.by_category.get(p.category);
    if (hit !== undefined) return hit;
  }
  return { multiple: cal.global_multiple, peers: 0 };
}

const DAY_MS = 86_400_000;

/** Whole days from `listedAt` to the snapshot's `asOf`; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The model's factors for one protocol, each derived and each explainable. */
export interface Factors {
  multiple: number;
  peers: number;
  chain_factor: number;
  chain_peers: number;
  size_factor: number;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  age_days: number | null;
}

/** Every factor the model applies to one protocol. */
export function factorsOf(p: SnapshotProtocol, snapshot: Snapshot, cal: Calibration): Factors {
  const { multiple, peers } = categoryMultiple(p, cal);
  let growth = MODEL.unknown_growth_factor;
  if (p.change_7d !== null && Number.isFinite(p.change_7d)) {
    const pct = clamp(p.change_7d, MODEL.growth_min_pct, MODEL.growth_max_pct);
    growth = Math.max(MODEL.growth_floor, 1 + (pct / 100) * MODEL.growth_weight);
  }
  const age = ageDays(snapshot.as_of, p.listed_at);
  const maturity =
    age === null
      ? MODEL.unknown_age_factor
      : MODEL.maturity_base + MODEL.maturity_span * Math.sqrt(Math.min(age, MODEL.maturity_days) / MODEL.maturity_days);
  const extraChains = clamp(p.chains.length - 1, 0, MODEL.breadth_max_extra);
  const chainHit = p.chains.length > 0 ? cal.by_chain.get(p.chains[0]!) : undefined;
  const size = p.tvl_usd > 0 ? Math.pow(p.tvl_usd / MODEL.size_reference_usd, MODEL.size_exponent) : 1;
  return {
    multiple,
    peers,
    chain_factor: chainHit !== undefined ? chainHit.multiple : 1,
    chain_peers: chainHit !== undefined ? chainHit.peers : 0,
    size_factor: size,
    growth_factor: growth,
    maturity_factor: maturity,
    breadth_factor: 1 + MODEL.breadth_per_chain * extraChains,
    age_days: age,
  };
}

/** The implied value of one protocol under the calibrated model. */
export function impliedValue(p: SnapshotProtocol, snapshot: Snapshot): number {
  const cal = calibration ?? calibrate(snapshot);
  const f = factorsOf(p, snapshot, cal);
  return Math.max(
    1,
    Math.round(p.tvl_usd * f.multiple * f.chain_factor * f.size_factor * f.growth_factor * f.maturity_factor * f.breadth_factor),
  );
}

/** Implied value under one ablation of the model, for the local grade log. */
export function impliedValueVariant(p: SnapshotProtocol, snapshot: Snapshot, variant: 'global' | 'category' | 'full' | 'category-nogrowth'): number {
  const cal = calibration ?? calibrate(snapshot);
  const f = factorsOf(p, snapshot, cal);
  const multiple = variant === 'global' ? cal.global_multiple : f.multiple;
  const breadth = variant === 'full' ? f.breadth_factor : 1;
  const growth = variant === 'category-nogrowth' ? 1 : f.growth_factor;
  return Math.max(1, Math.round(p.tvl_usd * multiple * f.chain_factor * f.size_factor * growth * f.maturity_factor * breadth));
}

/** DefiLlama's version-marker rule: a name ending in a release is another protocol's pool. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a token that already trades, never a launch of their own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a wrapped or house product may begin with (the watchlist rule's own list). */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Whether a pre-token protocol is a plausible launch candidate rather than a
 * wrapped, staked or bridged product of one that trades: the same exclusions
 * the house's watchlist rule states, applied to the early board.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** One row of board.json. */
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
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_peers: number;
    chain_multiple: number;
    chain_peers: number;
    size_factor: number;
    growth_factor: number;
    maturity_factor: number;
    breadth_factor: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one board row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  peers: number;
  chain_factor: number;
  chain_peers: number;
  size_factor: number;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the page shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  protocols_scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The board: every watchlist slug, plus the strongest early candidates below the floor. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const cal = calibration ?? calibrate(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .map((p) => ({ p, implied: impliedValue(p, snapshot) }))
    .sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const e of early) chosen.set(e.p.slug, e.p);

  const scored = [...chosen.values()].map((p) => {
    const f = factorsOf(p, snapshot, cal);
    const implied = Math.max(
      1,
      Math.round(p.tvl_usd * f.multiple * f.chain_factor * f.size_factor * f.growth_factor * f.maturity_factor * f.breadth_factor),
    );
    return { p, f, implied };
  });
  // A total order: implied value, then TVL, then slug. Two runs agree byte for byte.
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map((s, i) => ({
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
    token_status: 'pre-token',
    on_watchlist: watch.has(s.p.slug),
    age_days: s.f.age_days,
    implied_value_usd: s.implied,
    model: {
      category_multiple: round4(s.f.multiple),
      category_peers: s.f.peers,
      chain_multiple: round4(s.f.chain_factor),
      chain_peers: s.f.chain_peers,
      size_factor: round4(s.f.size_factor),
      growth_factor: round4(s.f.growth_factor),
      maturity_factor: round4(s.f.maturity_factor),
      breadth_factor: round4(s.f.breadth_factor),
    },
    farm_steps: farmSteps(s.p, s.f.age_days),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** One qualifying action on the primary chain costs about this much in gas. */
function gasFor(chain: string): { label: string; usd: number } {
  if (chain === 'Ethereum') return { label: '$8 of ETH for gas', usd: 8 };
  if (chain === 'Solana') return { label: '$0.25 of SOL for fees', usd: 0.25 };
  if (chain === 'Bitcoin') return { label: '$3 of BTC for fees', usd: 3 };
  return { label: '$0.75 of gas', usd: 0.75 };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 20_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core position, in words a farmer can follow. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of USDC to ${n} on ${chain} so the wallet carries a live lending position`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${n}'s busiest pool on ${chain} and keep the LP position open`;
  if (c.includes('deriv') || c.includes('perpetual')) return `Deposit $${capital} of USDC margin on ${n} and open one small hedged trade so the account is active`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Deposit $${capital} into a ${n} vault on ${chain} and keep the vault shares in the wallet`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${n} to ${chain} and use the bridged funds once on the far side`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the base asset through ${n} on ${chain} and keep the staking receipt`;
  if (c.includes('basis')) return `Open a $${capital} basis position on ${n}: spot in one leg, the offsetting hedge in the other`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield asset on ${chain} and hold it in the farming wallet`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it`;
  if (c.includes('prediction')) return `Fund the wallet with $${capital} and take one position in a liquid market on ${n}`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy active`;
  if (c.includes('cede') || c.includes('cefi')) return `Deposit $${capital} into ${n}'s earn product on ${chain} and keep the balance there`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open`;
}

/** The category's second, diversifying action. */
function secondAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Borrow a small amount against the supply on ${n} and repay it a week later, so both sides of the market see the wallet`;
  if (c.includes('dex')) return `Make two swaps through ${n}'s router on ${chain} in separate weeks, not on the same day as the deposit`;
  if (c.includes('deriv') || c.includes('perpetual')) return `Place one limit order and one market order on ${n} in different weeks so the history is not a single burst`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Hold a second, smaller ${n} vault beside the first, so the wallet is not riding on one strategy`;
  if (c.includes('bridge')) return `Bridge a small amount back through ${n} two weeks later, so the route is used in both directions`;
  if (c.includes('staking') || c.includes('restak')) return `Claim and re-stake the rewards on ${n} once, so the wallet shows a full staking cycle`;
  if (c.includes('rwa') || c.includes('stable')) return `Redeem a tenth of the position on ${n} and mint it again a week later, completing one full cycle`;
  return `Repeat the core action on ${n} once more in a later week at a quarter of the size, so the activity spans two snapshots`;
}

/**
 * A protocol's farm plan: seven steps, each an action with its cost and its
 * time, derived from the protocol's own record (category, chains, TVL, age) —
 * never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps = [
    `Set up a fresh wallet for ${p.name} alone, fund it from your main wallet, and reach the app only through the link on its DefiLlama page. Cost: ${gas.label} to fund and approve. Time: 10 minutes.`,
    `${coreAction(p, capital, chain)}. Cost: $${capital} of capital plus about ${gas.label}. Time: 15 minutes to set up.`,
    `${secondAction(p, chain)}. Cost: about ${gas.label} per action. Time: 10 minutes.`,
    `Make one qualifying action a week — a deposit, a swap, a vote or a claim — so the wallet reads as a user, not a drive-by. Cost: about ${gas.label} a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so the activity is counted across several weekly snapshots. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Open ${p.name}'s own points or rewards page and screenshot the wallet's standing; claim only from a link that page publishes. Cost: nothing to check, and never pay anyone to claim. Time: 10 minutes.`,
    `Log the wallet, the dates and every transaction hash, and unwind the position the week any announced snapshot or claim window closes. Cost: about ${gas.label} to exit. Time: 15 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => recordsToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const cal = calibration ?? calibrate(snapshot);
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL_VERSION,
    global_multiple: round4(cal.global_multiple),
    protocols_scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      on_watchlist: r.on_watchlist,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      multiple: r.model.category_multiple,
      peers: r.model.category_peers,
      chain_factor: r.model.chain_multiple,
      chain_peers: r.model.chain_peers,
      size_factor: r.model.size_factor,
      growth_factor: r.model.growth_factor,
      maturity_factor: r.model.maturity_factor,
      breadth_factor: r.model.breadth_factor,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
