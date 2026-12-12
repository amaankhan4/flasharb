# Leveraged trend-following — can $100 grow ~10%/month?

**Short answer:** no strategy sustains 10%/month (that's +214%/year). But a
systematic trend bot is the first approach tested here that nets positive
after fees over a full 3-year cycle — roughly **+20–30%/year on the trending
symbols, with −20–45% drawdowns** and only ~half of months positive. It grows
$100 slowly and honestly; it does not print $10/month like clockwork.

Tool: `scripts/trend-backtest.mjs` (`npm run trend:backtest`), public Binance
USD-M 4h data, no keys.

## Rule tested

- Entry: close breaks prior-20-bar Donchian high/low → long/short next open.
- Exit: 2×ATR(14) stop or opposite 10-bar channel cross.
- Sizing: risk 2% of equity/trade, leverage capped 5×.
- Costs: 0.15% round trip (taker 0.055%×2 + slippage) **plus funding**
  paid/received over the hold. No liquidation modelling (stops bind first
  at these sizes except on gaps).

## Results — $100 start, 3 years (2023-12 → 2026-12)

| Symbol | $100 → | Total | Max DD | Trades | Win % | PF | +Months | Best / Worst month |
|---|---|---|---|---|---|---|---|---|
| ETHUSDT | $218.01 | +118.0% | 25.9% | 177 | 27% | 1.41 | 17/36 | +54.1% / −12.0% |
| DOGEUSDT | $204.88 | +104.9% | 20.1% | 181 | 33% | 1.31 | 20/36 | +39.3% / −9.8% |
| XRPUSDT | $190.48 | +90.5% | 27.8% | 190 | 26% | 1.28 | 13/36 | +90.3% / −7.9% |
| SOLUSDT | $182.85 | +82.8% | 23.1% | 195 | 37% | 1.38 | 21/36 | +36.5% / −12.1% |
| BTCUSDT | $181.09 | +81.1% | 19.0% | 190 | 31% | 1.29 | 19/36 | +33.6% / −14.6% |
| BNBUSDT | $104.94 | +4.9% | 45.1% | 189 | 29% | 1.02 | 15/36 | +34.3% / −13.1% |
| AVAXUSDT | $95.70 | −4.3% | 35.2% | 201 | 33% | 0.98 | 17/36 | +13.8% / −12.4% |
| LINKUSDT | $93.82 | −6.2% | 29.7% | 207 | 28% | 0.97 | 17/36 | +24.4% / −14.6% |

Equal-weight all 8: $800 → ~$1,272 (+59% / 3y ≈ +17%/yr). The five trending
symbols (BTC/ETH/SOL/XRP/DOGE) compounded +81–118%; the three range-bound
ones (BNB/LINK/AVAX) bled fees. Symbol selection after the fact is hindsight —
the honest number is the diversified one.

## Reading the monthly distribution

"10%/month" months happen (best months +34–90%), but they arrive inside a
distribution whose *average* month is ≈ +1.5–2% and where ~45% of months are
negative. Expecting a straight 10% staircase is how accounts blow up: the
only way to force it is 10–20× leverage, where a normal 3–5% adverse wiggle
liquidates you.

## What growing $100 actually looks like

- At +17%/yr diversified: $100 → ~$159 in 3 years. Slow, real, survivable.
- Drawdowns of −20–45% of equity will happen; position sizing (2% risk) is
  what keeps them survivable.
- The dollar amounts stay small until capital does. The bot's job at $100 is
  proving the edge live (testnet/paper forward run), not income.

## Leverage experiment (same backtest, BTC/ETH/SOL)

| Config | BTC | ETH | SOL | Max DD range | PF range |
|---|---|---|---|---|---|
| 2% risk, ≤5× (base) | +81% | +118% | +83% | 19–26% | 1.29–1.41 |
| 5% risk, ≤10× | +160% | +239% | +198% | 45–53% | 1.17–1.30 |
| 10% risk, ≤20× | **+74%** | **+115%** | +207% | **75–79%** | 1.04–1.15 |

- 10× roughly doubles return *and* drawdown vs base. Worst months reach −33%.
- **20× underperforms 10× on BTC/ETH despite bigger bets**: fees and funding
  scale with notional (at 20×, round-trip cost ≈3% of equity *per trade*),
  profit factor decays toward 1.0, and deep drawdowns shrink later position
  sizes (geometric drag). This is the Kelly effect — full-Kelly risk for this
  win/PF profile is ≈7%/trade; 10% is beyond it, so long-run growth rate falls.
- Not modelled: liquidations. At 20×, liquidation sits ~5% adverse; stops
  (2×ATR ≈ 2–3%) usually fire first, but news gaps would convert planned
  −10% losses into total margin loss. Live results would be worse than shown.

Verdict: if risk must be raised, 5% risk / ≤10× is the empirical sweet spot;
20× is strictly worse. Neither reaches a *steady* 10%/month — geometric
average at 10× is ≈2.7–3.4%/month with −50% drawdown excursions.

## Altcoin universe (36 symbols, same rule)

Expanded run over liquid alts listed on Binance USD-M today (3y window;
newer listings shorter). Independent $100/symbol accounts:

| Config | Positive | Median | Equal-weight $3,600 → | Top | Bottom |
|---|---|---|---|---|---|
| 2% risk, ≤5× | 30/36 (83%) | +48% | $6,067 (+68.5%, ≈19%/yr) | WLD +266%, ALGO +242%, THETA +213% | ETC −32%, FIL −29%, LTC −23% |
| 5% risk, ≤10× | 26/36 (72%) | +94% | $10,564 (+193%, ≈43%/yr) | WLD +966%, ALGO +696%, SEI +674% | ETC −69%, FIL −67%, LTC −60% |

Caveats: (1) **survivorship bias** — the universe is alts liquid *today*;
delisted/dead coins are excluded, inflating results. (2) Several top
performers listed mid-window (WLD/ENA/SEI) riding listing trends. (3)
Independent per-symbol accounts overstate a single shared-margin portfolio
(alts crash together). (4) Aggressive-config drawdowns reach 80–90% on the
losers. The base-config breadth (83% positive) is the more trustworthy signal:
trend-following had a broad edge in 2023–2026 regimes.

## Next step if pursued

1. Forward-paper runner on Binance testnet (same rule, live 4h closes,
   logged hypothetical fills + real funding) for ≥30 days.
2. Only if forward results track the backtest (within slippage tolerance):
   live smallest size, trade-only API key, withdrawals disabled, kill switch.
3. Never raise leverage to chase a monthly % target.

## Limitations

Backtest ≠ live: no liquidation/gap modelling, maker fills not assumed
(taker charged), parameters are generic turtle values (not fitted per
symbol), and 2023–2026 contained strong trending regimes. Range-bound years
will underperform this table — BNB/LINK/AVAX already show how.
