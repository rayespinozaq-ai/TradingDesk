import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/analytics.js';

// Deterministic synthetic bars for tests.
function makeBars(n = 600, drift = 0.0006, vol = 0.015, seed = 1) {
  const r = A.rng(seed); let px = 100; const out = [];
  for (let i = 0; i < n; i++) {
    const c = px * Math.exp(drift + vol * A.gauss(r));
    const o = px;
    out.push({ time: 1e9 + i * 86400, open: o, high: Math.max(o, c) * 1.004, low: Math.min(o, c) * 0.996, close: c, volume: 1e6 * (0.5 + r()) });
    px = c;
  }
  return out;
}
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('sma / ema basics', () => {
  const v = [1, 2, 3, 4, 5];
  assert.deepEqual(A.sma(v, 3), [null, null, 2, 3, 4]);
  const e = A.ema(v, 3);
  close(e[2], 2); close(e[3], 3); close(e[4], 4); // linear series → EMA tracks with lag 1
});

test('RSI is 100 for monotonic rise, ~0 for monotonic fall, bounded otherwise', () => {
  const up = Array.from({ length: 30 }, (_, i) => i + 1);
  assert.equal(A.rsi(up)[29], 100);
  const dn = up.slice().reverse();
  close(A.rsi(dn)[29], 0);
  const bars = makeBars(300);
  A.rsi(bars.map((b) => b.close)).filter((x) => x !== null).forEach((x) => assert.ok(x >= 0 && x <= 100));
});

test('ATR equals constant range for constant bars', () => {
  const bars = Array.from({ length: 30 }, (_, i) => ({ time: i, open: 10, high: 11, low: 9, close: 10, volume: 1 }));
  close(A.atr(bars, 14)[29], 2);
});

test('MACD histogram = line − signal', () => {
  const c = makeBars(200).map((b) => b.close);
  const m = A.macd(c);
  for (let i = 0; i < c.length; i++) if (m.hist[i] !== null) close(m.hist[i], m.line[i] - m.signal[i]);
});

test('VWAP resets per session', () => {
  const bars = [
    { time: 0, high: 10, low: 10, close: 10, volume: 1 },
    { time: 60, high: 20, low: 20, close: 20, volume: 1 },
    { time: 86400, high: 5, low: 5, close: 5, volume: 1 },
  ];
  const v = A.vwap(bars);
  assert.deepEqual(v, [10, 15, 5]);
});

test('position sizing respects risk budget and max position cap', () => {
  const s = A.positionSize({ account: 100000, riskPct: 1, entry: 50, stop: 48 });
  assert.equal(s.shares, 500); assert.equal(s.maxLoss, 1000); assert.equal(s.cappedBy, 'risk');
  const capped = A.positionSize({ account: 100000, riskPct: 1, entry: 50, stop: 49.9, maxPositionPct: 20 });
  assert.equal(capped.shares, 400); assert.equal(capped.cappedBy, 'max position %');
  assert.ok(capped.maxLoss <= 1000);
  const half = A.positionSize({ account: 100000, riskPct: 1, entry: 50, stop: 48, regimeMultiplier: 0.5 });
  assert.equal(half.shares, 250);
});

test('every setup has entry, stop, targets, size and max loss within budget', () => {
  for (let seed = 1; seed < 40; seed++) {
    const bars = makeBars(400, 0.0008, 0.018, seed);
    for (const s of A.detectSetups(bars, { account: 50000, riskPct: 1 })) {
      for (const k of ['entry', 'stop', 'target1', 'target2']) assert.ok(Number.isFinite(s[k]), k);
      if (s.side === 'long') { assert.ok(s.stop < s.entry && s.target1 > s.entry); }
      else { assert.ok(s.stop > s.entry && s.target1 < s.entry); }
      assert.ok(s.size.maxLoss <= 500 + 1e-6, 'max loss within 1% of account');
      assert.ok(s.score >= 0 && s.score <= 100);
    }
  }
});

test('key levels classify support below / resistance above price', () => {
  const bars = makeBars(400);
  const px = bars.at(-1).close;
  for (const l of A.keyLevels(bars)) assert.equal(l.type, l.price >= px ? 'resistance' : 'support');
});

test('Monte Carlo cone is ordered and probabilities sum to 1', () => {
  const bars = makeBars(600);
  const px = bars.at(-1).close;
  const mc = A.monteCarlo(bars, { horizon: 20, paths: 2000, target: px * 1.1, stop: px * 0.95 });
  for (const c of mc.cone) assert.ok(c.p5 <= c.p25 && c.p25 <= c.p50 && c.p50 <= c.p75 && c.p75 <= c.p95);
  close(mc.hitTargetFirst + mc.hitStopFirst + mc.neither, 1, 0.0025); // each rounded to 3dp
  const again = A.monteCarlo(bars, { horizon: 20, paths: 2000, target: px * 1.1, stop: px * 0.95 });
  assert.deepEqual(mc.cone.at(-1), again.cone.at(-1), 'seeded → reproducible');
});

test('regression channel recovers a known exponential trend', () => {
  const bars = Array.from({ length: 252 }, (_, i) => ({ close: 100 * Math.exp(0.001 * i) }));
  const rc = A.regressionChannel(bars, 252);
  close(rc.slopeAnnualPct, (Math.exp(0.252) - 1) * 100, 0.2);
  assert.ok(rc.r2 > 0.999);
});

test('Holt forecast extrapolates a linear series', () => {
  const v = Array.from({ length: 100 }, (_, i) => 10 + 2 * i);
  const h = A.holtForecast(v, 5);
  close(h.forecast[4].mid, 10 + 2 * 104, 0.5);
});

test('backtest stats are internally consistent', () => {
  const bars = makeBars(1500, 0.0007, 0.016, 3);
  for (const strategy of ['pullback', 'breakout']) {
    const bt = A.backtest(bars, { strategy });
    const st = bt.stats;
    assert.equal(st.n, bt.trades.length);
    if (st.n) {
      close(st.totalR, bt.trades.reduce((s, t) => s + t.r, 0), 0.05);
      assert.ok(st.maxDrawdownR <= 0);
      bt.trades.forEach((t) => assert.ok(t.exitTime >= t.entryTime));
    }
  }
});

test('tradeStats expectancy and profit factor', () => {
  const s = A.tradeStats([2, -1, 2, -1]);
  assert.equal(s.winRate, 50); assert.equal(s.expectancy, 0.5); assert.equal(s.profitFactor, 2); assert.equal(s.totalR, 2);
});

test('valueAnalysis: quality at a discount is a BARGAIN; missing fields are skipped', () => {
  const f = { price: 50, roic: 0.22, roe: 0.3, grossMargin: 0.65, operatingMargin: 0.32, debtToEquity: 0.2, interestCoverage: 30, currentRatio: 2.2,
    pe: 10, evEbitda: 7, fcfYield: 0.08, earningsYield: 0.1, pb: 1.4, eps: 5, bvps: 30, fcfPerShare: 5, dcf: 90, epsCagr: 0.1, revenueCagr: 0.1, fcfCagr: 0.1 };
  const v = A.valueAnalysis(f);
  assert.ok(v.quality >= 80); assert.ok(v.marginOfSafety > 25);
  assert.match(v.verdict, /BARGAIN/);
  assert.ok(v.items.every((i) => Number.isFinite(i.value)));
  const sparse = A.valueAnalysis({ price: 10 });
  assert.equal(sparse.fairValue, null); assert.equal(sparse.verdict, 'Insufficient data');
});

test('cagr', () => {
  close(A.cagr([100, 110, 121]), 0.1);
  assert.equal(A.cagr([-1, 5]), null);
});

test('regime and technical summary run on long history', () => {
  const bars = makeBars(600, 0.001, 0.01);
  const r = A.regime(bars);
  assert.ok(['Risk-On', 'Neutral', 'Risk-Off'].includes(r.label));
  const t = A.technicalSummary(bars);
  assert.ok(t.signals.length >= 6);
  const ef = A.ensembleForecast(bars, 20);
  assert.ok(Number.isFinite(ef.targets.blended));
});

test('longTermSim percentiles ordered and shrinkage pulls toward CMA', () => {
  const bars = makeBars(756, 0.003, 0.02, 5); // absurd ~110%/yr history
  const s = A.longTermSim(bars, { years: 10, shrink: 1, cma: 0.08 });
  assert.ok(s.p10 < s.p50 && s.p50 < s.p90);
  assert.equal(s.usedCagr, 8);
  const raw = A.longTermSim(bars, { years: 10, shrink: 0 });
  assert.ok(raw.usedCagr > s.usedCagr);
});

test('opening-range plans always have stop on the correct side and bounded risk', () => {
  for (let seed = 1; seed < 30; seed++) {
    const r = A.rng(seed); let px = 100; const bars = [];
    for (let k = 0; k < 78; k++) { const c = px * (1 + 0.004 * A.gauss(r)); bars.push({ time: 1.7e9 + 34200 + k * 300, open: px, high: Math.max(px, c) * 1.001, low: Math.min(px, c) * 0.999, close: c, volume: 1e4 }); px = c; }
    const o = A.openingRange(bars, 30, { account: 25000, riskPct: 0.5 });
    assert.ok(o.long.stop < o.long.entry && o.long.target1 > o.long.entry);
    assert.ok(o.short.stop > o.short.entry && o.short.target1 < o.short.entry);
    assert.ok(o.long.size.maxLoss <= 125 + 1e-6 && o.short.size.maxLoss <= 125 + 1e-6);
  }
});
