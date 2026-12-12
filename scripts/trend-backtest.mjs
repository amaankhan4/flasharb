#!/usr/bin/env node
// Leveraged trend-following backtest on Binance USD-M perps (public data).
//
// Rule (classic turtle-style, 4h bars):
//   entry : close breaks prior-20-bar Donchian high/low -> long/short next open
//   exit  : 2xATR stop (from entry bar) or opposite 10-bar channel cross
//   sizing: risk 2% of equity per trade, leverage capped at 5x
//   costs : 0.055% taker x2 + 2bp slippage x2, plus funding paid/received
//
// This answers: "can a $100 perp account grow ~10%/month?" by showing the
// full monthly-return distribution, not a cherry-picked average. Past
// simulation is not live performance; no liquidation modelling beyond the
// stop + leverage cap.
//
// Usage: node scripts/trend-backtest.mjs [--symbols BTCUSDT,ETHUSDT] [--years 3]
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const SYMBOLS = opt("--symbols", "BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT,DOGEUSDT,LINKUSDT,AVAXUSDT").split(",");
const YEARS = Number(opt("--years", "3"));
const START_EQUITY = 100;

const FAPI = "https://fapi.binance.com";
const ENTRY_N = 20, EXIT_N = 10, ATR_N = 14, ATR_MULT = 2;
const RISK_FRAC = Number(opt("--risk", "0.02")), MAX_LEV = Number(opt("--lev", "5"));
const FEE_RT = 0.00055 * 2 + 0.0002 * 2; // taker x2 + slippage x2 ≈ 0.15%

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchKlines(symbol) {
  const start = Date.now() - YEARS * 365 * 864e5;
  const bars = [];
  let cursor = start;
  while (cursor < Date.now()) {
    const rows = await getJson(
      `${FAPI}/fapi/v1/klines?symbol=${symbol}&interval=4h&startTime=${cursor}&limit=1500`,
    );
    if (!rows.length) break;
    for (const k of rows) {
      bars.push({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
    }
    cursor = rows[rows.length - 1][0] + 1;
  }
  return bars;
}

async function fetchFunding(symbol) {
  const start = Date.now() - YEARS * 365 * 864e5;
  const out = [];
  let cursor = start;
  while (cursor < Date.now()) {
    const rows = await getJson(
      `${FAPI}/fapi/v1/fundingRate?symbol=${symbol}&startTime=${cursor}&limit=1000`,
    );
    if (!rows.length) break;
    for (const r of rows) out.push({ t: Number(r.fundingTime), r: Number(r.fundingRate) });
    cursor = Number(rows[rows.length - 1].fundingTime) + 1;
  }
  return out.sort((a, b) => a.t - b.t);
}

function atrAt(bars, i) {
  let sum = 0;
  for (let j = i - ATR_N + 1; j <= i; j++) {
    const b = bars[j], p = bars[j - 1];
    if (!p) return 0;
    sum += Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c));
  }
  return sum / ATR_N;
}

function backtest(bars, funding) {
  let equity = START_EQUITY;
  let pos = null; // {side, entry, qty, stop, entryT}
  const trades = [];
  const equityCurve = [{ t: bars[0].t, eq: equity }];

  const fundingBetween = (t0, t1) => {
    let s = 0;
    for (const f of funding) if (f.t > t0 && f.t <= t1) s += f.r;
    return s;
  };

  const close = (exitPrice, t) => {
    const gross = pos.side * (exitPrice - pos.entry) * pos.qty;
    const notional = pos.entry * pos.qty;
    const fundingPnl = -pos.side * fundingBetween(pos.entryT, t) * notional;
    const fees = notional * FEE_RT;
    const net = gross + fundingPnl - fees;
    equity += net;
    trades.push({
      entryT: pos.entryT, exitT: t, side: pos.side > 0 ? "LONG" : "SHORT",
      entry: pos.entry, exit: exitPrice, net,
    });
    equityCurve.push({ t, eq: equity });
    pos = null;
  };

  for (let i = ENTRY_N; i < bars.length - 1; i++) {
    const bar = bars[i];
    const hiN = Math.max(...bars.slice(i - ENTRY_N, i).map((b) => b.h));
    const loN = Math.min(...bars.slice(i - ENTRY_N, i).map((b) => b.l));

    if (pos) {
      const stopped =
        (pos.side > 0 && bar.l <= pos.stop) || (pos.side < 0 && bar.h >= pos.stop);
      if (stopped) {
        close(Math.min(pos.stop, bar.o), bar.t);
        continue;
      }
      const hiX = Math.max(...bars.slice(i - EXIT_N, i).map((b) => b.h));
      const loX = Math.min(...bars.slice(i - EXIT_N, i).map((b) => b.l));
      if ((pos.side > 0 && bar.c < loX) || (pos.side < 0 && bar.c > hiX)) {
        close(bars[i + 1].o, bars[i + 1].t);
        i++; // exit consumes next bar
        continue;
      }
      continue;
    }

    let side = 0;
    if (bar.c > hiN) side = 1;
    else if (bar.c < loN) side = -1;
    if (!side) continue;

    const atr = atrAt(bars, i);
    if (!atr) continue;
    const entry = bars[i + 1].o;
    const stopDist = ATR_MULT * atr;
    let qty = (equity * RISK_FRAC) / stopDist;
    const maxQty = (equity * MAX_LEV) / entry;
    if (qty > maxQty) qty = maxQty;
    pos = {
      side,
      entry,
      qty,
      stop: entry - side * stopDist,
      entryT: bars[i + 1].t,
    };
    i++; // entry bar consumed
  }
  if (pos) close(bars[bars.length - 1].c, bars[bars.length - 1].t);

  // Monthly returns from the closed-trade equity curve.
  const byMonth = new Map();
  for (const p of equityCurve) byMonth.set(new Date(p.t).toISOString().slice(0, 7), p.eq);
  const months = [...byMonth.entries()].sort();
  const monthRets = [];
  for (let i = 1; i < months.length; i++) monthRets.push(months[i][1] / months[i - 1][1] - 1);
  const peak = equityCurve.reduce((m, p) => Math.max(m, p.eq), equityCurve[0].eq);
  // Max drawdown on curve
  let runPeak = equityCurve[0].eq, maxDd = 0;
  for (const p of equityCurve) {
    runPeak = Math.max(runPeak, p.eq);
    maxDd = Math.max(maxDd, 1 - p.eq / runPeak);
  }
  const wins = trades.filter((t) => t.net > 0).length;
  const grossWin = trades.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.net <= 0).reduce((s, t) => s + t.net, 0));
  return {
    finalEquity: equity,
    totalPct: (equity / START_EQUITY - 1) * 100,
    maxDdPct: maxDd * 100,
    trades: trades.length,
    winRate: trades.length ? wins / trades.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : Infinity,
    bestMonthPct: monthRets.length ? Math.max(...monthRets) * 100 : 0,
    worstMonthPct: monthRets.length ? Math.min(...monthRets) * 100 : 0,
    positiveMonths: monthRets.filter((r) => r > 0).length,
    months: monthRets.length,
    tradesList: trades,
  };
}

for (const sym of SYMBOLS) {
  try {
    const [bars, funding] = await Promise.all([fetchKlines(sym), fetchFunding(sym)]);
    const r = backtest(bars, funding);
    console.log(
      `${sym.padEnd(12)} $${START_EQUITY} -> $${r.finalEquity.toFixed(2)} (${r.totalPct >= 0 ? "+" : ""}${r.totalPct.toFixed(1)}%, ` +
        `maxDD ${r.maxDdPct.toFixed(1)}%) trades=${r.trades} win=${Math.round(r.winRate * 100)}% PF=${Number.isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : "inf"} ` +
        `months +-${r.positiveMonths}/${r.months} best ${r.bestMonthPct.toFixed(1)}% worst ${r.worstMonthPct.toFixed(1)}%`,
    );
  } catch (e) {
    console.log(`${sym.padEnd(12)} FAILED ${e.message.slice(0, 120)}`);
  }
}
console.log(`\nCosts modelled: 0.15% round trip (taker+slippage) + funding. No liquidation modelling (risk ${(RISK_FRAC * 100).toFixed(1)}%/trade, ≤${MAX_LEV}x). Past ≠ future.`);
