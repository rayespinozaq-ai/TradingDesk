// TradingDesk analytics engine — pure functions, no DOM, no network.
// Bars: [{time, open, high, low, close, volume}] sorted ascending by time.
// Every function returns plain data so it can be unit-tested in Node.

// ───────────────────────── basic math ─────────────────────────
export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
export const std = (a) => {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
export const percentile = (sorted, p) => {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};
const last = (a) => a[a.length - 1];
const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

// Seeded PRNG (mulberry32) so simulations are reproducible.
export function rng(seed = 42) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ───────────────────────── indicators ─────────────────────────
// All return arrays aligned with input (null where undefined).
export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    s += values[i];
    if (i >= n) s -= values[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}
export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) continue;
    if (prev === null) {
      prev = mean(values.slice(i - n + 1, i + 1));
    } else prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) {
      g += up; l += dn;
      if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
  }
  return out;
}
export function macd(closes, f = 12, s = 26, sig = 9) {
  const ef = ema(closes, f), es = ema(closes, s);
  const line = closes.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
  const firstIdx = line.findIndex((x) => x !== null);
  const sigArr = new Array(closes.length).fill(null);
  if (firstIdx >= 0) {
    const e = ema(line.slice(firstIdx), sig);
    e.forEach((v, j) => (sigArr[firstIdx + j] = v));
  }
  const hist = line.map((v, i) => (v !== null && sigArr[i] !== null ? v - sigArr[i] : null));
  return { line, signal: sigArr, hist };
}
export function trueRange(bars) {
  return bars.map((b, i) =>
    i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close))
  );
}
export function atr(bars, n = 14) {
  const tr = trueRange(bars);
  const out = new Array(bars.length).fill(null);
  let prev = null;
  for (let i = 0; i < bars.length; i++) {
    if (i < n - 1) continue;
    prev = prev === null ? mean(tr.slice(i - n + 1, i + 1)) : (prev * (n - 1) + tr[i]) / n;
    out[i] = prev;
  }
  return out;
}
export function bollinger(closes, n = 20, k = 2) {
  const mid = sma(closes, n);
  const upper = [], lower = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] === null) { upper.push(null); lower.push(null); continue; }
    const sd = std(closes.slice(i - n + 1, i + 1)) * Math.sqrt((n - 1) / n);
    upper.push(mid[i] + k * sd);
    lower.push(mid[i] - k * sd);
  }
  return { mid, upper, lower };
}
// VWAP that resets each session (sessionKey(time) → string).
export function vwap(bars, sessionKey = (t) => new Date(t * 1000).toISOString().slice(0, 10)) {
  let pv = 0, vol = 0, key = null;
  return bars.map((b) => {
    const k = sessionKey(b.time);
    if (k !== key) { pv = 0; vol = 0; key = k; }
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * (b.volume || 0);
    vol += b.volume || 0;
    return vol ? pv / vol : tp;
  });
}
export function adx(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  if (bars.length < 2 * n + 1) return out;
  const tr = trueRange(bars);
  let trS = 0, pS = 0, mS = 0, adxV = null;
  const dxs = [];
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high, dn = bars[i - 1].low - bars[i].low;
    const pdm = up > dn && up > 0 ? up : 0, mdm = dn > up && dn > 0 ? dn : 0;
    if (i <= n) { trS += tr[i]; pS += pdm; mS += mdm; if (i < n) continue; }
    else { trS = trS - trS / n + tr[i]; pS = pS - pS / n + pdm; mS = mS - mS / n + mdm; }
    const pdi = (100 * pS) / trS, mdi = (100 * mS) / trS;
    const dx = pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
    if (adxV === null) {
      dxs.push(dx);
      if (dxs.length === n) { adxV = mean(dxs); out[i] = adxV; }
    } else { adxV = (adxV * (n - 1) + dx) / n; out[i] = adxV; }
  }
  return out;
}
export function logReturns(closes) {
  const r = [];
  for (let i = 1; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  return r;
}

// ───────────────────────── support / resistance ─────────────────────────
// Fractal pivots clustered by ATR distance, ranked by touches and recency.
export function keyLevels(bars, { window = 5, lookback = 250, maxLevels = 6 } = {}) {
  const b = bars.slice(-lookback);
  if (b.length < window * 2 + 1) return [];
  const a = last(atr(b, 14)) || (last(b).high - last(b).low);
  const pivots = [];
  for (let i = window; i < b.length - window; i++) {
    const seg = b.slice(i - window, i + window + 1);
    if (b[i].high === Math.max(...seg.map((x) => x.high))) pivots.push({ price: b[i].high, i });
    if (b[i].low === Math.min(...seg.map((x) => x.low))) pivots.push({ price: b[i].low, i });
  }
  pivots.sort((x, y) => x.price - y.price);
  const clusters = [];
  for (const p of pivots) {
    const c = last(clusters);
    if (c && p.price - c.max <= a * 0.6) { c.members.push(p); c.max = p.price; }
    else clusters.push({ members: [p], max: p.price });
  }
  const px = last(b).close;
  return clusters
    .map((c) => {
      const price = mean(c.members.map((m) => m.price));
      const recency = Math.max(...c.members.map((m) => m.i)) / b.length;
      return { price: round(price), touches: c.members.length, strength: round(c.members.length + recency, 2), type: price >= px ? 'resistance' : 'support' };
    })
    .sort((x, y) => y.strength - x.strength)
    .slice(0, maxLevels)
    .sort((x, y) => y.price - x.price);
}

// ───────────────────────── market regime ─────────────────────────
export function regime(bars) {
  const c = bars.map((b) => b.close);
  if (c.length < 210) return { label: 'Insufficient data', score: 0, riskMultiplier: 0.5, notes: ['Need ≥210 daily bars'] };
  const s50 = sma(c, 50), s200 = sma(c, 200);
  const px = last(c), m50 = last(s50), m200 = last(s200);
  const slope200 = (m200 - s200[s200.length - 21]) / s200[s200.length - 21];
  const r = logReturns(c);
  const vol20 = std(r.slice(-20)) * Math.sqrt(252);
  const volHist = [];
  for (let i = 252; i <= r.length; i += 5) volHist.push(std(r.slice(i - 20, i)) * Math.sqrt(252));
  const volPct = volHist.length ? volHist.filter((v) => v <= vol20).length / volHist.length : 0.5;
  const ddFromHigh = px / Math.max(...c.slice(-252)) - 1;
  let score = 0; const notes = [];
  if (px > m200) { score += 2; notes.push('Price above 200-day'); } else { score -= 2; notes.push('Price below 200-day'); }
  if (m50 > m200) { score += 1; notes.push('50-day above 200-day'); } else { score -= 1; notes.push('50-day below 200-day (death-cross zone)'); }
  if (slope200 > 0) { score += 1; notes.push('200-day rising'); } else { score -= 1; notes.push('200-day falling'); }
  if (volPct > 0.8) { score -= 2; notes.push(`Volatility elevated (${Math.round(volPct * 100)}th pct)`); }
  else if (volPct < 0.4) { score += 1; notes.push(`Volatility calm (${Math.round(volPct * 100)}th pct)`); }
  if (ddFromHigh < -0.1) { score -= 1; notes.push(`${round(ddFromHigh * 100, 1)}% off 52-wk high`); }
  const label = score >= 3 ? 'Risk-On' : score >= 0 ? 'Neutral' : 'Risk-Off';
  return { label, score, riskMultiplier: label === 'Risk-On' ? 1 : label === 'Neutral' ? 0.5 : 0.25, vol20: round(vol20 * 100, 1), volPct: round(volPct * 100, 0), ddFromHigh: round(ddFromHigh * 100, 1), notes };
}

// ───────────────────────── position sizing ─────────────────────────
export function positionSize({ account, riskPct, entry, stop, maxPositionPct = 25, regimeMultiplier = 1 }) {
  const riskPerShare = Math.abs(entry - stop);
  if (!(riskPerShare > 0) || !(account > 0)) return { shares: 0, riskPerShare, maxLoss: 0, positionValue: 0, cappedBy: 'invalid' };
  const riskDollars = account * (riskPct / 100) * regimeMultiplier;
  let shares = Math.floor(riskDollars / riskPerShare);
  let cappedBy = 'risk';
  const maxShares = Math.floor((account * maxPositionPct) / 100 / entry);
  if (shares > maxShares) { shares = maxShares; cappedBy = 'max position %'; }
  return {
    shares, riskPerShare: round(riskPerShare, 4), riskBudget: round(riskDollars),
    maxLoss: round(shares * riskPerShare), positionValue: round(shares * entry),
    pctOfAccount: round(((shares * entry) / account) * 100, 1), cappedBy,
  };
}

// ───────────────────────── trade setups ─────────────────────────
// Returns candidate plans with entry/stop/targets and a rule-checklist score.
export function detectSetups(bars, opts = {}) {
  const { account = 25000, riskPct = 1, maxPositionPct = 25, regimeMultiplier = 1 } = opts;
  if (bars.length < 60) return [];
  const c = bars.map((b) => b.close), v = bars.map((b) => b.volume || 0);
  const i = bars.length - 1, bar = bars[i];
  const e20 = ema(c, 20), s50 = sma(c, 50), s200 = sma(c, 200);
  const r14 = rsi(c, 14), r2 = rsi(c, 2), a = atr(bars, 14), ad = adx(bars, 14);
  const vAvg = sma(v, 20);
  const A = a[i];
  const hh20 = Math.max(...bars.slice(i - 20, i).map((b) => b.high));
  const ll20 = Math.min(...bars.slice(i - 20, i).map((b) => b.low));
  const levels = keyLevels(bars);
  const uptrend = s200[i] !== null ? c[i] > s50[i] && s50[i] > s200[i] : c[i] > s50[i];
  const downtrend = s200[i] !== null ? c[i] < s50[i] && s50[i] < s200[i] : c[i] < s50[i];
  const relVol = vAvg[i] ? v[i] / vAvg[i] : 1;
  const setups = [];

  const build = (name, side, entry, stop, checks, thesis) => {
    const risk = Math.abs(entry - stop);
    const dir = side === 'long' ? 1 : -1;
    const t1 = entry + dir * 2 * risk, t2 = entry + dir * 3 * risk;
    // nearest opposing level caps the realistic target
    const opp = levels.filter((l) => (side === 'long' ? l.price > entry * 1.002 : l.price < entry * 0.998))
      .sort((x, y) => (side === 'long' ? x.price - y.price : y.price - x.price))[0];
    const roomR = opp ? Math.abs(opp.price - entry) / risk : Infinity;
    checks.push({ rule: 'Room to next level ≥ 2R', pass: roomR >= 2, detail: opp ? `${round(roomR, 1)}R to ${opp.price}` : 'no overhead level' });
    checks.push({ rule: 'Stop distance 0.5–3 ATR', pass: risk >= 0.5 * A && risk <= 3 * A, detail: `${round(risk / A, 2)} ATR` });
    const passed = checks.filter((x) => x.pass).length;
    const score = Math.round((passed / checks.length) * 100);
    const size = positionSize({ account, riskPct, entry, stop, maxPositionPct, regimeMultiplier });
    setups.push({
      name, side, entry: round(entry), stop: round(stop), target1: round(t1), target2: round(t2),
      rr: 2, riskPerShare: round(risk), atr: round(A), score,
      grade: score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D',
      checks, thesis, size, nextLevel: opp ? opp.price : null,
      invalidation: side === 'long' ? `Daily close below ${round(stop)}` : `Daily close above ${round(stop)}`,
    });
  };

  // 1) Breakout: close above 20-day high on volume
  if (c[i] > hh20 * 0.99) {
    const entry = Math.max(hh20, bar.high) + 0.05 * A;
    const stop = Math.max(entry - 1.5 * A, bar.low - 0.1 * A);
    build('20-Day Breakout', 'long', entry, Math.min(stop, entry - 0.5 * A), [
      { rule: 'Trend: price > 50 > 200 SMA', pass: uptrend },
      { rule: 'Relative volume ≥ 1.5×', pass: relVol >= 1.5, detail: `${round(relVol, 2)}×` },
      { rule: 'ADX ≥ 20 (trending)', pass: (ad[i] || 0) >= 20, detail: `ADX ${round(ad[i] || 0, 1)}` },
      { rule: 'RSI 55–80 (strong, not blown out)', pass: r14[i] >= 55 && r14[i] <= 80, detail: `RSI ${round(r14[i], 1)}` },
    ], `Price is pressing the 20-day high (${round(hh20)}). Buy-stop above it; momentum continuation if volume confirms.`);
  }
  // 2) Pullback to rising 20 EMA in uptrend
  if (uptrend && bar.low <= e20[i] + 0.5 * A && c[i] >= e20[i] - 0.5 * A) {
    const entry = bar.high + 0.05 * A;
    const swingLow = Math.min(...bars.slice(i - 3, i + 1).map((b) => b.low));
    const stop = Math.min(swingLow - 0.1 * A, entry - 0.8 * A);
    build('Pullback to 20 EMA', 'long', entry, stop, [
      { rule: 'Trend: price > 50 > 200 SMA', pass: uptrend },
      { rule: '20 EMA rising', pass: e20[i] > e20[i - 5] },
      { rule: 'RSI 40–60 (reset, not broken)', pass: r14[i] >= 40 && r14[i] <= 60, detail: `RSI ${round(r14[i], 1)}` },
      { rule: 'Pullback on lighter volume', pass: relVol < 1.1, detail: `${round(relVol, 2)}×` },
    ], `Uptrend intact; price has pulled back into the 20 EMA (${round(e20[i])}). Buy-stop over today's high signals buyers stepping back in.`);
  }
  // 3) Mean-reversion: RSI(2) washout above 200 SMA
  if (s200[i] !== null && c[i] > s200[i] && r2[i] < 10) {
    const entry = c[i];
    const stop = entry - 2 * A;
    build('RSI(2) Oversold Bounce', 'long', entry, stop, [
      { rule: 'Long-term uptrend (above 200 SMA)', pass: true },
      { rule: 'RSI(2) < 10', pass: true, detail: `RSI2 ${round(r2[i], 1)}` },
      { rule: 'Not in free fall (> 50 SMA − 2 ATR)', pass: c[i] > s50[i] - 2 * A },
      { rule: 'Volume not climactic (< 2.5×)', pass: relVol < 2.5, detail: `${round(relVol, 2)}×` },
    ], 'Short-term washout inside a long-term uptrend; historically mean-reverts within 3–7 sessions. Exit on close above the 5-day SMA or target.');
  }
  // 4) Breakdown short
  if (c[i] < ll20 * 1.01) {
    const entry = Math.min(ll20, bar.low) - 0.05 * A;
    const stop = Math.min(entry + 1.5 * A, bar.high + 0.1 * A);
    build('20-Day Breakdown (short)', 'short', entry, Math.max(stop, entry + 0.5 * A), [
      { rule: 'Trend: price < 50 < 200 SMA', pass: downtrend },
      { rule: 'Relative volume ≥ 1.5×', pass: relVol >= 1.5, detail: `${round(relVol, 2)}×` },
      { rule: 'ADX ≥ 20 (trending)', pass: (ad[i] || 0) >= 20, detail: `ADX ${round(ad[i] || 0, 1)}` },
      { rule: 'RSI 20–45', pass: r14[i] >= 20 && r14[i] <= 45, detail: `RSI ${round(r14[i], 1)}` },
    ], `Price is losing the 20-day low (${round(ll20)}). Sell-stop below it; only valid if shorting is in your plan.`);
  }
  return setups.sort((x, y) => y.score - x.score);
}

// Opening-range breakout on intraday bars of the latest session.
export function openingRange(intraday, minutes = 30, opts = {}) {
  if (!intraday.length) return null;
  const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const today = day(last(intraday).time);
  const sess = intraday.filter((b) => day(b.time) === today);
  if (sess.length < 3) return null;
  const t0 = sess[0].time;
  const or = sess.filter((b) => b.time < t0 + minutes * 60);
  const orH = Math.max(...or.map((b) => b.high)), orL = Math.min(...or.map((b) => b.low));
  const vw = vwap(intraday);
  const px = last(sess).close, vNow = last(vw);
  const range = orH - orL;
  const bias = px > orH ? 'long-break' : px < orL ? 'short-break' : 'inside';
  // Stops at the OR midpoint: always on the correct side of entry, risk = half the range.
  const mid = (orH + orL) / 2;
  const longPlan = { side: 'long', entry: round(orH + 0.01), stop: round(mid), target1: round(orH + range), target2: round(orH + 2 * range) };
  const shortPlan = { side: 'short', entry: round(orL - 0.01), stop: round(mid), target1: round(orL - range), target2: round(orL - 2 * range) };
  const add = (p) => ({ ...p, size: positionSize({ account: opts.account || 25000, riskPct: opts.riskPct || 0.5, entry: p.entry, stop: p.stop, maxPositionPct: opts.maxPositionPct || 50 }) });
  return { session: today, orHigh: round(orH), orLow: round(orL), vwap: round(vNow), price: round(px), bias, aboveVwap: px > vNow, long: add(longPlan), short: add(shortPlan) };
}

// ───────────────────────── forecasting ─────────────────────────
// Bootstrap Monte Carlo of daily log-returns → percentile cone + hit probabilities.
export function monteCarlo(bars, { horizon = 30, paths = 4000, lookback = 504, seed = 7, target = null, stop = null } = {}) {
  const c = bars.map((b) => b.close);
  const r = logReturns(c).slice(-lookback);
  const rand = rng(seed);
  const s0 = last(c);
  const cols = Array.from({ length: horizon }, () => new Float64Array(paths));
  let hitT = 0, hitS = 0, neither = 0;
  const dir = target !== null && stop !== null ? Math.sign(target - stop) : 1;
  for (let p = 0; p < paths; p++) {
    let s = s0, done = false;
    for (let h = 0; h < horizon; h++) {
      s *= Math.exp(r[Math.floor(rand() * r.length)]);
      cols[h][p] = s;
      if (!done && target !== null && stop !== null) {
        if (dir > 0 ? s >= target : s <= target) { hitT++; done = true; }
        else if (dir > 0 ? s <= stop : s >= stop) { hitS++; done = true; }
      }
    }
    if (!done) neither++;
  }
  const cone = cols.map((col) => {
    const s = Array.from(col).sort((x, y) => x - y);
    return { p5: percentile(s, 0.05), p25: percentile(s, 0.25), p50: percentile(s, 0.5), p75: percentile(s, 0.75), p95: percentile(s, 0.95) };
  });
  const end = Array.from(cols[horizon - 1]).sort((x, y) => x - y);
  return {
    horizon, paths, start: s0, cone,
    probUp: round(end.filter((x) => x > s0).length / paths, 3),
    expectedReturn: round((mean(end) / s0 - 1) * 100, 2),
    var95: round((percentile(end, 0.05) / s0 - 1) * 100, 2),
    hitTargetFirst: target !== null ? round(hitT / paths, 3) : null,
    hitStopFirst: stop !== null ? round(hitS / paths, 3) : null,
    neither: target !== null ? round(neither / paths, 3) : null,
  };
}
// OLS regression channel on log price.
export function regressionChannel(bars, n = 120, k = 2, ahead = 0) {
  const b = bars.slice(-n);
  const y = b.map((x) => Math.log(x.close));
  const xs = y.map((_, i) => i);
  const mx = mean(xs), my = mean(y);
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (y[i] - my); den += (x - mx) ** 2; });
  const slope = num / den, icpt = my - slope * mx;
  const resid = y.map((v, i) => v - (icpt + slope * i));
  const sd = std(resid);
  const ssTot = y.reduce((s, v) => s + (v - my) ** 2, 0);
  const r2 = 1 - resid.reduce((s, v) => s + v * v, 0) / ssTot;
  const pts = [];
  for (let i = 0; i < n + ahead; i++) {
    const m = icpt + slope * i;
    pts.push({ i, mid: Math.exp(m), upper: Math.exp(m + k * sd), lower: Math.exp(m - k * sd) });
  }
  return { slopeAnnualPct: round((Math.exp(slope * 252) - 1) * 100, 1), r2: round(r2, 3), sigma: sd, zScore: round(last(resid) / sd, 2), points: pts };
}
// Holt linear (double) exponential smoothing with grid-searched α, β.
export function holtForecast(values, horizon = 30) {
  let best = null;
  for (let a = 0.05; a <= 0.95; a += 0.05) {
    for (let b = 0.01; b <= 0.5; b += 0.04) {
      let L = values[0], T = values[1] - values[0], sse = 0;
      for (let i = 1; i < values.length; i++) {
        const f = L + T;
        sse += (values[i] - f) ** 2;
        const nL = a * values[i] + (1 - a) * (L + T);
        T = b * (nL - L) + (1 - b) * T; L = nL;
      }
      if (!best || sse < best.sse) best = { a, b, sse, L, T };
    }
  }
  const rmse = Math.sqrt(best.sse / (values.length - 1));
  const fc = Array.from({ length: horizon }, (_, h) => {
    const m = best.L + (h + 1) * best.T;
    const band = 1.96 * rmse * Math.sqrt(h + 1);
    return { mid: m, upper: m + band, lower: m - band };
  });
  return { alpha: round(best.a, 2), beta: round(best.b, 2), rmse: round(rmse, 3), forecast: fc };
}
// Blend the three models into one view with a directional call.
export function ensembleForecast(bars, horizon = 30) {
  const c = bars.map((b) => b.close);
  const mc = monteCarlo(bars, { horizon, paths: 3000 });
  const reg = regressionChannel(bars, Math.min(250, bars.length), 2, horizon);
  const holt = holtForecast(c.slice(-250), horizon);
  const s0 = last(c);
  const regEnd = last(reg.points).mid, holtEnd = last(holt.forecast).mid, mcEnd = last(mc.cone).p50;
  const blended = (regEnd * 0.3 + holtEnd * 0.3 + mcEnd * 0.4);
  const chg = (blended / s0 - 1) * 100;
  return {
    horizon, start: s0, monteCarlo: mc, regression: reg, holt,
    targets: { regression: round(regEnd), holt: round(holtEnd), monteCarloMedian: round(mcEnd), blended: round(blended) },
    expectedChangePct: round(chg, 2),
    bias: chg > 2 ? 'Bullish' : chg < -2 ? 'Bearish' : 'Neutral',
    agreement: [regEnd, holtEnd, mcEnd].filter((x) => Math.sign(x - s0) === Math.sign(blended - s0)).length + '/3 models agree',
  };
}

// ───────────────────────── backtesting ─────────────────────────
// Event-driven daily backtest of the pullback & breakout rules with ATR stops and R targets.
// Entries fill at the next bar's open if it crosses the trigger (conservative); stop checked before target.
export function backtest(bars, { strategy = 'pullback', rMultiple = 2, atrStop = 1.5, maxHold = 20, costBps = 5 } = {}) {
  const c = bars.map((b) => b.close), v = bars.map((b) => b.volume || 0);
  const e20 = ema(c, 20), s50 = sma(c, 50), s200 = sma(c, 200), a = atr(bars, 14), r14 = rsi(c, 14), vAvg = sma(v, 20);
  const trades = [];
  let pos = null;
  for (let i = 200; i < bars.length - 1; i++) {
    const b = bars[i], nx = bars[i + 1];
    if (pos) {
      pos.bars++;
      const hitStop = b.low <= pos.stop, hitTgt = b.high >= pos.target;
      let exit = null, why = '';
      if (hitStop) { exit = Math.min(pos.stop, b.open); why = 'stop'; }
      else if (hitTgt) { exit = Math.max(pos.target, b.open); why = 'target'; }
      else if (pos.bars >= maxHold) { exit = b.close; why = 'time'; }
      if (exit !== null) {
        const gross = exit - pos.entry;
        const cost = (pos.entry + exit) * (costBps / 10000);
        trades.push({ entryTime: pos.time, exitTime: b.time, entry: round(pos.entry), exit: round(exit), r: round((gross - cost) / pos.risk, 2), why, bars: pos.bars });
        pos = null;
      }
      continue;
    }
    const up = c[i] > s50[i] && s50[i] > s200[i];
    let trigger = null;
    if (strategy === 'pullback' && up && b.low <= e20[i] + 0.5 * a[i] && r14[i] >= 40 && r14[i] <= 60) trigger = b.high + 0.05 * a[i];
    if (strategy === 'breakout') {
      const hh = Math.max(...bars.slice(i - 20, i).map((x) => x.high));
      if (up && c[i] > hh && v[i] > 1.5 * vAvg[i]) trigger = b.high + 0.05 * a[i];
    }
    if (trigger !== null && nx.high >= trigger) {
      const entry = Math.max(trigger, nx.open);
      const risk = atrStop * a[i];
      pos = { entry, stop: entry - risk, target: entry + rMultiple * risk, risk, time: nx.time, bars: 0 };
      i++; // filled on next bar; manage from the bar after
    }
  }
  return { strategy, trades, stats: tradeStats(trades.map((t) => t.r)) };
}
export function tradeStats(rs) {
  if (!rs.length) return { n: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, profitFactor: 0, maxDrawdownR: 0, totalR: 0, equity: [0] };
  const wins = rs.filter((r) => r > 0), losses = rs.filter((r) => r <= 0);
  const gw = wins.reduce((s, x) => s + x, 0), gl = Math.abs(losses.reduce((s, x) => s + x, 0));
  let eq = 0, peak = 0, mdd = 0; const equity = [0];
  for (const r of rs) { eq += r; peak = Math.max(peak, eq); mdd = Math.min(mdd, eq - peak); equity.push(round(eq, 2)); }
  // SQN (Van Tharp): sqrt(n) * mean / sd
  const sd = std(rs);
  return {
    n: rs.length, winRate: round((wins.length / rs.length) * 100, 1),
    avgWin: round(wins.length ? gw / wins.length : 0), avgLoss: round(losses.length ? -gl / losses.length : 0),
    expectancy: round(mean(rs), 3), profitFactor: gl ? round(gw / gl, 2) : Infinity,
    maxDrawdownR: round(mdd, 2), totalR: round(eq, 2), sqn: Number.isFinite(sd) && sd > 0 ? round((Math.sqrt(rs.length) * mean(rs)) / sd, 2) : null, equity,
  };
}

// ───────────────────────── long-term value / quality ─────────────────────────
// Input: normalized fundamentals (see data.js normalizeFundamentals). Missing fields are skipped, not guessed.
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lin = (x, bad, good) => clamp01((x - bad) / (good - bad)); // works for good<bad too
export function valueAnalysis(f) {
  const items = [];
  const add = (group, name, val, score, fmt) => { if (val !== null && val !== undefined && Number.isFinite(val)) items.push({ group, name, value: val, display: fmt(val), score: round(score * 100, 0) }); };
  const pct = (x) => `${round(x * 100, 1)}%`, x2 = (x) => `${round(x, 2)}×`, num = (x) => `${round(x, 2)}`;

  // Quality
  add('Quality', 'ROIC', f.roic, lin(f.roic, 0.04, 0.2), pct);
  add('Quality', 'ROE', f.roe, lin(f.roe, 0.05, 0.25), pct);
  add('Quality', 'Gross margin', f.grossMargin, lin(f.grossMargin, 0.2, 0.6), pct);
  add('Quality', 'Operating margin', f.operatingMargin, lin(f.operatingMargin, 0.05, 0.3), pct);
  add('Quality', 'Debt / equity', f.debtToEquity, lin(f.debtToEquity, 2, 0.3), x2);
  add('Quality', 'Interest coverage', f.interestCoverage, lin(f.interestCoverage, 2, 15), x2);
  add('Quality', 'Current ratio', f.currentRatio, lin(f.currentRatio, 0.8, 2), x2);
  add('Quality', 'Piotroski F-score', f.piotroski, lin(f.piotroski, 3, 8), num);
  add('Quality', 'Altman Z', f.altmanZ, lin(f.altmanZ, 1.8, 3), num);
  // Value
  add('Value', 'P/E (TTM)', f.pe > 0 ? f.pe : null, lin(f.pe, 35, 12), x2);
  add('Value', 'EV / EBITDA', f.evEbitda > 0 ? f.evEbitda : null, lin(f.evEbitda, 25, 8), x2);
  add('Value', 'FCF yield', f.fcfYield, lin(f.fcfYield, 0.01, 0.07), pct);
  add('Value', 'Earnings yield', f.earningsYield, lin(f.earningsYield, 0.02, 0.08), pct);
  add('Value', 'P/B', f.pb > 0 ? f.pb : null, lin(f.pb, 8, 1.5), x2);
  add('Value', 'PEG', f.peg > 0 ? f.peg : null, lin(f.peg, 2.5, 0.8), x2);
  add('Value', 'Dividend yield', f.dividendYield, lin(f.dividendYield, 0, 0.04), pct);
  // Growth
  add('Growth', 'Revenue CAGR (≤5y)', f.revenueCagr, lin(f.revenueCagr, 0, 0.15), pct);
  add('Growth', 'EPS CAGR (≤5y)', f.epsCagr, lin(f.epsCagr, 0, 0.15), pct);
  add('Growth', 'FCF CAGR (≤5y)', f.fcfCagr, lin(f.fcfCagr, 0, 0.15), pct);

  const groupScore = (g) => { const s = items.filter((x) => x.group === g); return s.length ? round(mean(s.map((x) => x.score)), 0) : null; };
  const quality = groupScore('Quality'), value = groupScore('Value'), growth = groupScore('Growth');

  // Fair value triangulation — only from inputs that exist and are positive.
  const fv = [];
  if (f.dcf > 0) fv.push({ method: 'FMP DCF', value: round(f.dcf), weight: 0.35 });
  if (f.eps > 0 && f.bvps > 0) fv.push({ method: 'Graham number √(22.5·EPS·BVPS)', value: round(Math.sqrt(22.5 * f.eps * f.bvps)), weight: 0.15 });
  if (f.eps > 0) {
    const g = Math.max(0, Math.min(0.15, f.epsCagr ?? f.revenueCagr ?? 0.05));
    const y = f.aaaYield || 0.05;
    // Graham revised formula: V = EPS × (8.5 + 2g) × 4.4 / Y
    fv.push({ method: `Graham growth (g=${round(g * 100, 1)}%, Y=${round(y * 100, 1)}%)`, value: round((f.eps * (8.5 + 2 * g * 100) * 4.4) / (y * 100)), weight: 0.2 });
  }
  if (f.fcfPerShare > 0) {
    // 2-stage DCF on FCF/share: g for 5y then 3% terminal, discount 9%
    const g = Math.max(0, Math.min(0.15, f.fcfCagr ?? f.revenueCagr ?? 0.05)), d = f.discountRate || 0.09, tg = 0.03;
    let pv = 0, cf = f.fcfPerShare;
    for (let t = 1; t <= 5; t++) { cf *= 1 + g; pv += cf / (1 + d) ** t; }
    pv += (cf * (1 + tg)) / (d - tg) / (1 + d) ** 5;
    fv.push({ method: `2-stage FCF DCF (g=${round(g * 100, 1)}%, r=${d * 100}%)`, value: round(pv), weight: 0.2 });
  }
  if (f.analystTarget > 0) fv.push({ method: 'Analyst consensus target', value: round(f.analystTarget), weight: 0.1 });
  const wsum = fv.reduce((s, x) => s + x.weight, 0);
  const fairValue = wsum ? round(fv.reduce((s, x) => s + x.value * x.weight, 0) / wsum) : null;
  const fvSorted = fv.map((x) => x.value).sort((a, b) => a - b);
  const mos = fairValue && f.price ? round((fairValue / f.price - 1) * 100, 1) : null;
  const composite = [quality, value, growth].filter((x) => x !== null);
  const total = composite.length ? round(quality * 0.4 + value * 0.35 + (growth ?? value) * 0.25, 0) : null;
  let verdict = 'Insufficient data';
  if (total !== null && mos !== null) {
    if (quality >= 60 && mos >= 25) verdict = 'BARGAIN — quality at a discount';
    else if (quality >= 60 && mos >= 0) verdict = 'Fairly valued quality — accumulate on weakness';
    else if (quality < 40 && mos >= 25) verdict = 'Possible value trap — cheap for a reason';
    else if (mos < -20) verdict = 'Expensive — wait for a better price';
    else verdict = 'Neutral — no edge on valuation';
  }
  const buyBelow = fairValue ? round(fairValue * 0.75) : null; // 25% margin of safety
  return { items, quality, value, growth, total, fairValue, fairRange: fvSorted.length ? [fvSorted[0], last(fvSorted)] : null, methods: fv, marginOfSafety: mos, buyBelow, verdict };
}
export function cagr(series) {
  // series: oldest→newest positive values
  const s = series.filter((x) => Number.isFinite(x));
  if (s.length < 2 || s[0] <= 0 || last(s) <= 0) return null;
  return (last(s) / s[0]) ** (1 / (s.length - 1)) - 1;
}

// ───────────────────────── one-call technical summary ─────────────────────────
export function technicalSummary(bars) {
  const c = bars.map((b) => b.close), i = c.length - 1;
  const s20 = sma(c, 20), s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c), m = macd(c), a = atr(bars), ad = adx(bars), bb = bollinger(c);
  const signals = [];
  const sig = (name, val, bull, bear) => signals.push({ name, value: val, view: bull ? 'Bullish' : bear ? 'Bearish' : 'Neutral' });
  sig('Price vs 20 SMA', round(s20[i]), c[i] > s20[i], c[i] < s20[i]);
  sig('Price vs 50 SMA', round(s50[i]), c[i] > s50[i], c[i] < s50[i]);
  if (s200[i] !== null) sig('Price vs 200 SMA', round(s200[i]), c[i] > s200[i], c[i] < s200[i]);
  sig('RSI(14)', round(r[i], 1), r[i] > 55 && r[i] < 75, r[i] < 45);
  sig('MACD histogram', round(m.hist[i], 3), m.hist[i] > 0 && m.hist[i] > m.hist[i - 1], m.hist[i] < 0 && m.hist[i] < m.hist[i - 1]);
  sig('ADX(14)', round(ad[i], 1), false, false);
  const bbPos = (c[i] - bb.lower[i]) / (bb.upper[i] - bb.lower[i]);
  sig('Bollinger %B', round(bbPos, 2), bbPos > 0.5 && bbPos < 1, bbPos < 0.2);
  const bulls = signals.filter((s) => s.view === 'Bullish').length, bears = signals.filter((s) => s.view === 'Bearish').length;
  const chg = (n) => (c.length > n ? round((c[i] / c[i - n] - 1) * 100, 1) : null);
  return {
    price: c[i], atr: round(a[i]), atrPct: round((a[i] / c[i]) * 100, 2), adx: round(ad[i], 1), rsi: round(r[i], 1),
    perf: { '1W': chg(5), '1M': chg(21), '3M': chg(63), '6M': chg(126), '1Y': chg(252) },
    high52: Math.max(...bars.slice(-252).map((b) => b.high)), low52: Math.min(...bars.slice(-252).map((b) => b.low)),
    signals, rating: bulls - bears >= 3 ? 'Strong Buy-side' : bulls > bears ? 'Buy-side' : bears - bulls >= 3 ? 'Strong Sell-side' : bears > bulls ? 'Sell-side' : 'Neutral',
    bulls, bears,
  };
}

// Long-horizon simulation for investors. Bootstraps annualized returns from daily history, but
// shrinks the historical drift toward a long-run equity assumption (CMA) because 1–5y of data
// badly overstates/understates drift. Returns percentiles of the ending value of `amount`.
export function longTermSim(bars, { years = 10, paths = 4000, amount = 10000, cma = 0.08, shrink = 0.5, seed = 11 } = {}) {
  const r = logReturns(bars.map((b) => b.close));
  if (r.length < 60) return null;
  const histMu = mean(r) * 252, sig = std(r) * Math.sqrt(252);
  const mu = shrink * Math.log(1 + cma) + (1 - shrink) * histMu;
  const rand = rng(seed);
  const ends = [];
  for (let p = 0; p < paths; p++) {
    let lg = 0;
    for (let y = 0; y < years; y++) lg += mu + sig * gauss(rand); // mu is a log drift
    ends.push(amount * Math.exp(lg));
  }
  ends.sort((a, b) => a - b);
  const cagrOf = (v) => round(((v / amount) ** (1 / years) - 1) * 100, 1);
  const q = (p) => percentile(ends, p);
  return {
    years, amount, histCagr: round((Math.exp(histMu) - 1) * 100, 1), usedCagr: round((Math.exp(mu) - 1) * 100, 1), vol: round(sig * 100, 1),
    p10: round(q(0.1), 0), p50: round(q(0.5), 0), p90: round(q(0.9), 0),
    cagrP10: cagrOf(q(0.1)), cagrP50: cagrOf(q(0.5)), cagrP90: cagrOf(q(0.9)),
    probLoss: round(ends.filter((x) => x < amount).length / paths, 3),
  };
}
