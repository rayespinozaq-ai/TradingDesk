import * as A from './analytics.js';
import * as D from './data.js';

const LC = window.LightweightCharts;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ───────── prefs ─────────
const DEFAULT_PREFS = { account: 25000, riskPct: 1, dayRiskPct: 0.5, maxPos: 25, regimeScale: true, watchlist: 'SPY,QQQ,AAPL,MSFT,NVDA,AMZN,GOOGL,META,AVGO,AMD,JPM,V,COST,LLY,XOM,CAT' };
const prefs = { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem('td.prefs') || '{}') };
const savePrefs = () => localStorage.setItem('td.prefs', JSON.stringify(prefs));

const state = { symbol: 'SPY', bars: [], charts: {}, regime: null, plan: null, asOf: '' };

// ───────── formatting ─────────
const f2 = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(+x) ? '—' : (+x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const money = (x, d = 0) => (Number.isFinite(+x) ? '$' + f2(x, d) : '—');
const pct = (x, d = 1) => (Number.isFinite(+x) ? `<span class="${x >= 0 ? 'up' : 'down'}">${x >= 0 ? '+' : ''}${f2(x, d)}%</span>` : '—');
const big = (x) => !Number.isFinite(+x) ? '—' : x >= 1e12 ? '$' + f2(x / 1e12) + 'T' : x >= 1e9 ? '$' + f2(x / 1e9) + 'B' : x >= 1e6 ? '$' + f2(x / 1e6) + 'M' : money(x);
const dateOf = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const pill = (view) => `<span class="pill ${/Buy|Bull|Risk-On/.test(view) ? 'bull' : /Sell|Bear|Risk-Off/.test(view) ? 'bear' : 'neu'}">${view}</span>`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showError(msg) { const e = $('#errorBar'); if (!msg) return e.classList.add('hidden'); e.textContent = '⚠ ' + msg; e.classList.remove('hidden'); }
function setSourceBadge() {
  const live = D.isLive();
  const b = $('#sourceBadge');
  b.className = 'badge ' + (live ? 'live' : 'demo');
  b.textContent = (live ? '● LIVE · ' : '● ') + D.providerLabel();
  $('#demoBanner').classList.toggle('hidden', live);
}
function setAsOf(text) { state.asOf = text; $('#asOf').textContent = `· Data: ${D.providerLabel()} · as of ${text}`; }

// ───────── charts ─────────
const THEME = {
  layout: { background: { color: '#121722' }, textColor: '#7d8aa5', fontFamily: 'Inter, sans-serif' },
  grid: { vertLines: { color: '#182032' }, horzLines: { color: '#182032' } },
  rightPriceScale: { borderColor: '#232b3d' }, timeScale: { borderColor: '#232b3d', rightOffset: 4 },
  crosshair: { mode: 0 }, autoSize: true,
};
function newChart(id, extra = {}) {
  if (state.charts[id]) { state.charts[id].remove(); delete state.charts[id]; }
  const c = LC.createChart(document.getElementById(id), { ...THEME, ...extra });
  state.charts[id] = c;
  return c;
}
const line = (chart, color, width = 1, style = 0, title = '') => chart.addLineSeries({ color, lineWidth: width, lineStyle: style, priceLineVisible: false, lastValueVisible: !!title, title, crosshairMarkerVisible: false });
const series = (bars, vals) => bars.map((b, i) => (vals[i] === null || vals[i] === undefined ? { time: b.time } : { time: b.time, value: vals[i] }));
function futureTimes(lastTime, n) {
  const out = []; let t = lastTime;
  while (out.length < n) { t += 86400; const d = new Date(t * 1000).getUTCDay(); if (d !== 0 && d !== 6) out.push(t); }
  return out;
}
function syncCharts(master, others) {
  master.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r) others.forEach((o) => o.timeScale().setVisibleLogicalRange(r)); });
}

// ───────── regime (SPY) ─────────
async function ensureRegime() {
  if (state.regime) return state.regime;
  try { state.regime = A.regime(await D.getDaily('SPY', 2)); } catch { state.regime = { label: 'Unknown', riskMultiplier: 1, notes: [] }; }
  return state.regime;
}
const regimeMult = () => (prefs.regimeScale && state.regime ? state.regime.riskMultiplier : 1);

// ═════════ CHART DESK ═════════
async function loadDesk(symbol = state.symbol) {
  state.symbol = symbol.toUpperCase();
  $('#symInput').value = state.symbol;
  showError('');
  try {
    const years = +$('#rangeSel').value;
    const [bars] = await Promise.all([D.getDaily(state.symbol, Math.max(years, 1.2)), prefs.regimeScale ? ensureRegime() : null]);
    if (bars.length < 60) throw new Error(`Only ${bars.length} bars returned for ${state.symbol} — need 60+ for analysis.`);
    state.bars = bars;
    setAsOf(dateOf(bars.at(-1).time) + ' close');
    renderQuote(bars);
    const setups = A.detectSetups(bars, { account: prefs.account, riskPct: prefs.riskPct, maxPositionPct: prefs.maxPos, regimeMultiplier: regimeMult() });
    state.setups = setups;
    state.plan = setups[0] || null;
    renderTech(bars);
    renderSetups(bars, setups);
    renderLevels(bars);
    drawDesk();
  } catch (e) { showError(`${state.symbol}: ${e.message}`); }
}

function renderQuote(bars) {
  const a = bars.at(-1), b = bars.at(-2);
  const chg = ((a.close - b.close) / b.close) * 100;
  const t = A.technicalSummary(bars);
  $('#quoteStrip').innerHTML = `<span class="sym">${esc(state.symbol)}</span><span class="px">${f2(a.close)}</span> ${pct(chg, 2)}
    <span class="kv">O <b>${f2(a.open)}</b> H <b>${f2(a.high)}</b> L <b>${f2(a.low)}</b></span>
    <span class="kv">Vol <b>${(a.volume / 1e6).toFixed(2)}M</b></span>
    <span class="kv">52w <b>${f2(t.low52)} – ${f2(t.high52)}</b></span>
    <span class="kv">ATR <b>${f2(t.atr)} (${t.atrPct}%)</b></span>
    <span class="kv">as of <b>${dateOf(a.time)}</b></span>`;
}

function drawDesk() {
  const bars = state.bars; if (!bars.length) return;
  const years = +$('#rangeSel').value;
  const cutoff = bars.at(-1).time - years * 365.25 * 86400;
  const c = bars.map((b) => b.close);
  const main = newChart('mainChart');
  const candles = main.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false, wickUpColor: '#22c55e', wickDownColor: '#ef4444' });
  candles.setData(bars);
  const vol = main.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vol.setData(bars.map((b, i) => ({ time: b.time, value: b.volume, color: i && b.close >= bars[i - 1].close ? 'rgba(34,197,94,.35)' : 'rgba(239,68,68,.35)' })));

  if ($('#tSma').checked) {
    line(main, '#f59e0b', 1).setData(series(bars, A.sma(c, 20)));
    line(main, '#2f81f7', 2).setData(series(bars, A.sma(c, 50)));
    line(main, '#a78bfa', 2).setData(series(bars, A.sma(c, 200)));
  }
  if ($('#tBB').checked) {
    const bb = A.bollinger(c);
    line(main, 'rgba(148,163,184,.6)', 1, 2).setData(series(bars, bb.upper));
    line(main, 'rgba(148,163,184,.6)', 1, 2).setData(series(bars, bb.lower));
  }
  if ($('#tLevels').checked) {
    for (const l of A.keyLevels(bars)) candles.createPriceLine({ price: l.price, color: l.type === 'resistance' ? 'rgba(239,68,68,.55)' : 'rgba(34,197,94,.55)', lineWidth: 1, lineStyle: 1, axisLabelVisible: false, title: `${l.type === 'resistance' ? 'R' : 'S'} ×${l.touches}` });
  }
  if ($('#tPlan').checked && state.plan) {
    const p = state.plan;
    candles.createPriceLine({ price: p.entry, color: '#2f81f7', lineWidth: 2, title: `ENTRY ${p.side}` });
    candles.createPriceLine({ price: p.stop, color: '#ef4444', lineWidth: 2, title: 'STOP' });
    candles.createPriceLine({ price: p.target1, color: '#22c55e', lineWidth: 1, lineStyle: 2, title: 'T1 2R' });
    candles.createPriceLine({ price: p.target2, color: '#22c55e', lineWidth: 1, lineStyle: 2, title: 'T2 3R' });
  }
  const H = +$('#fcH').value;
  const fut = futureTimes(bars.at(-1).time, H);
  const fc = A.ensembleForecast(bars, H);
  state.forecast = fc;
  if ($('#tFc').checked) {
    const s0 = bars.at(-1).close, t0 = bars.at(-1).time;
    const mk = (key) => [{ time: t0, value: s0 }, ...fc.monteCarlo.cone.map((x, i) => ({ time: fut[i], value: x[key] }))];
    line(main, 'rgba(34,211,238,.35)', 1, 2).setData(mk('p5'));
    line(main, 'rgba(34,211,238,.6)', 1, 0).setData(mk('p25'));
    line(main, '#22d3ee', 2, 2, `P50 ${H}d`).setData(mk('p50'));
    line(main, 'rgba(34,211,238,.6)', 1, 0).setData(mk('p75'));
    line(main, 'rgba(34,211,238,.35)', 1, 2).setData(mk('p95'));
    line(main, '#f472b6', 1, 1, 'Holt').setData([{ time: t0, value: s0 }, ...fc.holt.forecast.map((x, i) => ({ time: fut[i], value: x.mid }))]);
  }
  if ($('#tReg').checked) {
    const n = Math.min(250, bars.length);
    const rc = A.regressionChannel(bars, n, 2, H);
    const times = [...bars.slice(-n).map((b) => b.time), ...fut];
    ['mid', 'upper', 'lower'].forEach((k) => line(main, k === 'mid' ? '#eab308' : 'rgba(234,179,8,.5)', 1, k === 'mid' ? 0 : 2).setData(rc.points.map((p, i) => ({ time: times[i], value: p[k] }))));
  }
  if (state.plan && $('#tPlan').checked) candles.setMarkers([{ time: bars.at(-1).time, position: state.plan.side === 'long' ? 'belowBar' : 'aboveBar', color: '#2f81f7', shape: state.plan.side === 'long' ? 'arrowUp' : 'arrowDown', text: state.plan.name }]);

  // RSI & MACD
  const rsiC = newChart('rsiChart', { timeScale: { visible: false, rightOffset: 4 } });
  const pad = ($('#tFc').checked || $('#tReg').checked) ? fut.map((t) => ({ time: t })) : [];
  const rs = line(rsiC, '#a78bfa', 1, 0, 'RSI'); rs.setData([...series(bars, A.rsi(c)), ...pad]);
  rs.createPriceLine({ price: 70, color: 'rgba(239,68,68,.5)', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  rs.createPriceLine({ price: 30, color: 'rgba(34,197,94,.5)', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  const m = A.macd(c);
  const mC = newChart('macdChart', { timeScale: { visible: false, rightOffset: 4 } });
  mC.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false }).setData(bars.map((b, i) => (m.hist[i] === null ? { time: b.time } : { time: b.time, value: m.hist[i], color: m.hist[i] >= 0 ? 'rgba(34,197,94,.6)' : 'rgba(239,68,68,.6)' })));
  line(mC, '#2f81f7', 1).setData([...series(bars, m.line), ...pad]);
  line(mC, '#f59e0b', 1).setData(series(bars, m.signal));
  syncCharts(main, [rsiC, mC]);
  const fromIdx = bars.findIndex((b) => b.time >= cutoff);
  main.timeScale().setVisibleLogicalRange({ from: Math.max(0, fromIdx), to: bars.length + ($('#tFc').checked ? H : 0) + 3 });
  renderForecast(fc);
}

function renderTech(bars) {
  const t = A.technicalSummary(bars);
  $('#techCard').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">${pill(t.rating)}<span class="muted">${t.bulls} bull · ${t.bears} bear signals</span></div>
    <table><tr>${Object.keys(t.perf).map((k) => `<th class="n">${k}</th>`).join('')}</tr><tr>${Object.values(t.perf).map((v) => `<td class="n">${pct(v)}</td>`).join('')}</tr></table>
    <table class="kvt" style="margin-top:8px">${t.signals.map((s) => `<tr><td>${s.name}</td><td>${f2(s.value)} ${s.view !== 'Neutral' ? pill(s.view) : ''}</td></tr>`).join('')}</table>
    ${state.regime && prefs.regimeScale ? `<div class="muted" style="margin-top:6px">Market regime (SPY): ${pill(state.regime.label)} → position risk ×${state.regime.riskMultiplier}</div>` : ''}`;
}

function setupHTML(s, bars, idx) {
  const mc = A.monteCarlo(bars, { horizon: 20, paths: 2000, target: s.target1, stop: s.stop, seed: 3 + idx });
  return `<div class="setup">
    <div class="hd"><span>${s.side === 'long' ? '▲' : '▼'} ${s.name}</span><span class="pill ${s.grade}">${s.grade} · ${s.score}</span></div>
    <div class="plan">
      <div><span>Entry</span><b>${f2(s.entry)}</b></div><div><span>Stop</span><b class="down">${f2(s.stop)}</b></div><div><span>Target 1 (2R)</span><b class="up">${f2(s.target1)}</b></div>
      <div><span>Shares</span><b>${s.size.shares}</b></div><div><span>Max loss</span><b class="down">${money(s.size.maxLoss)}</b></div><div><span>Target 2 (3R)</span><b class="up">${f2(s.target2)}</b></div>
      <div><span>Position</span><b>${money(s.size.positionValue)}</b></div><div><span>% acct</span><b>${s.size.pctOfAccount}%</b></div><div><span>P(T1 before stop)</span><b>${Math.round(mc.hitTargetFirst * 100)}%</b></div>
    </div>
    <ul class="checks">${s.checks.map((c) => `<li class="${c.pass ? '' : 'fail'}">${c.rule}${c.detail ? ` <span class="muted">(${c.detail})</span>` : ''}</li>`).join('')}</ul>
    <div class="thesis">${s.thesis}</div>
    <div class="thesis">Invalidation: ${s.invalidation}. Sized at ${prefs.riskPct}% risk${regimeMult() !== 1 ? ` × ${regimeMult()} regime` : ''}, capped by ${s.size.cappedBy}. Monte Carlo (20d bootstrap): ${Math.round(mc.hitTargetFirst * 100)}% T1 first · ${Math.round(mc.hitStopFirst * 100)}% stop first · ${Math.round(mc.neither * 100)}% neither.</div>
    <div style="display:flex;gap:6px;margin-top:6px"><button class="sm" data-plan="${idx}">Show on chart</button><button class="sm ghost" data-log="${idx}">Log to journal</button></div>
  </div>`;
}
function renderSetups(bars, setups) {
  if (!setups.length) {
    $('#setupCard').innerHTML = `<div class="muted">No setup qualifies today. No trade is a valid position — wait for price to reach a level below, or a breakout above.</div>`;
    return;
  }
  $('#setupCard').innerHTML = setups.map((s, i) => setupHTML(s, bars, i)).join('') + `<div class="muted">Plans are conditional: they trigger only if price trades through the entry. Grade A = all rules pass.</div>`;
  $$('#setupCard [data-plan]').forEach((b) => b.onclick = () => { state.plan = setups[+b.dataset.plan]; $('#tPlan').checked = true; drawDesk(); });
  $$('#setupCard [data-log]').forEach((b) => b.onclick = () => prefillJournal(setups[+b.dataset.log]));
}
function renderForecast(fc) {
  const H = fc.horizon, end = fc.monteCarlo.cone.at(-1);
  $('#fcCard').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center">${pill(fc.bias)}<span class="muted">${fc.agreement} · ${H} trading days</span></div>
    <table class="kvt" style="margin-top:8px">
      <tr><td>Blended target</td><td>${f2(fc.targets.blended)} (${pct(fc.expectedChangePct)})</td></tr>
      <tr><td>Monte Carlo median</td><td>${f2(fc.targets.monteCarloMedian)}</td></tr>
      <tr><td>MC 90% range (P5–P95)</td><td>${f2(end.p5)} – ${f2(end.p95)}</td></tr>
      <tr><td>MC 50% range (P25–P75)</td><td>${f2(end.p25)} – ${f2(end.p75)}</td></tr>
      <tr><td>P(higher in ${H}d)</td><td>${Math.round(fc.monteCarlo.probUp * 100)}%</td></tr>
      <tr><td>95% VaR (${H}d)</td><td class="down">${f2(fc.monteCarlo.var95)}%</td></tr>
      <tr><td>Regression trend (1y)</td><td>${pct(fc.regression.slopeAnnualPct)}/yr · R² ${fc.regression.r2}</td></tr>
      <tr><td>Stretch vs trend (z)</td><td>${fc.regression.zScore}σ</td></tr>
      <tr><td>Holt (α ${fc.holt.alpha}, β ${fc.holt.beta})</td><td>${f2(fc.targets.holt)}</td></tr>
    </table>
    <div class="legend-row"><span><i style="background:#22d3ee"></i>MC median &amp; P25–P75 / P5–P95</span><span><i style="background:#f472b6"></i>Holt</span><span><i style="background:#eab308"></i>Regression ±2σ</span></div>
    <div class="muted" style="margin-top:6px">Models describe the distribution implied by this stock's own recent returns. They are probabilities, not predictions; earnings and macro events can break them.</div>`;
}
function renderLevels(bars) {
  const px = bars.at(-1).close;
  const lv = A.keyLevels(bars);
  $('#levelCard').innerHTML = lv.length ? `<table><tr><th>Type</th><th class="n">Price</th><th class="n">Dist</th><th class="n">Touches</th></tr>${lv.map((l) => `<tr><td class="${l.type === 'resistance' ? 'down' : 'up'}">${l.type}</td><td class="n">${f2(l.price)}</td><td class="n">${pct(((l.price - px) / px) * 100)}</td><td class="n">${l.touches}</td></tr>`).join('')}</table>` : '<span class="muted">Not enough pivots.</span>';
}

// ═════════ MARKET ═════════
const INDEXES = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['IWM', 'Russell 2000'], ['DIA', 'Dow 30']];
const SECTORS = [['XLK', 'Technology'], ['XLF', 'Financials'], ['XLV', 'Health Care'], ['XLY', 'Cons. Discretionary'], ['XLP', 'Cons. Staples'], ['XLE', 'Energy'], ['XLI', 'Industrials'], ['XLU', 'Utilities'], ['XLB', 'Materials'], ['XLRE', 'Real Estate'], ['XLC', 'Communication']];
async function loadMarket() {
  showError('');
  $('#regimeCards').innerHTML = '<div class="muted">Loading…</div>';
  try {
    const idx = await Promise.all(INDEXES.map(async ([s, n]) => ({ s, n, bars: await D.getDaily(s, 2) })));
    state.regime = A.regime(idx[0].bars);
    setAsOf(dateOf(idx[0].bars.at(-1).time) + ' close');
    $('#regimeCards').innerHTML = idx.map(({ s, n, bars }) => {
      const r = A.regime(bars), t = A.technicalSummary(bars);
      return `<div class="stat"><div class="k">${s} · ${n}</div><div class="v">${f2(bars.at(-1).close)}</div>
        <div class="s">${pill(r.label)} score ${r.score} · 1M ${pct(t.perf['1M'])} · 3M ${pct(t.perf['3M'])}</div>
        <div class="s">Vol ${r.vol20 ?? '—'}% (${r.volPct ?? '—'}th pct) · ${r.ddFromHigh ?? '—'}% from high</div></div>`;
    }).join('');
    const spy = idx[0].bars, spy3 = spy.at(-1).close / spy.at(-64).close - 1;
    const rows = [];
    for (const [s, n] of SECTORS) {
      try {
        const b = await D.getDaily(s, 1.2), c = b.map((x) => x.close), i = c.length - 1;
        const r = (k) => (c.length > k ? (c[i] / c[i - k] - 1) * 100 : null);
        const s50 = A.sma(c, 50)[i], s200 = A.sma(c, 200)[i];
        rows.push({ s, n, px: c[i], m1: r(21), m3: r(63), m6: r(126), rs: (r(63) ?? 0) - spy3 * 100, trend: c[i] > s50 && (s200 === null || s50 > s200) ? 'Uptrend' : c[i] < s50 && (s200 === null || s50 < s200) ? 'Downtrend' : 'Mixed' });
      } catch (e) { rows.push({ s, n, err: e.message }); }
    }
    rows.sort((a, b) => (b.m3 ?? -1e9) - (a.m3 ?? -1e9));
    $('#sectorTable').innerHTML = `<table><tr><th>#</th><th>ETF</th><th>Sector</th><th class="n">Price</th><th class="n">1M</th><th class="n">3M</th><th class="n">6M</th><th class="n">RS vs SPY (3M)</th><th>Trend</th></tr>
      ${rows.map((r, i) => r.err ? `<tr><td>${i + 1}</td><td>${r.s}</td><td colspan="7" class="muted">${esc(r.err)}</td></tr>` : `<tr class="click" data-sym="${r.s}"><td>${i + 1}</td><td><b>${r.s}</b></td><td>${r.n}</td><td class="n">${f2(r.px)}</td><td class="n">${pct(r.m1)}</td><td class="n">${pct(r.m3)}</td><td class="n">${pct(r.m6)}</td><td class="n">${pct(r.rs)}</td><td>${pill(r.trend === 'Uptrend' ? 'Bullish' : r.trend === 'Downtrend' ? 'Bearish' : 'Neutral')}</td></tr>`).join('')}</table>`;
    $$('#sectorTable tr[data-sym]').forEach((tr) => tr.onclick = () => openOnDesk(tr.dataset.sym));
    const R = state.regime;
    $('#regimeNote').innerHTML = `<b>Desk read (SPY): ${R.label}.</b> ${R.notes.join(' · ')}. Playbook → ${R.label === 'Risk-On' ? 'full risk; favor breakouts and pullbacks in leading sectors.' : R.label === 'Neutral' ? 'half risk; take only A-grade setups, take profits faster.' : 'quarter risk or cash; avoid new breakout longs, favor long-term accumulation at bargain prices.'} Risk scaling ${prefs.regimeScale ? 'is ON' : 'is OFF'} (Settings).`;
  } catch (e) { showError('Market: ' + e.message); }
}

// ═════════ SCANNER ═════════
async function runScan() {
  showError('');
  const syms = $('#watchlist').value.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
  prefs.watchlist = syms.join(','); savePrefs();
  if (prefs.regimeScale) await ensureRegime();
  const filt = $('#scanFilter').value;
  const rows = [];
  let done = 0;
  const work = syms.slice();
  const worker = async () => {
    while (work.length) {
      const s = work.shift();
      try {
        const bars = await D.getDaily(s, 1.5);
        const t = A.technicalSummary(bars);
        const setups = A.detectSetups(bars, { account: prefs.account, riskPct: prefs.riskPct, maxPositionPct: prefs.maxPos, regimeMultiplier: regimeMult() });
        const c = bars.map((b) => b.close), i = c.length - 1;
        const trend = c[i] > A.sma(c, 50)[i] ? (A.sma(c, 200)[i] && A.sma(c, 50)[i] > A.sma(c, 200)[i] ? 'Uptrend' : 'Mixed') : 'Downtrend';
        const best = setups.find((x) => filt === 'all' || (filt === 'A' && x.grade === 'A') || (filt === 'AB' && 'AB'.includes(x.grade)) || (filt === 'long' && x.side === 'long'));
        const mc = best ? A.monteCarlo(bars, { horizon: 20, paths: 1500, target: best.target1, stop: best.stop }) : null;
        rows.push({ s, px: c[i], t, trend, best, mc, asOf: dateOf(bars.at(-1).time) });
      } catch (e) { rows.push({ s, err: e.message }); }
      $('#scanStatus').textContent = `Scanned ${++done}/${syms.length}…`;
    }
  };
  await Promise.all(Array.from({ length: D.settings.provider === 'av' ? 1 : 4 }, worker));
  rows.sort((a, b) => (b.best?.score ?? -1) - (a.best?.score ?? -1) || (b.t?.perf['3M'] ?? 0) - (a.t?.perf['3M'] ?? 0));
  const withSetup = rows.filter((r) => r.best).length;
  $('#scanStatus').textContent = `${withSetup} of ${syms.length} symbols have a qualifying setup · data as of ${rows.find((r) => r.asOf)?.asOf || '—'} · risk ${prefs.riskPct}%${regimeMult() !== 1 ? ` × ${regimeMult()} (regime)` : ''} of ${money(prefs.account)}`;
  $('#scanTable').innerHTML = `<table><tr><th>Symbol</th><th class="n">Price</th><th class="n">1M</th><th class="n">3M</th><th class="n">RSI</th><th class="n">ATR%</th><th>Trend</th><th>Rating</th><th>Setup</th><th>Grade</th><th class="n">Entry</th><th class="n">Stop</th><th class="n">Target 2R</th><th class="n">Shares</th><th class="n">Max loss</th><th class="n">P(T1 first)</th></tr>
    ${rows.map((r) => r.err ? `<tr><td><b>${r.s}</b></td><td colspan="15" class="muted">${esc(r.err)}</td></tr>` : `<tr class="click" data-sym="${r.s}">
      <td><b>${r.s}</b></td><td class="n">${f2(r.px)}</td><td class="n">${pct(r.t.perf['1M'])}</td><td class="n">${pct(r.t.perf['3M'])}</td><td class="n">${f2(r.t.rsi, 0)}</td><td class="n">${f2(r.t.atrPct)}</td>
      <td>${pill(r.trend === 'Uptrend' ? 'Bullish' : r.trend === 'Downtrend' ? 'Bearish' : 'Neutral')}</td><td>${pill(r.t.rating)}</td>
      ${r.best ? `<td>${r.best.side === 'long' ? '▲' : '▼'} ${r.best.name}</td><td><span class="pill ${r.best.grade}">${r.best.grade}</span></td><td class="n">${f2(r.best.entry)}</td><td class="n down">${f2(r.best.stop)}</td><td class="n up">${f2(r.best.target1)}</td><td class="n">${r.best.size.shares}</td><td class="n down">${money(r.best.size.maxLoss)}</td><td class="n">${Math.round(r.mc.hitTargetFirst * 100)}%</td>` : '<td colspan="8" class="muted">no setup — watch</td>'}
    </tr>`).join('')}</table>`;
  $$('#scanTable tr[data-sym]').forEach((tr) => tr.onclick = () => openOnDesk(tr.dataset.sym));
}

// ═════════ DAY TRADE ═════════
async function loadDay() {
  showError('');
  try {
    const intr = await D.getIntraday(state.symbol, '5min');
    if (!intr.length) throw new Error('No intraday bars (market closed or plan limit).');
    const orb = A.openingRange(intr, +$('#orMin').value, { account: prefs.account, riskPct: prefs.dayRiskPct, maxPositionPct: 100 });
    const ch = newChart('dayChart', { timeScale: { ...THEME.timeScale, timeVisible: true, secondsVisible: false } });
    const cs = ch.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false, wickUpColor: '#22c55e', wickDownColor: '#ef4444' });
    cs.setData(intr);
    const v = ch.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    v.setData(intr.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? 'rgba(34,197,94,.35)' : 'rgba(239,68,68,.35)' })));
    const vw = A.vwap(intr);
    line(ch, '#f59e0b', 2, 0, 'VWAP').setData(intr.map((b, i) => ({ time: b.time, value: vw[i] })));
    if (orb) {
      cs.createPriceLine({ price: orb.orHigh, color: '#22c55e', lineWidth: 2, title: 'OR high' });
      cs.createPriceLine({ price: orb.orLow, color: '#ef4444', lineWidth: 2, title: 'OR low' });
      const p = orb.bias === 'short-break' ? orb.short : orb.long;
      cs.createPriceLine({ price: p.target1, color: 'rgba(34,197,94,.6)', lineStyle: 2, lineWidth: 1, title: `${p.side} T1` });
      cs.createPriceLine({ price: p.stop, color: 'rgba(239,68,68,.6)', lineStyle: 2, lineWidth: 1, title: `${p.side} stop` });
    }
    const sessStart = intr.findIndex((b) => dateOf(b.time) === orb?.session);
    ch.timeScale().setVisibleLogicalRange({ from: Math.max(0, sessStart - 20), to: intr.length + 3 });
    setAsOf(new Date(intr.at(-1).time * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' ET');
    const planRow = (p, label) => `<div class="setup"><div class="hd"><span>${label}</span></div><div class="plan">
      <div><span>Entry</span><b>${f2(p.entry)}</b></div><div><span>Stop</span><b class="down">${f2(p.stop)}</b></div><div><span>T1 (1× OR)</span><b class="up">${f2(p.target1)}</b></div>
      <div><span>Shares</span><b>${p.size.shares}</b></div><div><span>Max loss</span><b class="down">${money(p.size.maxLoss)}</b></div><div><span>T2 (2× OR)</span><b class="up">${f2(p.target2)}</b></div></div></div>`;
    $('#orbCard').innerHTML = orb ? `<table class="kvt"><tr><td>Session</td><td>${orb.session}</td></tr><tr><td>Opening range</td><td>${f2(orb.orLow)} – ${f2(orb.orHigh)}</td></tr><tr><td>VWAP</td><td>${f2(orb.vwap)}</td></tr><tr><td>Last</td><td>${f2(orb.price)} ${orb.aboveVwap ? pill('Bullish') : pill('Bearish')} vs VWAP</td></tr><tr><td>State</td><td>${orb.bias}</td></tr></table>
      ${orb.aboveVwap ? planRow(orb.long, '▲ Long ORB (VWAP agrees)') + planRow(orb.short, '▼ Short ORB (against VWAP — lower quality)') : planRow(orb.short, '▼ Short ORB (VWAP agrees)') + planRow(orb.long, '▲ Long ORB (against VWAP — lower quality)')}
      <div class="muted">Sized at ${prefs.dayRiskPct}% day-trade risk of ${money(prefs.account)}.</div>` : '<span class="muted">Not enough bars in the current session.</span>';
  } catch (e) { showError('Intraday: ' + e.message); }
}

// ═════════ VALUE ═════════
async function loadValue() {
  showError('');
  $('#valueTop').innerHTML = '<div class="muted">Loading fundamentals…</div>';
  try {
    const [f, bars] = await Promise.all([D.getFundamentals(state.symbol), D.getDaily(state.symbol, 5)]);
    const v = A.valueAnalysis(f);
    setAsOf(`${f.asOf} (${f.source})`);
    const scoreBox = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="gauge" style="color:${val === null ? '#7d8aa5' : val >= 65 ? '#22c55e' : val >= 40 ? '#f59e0b' : '#ef4444'}">${val ?? '—'}</div><div class="bar"><i style="width:${val ?? 0}%;background:${val >= 65 ? '#22c55e' : val >= 40 ? '#f59e0b' : '#ef4444'}"></i></div><div class="s">${sub}</div></div>`;
    $('#valueTop').innerHTML = `<div class="stat"><div class="k">${esc(f.name)}</div><div class="v">${f2(f.price)}</div><div class="s">${esc(f.sector || '')} · ${big(f.marketCap)} · β ${f2(f.beta)}</div><div class="s">as of ${f.asOf} · ${f.source}</div></div>
      ${scoreBox('Composite', v.total, esc(v.verdict))}${scoreBox('Quality', v.quality, 'ROIC, margins, balance sheet, F-score')}${scoreBox('Value', v.value, 'P/E, EV/EBITDA, FCF yield')}${scoreBox('Growth', v.growth, 'Revenue / EPS / FCF CAGR')}
      <div class="stat"><div class="k">Fair value · margin of safety</div><div class="v">${f2(v.fairValue)}</div><div class="s">${v.marginOfSafety !== null ? pct(v.marginOfSafety) + ' upside to fair value' : '—'}</div><div class="s">Buy-below (25% MoS): <b class="up">${f2(v.buyBelow)}</b></div></div>`;
    // fair value bar
    const pts = [f.price, v.fairValue, v.buyBelow, ...v.methods.map((m) => m.value)].filter((x) => x > 0);
    const lo = Math.min(...pts) * 0.9, hi = Math.max(...pts) * 1.08, pos = (x) => ((x - lo) / (hi - lo)) * 100;
    $('#fvCard').innerHTML = v.methods.length ? `<div class="fvbar">
        <span class="mk bb" style="left:${pos(v.buyBelow)}%">Buy-below ${f2(v.buyBelow)}</span>
        <span class="mk px" style="left:${pos(f.price)}%;top:38px">Price ${f2(f.price)}</span>
        <span class="mk fv" style="left:${pos(v.fairValue)}%">Fair ${f2(v.fairValue)}</span></div>
      <table style="margin-top:34px"><tr><th>Method</th><th class="n">Value</th><th class="n">vs price</th><th class="n">Weight</th></tr>${v.methods.map((m) => `<tr><td>${m.method}</td><td class="n">${f2(m.value)}</td><td class="n">${pct((m.value / f.price - 1) * 100)}</td><td class="n">${Math.round(m.weight * 100)}%</td></tr>`).join('')}</table>
      <div class="muted" style="margin-top:6px">Range ${f2(v.fairRange[0])} – ${f2(v.fairRange[1])}. Weights renormalize over the methods with data. Treat as a range, not a point.</div>` : '<span class="muted">Not enough data to value this security (no positive earnings, FCF or DCF).</span>';
    $('#scoreTable').innerHTML = `<table><tr><th>Group</th><th>Metric</th><th class="n">Value</th><th>Score</th></tr>${v.items.map((i) => `<tr><td class="muted">${i.group}</td><td>${i.name}</td><td class="n">${i.display}</td><td style="width:120px"><div class="bar"><i style="width:${i.score}%;background:${i.score >= 65 ? '#22c55e' : i.score >= 40 ? '#f59e0b' : '#ef4444'}"></i></div></td></tr>`).join('')}</table>`;
    // history
    const hc = newChart('histChart', { rightPriceScale: { borderColor: '#232b3d' } });
    const hist = (f.history || []).filter((h) => h.year);
    if (hist.length) {
      const t = (y) => Math.floor(Date.UTC(+y, 11, 31) / 1000);
      hc.addHistogramSeries({ color: 'rgba(47,129,247,.7)', priceFormat: { type: 'volume' }, title: 'Revenue' }).setData(hist.filter((h) => h.revenue).map((h) => ({ time: t(h.year), value: h.revenue })));
      hc.applyOptions({ leftPriceScale: { visible: true, borderColor: '#232b3d' } });
      hc.addLineSeries({ color: '#22c55e', lineWidth: 2, priceScaleId: 'left', title: 'FCF', priceFormat: { type: 'volume' } }).setData(hist.filter((h) => h.fcf !== null).map((h) => ({ time: t(h.year), value: h.fcf })));
      hc.addLineSeries({ color: '#f59e0b', lineWidth: 2, priceScaleId: 'left', title: 'Net income', priceFormat: { type: 'volume' } }).setData(hist.filter((h) => h.netIncome !== null).map((h) => ({ time: t(h.year), value: h.netIncome })));
      hc.timeScale().fitContent();
    }
    const lt = A.longTermSim(bars, { years: 10 });
    $('#ltSim').innerHTML = lt ? `<table class="kvt"><tr><td>Historical CAGR (${f2(bars.length / 252, 1)}y sample)</td><td>${pct(lt.histCagr)}</td></tr><tr><td>Drift used (50% shrunk to 8% equity CMA)</td><td>${pct(lt.usedCagr)}</td></tr><tr><td>Annual volatility</td><td>${lt.vol}%</td></tr>
      <tr><td>$10,000 → P10 (bad decade)</td><td class="down">${money(lt.p10)} (${lt.cagrP10}%/yr)</td></tr><tr><td>$10,000 → P50 (median)</td><td>${money(lt.p50)} (${lt.cagrP50}%/yr)</td></tr><tr><td>$10,000 → P90 (good decade)</td><td class="up">${money(lt.p90)} (${lt.cagrP90}%/yr)</td></tr><tr><td>P(lose money over 10y)</td><td>${Math.round(lt.probLoss * 100)}%</td></tr></table>
      <div class="muted" style="margin-top:6px">Single-stock risk: size any one name ≤ 5–10% of investable assets. Pre-tax, nominal, before fees.</div>` : '';
  } catch (e) { showError('Fundamentals: ' + e.message); }
}
async function runBargainScreen() {
  const syms = (prefs.watchlist || '').split(',').filter(Boolean);
  if (D.settings.provider === 'fmp' && !confirm(`Bargain screen uses about ${syms.length * 9} FMP API calls (cached for 12–24h). Continue?`)) return;
  const out = [];
  $('#bargainTable').innerHTML = 'Screening…';
  for (const s of syms) {
    try { const f = await D.getFundamentals(s); out.push({ s, f, v: A.valueAnalysis(f) }); }
    catch (e) { out.push({ s, err: e.message }); }
    $('#bargainTable').textContent = `Screening ${out.length}/${syms.length}…`;
  }
  out.sort((a, b) => ((b.v?.quality ?? 0) >= 60) - ((a.v?.quality ?? 0) >= 60) || (b.v?.marginOfSafety ?? -999) - (a.v?.marginOfSafety ?? -999));
  $('#bargainTable').innerHTML = `<table><tr><th>Symbol</th><th>Name</th><th class="n">Price</th><th class="n">Fair value</th><th class="n">MoS</th><th class="n">Buy-below</th><th class="n">Quality</th><th class="n">Value</th><th class="n">Growth</th><th>Verdict</th><th>As of</th></tr>
    ${out.map((r) => r.err ? `<tr><td>${r.s}</td><td colspan="10" class="muted">${esc(r.err)}</td></tr>` : `<tr class="click" data-sym="${r.s}"><td><b>${r.s}</b></td><td>${esc(r.f.name)}</td><td class="n">${f2(r.f.price)}</td><td class="n">${f2(r.v.fairValue)}</td><td class="n">${pct(r.v.marginOfSafety)}</td><td class="n up">${f2(r.v.buyBelow)}</td><td class="n">${r.v.quality ?? '—'}</td><td class="n">${r.v.value ?? '—'}</td><td class="n">${r.v.growth ?? '—'}</td><td>${/BARGAIN/.test(r.v.verdict) ? pill('Bullish') + ' ' : ''}${esc(r.v.verdict)}</td><td class="muted">${r.f.asOf}</td></tr>`).join('')}</table>
    <div class="muted" style="margin-top:6px">BARGAIN = quality ≥ 60 and ≥ 25% below triangulated fair value. Value-trap flag = cheap but quality &lt; 40.</div>`;
  $$('#bargainTable tr[data-sym]').forEach((tr) => tr.onclick = () => { state.symbol = tr.dataset.sym; $('#symInput').value = tr.dataset.sym; loadValue(); window.scrollTo(0, 0); });
}

// ═════════ BACKTEST ═════════
async function runBacktest() {
  showError('');
  try {
    const bars = await D.getDaily(state.symbol, +$('#btYears').value);
    if (bars.length < 260) throw new Error(`Backtest needs ≥260 daily bars; provider returned ${bars.length}.`);
    const opts = { strategy: $('#btStrat').value, rMultiple: +$('#btR').value, atrStop: +$('#btAtr').value, maxHold: +$('#btHold').value };
    const bt = A.backtest(bars, opts), s = bt.stats;
    const bh = (bars.at(-1).close / bars[200].close - 1) * 100;
    const stat = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
    $('#btStats').innerHTML = stat('Trades', s.n, `${dateOf(bars[200].time)} → ${dateOf(bars.at(-1).time)}`) + stat('Win rate', s.winRate + '%', `avg win ${s.avgWin}R · avg loss ${s.avgLoss}R`) + stat('Expectancy', `<span class="${s.expectancy > 0 ? 'up' : 'down'}">${s.expectancy}R</span>`, 'per trade, after 5 bps costs') + stat('Profit factor', s.profitFactor === Infinity ? '∞' : s.profitFactor, `total ${s.totalR}R`) + stat('Max drawdown', s.maxDrawdownR + 'R', `${money(Math.abs(s.maxDrawdownR) * prefs.account * prefs.riskPct / 100)} at ${prefs.riskPct}% risk`) + stat('SQN', s.sqn ?? '—', s.sqn >= 2 ? 'good' : s.sqn >= 1.6 ? 'average' : 'weak / unproven') + stat('Return at your risk', pct(s.totalR * prefs.riskPct), `vs buy & hold ${f2(bh, 1)}%`);
    const ch = newChart('btChart');
    const eqTimes = [bars[200].time, ...bt.trades.map((t) => t.exitTime)];
    line(ch, '#22d3ee', 2, 0, 'Equity R').setData(s.equity.map((v, i) => ({ time: eqTimes[i], value: v })));
    ch.timeScale().fitContent();
    const warn = [];
    if (s.n < 30) warn.push(`only ${s.n} trades — too few to trust (want 30+, ideally 100+ across many symbols)`);
    warn.push('single-symbol, in-sample test: the rules were not tuned on this data, but results still overstate live performance');
    warn.push('fills assume next-bar trigger with 5 bps round-trip costs; gaps through stops are filled at the open');
    if (D.settings.provider === 'av') warn.push('Alpha Vantage free tier returns ~100 bars — use FMP for real history');
    $('#btAudit').innerHTML = `<b>Backtest audit:</b> ${warn.join('; ')}. Validate out-of-sample (different years and symbols) before risking capital.`;
    $('#btTrades').innerHTML = `<table><tr><th>Entry date</th><th>Exit date</th><th class="n">Entry</th><th class="n">Exit</th><th class="n">R</th><th>Exit reason</th><th class="n">Bars</th></tr>${bt.trades.slice().reverse().map((t) => `<tr><td>${dateOf(t.entryTime)}</td><td>${dateOf(t.exitTime)}</td><td class="n">${f2(t.entry)}</td><td class="n">${f2(t.exit)}</td><td class="n ${t.r > 0 ? 'up' : 'down'}">${t.r}</td><td>${t.why}</td><td class="n">${t.bars}</td></tr>`).join('')}</table>`;
    setAsOf(dateOf(bars.at(-1).time) + ' close');
  } catch (e) { showError('Backtest: ' + e.message); }
}

// ═════════ JOURNAL ═════════
const jLoad = () => JSON.parse(localStorage.getItem('td.journal') || '[]');
const jSave = (j) => localStorage.setItem('td.journal', JSON.stringify(j));
const tradeR = (t) => (t.exit === null || t.exit === '' || t.exit === undefined ? null : ((t.side === 'long' ? 1 : -1) * (t.exit - t.entry)) / Math.abs(t.entry - t.stop));
function prefillJournal(s) {
  const f = $('#jForm');
  f.date.value = new Date().toISOString().slice(0, 10); f.symbol.value = state.symbol; f.side.value = s.side; f.setup.value = s.name;
  f.entry.value = s.entry; f.stop.value = s.stop; f.shares.value = s.size.shares; f.exit.value = '';
  switchTab('journal');
}
function renderJournal() {
  const j = jLoad();
  const closed = j.filter((t) => tradeR(t) !== null);
  const rs = closed.map(tradeR);
  const s = A.tradeStats(rs);
  const pnl = closed.reduce((a, t) => a + (t.side === 'long' ? 1 : -1) * (t.exit - t.entry) * t.shares, 0);
  const stat = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
  $('#jStats').innerHTML = stat('Closed trades', s.n, `${j.length - closed.length} open`) + stat('Win rate', s.winRate + '%') + stat('Expectancy', s.expectancy + 'R', `avg win ${s.avgWin}R · loss ${s.avgLoss}R`) + stat('Net P&L', `<span class="${pnl >= 0 ? 'up' : 'down'}">${money(pnl)}</span>`, `${s.totalR}R total`) + stat('Max drawdown', s.maxDrawdownR + 'R') + stat('Profit factor', s.profitFactor === Infinity ? '∞' : s.profitFactor);
  const ch = newChart('jChart');
  if (closed.length) {
    const pts = []; let eq = 0, t0 = 0;
    closed.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((t) => { eq += tradeR(t); let tt = Math.floor(new Date(t.date + 'T00:00:00Z') / 1000); if (tt <= t0) tt = t0 + 60; t0 = tt; pts.push({ time: tt, value: +eq.toFixed(2) }); });
    line(ch, '#22d3ee', 2, 0, 'R').setData(pts); ch.timeScale().fitContent();
  }
  // coach
  const notes = [];
  const broke = closed.filter((t) => t.followed === 'no'), kept = closed.filter((t) => t.followed !== 'no');
  if (closed.length < 20) notes.push(`Sample is ${closed.length} trades — judge the process, not the P&L, until you have 20+.`);
  if (broke.length) notes.push(`Rule breaks: ${broke.length} trades, avg ${f2(A.mean(broke.map(tradeR)))}R vs ${kept.length ? f2(A.mean(kept.map(tradeR))) : '—'}R when you followed the plan.`);
  const bigL = closed.filter((t) => tradeR(t) < -1.2);
  if (bigL.length) notes.push(`${bigL.length} losses exceeded −1.2R — stops are slipping or being moved. Use hard stop orders.`);
  let streak = 0, maxStreak = 0; rs.forEach((r) => { streak = r <= 0 ? streak + 1 : 0; maxStreak = Math.max(maxStreak, streak); });
  if (maxStreak >= 4) notes.push(`Longest losing streak: ${maxStreak}. Pre-commit: after 3 straight losses, cut size in half for the next 5 trades.`);
  const bySetup = {}; closed.forEach((t) => { (bySetup[t.setup || 'untagged'] ||= []).push(tradeR(t)); });
  const setupRows = Object.entries(bySetup).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.length}</td><td class="n">${f2(A.mean(v))}R</td><td class="n">${Math.round((v.filter((x) => x > 0).length / v.length) * 100)}%</td></tr>`).join('');
  $('#jCoach').innerHTML = (notes.length ? `<ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : '<span class="muted">Log trades to get feedback.</span>') + (setupRows ? `<table><tr><th>Setup</th><th class="n">N</th><th class="n">Exp.</th><th class="n">Win%</th></tr>${setupRows}</table>` : '');
  $('#jTable').innerHTML = j.length ? `<table><tr><th>Date</th><th>Symbol</th><th>Side</th><th>Setup</th><th class="n">Entry</th><th class="n">Stop</th><th class="n">Exit</th><th class="n">Shares</th><th class="n">R</th><th class="n">P&amp;L</th><th>Plan</th><th>Notes</th><th></th></tr>
    ${j.map((t, i) => { const r = tradeR(t); return `<tr><td>${t.date}</td><td><b>${esc(t.symbol)}</b></td><td>${t.side}</td><td>${esc(t.setup)}</td><td class="n">${f2(t.entry)}</td><td class="n">${f2(t.stop)}</td><td class="n">${r === null ? '<span class="warn">open</span>' : f2(t.exit)}</td><td class="n">${t.shares}</td><td class="n ${r > 0 ? 'up' : 'down'}">${r === null ? '—' : f2(r)}</td><td class="n">${r === null ? money(Math.abs(t.entry - t.stop) * t.shares) + ' risk' : money((t.side === 'long' ? 1 : -1) * (t.exit - t.entry) * t.shares)}</td><td>${t.followed === 'no' ? '<span class="down">broke</span>' : '<span class="up">kept</span>'}</td><td class="muted">${esc(t.notes)}</td><td><button class="sm ghost" data-close="${i}">${r === null ? 'Close' : 'Edit exit'}</button> <button class="sm ghost" data-del="${i}">✕</button></td></tr>`; }).join('')}</table>` : '<span class="muted">No trades logged yet. Use “Log to journal” on any setup, or add one above.</span>';
  $$('#jTable [data-del]').forEach((b) => b.onclick = () => { const jj = jLoad(); jj.splice(+b.dataset.del, 1); jSave(jj); renderJournal(); });
  $$('#jTable [data-close]').forEach((b) => b.onclick = () => { const jj = jLoad(); const v = prompt('Exit price?', jj[+b.dataset.close].exit ?? ''); if (v === null) return; jj[+b.dataset.close].exit = v === '' ? null : +v; jSave(jj); renderJournal(); });
}
function exportJournal() {
  const j = jLoad();
  const cols = ['date', 'symbol', 'side', 'setup', 'entry', 'stop', 'exit', 'shares', 'followed', 'notes'];
  const csv = [cols.join(',') + ',R', ...j.map((t) => cols.map((c) => `"${String(t[c] ?? '').replace(/"/g, '""')}"`).join(',') + ',' + (tradeR(t) ?? ''))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'trading-journal.csv'; a.click();
}

// ═════════ SETTINGS ═════════
function fillSettings() {
  const f = $('#setForm');
  f.provider.value = D.settings.provider; f.fmpKey.value = D.settings.fmpKey; f.avKey.value = D.settings.avKey;
  f.account.value = prefs.account; f.riskPct.value = prefs.riskPct; f.dayRiskPct.value = prefs.dayRiskPct; f.maxPos.value = prefs.maxPos; f.regimeScale.checked = prefs.regimeScale;
}

// ═════════ navigation ═════════
const loaders = { desk: () => loadDesk(), market: loadMarket, day: loadDay, value: loadValue, journal: renderJournal, settings: fillSettings, scanner: () => {}, backtest: () => {} };
function switchTab(name) {
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  state.tab = name;
  loaders[name]?.();
}
function openOnDesk(sym) { state.symbol = sym; $('#symInput').value = sym; switchTab('desk'); }

function init() {
  setSourceBadge();
  $('#watchlist').value = prefs.watchlist;
  $$('#tabs button').forEach((b) => b.onclick = () => switchTab(b.dataset.tab));
  $$('[data-goto]').forEach((a) => a.onclick = (e) => { e.preventDefault(); switchTab(a.dataset.goto); });
  $('#symForm').onsubmit = (e) => { e.preventDefault(); state.symbol = $('#symInput').value.trim().toUpperCase() || 'SPY'; const t = state.tab || 'desk'; if (['desk', 'day', 'value', 'backtest'].includes(t)) { t === 'backtest' ? runBacktest() : loaders[t](); } else switchTab('desk'); };
  ['#tSma', '#tBB', '#tLevels', '#tPlan', '#tFc', '#tReg', '#fcH'].forEach((s) => $(s).onchange = drawDesk);
  $('#rangeSel').onchange = () => loadDesk();
  $('#mktRefresh').onclick = loadMarket;
  $('#scanBtn').onclick = runScan;
  $('#dayRefresh').onclick = loadDay; $('#orMin').onchange = loadDay;
  $('#valRefresh').onclick = loadValue; $('#bargainBtn').onclick = runBargainScreen;
  $('#btRun').onclick = runBacktest;
  $('#jExport').onclick = exportJournal;
  $('#jForm').date.value = new Date().toISOString().slice(0, 10);
  $('#jForm').onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const t = { ...fd, symbol: fd.symbol.toUpperCase(), entry: +fd.entry, stop: +fd.stop, exit: fd.exit === '' ? null : +fd.exit, shares: +fd.shares };
    if (t.entry === t.stop) return showError('Entry and stop cannot be equal — every trade needs a defined risk.');
    const j = jLoad(); j.unshift(t); jSave(j); e.target.reset(); e.target.date.value = new Date().toISOString().slice(0, 10); renderJournal();
  };
  $('#setForm').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    D.settings.provider = f.provider.value; D.settings.fmpKey = f.fmpKey.value; D.settings.avKey = f.avKey.value;
    if (f.provider.value === 'fmp' && !f.fmpKey.value) return showError('Enter your FMP API key to use live FMP data.');
    if (f.provider.value === 'av' && !f.avKey.value) return showError('Enter your Alpha Vantage API key.');
    Object.assign(prefs, { account: +f.account.value, riskPct: +f.riskPct.value, dayRiskPct: +f.dayRiskPct.value, maxPos: +f.maxPos.value, regimeScale: f.regimeScale.checked });
    savePrefs(); state.regime = null; setSourceBadge(); showError(''); switchTab('desk');
  };
  switchTab('desk');
}
init();
