// Data providers. Live data comes only from the user's own API key (FMP or Alpha Vantage).
// DEMO mode generates SIMULATED prices — never real quotes — and every view labels it.
import { rng, gauss, cagr } from './analytics.js';

const FMP = 'https://financialmodelingprep.com/stable';
const AV = 'https://www.alphavantage.co/query';

export const settings = {
  get provider() { return localStorage.getItem('td.provider') || 'demo'; },
  set provider(v) { localStorage.setItem('td.provider', v); },
  get fmpKey() { return localStorage.getItem('td.fmpKey') || ''; },
  set fmpKey(v) { localStorage.setItem('td.fmpKey', v.trim()); },
  get avKey() { return localStorage.getItem('td.avKey') || ''; },
  set avKey(v) { localStorage.setItem('td.avKey', v.trim()); },
};

// ── cache (localStorage, TTL) ──
function cacheGet(k, ttlMs) {
  try {
    const raw = localStorage.getItem('td.c.' + k);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    return Date.now() - t < ttlMs ? v : null;
  } catch { return null; }
}
function cacheSet(k, v) {
  try { localStorage.setItem('td.c.' + k, JSON.stringify({ t: Date.now(), v })); }
  catch { // quota: evict our cache entries and retry once
    Object.keys(localStorage).filter((x) => x.startsWith('td.c.')).forEach((x) => localStorage.removeItem(x));
    try { localStorage.setItem('td.c.' + k, JSON.stringify({ t: Date.now(), v })); } catch { /* give up */ }
  }
}
async function getJSON(url, cacheKey, ttlMs) {
  const hit = cacheKey && cacheGet(cacheKey, ttlMs);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  const j = await res.json();
  if (j && (j['Error Message'] || j['Information'] || j['Note'])) throw new Error(j['Error Message'] || j['Information'] || j['Note']);
  if (cacheKey) cacheSet(cacheKey, j);
  return j;
}
const toUnix = (d) => Math.floor(new Date(d.length <= 10 ? d + 'T00:00:00Z' : d.replace(' ', 'T') + 'Z').getTime() / 1000);
const num = (x) => (x === null || x === undefined || x === '' || x === 'None' || x === '-' ? null : Number(x));
const MIN = 60e3, HOUR = 60 * MIN;

// ───────────────────────── public API ─────────────────────────
export function isLive() { return settings.provider !== 'demo'; }
export function providerLabel() {
  return { fmp: 'Financial Modeling Prep', av: 'Alpha Vantage', demo: 'SIMULATED (demo)' }[settings.provider];
}

export async function getDaily(symbol, years = 3) {
  symbol = symbol.toUpperCase();
  const p = settings.provider;
  if (p === 'fmp') {
    const from = new Date(Date.now() - years * 365.25 * 864e5).toISOString().slice(0, 10);
    const j = await getJSON(`${FMP}/historical-price-eod/full?symbol=${encodeURIComponent(symbol)}&from=${from}&apikey=${settings.fmpKey}`, `fmp.d.${symbol}.${years}`, 15 * MIN);
    const arr = Array.isArray(j) ? j : j.historical || [];
    if (!arr.length) throw new Error(`No price history for ${symbol}`);
    return arr.map((r) => ({ time: toUnix(r.date), open: +r.open, high: +r.high, low: +r.low, close: +r.close, volume: +r.volume })).sort((a, b) => a.time - b.time);
  }
  if (p === 'av') {
    const j = await getJSON(`${AV}?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}&outputsize=compact&apikey=${settings.avKey}`, `av.d.${symbol}`, 30 * MIN);
    const ts = j['Time Series (Daily)'];
    if (!ts) throw new Error(`No price history for ${symbol}`);
    return Object.entries(ts).map(([d, r]) => ({ time: toUnix(d), open: +r['1. open'], high: +r['2. high'], low: +r['3. low'], close: +r['4. close'], volume: +r['5. volume'] })).sort((a, b) => a.time - b.time);
  }
  return demoDaily(symbol, years);
}

export async function getIntraday(symbol, interval = '5min') {
  symbol = symbol.toUpperCase();
  const p = settings.provider;
  if (p === 'fmp') {
    const j = await getJSON(`${FMP}/historical-chart/${interval}?symbol=${encodeURIComponent(symbol)}&apikey=${settings.fmpKey}`, `fmp.i.${symbol}.${interval}`, 2 * MIN);
    // FMP intraday timestamps are exchange-local (ET); we label them as UTC so the axis reads in ET.
    return (j || []).map((r) => ({ time: toUnix(r.date), open: +r.open, high: +r.high, low: +r.low, close: +r.close, volume: +r.volume })).sort((a, b) => a.time - b.time);
  }
  if (p === 'av') {
    const j = await getJSON(`${AV}?function=TIME_SERIES_INTRADAY&symbol=${encodeURIComponent(symbol)}&interval=${interval}&outputsize=full&apikey=${settings.avKey}`, `av.i.${symbol}.${interval}`, 5 * MIN);
    const ts = j[`Time Series (${interval})`];
    if (!ts) throw new Error(`No intraday data for ${symbol}`);
    return Object.entries(ts).map(([d, r]) => ({ time: toUnix(d), open: +r['1. open'], high: +r['2. high'], low: +r['3. low'], close: +r['4. close'], volume: +r['5. volume'] })).sort((a, b) => a.time - b.time);
  }
  return demoIntraday(symbol);
}

export async function getQuote(symbol) {
  symbol = symbol.toUpperCase();
  if (settings.provider === 'fmp') {
    const j = await getJSON(`${FMP}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${settings.fmpKey}`, `fmp.q.${symbol}`, 1 * MIN);
    const q = j[0] || {};
    return { symbol, name: q.name, price: q.price, change: q.change, changePct: q.changePercentage, volume: q.volume, yearHigh: q.yearHigh, yearLow: q.yearLow, marketCap: q.marketCap, asOf: q.timestamp ? new Date(q.timestamp * 1000).toISOString() : new Date().toISOString() };
  }
  const d = await getDaily(symbol, 1);
  const a = d[d.length - 1], b = d[d.length - 2];
  return { symbol, name: symbol, price: a.close, change: a.close - b.close, changePct: ((a.close - b.close) / b.close) * 100, volume: a.volume, asOf: new Date(a.time * 1000).toISOString().slice(0, 10) };
}

// Fundamentals normalized to the shape analytics.valueAnalysis() expects.
export async function getFundamentals(symbol) {
  symbol = symbol.toUpperCase();
  const p = settings.provider;
  if (p === 'fmp') {
    const k = settings.fmpKey, q = (ep, extra = '') => `${FMP}/${ep}?symbol=${encodeURIComponent(symbol)}${extra}&apikey=${k}`;
    const safe = (pr) => pr.catch(() => null);
    const [quote, profile, ratios, km, dcf, scores, inc, cf, pt] = await Promise.all([
      safe(getJSON(q('quote'), `fmp.q.${symbol}`, MIN)),
      safe(getJSON(q('profile'), `fmp.pr.${symbol}`, 24 * HOUR)),
      safe(getJSON(q('ratios-ttm'), `fmp.r.${symbol}`, 12 * HOUR)),
      safe(getJSON(q('key-metrics-ttm'), `fmp.km.${symbol}`, 12 * HOUR)),
      safe(getJSON(q('discounted-cash-flow'), `fmp.dcf.${symbol}`, 12 * HOUR)),
      safe(getJSON(q('financial-scores'), `fmp.fs.${symbol}`, 24 * HOUR)),
      safe(getJSON(q('income-statement', '&limit=6'), `fmp.is.${symbol}`, 24 * HOUR)),
      safe(getJSON(q('cash-flow-statement', '&limit=6'), `fmp.cf.${symbol}`, 24 * HOUR)),
      safe(getJSON(q('price-target-consensus'), `fmp.pt.${symbol}`, 12 * HOUR)),
    ]);
    const Q = quote?.[0] || {}, P = profile?.[0] || {}, R = ratios?.[0] || {}, K = km?.[0] || {}, D = dcf?.[0] || {}, S = scores?.[0] || {}, T = pt?.[0] || {};
    const incAsc = (inc || []).slice().reverse(), cfAsc = (cf || []).slice().reverse();
    const price = num(Q.price) ?? num(P.price);
    return {
      source: 'FMP', asOf: Q.timestamp ? new Date(Q.timestamp * 1000).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      symbol, name: Q.name || P.companyName || symbol, sector: P.sector, industry: P.industry, description: P.description,
      price, marketCap: num(Q.marketCap ?? P.marketCap), beta: num(P.beta),
      roic: num(K.returnOnInvestedCapitalTTM), roe: num(K.returnOnEquityTTM),
      grossMargin: num(R.grossProfitMarginTTM), operatingMargin: num(R.operatingProfitMarginTTM), netMargin: num(R.netProfitMarginTTM),
      debtToEquity: num(R.debtToEquityRatioTTM), interestCoverage: num(R.interestCoverageRatioTTM), currentRatio: num(R.currentRatioTTM),
      pe: num(R.priceToEarningsRatioTTM), pb: num(R.priceToBookRatioTTM), peg: num(R.priceToEarningsGrowthRatioTTM), evEbitda: num(K.evToEBITDATTM),
      fcfYield: num(K.freeCashFlowYieldTTM), earningsYield: num(K.earningsYieldTTM), dividendYield: num(R.dividendYieldTTM),
      eps: num(R.netIncomePerShareTTM), bvps: num(R.bookValuePerShareTTM), fcfPerShare: num(R.freeCashFlowPerShareTTM),
      dcf: num(D.dcf), piotroski: num(S.piotroskiScore), altmanZ: num(S.altmanZScore), analystTarget: num(T.targetConsensus),
      revenueCagr: cagr(incAsc.map((x) => num(x.revenue))), epsCagr: cagr(incAsc.map((x) => num(x.epsDiluted ?? x.epsdiluted ?? x.eps))), fcfCagr: cagr(cfAsc.map((x) => num(x.freeCashFlow))),
      history: incAsc.map((x, i) => ({ year: x.fiscalYear || x.calendarYear || (x.date || '').slice(0, 4), revenue: num(x.revenue), netIncome: num(x.netIncome), eps: num(x.epsDiluted ?? x.epsdiluted ?? x.eps), fcf: num(cfAsc[i]?.freeCashFlow) })),
    };
  }
  if (p === 'av') {
    const o = await getJSON(`${AV}?function=OVERVIEW&symbol=${encodeURIComponent(symbol)}&apikey=${settings.avKey}`, `av.o.${symbol}`, 24 * HOUR);
    const d = await getDaily(symbol);
    const price = d[d.length - 1].close;
    const eps = num(o.EPS), bv = num(o.BookValue);
    return {
      source: 'Alpha Vantage', asOf: o.LatestQuarter, symbol, name: o.Name, sector: o.Sector, industry: o.Industry, description: o.Description,
      price, marketCap: num(o.MarketCapitalization), beta: num(o.Beta), roe: num(o.ReturnOnEquityTTM), operatingMargin: num(o.OperatingMarginTTM), netMargin: num(o.ProfitMargin),
      pe: num(o.PERatio), pb: num(o.PriceToBookRatio), peg: num(o.PEGRatio), evEbitda: num(o.EVToEBITDA), dividendYield: num(o.DividendYield),
      earningsYield: eps && price ? eps / price : null, eps, bvps: bv, analystTarget: num(o.AnalystTargetPrice),
      revenueCagr: num(o.QuarterlyRevenueGrowthYOY), epsCagr: num(o.QuarterlyEarningsGrowthYOY), history: [],
    };
  }
  return demoFundamentals(symbol);
}

// ───────────────────────── DEMO (simulated) ─────────────────────────
const hash = (s) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 2166136261);
function demoDaily(symbol, years = 3) {
  const rand = rng(hash(symbol));
  const n = Math.round(252 * years);
  let px = 20 + rand() * 280;
  const out = [];
  let t = Math.floor(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) / 1000) - n * 1.4 * 86400;
  let drift = (rand() - 0.35) * 0.0012, vol = 0.012 + rand() * 0.018;
  for (let i = 0; i < n; i++) {
    t += 86400;
    const dow = new Date(t * 1000).getUTCDay();
    if (dow === 0) t += 86400; else if (dow === 6) t += 2 * 86400;
    if (rand() < 0.01) { drift = (rand() - 0.4) * 0.002; vol = 0.01 + rand() * 0.025; }
    const r = drift + vol * gauss(rand);
    const open = px * (1 + vol * 0.3 * gauss(rand));
    const close = px * Math.exp(r);
    const high = Math.max(open, close) * (1 + Math.abs(gauss(rand)) * vol * 0.6);
    const low = Math.min(open, close) * (1 - Math.abs(gauss(rand)) * vol * 0.6);
    const volume = Math.round(2e6 * (1 + Math.abs(r) / vol) * (0.6 + rand()));
    out.push({ time: t, open: +open.toFixed(2), high: +high.toFixed(2), low: +low.toFixed(2), close: +close.toFixed(2), volume });
    px = close;
  }
  return out;
}
function demoIntraday(symbol) {
  const d = demoDaily(symbol, 0.1);
  const rand = rng(hash(symbol + 'i'));
  const out = [];
  const days = d.slice(-3);
  for (const day of days) {
    let px = day.open;
    const base = day.time + 9.5 * 3600; // 9:30 ET, labeled as UTC like FMP intraday
    for (let k = 0; k < 78; k++) {
      const r = (day.close - day.open) / day.open / 78 + 0.0025 * gauss(rand);
      const close = px * (1 + r);
      out.push({ time: base + k * 300, open: +px.toFixed(2), high: +(Math.max(px, close) * (1 + rand() * 0.0012)).toFixed(2), low: +(Math.min(px, close) * (1 - rand() * 0.0012)).toFixed(2), close: +close.toFixed(2), volume: Math.round((k < 6 || k > 70 ? 3 : 1) * 4e4 * (0.5 + rand())) });
      px = close;
    }
  }
  return out;
}
function demoFundamentals(symbol) {
  const rand = rng(hash(symbol + 'f'));
  const d = demoDaily(symbol);
  const price = d[d.length - 1].close;
  const eps = price / (10 + rand() * 30), bvps = price / (1 + rand() * 8);
  const g = rand() * 0.18 - 0.02;
  return {
    source: 'SIMULATED', asOf: new Date().toISOString().slice(0, 10), symbol, name: `${symbol} (simulated)`, sector: 'Demo', industry: 'Demo',
    description: 'Simulated fundamentals for interface demonstration only. Connect an FMP or Alpha Vantage key in Settings for real data.',
    price, marketCap: price * 1e9, beta: 0.7 + rand(),
    roic: 0.02 + rand() * 0.25, roe: 0.04 + rand() * 0.3, grossMargin: 0.2 + rand() * 0.5, operatingMargin: 0.03 + rand() * 0.3, netMargin: 0.02 + rand() * 0.25,
    debtToEquity: rand() * 2, interestCoverage: 2 + rand() * 25, currentRatio: 0.8 + rand() * 2, pe: price / eps, pb: price / bvps, peg: 0.5 + rand() * 2.5, evEbitda: 6 + rand() * 20,
    fcfYield: 0.005 + rand() * 0.07, earningsYield: eps / price, dividendYield: rand() * 0.04, eps, bvps, fcfPerShare: eps * (0.6 + rand() * 0.6),
    dcf: price * (0.6 + rand() * 0.9), piotroski: Math.round(2 + rand() * 7), altmanZ: 1 + rand() * 4, analystTarget: price * (0.85 + rand() * 0.4),
    revenueCagr: g, epsCagr: g * (0.8 + rand() * 0.6), fcfCagr: g * (0.6 + rand()),
    history: Array.from({ length: 5 }, (_, i) => ({ year: new Date().getFullYear() - 5 + i, revenue: 1e9 * (1 + g) ** i, netIncome: 1e8 * (1 + g) ** i, eps: eps / (1 + g) ** (4 - i), fcf: 9e7 * (1 + g) ** i })),
  };
}
