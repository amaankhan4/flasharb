#!/usr/bin/env node
// Funding-rate / basis research scanner + backtester (public data, no keys).
//
// Idea: delta-neutral funding capture — long spot + short perp collects
// positive funding when perp traders are crowded long. It only pays when
// cumulative funding over the holding period clears the round-trip fee hurdle
// several times over; most symbols, most of the time, do not.
//
// Fee hurdle (VIP0, verified 2026-12-12, see docs/FUNDING.md):
//   spot maker 0.10% x2 + perp maker 0.02% x2 = 0.24% round trip (Bybit;
//   Binance is the same to within a basis point). Taker execution ≈ 0.31%.
// Entry rule tested here: trailing-30d funding sum > 0.5% (≈2x hurdle).
//
// Usage:
//   node scripts/funding-scan.mjs                    # scan liquid perps
//   node scripts/funding-scan.mjs --backtest         # + rule backtest (daily bars)
//   node scripts/funding-scan.mjs --json             # machine-readable
//   node scripts/funding-scan.mjs --minvol 50 --top 10
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const MIN_VOL_M = Number(opt("--minvol", "20")); // $M 24h quote volume
const TOP_N = Number(opt("--top", "15"));
const AS_JSON = args.includes("--json");
const DO_BACKTEST = args.includes("--backtest");
const OUT = opt("--out", "");

const HURDLE_RT = 0.0024; // 0.24% maker round trip (spot 0.10%*2 + perp 0.02%*2)
const ENTRY_30D = 0.005; // trailing-30d funding sum above this -> consider entry
const EXIT_30D = 0.0025; // trailing-30d funding sum below this -> exit
const MAX_HOLD_MS = 30 * 24 * 3600 * 1000;

const FAPI = "https://fapi.binance.com";
const SPOT = "https://api.binance.com";

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}
const pct = (x, d = 3) => `${(x * 100).toFixed(d)}%`;
const usdM = (x) => `$${(x / 1e6).toFixed(1)}M`;

function fundingWindows(periods, nowMs) {
  let sum30 = 0, sum90 = 0, pos30 = 0, n30 = 0;
  for (const p of periods) {
    const age = nowMs - p.t;
    if (age <= 90 * 864e5) sum90 += p.r;
    if (age <= 30 * 864e5) {
      sum30 += p.r;
      n30++;
      if (p.r > 0) pos30++;
    }
  }
  return { sum30, sum90, posShare30: n30 ? pos30 / n30 : 0, n30 };
}

async function fundingHistory(symbol, limit = 750) {
  const rows = await getJson(`${FAPI}/fapi/v1/fundingRate?symbol=${symbol}&limit=${limit}`);
  return rows.map((r) => ({ t: Number(r.fundingTime), r: Number(r.fundingRate) }));
}

async function dailyCloses(base, symbol, limit = 365) {
  const [spot, fut] = await Promise.all([
    getJson(`${SPOT}/api/v3/klines?symbol=${symbol}&interval=1d&limit=${limit}`),
    getJson(`${FAPI}/fapi/v1/klines?symbol=${symbol}&interval=1d&limit=${limit}`),
  ]);
  const futByTime = new Map(fut.map((k) => [k[0], Number(k[4])]));
  const out = [];
  for (const k of spot) {
    const f = futByTime.get(k[0]);
    if (f) out.push({ t: k[0], spot: Number(k[4]), fut: f, basis: f / Number(k[4]) - 1 });
  }
  return out.sort((a, b) => a.t - b.t);
}

function backtestSymbol(periods, bars) {
  // Daily trailing-30d funding, entry/exit rule, PnL = funding + basis
  // convergence (long spot / short perp) - round-trip maker fees.
  const byDay = bars.map((b) => {
    const from = b.t - 30 * 864e5;
    let trailing = 0;
    for (const p of periods) if (p.t >= from && p.t <= b.t) trailing += p.r;
    return { ...b, trailing };
  });
  const trades = [];
  let open = null;
  for (let i = 0; i < byDay.length; i++) {
    const day = byDay[i];
    if (!open && day.trailing > ENTRY_30D) {
      open = { entry: day, funding: 0, lastT: day.t };
    }
    if (open) {
      for (const p of periods) {
        if (p.t > open.lastT && p.t <= day.t) open.funding += p.r;
      }
      open.lastT = day.t;
      const tooLong = day.t - open.entry.t >= MAX_HOLD_MS;
      const isLast = i === byDay.length - 1;
      // Don't force-close a position opened on the final bar (fee artifact);
      // an incomplete final trade is simply not counted.
      if (isLast && day.t === open.entry.t) { open = null; break; }
      if (day.trailing < EXIT_30D || tooLong || isLast) {
        const basisPnl = open.entry.basis - day.basis;
        trades.push({
          entry: new Date(open.entry.t).toISOString().slice(0, 10),
          exit: new Date(day.t).toISOString().slice(0, 10),
          days: Math.round((day.t - open.entry.t) / 864e5),
          fundingPct: open.funding * 100,
          basisPct: basisPnl * 100,
          netPct: (open.funding + basisPnl - HURDLE_RT) * 100,
        });
        open = null;
      }
    }
  }
  const total = trades.reduce((s, t) => s + t.netPct, 0);
  const wins = trades.filter((t) => t.netPct > 0).length;
  return { trades, totalPct: total, winRate: trades.length ? wins / trades.length : 0 };
}

async function main() {
  const [premiums, tickers] = await Promise.all([
    getJson(`${FAPI}/fapi/v1/premiumIndex`),
    getJson(`${FAPI}/fapi/v1/ticker/24hr`),
  ]);
  const nowMs = Number(premiums[0]?.time ?? Date.now());
  const vol = new Map(tickers.map((t) => [t.symbol, Number(t.quoteVolume)]));

  const candidates = premiums
    .filter(
      (p) =>
        p.symbol.endsWith("USDT") &&
        !/(UP|DOWN|BULL|BEAR)USDT$/.test(p.symbol) &&
        (vol.get(p.symbol) ?? 0) >= MIN_VOL_M * 1e6,
    )
    .sort((a, b) => Math.abs(Number(b.lastFundingRate)) - Math.abs(Number(a.lastFundingRate)))
    .slice(0, TOP_N);

  // Always include majors even when their current funding is unremarkable.
  const watchlist = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
  const bySymbol = new Map(premiums.map((p) => [p.symbol, p]));
  for (const s of watchlist) {
    if (!candidates.some((c) => c.symbol === s) && bySymbol.has(s)) {
      candidates.push(bySymbol.get(s));
    }
  }

  const rows = [];
  for (const p of candidates) {
    const periods = await fundingHistory(p.symbol);
    const w = fundingWindows(periods, nowMs);
    let candidate = w.sum30 > ENTRY_30D && w.posShare30 >= 0.6;
    let spot = true;
    if (candidate) {
      try {
        await getJson(`${SPOT}/api/v3/klines?symbol=${p.symbol}&interval=1d&limit=1`);
      } catch {
        spot = false; // perp-only listing: no spot leg to hedge with
      }
    }
    rows.push({
      symbol: p.symbol,
      vol24h: vol.get(p.symbol) ?? 0,
      lastRate: Number(p.lastFundingRate),
      basisNow: Number(p.markPrice) / Number(p.indexPrice) - 1,
      ...w,
      candidate,
      spot,
    });
  }
  rows.sort((a, b) => b.sum30 - a.sum30);

  const backtests = {};
  if (DO_BACKTEST) {
    const syms = ["BTCUSDT", "ETHUSDT", ...rows.filter((r) => r.candidate).slice(0, 3).map((r) => r.symbol)];
    for (const sym of [...new Set(syms)]) {
      try {
        const [periods, bars] = await Promise.all([fundingHistory(sym, 1000), dailyCloses(null, sym)]);
        if (!bars.length) throw new Error("no aligned spot+futures daily bars (spot market may not exist)");
        backtests[sym] = backtestSymbol(periods, bars);
      } catch (e) {
        backtests[sym] = { trades: [], totalPct: 0, winRate: 0, error: e.message };
      }
    }
  }

  if (AS_JSON) {
    console.log(JSON.stringify({ asOf: new Date(nowMs).toISOString(), hurdleRt: HURDLE_RT, entry30d: ENTRY_30D, rows, backtests }, null, 2));
    return;
  }

  console.log(`Funding scan — ${new Date(nowMs).toISOString()} (Binance USD-M, vol ≥ $${MIN_VOL_M}M)`);
  console.log(`Round-trip maker hurdle ${pct(HURDLE_RT, 2)} of notional; candidate = 30d funding > ${pct(ENTRY_30D, 2)} & ≥60% positive periods.\n`);
  console.log(
    "SYMBOL".padEnd(16) + "VOL24H".padEnd(10) + "LAST/FUND".padEnd(13) + "BASIS".padEnd(10) +
      "SUM30".padEnd(10) + "SUM90".padEnd(10) + "POS30".padEnd(8) + "VERDICT",
  );
  for (const r of rows) {
    console.log(
      r.symbol.padEnd(16) +
        usdM(r.vol24h).padEnd(10) +
        pct(r.lastRate, 4).padEnd(13) +
        pct(r.basisNow, 3).padEnd(10) +
        pct(r.sum30).padEnd(10) +
        pct(r.sum90).padEnd(10) +
        `${Math.round(r.posShare30 * 100)}%`.padEnd(8) +
        (r.candidate ? (r.spot ? "CANDIDATE" : "CANDIDATE (no spot)") : "—"),
    );
  }

  if (DO_BACKTEST) {
    console.log("\nBacktest: long spot / short perp, entry trailing-30d > 0.5%, exit < 0.25% or 30d. PnL = funding + basis convergence − 0.24% fees.\n");
    for (const [sym, bt] of Object.entries(backtests)) {
      if (bt.error) {
        console.log(`${sym}: backtest skipped — ${bt.error}`);
        continue;
      }
      console.log(`${sym}: ${bt.trades.length} trade(s), total ${bt.totalPct.toFixed(2)}%, win rate ${Math.round(bt.winRate * 100)}%`);
      for (const t of bt.trades.slice(-6)) {
        console.log(`  ${t.entry} → ${t.exit} (${t.days}d) funding ${t.fundingPct.toFixed(3)}% basis ${t.basisPct.toFixed(3)}% net ${t.netPct.toFixed(3)}%`);
      }
    }
  }

  if (OUT) writeFileSync(OUT, JSON.stringify({ asOf: new Date(nowMs).toISOString(), rows, backtests }, null, 2));
}

main().catch((e) => {
  console.error(`funding-scan failed: ${e.message}`);
  process.exit(1);
});
