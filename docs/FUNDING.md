# Funding-rate / basis research — is there a real, fee-covering edge?

**Status:** research scanner + backtester built (`scripts/funding-scan.mjs`).
**Paper mode only.** Capital available today is ~$100, which cannot meaningfully
clear exchange fees (see math below). No orders are placed by this tooling;
all data is public.

## The strategy

Perpetual futures charge funding every 8h (typically) to peg perp price to spot:

- **Funding > 0** (perp above spot, longs crowded): longs pay shorts.
  Delta-neutral capture = **long spot + short perp**, same notional.
  You collect funding; price risk cancels (minus basis drift).
- **Funding < 0**: the mirror trade needs *short* spot (borrow/margin) +
  long perp. Not implemented here — spot borrow availability/cost kills most
  of the theoretical edge for retail accounts.

You only win if cumulative funding over the hold beats the round-trip fee
hurdle by a wide margin. Basis convergence (perp premium decaying) is a
secondary, smaller term for liquid majors.

## Fee hurdle (verified 2026-12-12, Bybit VIP0 schedule)

| Leg | Maker | Taker |
|---|---|---|
| Spot (×2 sides) | 0.100% ×2 | 0.100% ×2 |
| Perp (×2 sides) | 0.020% ×2 | 0.055% ×2 |
| **Round trip** | **0.24%** | **0.31%** |

Binance VIP0 is within ~1 bp of this. Entry rule used by the scanner:
trailing-30d funding sum **> 0.50%** (≈2× the maker hurdle) and ≥60% of
periods positive. Taker execution needs >0.62% just to break even at 2×.

## What the data says right now (2026-12-12)

Trailing-30d funding sums (Binance USD-M):

| Symbol | 30d sum | 90d sum | Positive share | Verdict |
|---|---|---|---|---|
| CAPUSDT | +2.934% | +7.856% | 100% | candidate, **but no spot market to hedge with** |
| SQDUSDT | +2.186% | +5.219% | 97% | candidate, **no spot** |
| HEIUSDT | +1.513% | +3.002% | 89% | candidate (spot exists) |
| DOODUSDT | +0.548% | −12.207% | 92% | candidate (no spot); 90d regime was deeply negative |
| BTCUSDT | +0.289% | +1.226% | 80% | below threshold |
| ETHUSDT | +0.221% | +0.909% | 70% | below threshold |
| SOLUSDT | +0.077% | +0.886% | 60% | below threshold |

One-year daily backtest of the rule (funding + basis convergence − 0.24% fees,
maker assumption):

- **BTCUSDT:** 4 trades, +0.95% total on notional (≈+0.24%/trade), 100% win.
  Funding gross ≈0.46%/30d; fees consumed ~40% of it.
- **ETHUSDT:** 1 trade, +0.14%.
- **HEIUSDT:** 2 trades, +0.76% total, 50% win (one fee-eaten breakeven).

Limitations: daily bars for basis, maker-fill assumption, no slippage beyond
fees, no liquidation/margin modelling, funding intervals vary by symbol.

## The $100 reality check

- Round-trip hurdle on $100 notional: **$0.24** (maker) / $0.31 (taker).
- BTC's current regime (+0.289%/30d) would gross $0.29/month — and that's
  *before* the ~$0.24 round trip. Net ≈ **$0.05/month**.
- Even a strong candidate regime (+1%/month funding) is $1.00 gross on $100.
- The backtested BTC return (+0.95%/year) is $0.95/year on $100, ~$95/year on
  $10k. **This strategy pays only at $1k–$10k+ capital**, in regimes where
  trailing funding clears ~0.5%/30d on symbols that actually have a spot leg.

Conclusion: keep this **paper-only** until (a) a qualifying regime persists on
a spot-hedgeable symbol and (b) deployable capital is ≥ ~$1–2k. The scanner's
job until then is to catch that moment early and prove the rule nets positive
after fees in forward paper trading.

## Rules (paper phase)

1. Run `npm run funding:scan` a few times per week; log candidates.
2. Candidate = 30d sum > 0.50%, ≥60% positive periods, spot market exists,
   24h volume ≥ $20M.
3. Never chase perp-only listings (CAP/SQD-type) — no hedge leg, unbounded
   basis risk.
4. Paper-trade the entry/exit rule (exit: trailing-30d < 0.25% or 30 days)
   for ≥30 days; require realized net > 0 after the 0.24% hurdle.
5. If capital ≥ $1–2k and (4) passes: testnet execution bot next (maker
   orders, hedge-ratio monitor, isolated margin, kill switch, trade-only API
   keys with withdrawals disabled). Live funds only after that.

## Risks

- Funding flips sign mid-hold (regimes invert violently — see DOOD 90d sum).
- Basis blowouts on thin symbols; new-listing perps are manipulable.
- Perp liquidation if margin/hedge ratio drifts (spot leg must be monitored).
- Exchange counterparty/custody risk; withdrawal fees eat small accounts.
- Funding caps and interval changes by the venue.

## Run it

```powershell
npm run funding:scan                 # scan liquid perps
npm run funding:scan -- --backtest   # + 1y rule backtest (BTC/ETH/candidates)
node scripts/funding-scan.mjs --json --out result.json
```
