# TradingDesk — pro analysis terminal

A browser-based trading desk for **day trading, swing trading and long-term investing**: TradingView-grade charts, rule-based setups with full trade plans, forecasting models, a scanner, a long-term value/bargain engine, a backtester and a trading journal.

> Research and education tool. It never places orders. Every trade idea shows **entry, stop, target, position size and max loss**, and you make the decision.

## Run it

```bash
npm start            # serves on http://localhost:8080  (or: python3 -m http.server 8080)
npm test             # 18 unit tests for the analytics engine
```

Open the app → **Settings** → choose **Financial Modeling Prep** (recommended) or **Alpha Vantage** and paste your API key. Until a key is set, the app runs in **demo mode** on *simulated* prices, and a banner on every view says so. The app never shows remembered prices: every number comes from your provider and carries an as-of date (footer + each panel).

No build step and no backend. The only dependency is TradingView's open-source Lightweight Charts, vendored in `vendor/`.

## Workspaces

| Tab | What it does |
|---|---|
| **Chart Desk** | Candles + volume, SMA 20/50/200, Bollinger, auto support/resistance (clustered fractal pivots), trade plan lines, Monte Carlo forecast cone, Holt forecast, regression channel; synced RSI and MACD panes. Side panel: technical rating, graded setups, forecast stats, key levels. |
| **Market Regime** | SPY/QQQ/IWM/DIA regime (trend, 200-day slope, volatility percentile, drawdown) → Risk-On / Neutral / Risk-Off with a risk multiplier (1 / ½ / ¼). Sector ETF relative-strength ranking. |
| **Scanner** | Runs the setup engine over your watchlist and gives a sortable table with grade, entry, stop, 2R target, shares, max loss and P(target before stop). |
| **Day Trade** | 5-min chart with session VWAP and opening range; long/short ORB plans sized at day-trade risk. |
| **Long-Term Value** | Quality / Value / Growth scores (ROIC, margins, leverage, Piotroski, Altman Z, P/E, EV/EBITDA, FCF yield, CAGRs), fair value triangulated from five methods, margin of safety, *buy-below* price, a 10-year outcome simulation and a **bargain screen** across the watchlist. |
| **Backtest** | Event-driven test of the pullback and breakout rules (ATR stop, R target, time stop, costs). Shows win rate, expectancy, profit factor, max drawdown, SQN, an equity curve and an automatic audit of weaknesses. |
| **Journal** | Log trades (one click from any setup), R-multiples, equity curve, per-setup expectancy, and a coach that flags rule breaks, slipped stops and losing streaks. CSV export. |

## Methodology

**Setups** (`detectSetups`): 20-day breakout, pullback to a rising 20 EMA, RSI(2) washout above the 200-day, and a 20-day breakdown short. Each is graded by a rule checklist: trend alignment, relative volume, ADX, RSI band, **room to the next level ≥ 2R**, and stop distance of 0.5–3 ATR. Targets sit at 2R and 3R.

**Sizing** (`positionSize`): shares = ⌊account × risk% × regime multiplier ÷ (entry − stop)⌋, capped by the max-position %. Max loss is always shown, and it is ≤ the risk budget by construction (unit-tested).

**Forecasting**:
- *Bootstrap Monte Carlo* of the stock's own daily returns gives a P5–P95 cone, P(up), VaR and P(T1 before stop).
- *OLS log-price regression channel* gives the trend slope, R² and stretch z-score.
- *Holt double exponential smoothing* uses grid-searched α/β.
- The *ensemble* blends the three (30/30/40) and reports how many of the models agree.

**Fair value**: FMP DCF (35%), Graham number (15%), Graham growth formula (20%), 2-stage FCF DCF at 9%/3% terminal (20%), and the analyst consensus target (10%). Weights renormalize when a method has no data, and missing data is never guessed. *BARGAIN* means quality ≥ 60 **and** ≥ 25% below fair value. Cheap but low quality is flagged as a possible value trap.

**Long-term simulation**: historical drift is shrunk 50% toward an 8% equity assumption, because a few years of history badly misstates expected returns.

## Data providers

| | FMP (stable API) | Alpha Vantage |
|---|---|---|
| Daily history | full multi-year | ~100 bars on the free tier (200-day signals unavailable) |
| Intraday | 5-min | 5-min |
| Fundamentals | ratios, key metrics, DCF, F-score/Z-score, statements, price targets | company overview |

Responses are cached in `localStorage` (1 min for quotes, 15 min for daily bars, 12–24 h for fundamentals) to stay inside free-tier limits. Keys stay in your browser and go only to the provider you pick.

## Layout

```
index.html            UI shell
css/desk.css          terminal theme
js/analytics.js       pure analytics engine (indicators, levels, setups, sizing, forecasts, backtest, valuation)
js/data.js            FMP / Alpha Vantage / simulated-demo providers + cache
js/app.js             views and charts
tests/                node:test suite for analytics.js
vendor/               TradingView Lightweight Charts 4.2.3 (Apache-2.0)
```
