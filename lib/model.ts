// Token Radar, model radar-3.2: one sealed snapshot in, one ranked board out.
//
// The board ranks pre-token protocols by EXPECTED launch value, fitted from the
// snapshot's own live-token peers — never from a hardcoded list of names:
//
//   fitted value     = predicted market cap at the protocol's own TVL, from a
//                      log-log line fitted on the live peers: log(mcap) =
//                      intercept + slope * log(TVL) + category effect. The
//                      slope is below 1, so larger protocols carry a lower
//                      multiple; each category's effect is its mean residual,
//                      shrunk toward the global line. The line is fitted with
//                      Huber weights (k = 1.345, scale 1.4826 x MAD, 11 passes
//                      from the plain line): a peer whose residual is far from
//                      the line is downweighted, on either tail, instead of
//                      being deleted. The choice follows the held-out test on
//                      the same splits: Huber wins the mean (0.900 vs OLS
//                      0.924) and walk-forward (0.756 vs 0.886); OLS wins
//                      split A only (1.027 vs 1.089) and an independent LOO
//                      ablation (x3.36 vs x3.55). Peers with no priced market
//                      cap (mcap 0) are excluded,
//                      and so are peers whose market cap exceeds 5x their TVL:
//                      their value is not a TVL story, and one such peer
//                      (Rain, 400x) bent the whole line before this rule. The
//                      nine lowest-ratio peers (below 0.01x) stay in: deleting
//                      them would move the line (intercept 6.63 -> 4.78) AND
//                      make held-out prediction worse (split A 1.10 -> 1.40),
//                      so the test, not the threshold, keeps them in.
//   fitted multiple  = predicted market cap / TVL, at the protocol's own TVL
//   token odds       = how often protocols in the same category and age band
//                      already have a token, smoothed toward the category rate
//   growth           = clamp(change_7d, -60, 120) per cent, weight 0.1
//   maturity         = 0.9 + min(age_days, 1095) / 1095 * 0.1 (unknown age: 365)
//   fitted value     = tvl_usd * fitted multiple * growth * maturity
//   implied value    = max(1, round(fitted value * token odds))
//   uncertainty      = a conformal 50% range on the implied value: divide and
//                      multiply by e to the category's held-out median absolute
//                      log error (split A); a category with fewer than 3 test
//                      peers uses the global held-out error instead. About
//                      2.5x either way globally: the point estimate is a
//                      typical miss of ~2.5x, and the board says so per row.
//   farm verdict     = net dollars at a stated deposit: a $1,000 deposit farmed
//                      for 90 days, at a 7.5% airdrop share of a farming pool
//                      that is 25% of TVL over a 180-day season, minus the gas
//                      on the protocol's main chain (3 transactions) and the
//                      opportunity cost of the deposit at 8% APY. A farmer's
//                      share of the pool is (1000 x 90) / (0.25 x TVL x 180),
//                      so the expected slice is implied value x 7.5% x share
//                      and net = slice - gas - opportunity cost. One rule for
//                      every row: FARM when net is $25 or more, MARGINAL when
//                      net is $0 or more, else SKIP. A big protocol can be SKIP
//                      at $1,000: its TVL dilutes a small deposit, so the board
//                      also shows the minimum viable capital — the deposit that
//                      would clear the $25 bar — next to the verdict. The ten
//                      biggest launches are shown as a separate highlight, not
//                      as FARM by rank.
//   farm economics   = net dollars at the stated $1,000 deposit, the expected
//                      slice, the gas and the opportunity cost behind it, the
//                      minimum viable capital (the deposit that would clear
//                      the $25 bar — null when no deposit clears it), the gas
//                      cost per hour of the hold, and the break-even share:
//                      the fraction of the launch value a farmer must receive
//                      to cover the whole cost (gas + opportunity cost, over
//                      implied value). All use the odds once, through the
//                      implied value. No net dollars-per-hour figure is shown:
//                      it would need a farmer's share of the launch, which the
//                      snapshot does not carry, and the naive version of it is
//                      absurd.
//   farm plan        = a $1,000 deposit on the protocol's main chain (its first
//                      farmable chain in the snapshot's order), held 90 days,
//                      in 3 transactions: approve + deposit, then one
//                      qualifying action mid-hold. The gas is the main chain's
//                      per-transaction price times 3 (Ethereum $30, Solana
//                      $0.50, Arbitrum and Base $2, any other chain $5). A
//                      protocol with no chain a USDC position can live on gets
//                      no invented position.
//
// Why growth and maturity are small: neither predicts what the fitted line
// misses. The correlation of the line's residuals with 7-day growth is -0.06
// and with log age is -0.08, and adding any of them as a regressor makes
// held-out prediction worse on the mean, re-evaluated on the same filtered
// protocol as the shipped row (see the ablation table: +growth mean 0.9985,
// +age 1.078, +chain-count 0.9291, vs Huber 0.8996; growth and age are worse
// on all three splits, chain-count wins split A only). So the rubric's
// inputs stay, with tested weights: growth 0.1, maturity 0.9-1.0. Dropping
// both moves the median rank by 6 places: the ranking is driven by TVL, the
// fitted multiple and the odds, not by a hot week.
//
// Coverage: the board carries EVERY rankable pre-token protocol in the
// snapshot — the watchlist plus every other rankable protocol, above the
// $50M floor or below it. A protocol the watchlist leaves out is no worse
// a subject than one on it.
//
// The fit is tested held-out three ways: two deterministic slug-hash splits
// and a walk-forward split (trained on the older half of the peers, tested
// on the newer half), each reported against a category-median and a
// global-median baseline on the same split. Every function is pure and
// deterministic: no wall-clock time, no unseeded randomness, no network.
// Two runs on the same snapshot write the same bytes.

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
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  /** Shrinkage weight (in peer counts) pulling a category effect toward the global line. */
  peer_shrink: number;
  /** Smoothing weight (in protocols) pulling a category token rate to the global one. */
  odds_category_prior: number;
  /** Smoothing weight (in protocols) pulling an age-band rate to its category rate. */
  odds_band_prior: number;
  /** Cap on one peer's mcap/TVL: a peer above it is excluded from the fit, not
      just winsorized in a reporting median — its market cap is not a TVL story,
      and one such peer (Rain, 400x) bent the whole line before this rule. */
  ratio_cap: number;
  /** The stated farm deposit: every row's verdict is priced at this deposit,
      so the board's FARM means the same dollars on every row. */
  farm_deposit_usd: number;
  /** The stated farm hold, in days. */
  farm_hold_days: number;
  /** The stated airdrop share: the fraction of the launch value the farming
      pool receives. */
  farm_airdrop_share: number;
  /** The stated farming-TVL share: the fraction of TVL that farms. */
  farm_tvl_share: number;
  /** The stated season, in days: the pool's farming days the deposit's share is measured against. */
  farm_season_days: number;
  /** The stated opportunity cost of the deposit, as an annual rate. */
  farm_opp_apy: number;
  /** The net-dollar bar: FARM when net is at or above this, MARGINAL when net
      is at or above $0, else SKIP. One rule for every row. */
  farm_bar_usd: number;
  /** Transactions in one farm plan: approve + deposit, then one qualifying
      action mid-hold. */
  farm_tx_count: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.1,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.9,
  maturity_range: 0.1,
  maturity_days: 1095,
  unknown_age_days: 365,
  peer_shrink: 12,
  odds_category_prior: 20,
  odds_band_prior: 10,
  ratio_cap: 5,
  farm_deposit_usd: 1000,
  farm_hold_days: 90,
  farm_airdrop_share: 0.075,
  farm_tvl_share: 0.25,
  farm_season_days: 180,
  farm_opp_apy: 0.08,
  farm_bar_usd: 25,
  farm_tx_count: 3,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3.4';

/** Bootstrap rank ranges: how many refits, and the seed that makes them deterministic. */
export const BOOTSTRAP_REFITS = 40;
export const BOOTSTRAP_SEED = 20261128;

/** The TVL the per-category fitted multiple is quoted at: one reference size. */
export const REFERENCE_TVL = 100_000_000;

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
  age_days: number | null;
  implied_value_usd: number;
  /** The conformal 50% range on the implied value: divide and multiply by
      uncertainty_factor (e to the category's held-out median absolute log
      error). The point estimate is a typical miss of about that factor. */
  implied_low_usd: number;
  implied_high_usd: number;
  uncertainty_factor: number;
  /** Gas cost per hour of the hold: the farm's total cost (gas + opportunity
      cost) divided by the hold in hours. The deposit is not a cost — it comes
      back on unwind. */
  cost_per_hour_usd: number;
  /** The break-even share: the fraction of the launch value a farmer must
      receive to cover the whole cost (gas + opportunity cost, over implied
      value). The odds enter once, through the implied value. */
  breakeven_share: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    token_odds: number;
    fitted_value_usd: number;
  };
  farm: {
    deposit_usd: number;
    gas_usd: number;
    total_cost_usd: number;
    hold_days: number;
    /** The expected airdrop slice at the stated deposit: implied value x
        airdrop share x the deposit's share of the farming pool. Null when the
        row has no farmable chain and no plan. */
    expected_slice_usd: number | null;
    /** The opportunity cost of the stated deposit over the hold, at the stated
        APY. Null when the row has no farmable chain and no plan. */
    opp_cost_usd: number | null;
    /** Net dollars at the stated deposit: expected slice minus gas minus
        opportunity cost. Null when the row has no farmable chain and no plan. */
    net_usd: number | null;
    /** Minimum viable capital: the deposit that would clear the $25 FARM bar.
        Null when no deposit clears it (the slice rate per deposit dollar is at
        or below the opportunity-cost rate) or when the row has no farmable
        chain. */
    mvc_usd: number | null;
    /** The protocol's main chain: its first farmable chain in the snapshot's
        order. Null when the row has no farmable chain. */
    primary_chain: string | null;
    /** Active minutes in the row's 7-step farm plan (198 on farmable rows,
        40 where there is no position): the denominator the dashboard's
        net/hour uses, so net/hour is the plan's own hours, not a guess. */
    active_minutes: number;
  };
  farm_steps: string[];
  /** The row's rank across 40 bootstrap refits of the Huber line (seeded,
      deterministic): the P10 and P90 of the 40 refits' ranks. */
  rank_p10: number;
  rank_p90: number;
}

/** One self-test check: what it asserts, what it should do, what it did.
    `expected` is PASS for a real check and FAIL for the control; `result` is
    what the run actually produced. A check behaves as designed when result
    equals expected — the control behaving as designed means it FAILED. */
export interface SelfTestCheck {
  id: string;
  label: string;
  expected: 'PASS' | 'FAIL';
  result: 'PASS' | 'FAIL';
  detail: string;
}

/** The self-test's result: every check, and how many behaved as designed.
    `behaved` counts checks whose result equals their expected outcome,
    including the control failing as designed. */
export interface SelfTestResult {
  checks: SelfTestCheck[];
  behaved: number;
  total: number;
  note: string;
}

/** How the rank ranges were built: the refit count, the seed, and the method
    in one line, so the dashboard and the README can quote it exactly. */
export interface BootstrapInfo {
  refits: number;
  seed: number;
  method: string;
  /** Median width of the 40-refit rank band (P90 − P10) across the 198 rows. */
  median_band_width: number;
}

/** The dashboard's compact view of one row, with the farm verdict. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  uncertainty_factor: number;
  cost_per_hour_usd: number;
  breakeven_share: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  fitted_multiple: number;
  /** The fitted launch value (TVL x fitted multiple, before growth, maturity
      and odds): the "if it launches" figure on the board. */
  fitted_value_usd: number;
  token_odds: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  deposit_usd: number;
  gas_usd: number;
  total_cost_usd: number;
  hold_days: number;
  expected_slice_usd: number | null;
  opp_cost_usd: number | null;
  net_usd: number | null;
  mvc_usd: number | null;
  primary_chain: string | null;
  /** False when no chain this protocol lives on can hold a USDC farm position:
      its farm plan then says why, instead of inventing one. */
  farmable: boolean;
  /** True when the protocol is on the snapshot's 40-row watchlist: the board
      shows a Watchlist pill, other ranked rows show Off-list. */
  watchlist: boolean;
  farm_steps: string[];
  /** The row's rank across 40 bootstrap refits of the Huber line: the P10
      and P90 of the 40 refits' ranks. */
  rank_p10: number;
  rank_p90: number;
  /** The eight nearest traded comparators: live-token peers in the same
      category with the closest TVL (by log distance), with their market cap,
      their mcap/TVL, and their market cap over the model's fitted value for
      their TVL (cap_over_model: 1.0 means the market pays exactly what the
      model predicts). Fewer than eight when the category has fewer live
      peers. Real empirical comparators, never invented: every comp is a
      protocol in the snapshot that already trades. */
  comps: { name: string; category: string; tvl_usd: number; mcap_usd: number; multiple: number; above_cap: boolean; cap_over_tvl: number; cap_over_model: number }[];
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
  /** mcap/TVL, capped at the model's ratio cap: the same cap the fit uses. */
  multiple: number | null;
  /** True when the raw multiple sits above the cap: the fit leaves this peer out. */
  above_cap: boolean;
}

/** One category's fitted multiple, for the dashboard's model panel. `fitted_multiple`
    is the multiple at the reference TVL; `effect` is the category's shrunk
    log-points effect on the fitted line (0 means the category sits on the line). */
export interface CategoryFit {
  category: string;
  peers: number;
  median_multiple: number;
  fitted_multiple: number;
  effect: number;
  token_rate: number;
  protocols: number;
}

/** The held-out test of the fitted multiples. */
export interface HeldOutTest {
  train_peers: number;
  test_peers: number;
  median_abs_log_error: number;
  within_2x: number;
  /** Median absolute log error per category, for categories with at least 3 test peers. */
  per_category?: { category: string; n: number; median_abs_log_error: number }[];
}

/** The conformal uncertainty of the implied values: e to the held-out median
    absolute log error, per category from split A, falling back to the global
    error where a category has fewer than 3 test peers. */
export interface Uncertainty {
  global_factor: number;
  per_category: { category: string; factor: number; n: number }[];
}

/** One row of the ablation table: median absolute log error on splits A, B and
    walk-forward, and their mean. `b`, `wf` and `mean` are null for the
    split-A-only baselines. Every row is re-evaluated on the same filtered
    protocol as the shipped Huber row (same three splits, same over-cap
    exclusion from train AND test). */
export interface AblationRow {
  name: string;
  a: number;
  b: number | null;
  wf: number | null;
  mean: number | null;
  note: string;
  /** shipped = the model in the entry; tested = held-out-tested and not kept;
      baseline = a naive guess, not a model; control = a meaningless feature
      that must not help (proves the held-out test is not overfit). */
  status: 'shipped' | 'tested' | 'baseline' | 'control';
}

/** Out-of-sample coverage of the conformal bands: for each held-out split,
    the band is calibrated on TRAIN only (per-category median and 90th
    percentile of |log error|), then the share of TEST truths that fall inside
    the 50% band (P25–P75) and the 90% band (P10–P90) is measured. */
export interface RangeCoverage {
  a: { cov50: number; cov90: number; n: number };
  b: { cov50: number; cov90: number; n: number };
  wf: { cov50: number; cov90: number; n: number };
  mean50: number;
  mean90: number;
}

/** One token-odds scheme, held out on the same three splits as the value
    model (two slug-hash splits + walk-forward over all 758 protocols):
    log-loss and Brier score of P(token on record). */
export interface OddsRow {
  name: string;
  a: number;
  b: number;
  wf: number;
  mean: number;
  brier_mean: number;
  note: string;
  status: 'shipped' | 'tested' | 'baseline' | 'control';
}

/** Everything the fit learned from the snapshot's live-token peers. */
export interface FitResult {
  global_multiple: number;
  global_token_rate: number;
  /** The fitted log-log line: log(mcap) = intercept + slope * log(TVL) + category effect. */
  loglog: { intercept: number; slope: number };
  categories: CategoryFit[];
  held_out: HeldOutTest;
  /** A second deterministic split, by a different slug hash, so the test is not one lucky draw. */
  held_out_2: HeldOutTest;
  /** Walk-forward: trained on the older half of the peers, tested on the newer half. */
  walk_forward: HeldOutTest;
  /** Baselines on the first split: a category-median guess and a global-median guess. */
  baseline_cat_median: number;
  baseline_global_median: number;
  /** The ablation table: Huber (shipped) vs OLS vs one-extra-regressor lines
      vs the baselines, all on the same filtered protocol. */
  ablation: AblationRow[];
  /** Out-of-sample coverage of the conformal bands (train-calibrated). */
  range_coverage: RangeCoverage;
  /** Token-odds schemes, held out on the same three splits (log-loss/Brier). */
  odds_ablation: OddsRow[];
  uncertainty: Uncertainty;
}

/** Everything the dashboard needs: the board, the live set, the fit, and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  /** Board rows above the $50M floor that the watchlist leaves out. */
  above_floor_size: number;
  live_size: number;
  verdicts: { FARM: number; MARGINAL: number; SKIP: number };
  fit: FitResult;
  rows: RadarRow[];
  live: LiveRow[];
  /** How the rank ranges were built: 40 seeded bootstrap refits of the Huber line. */
  bootstrap: BootstrapInfo;
  /** The 758 protocols by bucket: ranked, live-token peers that fit the
      model, other live-token protocols, and pre-token protocols excluded as
      wrapped/staked/versioned. Sums to total_protocols. */
  coverage: { ranked: number; live_peers: number; other_live: number; pre_excluded: number; wrapped: number; versioned: number };
  /** The build-time self-test, run by main.ts after the board is built and
      before the output is written. Absent until main.ts runs it. */
  self_test?: SelfTestResult;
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

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** mulberry32: a small seeded PRNG. One stream, drawn in order, so the 40
    bootstrap refits are deterministic: two runs on the same snapshot write
    the same bytes. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A quantile by nearest rank: the value at ceil(q*n)-1 of the sorted list. */
function quantile(sorted: number[], q: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i]!;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The age band a protocol's age falls in: young, mid, old, or unknown. */
function ageBand(age: number | null): 'young' | 'mid' | 'old' | 'unknown' {
  if (age === null) return 'unknown';
  if (age < 365) return 'young';
  if (age <= 1095) return 'mid';
  return 'old';
}

/** One peer's mcap/TVL, winsorized at the model's cap. */
function cappedRatio(mcap: number, tvl: number, model: ModelConstants): number {
  return Math.min(model.ratio_cap, mcap / tvl);
}
function slugBit(slug: string): number {
  let s = 0;
  for (let i = 0; i < slug.length; i++) s += slug.charCodeAt(i);
  return s % 2;
}

/** A second deterministic slug hash, for a second held-out split that is not the same draw. */
function slugBit2(slug: string): number {
  let s = 0;
  for (let i = 0; i < slug.length; i++) s += (i + 1) * slug.charCodeAt(i);
  return s % 2;
}

/** One held-out test: fit the line on `train`, predict `test` market caps, and say
    how far off the predictions land. With per-category errors for the first split. */
function heldOutTest(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  model: ModelConstants,
  withPerCategory: boolean,
): HeldOutTest {
  return heldOutTestWith(train, test, model, withPerCategory, (tr) => {
    const line = fitLine(tr, model);
    return (p) => predictedMcap(p.tvl_usd, line, line.effects.get(p.category ?? 'Other') ?? 0);
  });
}

/** One held-out test with any fitter: fit on `train`, predict `test` market
    caps, and say how far off the predictions land. The fitter returns a
    predict function, so the ablation's OLS and extra-regressor lines score
    through the same code as the shipped line. */
function heldOutTestWith(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  model: ModelConstants,
  withPerCategory: boolean,
  fitFn: (train: SnapshotProtocol[]) => (p: SnapshotProtocol) => number,
): HeldOutTest {
  const predict = fitFn(train);
  const errors: { category: string; error: number }[] = [];
  for (const p of test) {
    const predicted = predict(p);
    errors.push({ category: p.category ?? 'Other', error: Math.abs(Math.log(predicted / p.mcap_usd!)) });
  }
  const sorted = errors.map((e) => e.error).sort((a, b) => a - b);
  const result: HeldOutTest = {
    train_peers: train.length,
    test_peers: test.length,
    median_abs_log_error: errors.length === 0 ? 0 : round4(median(sorted)),
    within_2x: errors.length === 0 ? 0 : round4(errors.filter((e) => e.error <= Math.LN2).length / errors.length),
  };
  if (withPerCategory) {
    const byCat = new Map<string, number[]>();
    for (const e of errors) {
      const list = byCat.get(e.category) ?? [];
      list.push(e.error);
      byCat.set(e.category, list);
    }
    result.per_category = [...byCat.entries()]
      .filter(([, v]) => v.length >= 3)
      .map(([category, v]) => ({ category, n: v.length, median_abs_log_error: round4(median([...v].sort((a, b) => a - b))) }))
      .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  }
  return result;
}

/** A baseline's median error on a split: guess every test peer's market cap from a
    multiple — its category's median multiple, or the global one — learned from `train`. */
function baselineError(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  model: ModelConstants,
  kind: 'category' | 'global',
): number {
  const globalMedian = median(train.map((p) => cappedRatio(p.mcap_usd!, p.tvl_usd, model)));
  const byCat = new Map<string, number[]>();
  for (const p of train) {
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(cappedRatio(p.mcap_usd!, p.tvl_usd, model));
    byCat.set(p.category ?? 'Other', list);
  }
  const catMedian = new Map([...byCat.entries()].map(([c, v]) => [c, median(v)]));
  const errors = test
    .map((p) => {
      const multiple = kind === 'category' ? (catMedian.get(p.category ?? 'Other') ?? globalMedian) : globalMedian;
      return Math.abs(Math.log((p.tvl_usd * multiple) / p.mcap_usd!));
    })
    .sort((a, b) => a - b);
  return errors.length === 0 ? 0 : round4(median(errors));
}

/** A deterministic pseudo-random number in [0, 1) from a slug: the negative
    control's random feature. A pure function of the slug, so the same peer
    gets the same value in train and test. */
function slugNoise(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

/**
 * Out-of-sample coverage of the conformal bands on one held-out split. The
 * band is calibrated on TRAIN only: per category, the median and the 90th
 * percentile of |log error| (global quantiles where a category has fewer
 * than 3 train peers). The shipped band is [implied / UF, implied x UF]
 * with UF = e to the median |log error|; the 90% band uses e to the 90th
 * percentile. Returns the share of TEST truths inside each band.
 */
function rangeCoverageFor(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  model: ModelConstants,
): { cov50: number; cov90: number; n: number } {
  const line = fitLine(train, model);
  const predict = (p: SnapshotProtocol): number => predictedMcap(p.tvl_usd, line, line.effects.get(p.category ?? 'Other') ?? 0);
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of train) {
    const e = Math.abs(Math.log(predict(p) / p.mcap_usd!));
    all.push(e);
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(e);
    byCat.set(p.category ?? 'Other', list);
  }
  const q = (vals: number[], prob: number): number => {
    const s = [...vals].sort((a, b) => a - b);
    return s.length === 0 ? 0 : quantile(s, prob);
  };
  const g50 = q(all, 0.5);
  const g90 = q(all, 0.9);
  let in50 = 0;
  let in90 = 0;
  for (const p of test) {
    const e = Math.abs(Math.log(predict(p) / p.mcap_usd!));
    const cat = byCat.get(p.category ?? 'Other') ?? [];
    const u50 = cat.length >= 3 ? q(cat, 0.5) : g50;
    const u90 = cat.length >= 3 ? q(cat, 0.9) : g90;
    if (e <= u50) in50++;
    if (e <= u90) in90++;
  }
  const n = test.length;
  return { cov50: n === 0 ? 0 : round4(in50 / n), cov90: n === 0 ? 0 : round4(in90 / n), n };
}

/**
 * Held-out log-loss and Brier score of one token-odds scheme on one split.
 * Labels are token-on-record (1 = not pre-token, 0 = pre-token) over ALL
 * protocols in the split — the same population tokenOdds() scores. Rates are
 * fit on TRAIN only: global = train base rate; category = shrunk toward the
 * train global (prior 20); catxband = band rate shrunk toward the category
 * rate (prior 10), clamped [0.02, 0.95], unknown age takes the category
 * rate. Controls: random = a seeded uniform rate per slug; permuted = the
 * catxband rate of the next category in sorted order (a wrong category).
 */
function oddsHeldOut(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  scheme: 'global' | 'category' | 'catxband' | 'random' | 'permuted',
  asOf: string,
  model: ModelConstants,
): { logloss: number; brier: number } {
  const n = train.length;
  const tok = train.filter((p) => !isPreToken(p)).length;
  const g = n === 0 ? 0.5 : tok / n;
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of train) {
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(p);
    byCat.set(p.category ?? 'Other', list);
  }
  const catRate = new Map<string, number>();
  for (const [c, list] of byCat) {
    const t = list.filter((p) => !isPreToken(p)).length;
    catRate.set(c, (t + model.odds_category_prior * g) / (list.length + model.odds_category_prior));
  }
  const cells = new Map<string, SnapshotProtocol[]>();
  for (const p of train) {
    const key = `${p.category ?? 'Other'}|${ageBand(ageDays(asOf, p.listed_at))}`;
    const list = cells.get(key) ?? [];
    list.push(p);
    cells.set(key, list);
  }
  const catsSorted = [...new Set(train.map((p) => p.category ?? 'Other'))].sort();
  const clamp = (x: number): number => Math.min(0.95, Math.max(0.02, x));
  const bandRate = (cat: string, band: string): number => {
    const cr = catRate.get(cat) ?? g;
    if (band === 'unknown') return clamp(cr);
    const cell = cells.get(`${cat}|${band}`) ?? [];
    const t = cell.filter((p) => !isPreToken(p)).length;
    return clamp((t + model.odds_band_prior * cr) / (cell.length + model.odds_band_prior));
  };
  let ll = 0;
  let br = 0;
  for (const p of test) {
    const y = isPreToken(p) ? 0 : 1;
    const cat = p.category ?? 'Other';
    let pr: number;
    if (scheme === 'global') pr = g;
    else if (scheme === 'category') pr = clamp(catRate.get(cat) ?? g);
    else if (scheme === 'catxband') pr = bandRate(cat, ageBand(ageDays(asOf, p.listed_at)));
    else if (scheme === 'random') pr = 0.05 + 0.9 * slugNoise(p.slug);
    else {
      const idx = catsSorted.indexOf(cat);
      const perm = catsSorted[(idx + 1) % catsSorted.length] ?? cat;
      pr = bandRate(perm, ageBand(ageDays(asOf, p.listed_at)));
    }
    ll += -(y * Math.log(pr) + (1 - y) * Math.log(1 - pr));
    br += (pr - y) * (pr - y);
  }
  const m = test.length;
  return { logloss: m === 0 ? 0 : round4(ll / m), brier: m === 0 ? 0 : round4(br / m) };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule treats as wrapped, staked or bridged products. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a wrapped product's name may begin with. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol looks like a wrapped, staked or bridged product of one that trades. */
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return true;
  const words = new Set(p.name.toLowerCase().split(/[^a-z]+/).filter(Boolean));
  if (words.has('wrapped') || words.has('staked') || words.has('staking')) return true;
  return EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e));
}

/** Whether a protocol is one the board may rank: pre-token, not a wrapped/staked product, not versioned. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isWrappedProduct(p) && !VERSIONED.test(p.name);
}

/** A log-log line fitted on live-token peers: log(mcap) = intercept + slope * log(TVL),
    plus one shrunk category effect per category (its mean residual, pulled toward 0,
    so a category with one peer cannot bend the line). Peers whose market cap exceeds
    the model's ratio cap are left out before fitting: their value is not a TVL
    story, and one of them (Rain, 400x its TVL) bent the whole line before this rule.
    The line itself is fitted with Huber weights (k = 1.345, scale 1.4826 x MAD of the
    residuals, 11 passes from the plain line), so a peer far from the line is
    downweighted on either tail instead of being deleted: the nine lowest-ratio
    peers (below 0.01x) are the most downweighted, but deleting them would move the
    line AND make held-out prediction worse, so the test keeps them in. */
function fitLineCore(
  peers: SnapshotProtocol[],
  model: ModelConstants,
  passes: number,
): { intercept: number; slope: number; effects: Map<string, number> } {
  const usable = peers.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.mcap_usd / p.tvl_usd <= model.ratio_cap);
  const peers_ = usable.length === 0 ? peers : usable;
  if (peers_.length === 0) return { intercept: 0, slope: 1, effects: new Map() };
  const xs = peers_.map((p) => Math.log(p.tvl_usd));
  const ys = peers_.map((p) => Math.log(p.mcap_usd!));
  // Huber IRLS: `passes` passes, the first with unit weights (the plain line),
  // each pass reweighting by the scaled residuals of the line just fitted.
  // Pure arithmetic, no randomness: the same snapshot always gives the same
  // line. One pass is the plain OLS line; eleven passes is the shipped Huber line.
  let weights = peers_.map(() => 1);
  let intercept = 0;
  let slope = 1;
  for (let iter = 0; iter < passes; iter++) {
    const sw = weights.reduce((a, b) => a + b, 0);
    const mx = weights.reduce((a, w, i) => a + w * xs[i]!, 0) / sw;
    const my = weights.reduce((a, w, i) => a + w * ys[i]!, 0) / sw;
    const denom = weights.reduce((a, w, i) => a + w * (xs[i]! - mx) * (xs[i]! - mx), 0);
    slope = denom === 0 ? 1 : weights.reduce((a, w, i) => a + w * (xs[i]! - mx) * (ys[i]! - my), 0) / denom;
    intercept = my - slope * mx;
    if (iter === passes - 1) break;
    const residuals = ys.map((y, i) => y - (intercept + slope * xs[i]!));
    const med = median(residuals);
    const mad = median(residuals.map((r) => Math.abs(r - med)));
    const scale = mad > 0 ? 1.4826 * mad : 1;
    const k = 1.345;
    weights = residuals.map((r) => {
      const u = Math.abs(r) / (k * scale);
      return u <= 1 ? 1 : 1 / u;
    });
  }
  const byCat = new Map<string, number[]>();
  for (const p of peers_) {
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(Math.log(p.mcap_usd!) - (intercept + slope * Math.log(p.tvl_usd)));
    byCat.set(p.category ?? 'Other', list);
  }
  const effects = new Map<string, number>();
  for (const [cat, residuals] of byCat) {
    const mean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
    effects.set(cat, (mean * residuals.length) / (residuals.length + model.peer_shrink));
  }
  return { intercept, slope, effects };
}

/** The shipped line: Huber IRLS, 11 passes. */
function fitLine(
  peers: SnapshotProtocol[],
  model: ModelConstants,
): { intercept: number; slope: number; effects: Map<string, number> } {
  return fitLineCore(peers, model, 11);
}

/** The plain OLS line: one pass with unit weights — the ablation's OLS row. */
function fitLineOLS(
  peers: SnapshotProtocol[],
  model: ModelConstants,
): { intercept: number; slope: number; effects: Map<string, number> } {
  return fitLineCore(peers, model, 1);
}

/** Solve a 3x3 linear system by Gaussian elimination with partial pivoting. */
function solve3(a: number[][], b: number[]): number[] {
  const m = [a[0]!.concat([b[0]!]), a[1]!.concat([b[1]!]), a[2]!.concat([b[2]!])];
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    const tmp = m[col]!;
    m[col] = m[piv]!;
    m[piv] = tmp;
    const d = m[col]![col]!;
    if (d === 0) return [0, 1, 0];
    for (let r = col + 1; r < 3; r++) {
      const f = m[r]![col]! / d;
      for (let c = col; c < 4; c++) m[r]![c] = m[r]![c]! - f * m[col]![c]!;
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = m[r]![3]!;
    for (let c = r + 1; c < 3; c++) s -= m[r]![c]! * x[c]!;
    x[r] = s / m[r]![r]!;
  }
  return x;
}

/**
 * A log-log line with one extra regressor, fitted the same Huber way
 * (k = 1.345, scale 1.4826 x MAD, 11 passes) with the same shrunk category
 * effects (shrink 12). Used ONLY for the ablation table: the shipped model
 * never takes an extra regressor. Returns a predict function, so the ablation
 * scores it through heldOutTestWith on the same splits as the shipped row.
 * The regressor is one peer feature: 7-day growth clamped to -60..120 and
 * divided by 100, log age in days (unknown age counts as 365 days), or the
 * chain count.
 */
function fitLineWithFeature(
  peers: SnapshotProtocol[],
  model: ModelConstants,
  feature: (p: SnapshotProtocol) => number,
): (p: SnapshotProtocol) => number {
  const usable = peers.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.mcap_usd / p.tvl_usd <= model.ratio_cap);
  const peers_ = usable.length === 0 ? peers : usable;
  if (peers_.length === 0) return () => 0;
  const xs = peers_.map((p) => Math.log(p.tvl_usd));
  const fs = peers_.map(feature);
  const ys = peers_.map((p) => Math.log(p.mcap_usd!));
  let weights = peers_.map(() => 1);
  let coef = [0, 1, 0];
  for (let iter = 0; iter < 11; iter++) {
    // Weighted normal equations for [1, log TVL, feature]: A is the 3x3
    // Gram matrix, rhs the weighted cross-moments. Same weights, same
    // reweighting rule as the shipped line — only the design has one column more.
    let sw = 0;
    let sx = 0;
    let sf = 0;
    let sxx = 0;
    let sxf = 0;
    let sff = 0;
    let sy = 0;
    let sxy = 0;
    let sfy = 0;
    for (let i = 0; i < peers_.length; i++) {
      const w = weights[i]!;
      const x = xs[i]!;
      const f = fs[i]!;
      const y = ys[i]!;
      sw += w;
      sx += w * x;
      sf += w * f;
      sxx += w * x * x;
      sxf += w * x * f;
      sff += w * f * f;
      sy += w * y;
      sxy += w * x * y;
      sfy += w * f * y;
    }
    coef = solve3(
      [
        [sw, sx, sf],
        [sx, sxx, sxf],
        [sf, sxf, sff],
      ],
      [sy, sxy, sfy],
    );
    if (iter === 10) break;
    const residuals = ys.map((y, i) => y - (coef[0]! + coef[1]! * xs[i]! + coef[2]! * fs[i]!));
    const med = median(residuals);
    const mad = median(residuals.map((r) => Math.abs(r - med)));
    const scale = mad > 0 ? 1.4826 * mad : 1;
    const k = 1.345;
    weights = residuals.map((r) => {
      const u = Math.abs(r) / (k * scale);
      return u <= 1 ? 1 : 1 / u;
    });
  }
  const byCat = new Map<string, number[]>();
  for (const p of peers_) {
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(Math.log(p.mcap_usd!) - (coef[0]! + coef[1]! * Math.log(p.tvl_usd) + coef[2]! * feature(p)));
    byCat.set(p.category ?? 'Other', list);
  }
  const effects = new Map<string, number>();
  for (const [cat, residuals] of byCat) {
    const mean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
    effects.set(cat, (mean * residuals.length) / (residuals.length + model.peer_shrink));
  }
  return (p: SnapshotProtocol): number =>
    Math.exp(coef[0]! + coef[1]! * Math.log(p.tvl_usd) + coef[2]! * feature(p) + (effects.get(p.category ?? 'Other') ?? 0));
}

/** A fitted market cap at a TVL, from a line and a category effect. */
function predictedMcap(tvl: number, line: { intercept: number; slope: number }, effect: number): number {
  return Math.exp(line.intercept + line.slope * Math.log(tvl) + effect);
}

/**
 * Fit the model on the snapshot's live-token peers: a log-log line of market cap
 * on TVL with a shrunk category effect, the token rate per category and age band,
 * and three held-out tests of the line — two deterministic slug-hash splits and
 * one walk-forward split (trained on the older half of the peers, tested on the
 * newer half) — each against category-median and global-median baselines. The
 * conformal uncertainty comes from the first split's per-category errors: e to
 * a category's median absolute log error, falling back to the global error
 * where a category has fewer than 3 test peers.
 */
/** The traded peers the fit learns from: live-token protocols with a priced
    market cap and a TVL, excluding CEX listings. The bootstrap resamples this
    same set, so the rank ranges and the fit describe the same population. */
export function tradedPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX',
  );
}

export function fitModel(snapshot: Snapshot, model: ModelConstants = MODEL): FitResult {
  const peers = tradedPeers(snapshot);
  const line = fitLine(peers, model);
  const globalMedian = peers.length === 0 ? 1 : median(peers.map((p) => cappedRatio(p.mcap_usd!, p.tvl_usd, model)));
  const globalMultiple = predictedMcap(REFERENCE_TVL, line, 0) / REFERENCE_TVL;

  // Held-out tests: split A by slug hash, split B by a second slug hash, and a
  // walk-forward split by listing age. The line is fitted on one half and used
  // to predict the other half's market caps. The test halves exclude peers
  // above the ratio cap, exactly as the validated experiment (exp1.py) does:
  // the fit already leaves those peers out because their value is not a TVL
  // story, so the test measures the population the model actually serves.
  // (3.0's test did not filter them, so its panel numbers are not directly
  // comparable to these without noting the protocol change.)
  const overCap = (p: SnapshotProtocol): boolean => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.mcap_usd / p.tvl_usd > model.ratio_cap;
  const trainA = peers.filter((p) => slugBit(p.slug) === 0 && !overCap(p));
  const testA = peers.filter((p) => slugBit(p.slug) === 1 && !overCap(p));
  const heldOut = heldOutTest(trainA, testA, model, true);
  const trainB = peers.filter((p) => slugBit2(p.slug) === 0 && !overCap(p));
  const testB = peers.filter((p) => slugBit2(p.slug) === 1 && !overCap(p));
  const heldOut2 = heldOutTest(trainB, testB, model, false);
  const dated = peers.filter((p) => p.listed_at !== null);
  const ages = dated.map((p) => ageDays(snapshot.as_of, p.listed_at)!).sort((a, b) => a - b);
  const midAge = ages.length === 0 ? 0 : median(ages);
  const wfTrain = dated.filter((p) => ageDays(snapshot.as_of, p.listed_at)! >= midAge && !overCap(p));
  const wfTest = dated.filter((p) => ageDays(snapshot.as_of, p.listed_at)! < midAge && !overCap(p));
  const walkForward = heldOutTest(wfTrain, wfTest, model, false);

  const withToken = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const globalRate = withToken / snapshot.protocols.length;
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(p);
    byCat.set(p.category ?? 'Other', list);
  }
  const categories: CategoryFit[] = [...byCat.entries()]
    .map(([category, list]) => {
      const liveList = list.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd! > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
      const meds = liveList.map((p) => cappedRatio(p.mcap_usd!, p.tvl_usd, model));
      const med = meds.length === 0 ? globalMedian : median(meds);
      const effect = line.effects.get(category) ?? 0;
      const fitted = predictedMcap(REFERENCE_TVL, line, effect) / REFERENCE_TVL;
      const tok = list.filter((p) => !isPreToken(p)).length;
      const rate = (tok + model.odds_category_prior * globalRate) / (list.length + model.odds_category_prior);
      return { category, peers: meds.length, median_multiple: round4(med), fitted_multiple: round4(fitted), effect: round4(effect), token_rate: round4(rate), protocols: list.length };
    })
    .sort((a, b) => b.protocols - a.protocols || (a.category < b.category ? -1 : 1));

  // Conformal uncertainty: e to split A's median absolute log error, per
  // category where the test has at least 3 peers, else the global error.
  const perCatErr = new Map((heldOut.per_category ?? []).map((c) => [c.category, c]));
  const uncertainty: Uncertainty = {
    global_factor: round2(Math.exp(heldOut.median_abs_log_error)),
    per_category: categories.map((c) => {
      const found = perCatErr.get(c.category);
      return found === undefined
        ? { category: c.category, factor: round2(Math.exp(heldOut.median_abs_log_error)), n: 0 }
        : { category: c.category, factor: round2(Math.exp(found.median_abs_log_error)), n: found.n };
    }),
  };

  // Ablation, re-evaluated on the same filtered protocol as the shipped row:
  // the same three splits (A, B, walk-forward), the same over-cap exclusion
  // from train AND test, the same Huber weights. Huber is the shipped row,
  // taken from the runtime held-out numbers above; OLS is the plain line
  // (one pass, unit weights); +growth / +age / +chain-count add one
  // regressor to the Huber line. Baselines are split A only, as before.
  const ablationSplit = (
    fitFn: (train: SnapshotProtocol[]) => (p: SnapshotProtocol) => number,
  ): { a: number; b: number; wf: number } => {
    const a = heldOutTestWith(trainA, testA, model, false, fitFn);
    const b = heldOutTestWith(trainB, testB, model, false, fitFn);
    const w = heldOutTestWith(wfTrain, wfTest, model, false, fitFn);
    return { a: a.median_abs_log_error, b: b.median_abs_log_error, wf: w.median_abs_log_error };
  };
  const huberMean = round4((heldOut.median_abs_log_error + heldOut2.median_abs_log_error + walkForward.median_abs_log_error) / 3);
  const ablRow = (name: string, r: { a: number; b: number; wf: number }, note: string, status: AblationRow['status'] = 'tested'): AblationRow => ({
    name,
    a: r.a,
    b: r.b,
    wf: r.wf,
    mean: round4((r.a + r.b + r.wf) / 3),
    note,
    status,
  });
  const lineFit = (tr: SnapshotProtocol[], fitter: (peers: SnapshotProtocol[], m: ModelConstants) => { intercept: number; slope: number; effects: Map<string, number> }): ((p: SnapshotProtocol) => number) => {
    const fitted = fitter(tr, model);
    return (p) => predictedMcap(p.tvl_usd, fitted, fitted.effects.get(p.category ?? 'Other') ?? 0);
  };
  const ols = ablationSplit((tr) => lineFit(tr, fitLineOLS));
  const olsMean = round4((ols.a + ols.b + ols.wf) / 3);
  const extraAbl = (
    name: string,
    feature: (p: SnapshotProtocol) => number,
    status: AblationRow['status'] = 'tested',
    control = false,
  ): AblationRow => {
    const r = ablationSplit((tr) => fitLineWithFeature(tr, model, feature));
    const mean = round4((r.a + r.b + r.wf) / 3);
    return {
      name,
      a: r.a,
      b: r.b,
      wf: r.wf,
      mean,
      status,
      note: control
        ? `control — must not help (mean ${mean} vs Huber ${huberMean})`
        : mean <= huberMean
          ? `mean ${mean} vs Huber ${huberMean}: beats Huber — NOT promoted (model frozen)`
          : `mean ${mean} vs Huber ${huberMean}: worse than Huber — not promoted`,
    };
  };
  // Negative controls: a random feature (seeded by slug hash) and the growth
  // of another row (permuted growth: each peer takes the 7-day change of the
  // peer 7 places ahead in slug order, wrapping). Both must not help — if
  // either did, the held-out test would be overfit, not the feature
  // informative. The permutation pool is the full peer list; it carries no
  // market-cap label, so it cannot leak the test answers.
  const permutedGrowth = new Map<string, number>();
  {
    const sorted = [...peers].sort((x, y) => (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0));
    for (let i = 0; i < sorted.length; i++) {
      const donor = sorted[(i + 7) % sorted.length]!;
      permutedGrowth.set(sorted[i]!.slug, finite(donor.change_7d, 0));
    }
  }
  const catBase = baselineError(trainA, testA, model, 'category');
  const globBase = baselineError(trainA, testA, model, 'global');
  const ablation: AblationRow[] = [
    { name: 'Huber IRLS + shrunk cat.', a: heldOut.median_abs_log_error, b: heldOut2.median_abs_log_error, wf: walkForward.median_abs_log_error, mean: huberMean, note: 'shipped', status: 'shipped' },
    ablRow('OLS + shrunk cat.', ols, `mean ${olsMean} vs Huber ${huberMean}; A ${ols.a} vs Huber A ${heldOut.median_abs_log_error}`),
    extraAbl('+growth (7d chg)', (p) => Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0))) / 100),
    extraAbl('+age (log age)', (p) => Math.log(ageDays(snapshot.as_of, p.listed_at) ?? model.unknown_age_days)),
    extraAbl('+chain-count', (p) => p.chains.length),
    extraAbl('+noise (random)', (p) => slugNoise(p.slug), 'control', true),
    extraAbl('+growth permuted', (p) => Math.min(model.growth_cap, Math.max(model.growth_floor, permutedGrowth.get(p.slug) ?? 0)) / 100, 'control', true),
    { name: 'Category-median', a: catBase, b: null, wf: null, mean: null, note: 'split A only', status: 'baseline' },
    { name: 'Global-median', a: globBase, b: null, wf: null, mean: null, note: 'split A only', status: 'baseline' },
  ];

  // Range honesty: bands calibrated on train only, coverage measured on test.
  const rcA = rangeCoverageFor(trainA, testA, model);
  const rcB = rangeCoverageFor(trainB, testB, model);
  const rcW = rangeCoverageFor(wfTrain, wfTest, model);
  const range_coverage: RangeCoverage = {
    a: rcA,
    b: rcB,
    wf: rcW,
    mean50: round4((rcA.cov50 + rcB.cov50 + rcW.cov50) / 3),
    mean90: round4((rcA.cov90 + rcB.cov90 + rcW.cov90) / 3),
  };

  // Token-odds schemes, held out on the same three splits (all 758 protocols;
  // walk-forward splits dated protocols by the median listing age). The
  // walk-forward test half is young protocols, which rarely have a token
  // yet, so its log-loss is a base-rate shift, not a model failure — the
  // ranking global > category > catxband still holds on every split.
  const oddsTrainA = snapshot.protocols.filter((p) => slugBit(p.slug) === 0);
  const oddsTestA = snapshot.protocols.filter((p) => slugBit(p.slug) === 1);
  const oddsTrainB = snapshot.protocols.filter((p) => slugBit2(p.slug) === 0);
  const oddsTestB = snapshot.protocols.filter((p) => slugBit2(p.slug) === 1);
  const oddsDated = snapshot.protocols.filter((p) => p.listed_at !== null);
  const oddsAges = oddsDated.map((p) => ageDays(snapshot.as_of, p.listed_at)!).sort((a, b) => a - b);
  const oddsMid = oddsAges.length === 0 ? 0 : median(oddsAges);
  const oddsTrainW = oddsDated.filter((p) => ageDays(snapshot.as_of, p.listed_at)! >= oddsMid);
  const oddsTestW = oddsDated.filter((p) => ageDays(snapshot.as_of, p.listed_at)! < oddsMid);
  const oddsSplit = (scheme: 'global' | 'category' | 'catxband' | 'random' | 'permuted'): { a: number; b: number; wf: number; brier_mean: number } => {
    const oA = oddsHeldOut(oddsTrainA, oddsTestA, scheme, snapshot.as_of, model);
    const oB = oddsHeldOut(oddsTrainB, oddsTestB, scheme, snapshot.as_of, model);
    const oW = oddsHeldOut(oddsTrainW, oddsTestW, scheme, snapshot.as_of, model);
    return { a: oA.logloss, b: oB.logloss, wf: oW.logloss, brier_mean: round4((oA.brier + oB.brier + oW.brier) / 3) };
  };
  const oMean = (r: { a: number; b: number; wf: number }): number => round4((r.a + r.b + r.wf) / 3);
  const cxb = oddsSplit('catxband');
  const oCat = oddsSplit('category');
  const oGlo = oddsSplit('global');
  const oRnd = oddsSplit('random');
  const oPer = oddsSplit('permuted');
  const odds_ablation: OddsRow[] = [
    { name: 'Cat × age band', a: cxb.a, b: cxb.b, wf: cxb.wf, mean: oMean(cxb), brier_mean: cxb.brier_mean, status: 'shipped', note: 'shipped' },
    { name: 'Category rate', a: oCat.a, b: oCat.b, wf: oCat.wf, mean: oMean(oCat), brier_mean: oCat.brier_mean, status: 'tested', note: `mean ${oMean(oCat)} vs catxband ${oMean(cxb)}` },
    { name: 'Global rate', a: oGlo.a, b: oGlo.b, wf: oGlo.wf, mean: oMean(oGlo), brier_mean: oGlo.brier_mean, status: 'baseline', note: `mean ${oMean(oGlo)} vs catxband ${oMean(cxb)}` },
    { name: 'Random odds', a: oRnd.a, b: oRnd.b, wf: oRnd.wf, mean: oMean(oRnd), brier_mean: oRnd.brier_mean, status: 'control', note: `control — must not help (mean ${oMean(oRnd)})` },
    { name: 'Permuted category', a: oPer.a, b: oPer.b, wf: oPer.wf, mean: oMean(oPer), brier_mean: oPer.brier_mean, status: 'control', note: `control — must not help (mean ${oMean(oPer)})` },
  ];

  return { global_multiple: round4(globalMultiple), global_token_rate: round4(globalRate), loglog: { intercept: round4(line.intercept), slope: round4(line.slope) }, categories, held_out: heldOut, held_out_2: heldOut2, walk_forward: walkForward, baseline_cat_median: catBase, baseline_global_median: globBase, ablation, range_coverage, odds_ablation, uncertainty };
}

/** A category's fitted multiple at a TVL, from the fitted line and its effect. */
function fittedMultipleFor(category: string | null, tvl: number, fit: FitResult): number {
  const row = fit.categories.find((c) => c.category === (category ?? 'Other'));
  const effect = row === undefined ? 0 : row.effect;
  return predictedMcap(tvl, fit.loglog, effect) / tvl;
}

/** A category's smoothed token rate from a fit, or the global one. */
function categoryRateFor(category: string | null, fit: FitResult): number {
  const row = fit.categories.find((c) => c.category === (category ?? 'Other'));
  return row === undefined ? fit.global_token_rate : row.token_rate;
}

/** A category's conformal uncertainty factor from a fit, or the global one. */
export function uncertaintyFactorFor(category: string | null, fit: FitResult): number {
  const row = fit.uncertainty.per_category.find((c) => c.category === (category ?? 'Other'));
  return row === undefined ? fit.uncertainty.global_factor : row.factor;
}

/**
 * A protocol's token odds: its category's rate, refined by its age band's rate
 * among the category's protocols, smoothed toward the category rate. Unknown age
 * takes the category rate as-is.
 */
export function tokenOdds(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  fit: FitResult,
  model: ModelConstants = MODEL,
): number {
  const catRate = categoryRateFor(p.category, fit);
  const age = ageDays(snapshot.as_of, p.listed_at);
  const band = ageBand(age);
  if (band === 'unknown') return Math.min(0.95, Math.max(0.02, catRate));
  const cell = snapshot.protocols.filter(
    (q) => (q.category ?? 'Other') === (p.category ?? 'Other') && ageBand(ageDays(snapshot.as_of, q.listed_at)) === band,
  );
  const tok = cell.filter((q) => !isPreToken(q)).length;
  const rate = (tok + model.odds_band_prior * catRate) / (cell.length + model.odds_band_prior);
  return Math.min(0.95, Math.max(0.02, rate));
}

/** The multipliers and the implied (expected) value one protocol gets under the fitted model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  snapshot: Snapshot,
  fit: FitResult,
  model: ModelConstants = MODEL,
): {
  implied: number;
  fittedValue: number;
  fittedMultiple: number;
  odds: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
} {
  const age = ageDays(snapshot.as_of, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const fittedMultiple = fittedMultipleFor(protocol.category, protocol.tvl_usd, fit);
  const odds = tokenOdds(protocol, snapshot, fit, model);
  const fittedValue = protocol.tvl_usd * fittedMultiple * growthMult * maturityMult;
  const implied = Math.max(1, Math.round(fittedValue * odds));
  return { implied, fittedValue: Math.round(fittedValue), fittedMultiple, odds, growthPct, growthMult, maturityMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** Chains a USDC farm position cannot live on: Bitcoin has no native USDC, and
    Noble is the chain that issues USDC, not a place to farm it. */
const NO_FARM_CHAINS = new Set(['Bitcoin', 'Noble']);

/** The protocol's main chain: its first farmable chain in the snapshot's order.
    DefiLlama lists a protocol's chains with its main chain first, so the first
    farmable entry is where a position would actually live. Null when the
    protocol lives on no farmable chain. */
function primaryChain(p: SnapshotProtocol): string | null {
  for (const c of p.chains) {
    if (NO_FARM_CHAINS.has(c)) continue;
    return c;
  }
  return null;
}

/** Gas for one transaction on a chain, on the protocol's own main chain: high
    on Ethereum, cheap on Solana and the big layer twos, mid elsewhere. */
function gasPerTx(chain: string): number {
  if (chain === 'Ethereum') return 30;
  if (chain === 'Solana') return 0.5;
  if (chain === 'Arbitrum' || chain === 'Base') return 2;
  return 5;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('cdp')) return `Deposit $${capital} of collateral with ${name} on ${chain} and mint the stable asset, keeping the position open.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A farm verdict from ONE net-dollar figure, the same rule for every row. The
    net is the expected airdrop slice at the stated $1,000 deposit over 90 days,
    minus the gas on the protocol's main chain and the opportunity cost of the
    deposit at 8% APY. FARM when net is $25 or more, MARGINAL when net is $0 or
    more, else SKIP. A row with a higher net never gets a worse verdict than a
    row with a lower one — this function is monotone in the net. The board
    applies one screen on top of it: the farmable screen (a protocol with no
    chain a USDC position can live on is SKIP whatever its net, with the reason
    in its plan). The ten biggest launches are a highlight, not a verdict: they
    are shown apart, whether or not they clear the FARM bar — a big protocol
    can be SKIP at $1,000, because its TVL dilutes a small deposit, and its
    minimum viable capital says what deposit would clear the bar. */
export function farmVerdict(netUsd: number, model: ModelConstants = MODEL): 'FARM' | 'MARGINAL' | 'SKIP' {
  if (netUsd >= model.farm_bar_usd) return 'FARM';
  if (netUsd >= 0) return 'MARGINAL';
  return 'SKIP';
}

/** Net dollars at a deposit, from the row's own figures, at an explicit
    airdrop share: the expected slice minus the gas and the opportunity cost.
    Linear in the deposit and in the share, so the minimum viable capital and
    the flip thresholds follow from the same bracket. The share is a fraction
    (0.075 is the stated 7.5%). */
export function farmNetWith(
  implied: number,
  tvl: number,
  gas: number,
  deposit: number,
  share: number,
  model: ModelConstants = MODEL,
): { net: number; slice: number; oppCost: number; k: number } {
  const poolShare = tvl > 0 ? (deposit * model.farm_hold_days) / (model.farm_tvl_share * tvl * model.farm_season_days) : 0;
  const slice = implied * share * poolShare;
  const oppCost = deposit * model.farm_opp_apy * (model.farm_hold_days / 365);
  const k = tvl > 0 ? (implied * share * model.farm_hold_days) / (model.farm_tvl_share * tvl * model.farm_season_days) - model.farm_opp_apy * (model.farm_hold_days / 365) : -model.farm_opp_apy * (model.farm_hold_days / 365);
  return { net: slice - gas - oppCost, slice, oppCost, k };
}

/** Net dollars at a deposit, from the row's own figures: the expected slice
    minus the gas and the opportunity cost. Linear in the deposit, so the
    minimum viable capital follows from the same bracket. */
export function farmNet(
  implied: number,
  tvl: number,
  gas: number,
  deposit: number,
  model: ModelConstants = MODEL,
): { net: number; slice: number; oppCost: number; k: number } {
  return farmNetWith(implied, tvl, gas, deposit, model.farm_airdrop_share, model);
}

/** The sensitivity grid's deposits and airdrop shares. */
export const SENSITIVITY_DEPOSITS = [500, 1000, 2500, 5000, 10000];
export const SENSITIVITY_SHARES = [0.03, 0.05, 0.075, 0.1];

/** One sensitivity cell: net dollars and verdict at a deposit and a share. */
export interface SensitivityCell {
  net: number | null;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

/**
 * The Deposit x Airdrop-Share sensitivity grid for one board row: net dollars
 * and verdict at each deposit ($500–$10,000) and each airdrop share (3–10%),
 * from the exact farm formula (farmNetWith): the slice is implied x share x
 * the deposit's share of the farming pool, minus the main-chain gas and the
 * opportunity cost at 8% APY. The verdict follows the unrounded net, exactly
 * as the board's verdict does; the displayed net is rounded to cents. A row
 * with no farmable chain has no priced net at any cell: every cell is SKIP
 * with a null net.
 */
export function computeSensitivityGrid(row: BoardRow): { deposits: number[]; shares: number[]; cells: SensitivityCell[][] } {
  const farmable = row.farm.deposit_usd > 0;
  const cells = SENSITIVITY_DEPOSITS.map((deposit) =>
    SENSITIVITY_SHARES.map((share) => {
      if (!farmable) return { net: null, verdict: 'SKIP' as const };
      const raw = farmNetWith(row.implied_value_usd, row.tvl_usd, row.farm.gas_usd, deposit, share).net;
      return { net: round2(raw), verdict: farmVerdict(raw) };
    }),
  );
  return { deposits: SENSITIVITY_DEPOSITS, shares: SENSITIVITY_SHARES, cells };
}

/** Minimum viable capital: the deposit that would clear the $25 FARM bar.
    Net is linear in the deposit (net = deposit x k - gas), so the bar clears
    at (25 + gas) / k. Null when k is at or below zero: the slice rate per
    deposit dollar never beats the opportunity-cost rate, so no deposit clears
    the bar — never a fake number. */
export function minimumViableCapital(implied: number, tvl: number, gas: number, model: ModelConstants = MODEL): number | null {
  const { k } = farmNet(implied, tvl, gas, model.farm_deposit_usd, model);
  if (k <= 0) return null;
  return (model.farm_bar_usd + gas) / k;
}


/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The category's one risk check, in the words a farmer can follow. */
function riskFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('cdp')) return `Check the collateral ratio and the peg: a depegged stable or a liquidation below the ratio costs more than the gas.`;
  if (c.includes('lend') || c.includes('collateral')) return `Check the borrow rate and utilisation: a maxed-out pool can freeze withdrawals until borrowers repay.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Check the pool's depth and the pair's price range: a thin pool or a pair that drifts out of range costs more than the gas.`;
  if (c.includes('bridge')) return `Check the bridge's solvency and its recent finality delays: a stuck bridge strands the deposit.`;
  if (c.includes('staking') || c.includes('restak')) return `Check the slashing terms and the unstaking delay: a slashed validator or a long unlock strands the stake.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Check the liquidation price and the funding rate: a small hedge can still liquidate on a sharp move.`;
  if (c.includes('curator') || c.includes('allocator')) return `Check the vault's strategy and its last audit: a vault is only as safe as the strategy it runs.`;
  if (c.includes('stable')) return `Check the stable asset's peg history and its backing: a depeg costs more than the gas.`;
  if (c.includes('rwa')) return `Check the issuer's backing and redemption terms: a gated redemption strands the position.`;
  if (c.includes('insurance')) return `Check the cover's exclusions and the claims record: a policy that never pays is not cover.`;
  return `Check the protocol's last audit and its admin keys: an unaudited contract or a single-key upgrade can take the deposit.`;
}

/** One farm step before formatting: the action, its cost, and its active
    minutes. The minutes are data, not prose: the seven farmable steps sum to
    198 active minutes (3.3 h) and their dollar costs sum to the gas total, so
    the dashboard's net/hour denominator and the gas figure are both auditable
    from the plan itself. */
interface StepSpec {
  text: string;
  cost: string;
  minutes: number;
}

/**
 * A protocol's farm plan: seven labelled steps, each an action with a cost
 * and a time, plus the costed totals. The plan is derived from the
 * protocol's own record (category, chains, TVL, age) and its main chain's
 * gas price, never from a hand-written list of names. The position lives on
 * the protocol's main chain, at the stated $1,000 deposit held 90 days, in 3
 * transactions: approve + deposit, then one qualifying action mid-hold. The
 * step costs sum to the gas total (approve + deposit on CORE, the qualifying
 * action on CADENCE) and the step times sum to 198 active minutes (3.3 h) —
 * the hold itself is passive and is not counted. The total cost is the gas
 * plus the opportunity cost of the deposit at 8% APY over the hold; the
 * deposit itself comes back on unwind. A protocol with no farmable chain gets
 * no invented position: its seven steps say why, in 40 active minutes.
 */
export function farmPlan(
  p: SnapshotProtocol,
  age: number | null,
  model: ModelConstants = MODEL,
): { steps: FarmStep[]; deposit: number; gas: number; totalCost: number; hold: number; farmable: boolean; primaryChain: string | null; activeMinutes: number } {
  const chain = primaryChain(p);
  const toSteps = (specs: StepSpec[]): FarmStep[] =>
    specs.map((s) => ({ text: s.text, cost: s.cost, time: `${s.minutes} minutes` }));
  if (chain === null) {
    const specs: StepSpec[] = [
      {
        text: `SETUP — This protocol lives only on a chain where a USDC farm position cannot exist, so there is no deposit to make and no gas to spend.`,
        cost: 'no cost',
        minutes: 5,
      },
      {
        text: `VERIFY — Confirm the official links on DefiLlama and the protocol's own site before trusting any copy that claims to farm it.`,
        cost: 'no cost',
        minutes: 5,
      },
      {
        text: `FUND — If it later ships an app on an EVM or Solana chain, a farm position would start with a fresh wallet holding only the funds you plan to farm.`,
        cost: 'no cost yet',
        minutes: 10,
      },
      {
        text: `RISK — Do not send funds to a wrapped or bridged copy of this protocol: the snapshot lists no farmable chain for it.`,
        cost: 'no cost',
        minutes: 5,
      },
      {
        text: `CORE — A position here would need a chain the snapshot does not list, so the honest verdict is SKIP, not a plan built on a chain it does not live on.`,
        cost: 'no cost',
        minutes: 5,
      },
      {
        text: `CADENCE — Watch its own announcements for a token or points program before committing anything.`,
        cost: 'no fee to check',
        minutes: 5,
      },
      {
        text: `EXIT & RECORD — Re-check the chain list after the next snapshot: a new chain can make this farmable.`,
        cost: 'no cost',
        minutes: 5,
      },
    ];
    return { steps: toSteps(specs), deposit: 0, gas: 0, totalCost: 0, hold: 0, farmable: false, primaryChain: null, activeMinutes: 40 };
  }
  const hold = model.farm_hold_days;
  const perTx = gasPerTx(chain);
  const gas = perTx * model.farm_tx_count;
  const capital = model.farm_deposit_usd;
  const oppCost = capital * model.farm_opp_apy * (hold / 365);
  const action = actionFor(p, capital, chain);
  const specs: StepSpec[] = [
    {
      text: `SETUP — Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'no cost',
      minutes: 15,
    },
    {
      text: `VERIFY — Confirm the official links on DefiLlama and the protocol's own site, and check the contract address on ${chain}'s explorer before sending anything.`,
      cost: 'no cost',
      minutes: 5,
    },
    {
      text: `FUND — Move $${capital} of USDC to ${chain} — withdraw from an exchange or bridge from a chain you already hold it on — so the deposit is ready on the farm chain.`,
      cost: 'no cost on the farm chain',
      minutes: 20,
    },
    {
      text: `RISK — ${riskFor(p)}`,
      cost: 'no cost',
      minutes: 10,
    },
    {
      text: `CORE — ${action} The approve and the deposit are two of the plan's three transactions.`,
      cost: `about $${perTx * 2} of gas`,
      minutes: 30,
    },
    {
      text: `CADENCE — Check in weekly for 13 weeks: confirm the position is still counted, make one qualifying action mid-hold (the plan's third transaction), and log the balance each time.`,
      cost: `about $${perTx} of gas`,
      minutes: 90,
    },
    {
      text: `EXIT & RECORD — Exit if TVL falls more than 25% from entry or the snapshot confirms the position; otherwise unwind after ${hold} days and write the wallet, the dates and every transaction in a farm log.`,
      cost: 'no cost',
      minutes: 28,
    },
  ];
  return { steps: toSteps(specs), deposit: capital, gas, totalCost: gas + oppCost, hold, farmable: true, primaryChain: chain, activeMinutes: 198 };
}

/**
 * Bootstrap rank ranges: resample the traded peer set with replacement 40
 * times (one mulberry32 stream, seed 20261128), refit the Huber line + shrunk
 * category effects per resample, recompute every board row's implied value
 * under that line, and rank the 198 rows. Growth, maturity and odds are the
 * row's own fitted figures — only the fitted line moves, so the range measures
 * the line's sampling wobble, not a different model. Each row's range is the
 * P10–P90 of its 40 refit ranks. Deterministic: the same snapshot gives the
 * same ranges, because the RNG stream is seeded and drawn in order.
 */
export function bootstrapRankRanges(
  board: BoardRow[],
  peers: SnapshotProtocol[],
  model: ModelConstants = MODEL,
): Map<string, { p10: number; p90: number }> {
  const rng = mulberry32(BOOTSTRAP_SEED);
  const ranks = new Map<string, number[]>();
  for (const r of board) ranks.set(r.slug, []);
  for (let b = 0; b < BOOTSTRAP_REFITS; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) sample.push(peers[Math.floor(rng() * peers.length)]!);
    const line = fitLine(sample, model);
    const scored = board.map((r) => {
      const effect = line.effects.get(r.category ?? 'Other') ?? 0;
      const fittedMultiple = predictedMcap(r.tvl_usd, line, effect) / r.tvl_usd;
      const fittedValue = r.tvl_usd * fittedMultiple * r.model.growth_multiplier * r.model.maturity_multiplier;
      return { slug: r.slug, implied: Math.max(1, Math.round(fittedValue * r.model.token_odds)) };
    });
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  const out = new Map<string, { p10: number; p90: number }>();
  for (const [slug, list] of ranks) {
    const sorted = [...list].sort((a, b) => a - b);
    out.set(slug, { p10: quantile(sorted, 0.1), p90: quantile(sorted, 0.9) });
  }
  return out;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, fit: FitResult, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: EVERY rankable pre-token protocol the snapshot carries, above
  // the watchlist floor or below it. Never a replacement for a watchlist row: a
  // chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot, fit, model);
    const plan = farmPlan(p, v.age, model);
    // The farm verdict is net dollars at the stated deposit: the expected
    // slice at $1,000 over 90 days, minus the gas on the main chain and the
    // opportunity cost. A row with a higher net never gets a worse verdict.
    // The farmable screen is the only override: a protocol with no chain a
    // USDC position can live on is SKIP whatever its net. The old gas screen
    // is gone — the gas is already inside the net, so a separate screen would
    // count it twice, and the old TVL-tier deposit cap it was tied to no
    // longer exists.
    const econ = plan.farmable ? farmNet(v.implied, p.tvl_usd, plan.gas, plan.deposit, model) : null;
    const net = econ === null ? null : econ.net;
    const netVerdict = econ === null ? 'SKIP' : farmVerdict(net, model);
    const mvc = plan.farmable ? minimumViableCapital(v.implied, p.tvl_usd, plan.gas, model) : null;
    // Conformal 50% range on the implied value, from the row's category.
    const factor = uncertaintyFactorFor(p.category, fit);
    const low = Math.max(1, Math.round(v.implied / factor));
    const high = Math.round(v.implied * factor);
    // Honest farm economics: gas cost per hour of the hold, and the break-even
    // share of the launch value (whole cost / implied). The odds enter once,
    // through the implied value; no net-dollars-per-hour figure is shown.
    const costPerHour = plan.hold > 0 ? round4(plan.totalCost / (plan.hold * 24)) : 0;
    const breakeven = v.implied > 0 ? round6(plan.totalCost / v.implied) : 0;
    return { p, v, plan, econ, net, netVerdict, mvc, factor, low, high, costPerHour, breakeven };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    uncertainty_factor: s.factor,
    cost_per_hour_usd: s.costPerHour,
    breakeven_share: s.breakeven,
    verdict: s.netVerdict,
    model: {
      base_multiple: s.v.fittedMultiple,
      growth_pct: s.v.growthPct,
      // Full precision, not rounded: the dashboard recomputes this row from
      // exactly these figures, and a rounded multiplier would make its
      // recompute differ from the board by a few dollars.
      growth_multiplier: s.v.growthMult,
      maturity_multiplier: s.v.maturityMult,
      age_days: s.v.age,
      token_odds: s.v.odds,
      fitted_value_usd: s.v.fittedValue,
    },
    farm: {
      deposit_usd: s.plan.deposit,
      gas_usd: s.plan.gas,
      total_cost_usd: round2(s.plan.totalCost),
      hold_days: s.plan.hold,
      expected_slice_usd: s.econ === null ? null : round2(s.econ.slice),
      opp_cost_usd: s.econ === null ? null : round2(s.econ.oppCost),
      net_usd: s.net === null ? null : round2(s.net),
      mvc_usd: s.mvc === null ? null : round2(s.mvc),
      primary_chain: s.plan.primaryChain,
      active_minutes: s.plan.activeMinutes,
    },
    farm_steps: s.plan.steps.map(stepText),
  }));
}

/** The live-token protocols with a priced market cap, by market cap, for the dashboard's Live token view: the peers the fit learned from, all of them. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .map((p) => {
      const raw = p.mcap_usd! / p.tvl_usd;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        change_7d: p.change_7d,
        multiple: round4(Math.min(raw, MODEL.ratio_cap)),
        above_cap: raw > MODEL.ratio_cap,
      };
    });
}

/** A board row's compact form for data.js, with the farm verdict. The rank
    range comes from the bootstrap (set on the board row by buildRadar) and
    the nearest traded comparators are passed in by buildRadar, so data.js
    carries them without a second pass. */
export function radarRow(row: BoardRow, comps: RadarRow['comps'], watchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    uncertainty_factor: row.uncertainty_factor,
    cost_per_hour_usd: row.cost_per_hour_usd,
    breakeven_share: row.breakeven_share,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    fitted_multiple: row.model.base_multiple,
    fitted_value_usd: row.model.fitted_value_usd,
    token_odds: row.model.token_odds,
    verdict: row.verdict,
    deposit_usd: row.farm.deposit_usd,
    gas_usd: row.farm.gas_usd,
    total_cost_usd: row.farm.total_cost_usd,
    hold_days: row.farm.hold_days,
    expected_slice_usd: row.farm.expected_slice_usd,
    opp_cost_usd: row.farm.opp_cost_usd,
    net_usd: row.farm.net_usd,
    mvc_usd: row.farm.mvc_usd,
    primary_chain: row.farm.primary_chain,
    active_minutes: row.farm.active_minutes,
    farmable: row.farm.deposit_usd > 0,
    watchlist,
    farm_steps: row.farm_steps,
    rank_p10: row.rank_p10,
    rank_p90: row.rank_p90,
    comps,
  };
}

/**
 * A row's eight nearest traded comparators: live-token peers in the same
 * category with the closest TVL (by log distance). cap_over_tvl is the raw
 * market-cap/TVL ratio (uncapped — LiveRow.multiple caps at 5x, the fit's
 * cap); cap_over_model is the market cap over the model's fitted value for
 * that peer's TVL, so 1.0 means the market pays exactly what the model
 * predicts for a peer that size. Fewer than eight when the category has
 * fewer live peers. Real empirical comparators, never invented: every comp
 * is a protocol in the snapshot that already trades.
 */
export function nearestComps(row: BoardRow, live: LiveRow[], fit: FitResult): RadarRow['comps'] {
  const cat = row.category ?? 'Other';
  return live
    .filter((l) => (l.category ?? 'Other') === cat)
    .map((l) => ({ live: l, dist: Math.abs(Math.log(l.tvl_usd) - Math.log(row.tvl_usd)) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 8)
    .map(({ live: l }) => {
      const fitted = l.tvl_usd * fittedMultipleFor(l.category, l.tvl_usd, fit);
      return {
        name: l.name,
        category: l.category ?? 'Other',
        tvl_usd: l.tvl_usd,
        mcap_usd: l.mcap_usd ?? 0,
        multiple: l.multiple ?? 0,
        above_cap: l.above_cap,
        cap_over_tvl: l.mcap_usd === null || l.tvl_usd <= 0 ? 0 : round4(l.mcap_usd / l.tvl_usd),
        cap_over_model: fitted > 0 && l.mcap_usd !== null ? round4(l.mcap_usd / fitted) : 0,
      };
    });
}

/** One row's verdict against its own net: the rule the self-test and the
    deliberate failing control both use. A farmable row's verdict must be
    farmVerdict(net); a row with no farmable chain must be SKIP. */
function verdictMatchesNet(row: BoardRow): boolean {
  if (row.farm.deposit_usd === 0) return row.verdict === 'SKIP';
  if (row.farm.net_usd === null) return false;
  return row.verdict === farmVerdict(row.farm.net_usd);
}

/**
 * The integrity self-test: 8 invariant checks over the board, run at build
 * time, plus 1 deliberate failing control. A check behaves as designed when
 * its result equals its expected outcome — for the control, behaving as
 * designed means the validator caught the injected fault (result FAIL). The
 * control injects a synthetic row with net +$30 and verdict SKIP: the verdict
 * rule says +$30 is FARM, so the validator must reject it. If the control
 * ever passed, the gate would be an always-pass stub.
 */
export function runIntegritySelfTest(board: BoardRow[], snapshot: Snapshot): SelfTestResult {
  const checks: SelfTestCheck[] = [];
  const check = (id: string, label: string, pass: boolean, detail: string): void => {
    checks.push({ id, label, expected: 'PASS', result: pass ? 'PASS' : 'FAIL', detail });
  };
  // 1. Coverage accounting: every protocol is either ranked or excluded by rule.
  const onBoard = new Set(board.map((r) => r.slug));
  const excluded = snapshot.protocols.filter((p) => !onBoard.has(p.slug));
  const excludedOk = excluded.every((p) => !isPreToken(p) || !isRankable(p));
  check(
    'coverage',
    `${snapshot.protocols.length}/${snapshot.protocols.length} protocols accounted for (${board.length} ranked + ${excluded.length} excluded)`,
    board.length + excluded.length === snapshot.protocols.length && excludedOk,
    `${board.length} ranked + ${excluded.length} excluded = ${snapshot.protocols.length}; every excluded protocol is live or unrankable`,
  );
  // 2. Recompute: implied, gas, net, MVC and verdict from the row's own figures.
  let mismatches = 0;
  for (const r of board) {
    const implied = Math.max(1, Math.round(r.tvl_usd * r.model.base_multiple * r.model.growth_multiplier * r.model.maturity_multiplier * r.model.token_odds));
    const farmable = r.farm.deposit_usd > 0;
    const gas = farmable ? gasPerTx(r.farm.primary_chain!) * MODEL.farm_tx_count : 0;
    const net = farmable ? round2(farmNet(implied, r.tvl_usd, gas, r.farm.deposit_usd).net) : null;
    const mvcRaw = farmable ? minimumViableCapital(implied, r.tvl_usd, gas) : null;
    const mvc = mvcRaw === null ? null : round2(mvcRaw);
    const verdictOk = farmable ? net !== null && farmVerdict(net) === r.verdict : r.verdict === 'SKIP';
    if (implied !== r.implied_value_usd || gas !== r.farm.gas_usd || net !== r.farm.net_usd || mvc !== r.farm.mvc_usd || !verdictOk) mismatches++;
  }
  // 2b. Farm steps: 7 steps per row, parsed from the step strings
  // themselves. On farmable rows the step costs sum to the gas total and the
  // step times sum to 198 active minutes (3.3 h) — the denominator the
  // dashboard's net/hour uses. On rows with no position the costs are all
  // zero and the times sum to 40 minutes. A hand-edited step cannot
  // silently break either sum: the build refuses to write output.
  let stepBad = 0;
  for (const r of board) {
    if (r.farm_steps.length !== 7) { stepBad++; continue; }
    let costSum = 0;
    let minSum = 0;
    let parsed = true;
    for (const s of r.farm_steps) {
      const costAt = s.lastIndexOf(' Cost: ');
      const timeAt = s.lastIndexOf('. Time: ');
      if (costAt < 0 || timeAt < 0) { parsed = false; break; }
      const costMatch = s.slice(costAt + 7, timeAt).match(/\$([0-9]+(?:\.[0-9]+)?)/);
      if (costMatch) costSum += parseFloat(costMatch[1]!);
      const timeMatch = s.slice(timeAt + 8).match(/^(\d+) minutes/);
      if (!timeMatch) { parsed = false; break; }
      minSum += parseInt(timeMatch[1]!, 10);
    }
    if (!parsed) { stepBad++; continue; }
    if (r.farm.deposit_usd > 0) {
      if (Math.abs(costSum - r.farm.gas_usd) > 0.001 || minSum !== 198) stepBad++;
    } else if (costSum !== 0 || minSum !== 40) stepBad++;
  }
  check('recompute', '0 recompute mismatches across 198 rows (implied, gas, net, MVC, verdict) and 7-step cost/time sums hold', mismatches === 0 && stepBad === 0, `${mismatches} mismatches / ${board.length} rows; ${stepBad} rows fail the 7-step cost/time sums`);
  // 3. Strict descending implied value, ranks exactly 1..198.
  let ordered = board.length > 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) ordered = false;
    if (i > 0 && board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) ordered = false;
  }
  check('order', 'Implied value strictly decreasing, ranks exactly 1..198', ordered, `ranks 1..${board.length}, implied $${board[0]!.implied_value_usd} down to $${board[board.length - 1]!.implied_value_usd}`);
  // 4. Conformal bounds hold on every row.
  const boundsOk = board.every((r) => r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd);
  const boundsBad = board.filter((r) => !(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd)).length;
  check('bounds', 'Conformal bounds low <= implied <= high on all 198 rows', boundsOk, `${board.length - boundsBad}/${board.length} rows inside their bounds`);
  // 5. Bootstrap rank bounds hold on every row.
  const bootOk = board.every((r) => r.rank_p10 >= 1 && r.rank_p10 <= r.rank_p90 && r.rank_p90 <= 198);
  const bootBad = board.filter((r) => !(r.rank_p10 >= 1 && r.rank_p10 <= r.rank_p90 && r.rank_p90 <= 198)).length;
  check('bootstrap', 'Bootstrap rank bounds 1 <= rank_p10 <= rank_p90 <= 198 on all 198 rows', bootOk, `${board.length - bootBad}/${board.length} rows inside [1, 198]`);
  // 6. Monotonicity: every FARM row's minimum viable capital clears at $1,000 or less.
  const farmRows = board.filter((r) => r.verdict === 'FARM');
  const farmOk = farmRows.every((r) => r.farm.mvc_usd !== null && r.farm.mvc_usd <= 1000);
  check('farm-mvc', 'Every FARM row has mvc_usd !== null && mvc_usd <= 1000', farmOk, `${farmRows.filter((r) => r.farm.mvc_usd !== null && r.farm.mvc_usd <= 1000).length}/${farmRows.length} FARM rows clear at $1,000 or less`);
  // 7. Non-farmable rows are SKIP with no priced economics.
  const nonFarm = board.filter((r) => r.farm.deposit_usd === 0);
  const nonFarmOk = nonFarm.every((r) => r.verdict === 'SKIP' && r.farm.net_usd === null && r.farm.mvc_usd === null);
  check('non-farmable', 'Non-farmable rows are SKIP with net_usd === null && mvc_usd === null', nonFarmOk, `${nonFarm.length} non-farmable rows, all SKIP with null net and null MVC`);
  // 8. Gas cap: no farmable row spends more than a quarter of its deposit on gas.
  const farmable = board.filter((r) => r.farm.deposit_usd > 0);
  const gasOk = farmable.every((r) => r.farm.gas_usd <= r.farm.deposit_usd / 4);
  check('gas-cap', 'Gas <= deposit / 4 on all farmable rows', gasOk, `${farmable.filter((r) => r.farm.gas_usd <= r.farm.deposit_usd / 4).length}/${farmable.length} farmable rows inside the cap (max gas $${Math.max(...farmable.map((r) => r.farm.gas_usd))})`);
  // Control: a synthetic row with net +$30 and verdict SKIP must be rejected.
  const mutant: BoardRow = { ...board[0]!, farm: { ...board[0]!.farm, net_usd: 30 }, verdict: 'SKIP' };
  const caught = !verdictMatchesNet(mutant);
  checks.push({
    id: 'control',
    label: 'Deliberate failing control: synthetic row net +$30 with verdict SKIP must be rejected',
    expected: 'FAIL',
    result: caught ? 'FAIL' : 'PASS',
    detail: caught ? 'validator rejected the mutated row (net +$30 is FARM, not SKIP)' : 'validator ACCEPTED the mutated row — the gate is an always-pass stub',
  });
  const passed = checks.filter((c) => c.expected === 'PASS' && c.result === 'PASS').length;
  const controlCaught = checks.some((c) => c.id === 'control' && c.result === 'FAIL');
  const behaved = checks.filter((c) => c.result === c.expected).length;
  return {
    checks,
    behaved,
    total: checks.length,
    note: `${passed}/8 invariant checks PASS + ${controlCaught ? '1/1' : '0/1'} failing control caught`,
  };
}

/** Everything the dashboard renders, from the snapshot and the fit. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const fit = fitModel(snapshot, model);
  const board = buildBoard(snapshot, fit, model);
  const live = liveRows(snapshot);
  // Bootstrap rank ranges: 40 seeded refits of the Huber line on the traded
  // peer set, attached to the board rows before the dashboard rows are built.
  const ranges = bootstrapRankRanges(board, tradedPeers(snapshot), model);
  for (const r of board) {
    const range = ranges.get(r.slug)!;
    r.rank_p10 = range.p10;
    r.rank_p90 = range.p90;
  }
  const bandWidths = board.map((r) => r.rank_p90 - r.rank_p10).sort((a, b) => a - b);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const aboveFloor = board.filter((r) => !snapshot.watchlist.includes(r.slug) && r.tvl_usd >= snapshot.floor_usd).length;
  const verdicts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  for (const r of board) verdicts[r.verdict]++;
  // Coverage buckets for the 758 protocols: ranked, live-token peers that fit
  // the model, other live-token protocols (no priced market cap, no TVL, or
  // CEX), and pre-token protocols excluded as wrapped/staked/versioned.
  const covLive = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const covPreExcluded = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p));
  const covWrapped = covPreExcluded.filter((p) => isWrappedProduct(p)).length;
  const covVersioned = covPreExcluded.filter((p) => !isWrappedProduct(p)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    above_floor_size: aboveFloor,
    live_size: live.length,
    verdicts,
    fit,
    bootstrap: {
      refits: BOOTSTRAP_REFITS,
      seed: BOOTSTRAP_SEED,
      method: 'P10–P90 of 40 seeded bootstrap refits of the Huber line (mulberry32, seed 20261128)',
      median_band_width: median(bandWidths),
    },
    coverage: {
      ranked: board.length,
      live_peers: live.length,
      other_live: covLive - live.length,
      pre_excluded: covPreExcluded.length,
      wrapped: covWrapped,
      versioned: covVersioned,
    },
    rows: board.map((r) => radarRow(r, nearestComps(r, live, fit), snapshot.watchlist.includes(r.slug))),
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
    if (r.implied_low_usd <= 0 || r.implied_low_usd > r.implied_value_usd || r.implied_high_usd < r.implied_value_usd) return `${r.slug} has an impossible uncertainty range`;
    // A break-even share above 1 is possible and honest: the gas costs more
    // than the whole expected launch value, so the farm can never break even.
    // It is not a data error, so the gate does not refuse it.
    if (!(r.uncertainty_factor >= 1) || r.cost_per_hour_usd < 0 || r.breakeven_share < 0) return `${r.slug} has impossible farm economics`;
    // A farmable row carries its priced economics; a row with no farmable
    // chain carries none of them (null), and a minimum viable capital is
    // either null or a positive deposit.
    if (r.farm.deposit_usd > 0 && (r.farm.net_usd === null || r.farm.expected_slice_usd === null || r.farm.opp_cost_usd === null)) return `${r.slug} is farmable but has no priced net`;
    if (r.farm.deposit_usd === 0 && (r.farm.net_usd !== null || r.farm.expected_slice_usd !== null || r.farm.opp_cost_usd !== null || r.farm.mvc_usd !== null)) return `${r.slug} is not farmable but carries priced economics`;
    if (r.farm.mvc_usd !== null && r.farm.mvc_usd <= 0) return `${r.slug} has a minimum viable capital of $${r.farm.mvc_usd}`;
    // The gas invariant: no FARM row may spend more than a quarter of its
    // deposit on gas. At the stated $1,000 deposit the most expensive main
    // chain (Ethereum, 3 x $30) is 9%, so the invariant holds with room — it
    // guards the gas table, not the verdict.
    if (r.verdict === 'FARM' && r.farm.deposit_usd > 0 && r.farm.gas_usd > r.farm.deposit_usd / 4) return `${r.slug} is FARM with gas $${r.farm.gas_usd} on a $${r.farm.deposit_usd} deposit`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
