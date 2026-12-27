// /inflow [meme]: cari koin volume inflow bagus yang live.
// Skor dari volume 24j lintas bursa + kenaikan harga 24j (yang belum
// extended) + rasio taker buy/sell. Bukan sinyal, cuma saringan data.
import { makeAdapters } from './bandar.js';
import { todayWIB, nowWIB } from './utils/time.js';

const MEME = new Set(['DOGE','SHIB','PEPE','WIF','BONK','FLOKI','PUMP','TRUMP','PENGU','PNUT','BRETT','POPCAT','MEW','BOME','MOG','SPX','FARTCOIN','GOAT','MOODENG','NEIRO','TURBO','MEMES','DOGS','CATI','HMSTR','NOT','MEME','WOJAK','PONKE','GIGA','RETARDIO','FWOG','CHILLGUY','AI16Z','VIRTUAL','BAN','VINE','BIRB']);
const STABLES = new Set(['USDC','USDT','SOXLB','SPCXB','NVDLB','TSLLB','MSTLB','FDUSD','DAI','TUSD','USDE','USD1','PYUSD','BUSD']);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
async function getJson(url) {
  try { const r = await fetch(url, { headers: { 'User-Agent': 'ndrean7-bot/1.0' } }); return r.ok ? await r.json() : null; }
  catch { return null; }
}

// Ticker per bursa: Map BASE -> {vol USD, chg %, px}
async function tickers() {
  const out = [];
  const [bin, byb, okx, bg, gt, inst] = await Promise.all([
    getJson('https://fapi.binance.com/fapi/v1/ticker/24hr'),
    getJson('https://api.bybit.com/v5/market/tickers?category=linear'),
    getJson('https://www.okx.com/api/v5/market/tickers?instType=SWAP'),
    getJson('https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES'),
    getJson('https://api.gateio.ws/api/v4/futures/usdt/tickers'),
    getJson('https://www.okx.com/api/v5/public/instruments?instType=SWAP'),
  ]);
  const cryptoSet = Array.isArray(inst?.data) ? new Set(inst.data.filter(i=>i.instId?.endsWith('-USDT-SWAP') && String(i.instCategory)==='1').map(i=>i.instId.split('-')[0])) : null;
  const add = (name, rows) => { if (rows?.size) out.push({ name, rows }); };
  if (Array.isArray(bin)) { const m = new Map(); for (const t of bin) if (t.symbol?.endsWith('USDT')) m.set(t.symbol.slice(0,-4), { vol: num(t.quoteVolume)||0, chg: num(t.priceChangePercent), px: num(t.lastPrice) }); add('Binance', m); }
  if (Array.isArray(byb?.result?.list)) { const m = new Map(); for (const t of byb.result.list) if (t.symbol?.endsWith('USDT')) m.set(t.symbol.slice(0,-4), { vol: num(t.turnover24h)||0, chg: (num(t.price24hPcnt)??0)*100, px: num(t.lastPrice) }); add('Bybit', m); }
  if (Array.isArray(okx?.data)) { const m = new Map(); for (const t of okx.data) if (t.instId?.endsWith('-USDT-SWAP')) { const px=num(t.last), o=num(t.open24h); m.set(t.instId.split('-')[0], { vol:(num(t.volCcy24h)||0)*(px||0), chg: o>0?((px-o)/o)*100:null, px }); } add('OKX', m); }
  if (Array.isArray(bg?.data)) { const m = new Map(); for (const t of bg.data) if (t.symbol?.endsWith('USDT')) m.set(t.symbol.slice(0,-4), { vol: num(t.usdtVolume)||0, chg: (num(t.change24h)??0)*100, px: num(t.lastPr) }); add('Bitget', m); }
  if (Array.isArray(gt)) { const m = new Map(); for (const t of gt) if (t.contract?.endsWith('_USDT')) m.set(t.contract.slice(0,-5), { vol: num(t.volume_24h_quote)||0, chg: num(t.change_percentage), px: num(t.last) }); add('Gate', m); }
  out.cryptoSet = cryptoSet;
  return out;
}


// Binance spot (data-api.binance.vision): aliran uang taker buy/sell.
// Skor gabungan: 40% net inflow hari ini + 40% net 5 hari + 20% volume 24j.
// Label: AKUMULASI SEHAT / PUMP SESAT / MANTUL DOANG / SKIP.
async function binanceSpot(memeOnly) {
  const tick = await getJson('https://data-api.binance.vision/api/v3/ticker/24hr');
  if (!Array.isArray(tick)) return null;
  const cand = tick.filter(t => t.symbol?.endsWith('USDT'))
    .map(t => ({ base: t.symbol.slice(0,-4), px: num(t.lastPrice), chg: num(t.priceChangePercent), vol: num(t.quoteVolume)||0 }))
    .filter(a => !STABLES.has(a.base) && /^[A-Z0-9]+$/.test(a.base) && !/(UP|DOWN|BULL|BEAR)$/.test(a.base) && a.vol >= 500_000 && (!memeOnly || MEME.has(a.base)))
    .sort((x,y)=>y.vol-x.vol).slice(0,80);
  const rows = [];
  for (let i=0;i<cand.length;i+=10) {
    const batch = await Promise.all(cand.slice(i,i+10).map(async a => {
      const [k, agg] = await Promise.all([
        getJson(`https://data-api.binance.vision/api/v3/klines?symbol=${a.base}USDT&interval=1d&limit=5`),
        getJson(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${a.base}USDT&limit=1000`)]);
      if (!Array.isArray(k) || !k.length) return null;
      const nets = k.map(c => 2*(num(c[10])||0) - (num(c[7])||0));
      let big=0, small=0;
      if (Array.isArray(agg)) for (const t of agg) { const v=num(t.p)*num(t.q)*(t.m?-1:1); if (Math.abs(num(t.p)*num(t.q))>=5000) big+=v; else small+=v; }
      return { ...a, netIn: nets.at(-1), net5: nets.reduce((s,v)=>s+v,0), big, small };
    }));
    rows.push(...batch.filter(Boolean));
  }
  const norm=(vals,v)=>{const t=x=>Math.sign(x)*Math.log10(1+Math.abs(x));const mn=Math.min(...vals.map(t)),mx=Math.max(...vals.map(t));return mx===mn?0.5:(t(v)-mn)/(mx-mn)};
  for (const r of rows) r.score = 0.4*norm(rows.map(x=>x.netIn),r.netIn)+0.4*norm(rows.map(x=>x.net5),r.net5)+0.2*norm(rows.map(x=>x.vol),r.vol);
  return rows.sort((a,b)=>b.score-a.score);
}
function inflowStatus(r){
  if (r.netIn < 0) return 'SKIP';
  if (r.net5 > 0 && r.netIn > 3*(r.net5/5)) return 'PUMP SESAT';
  if (r.net5 < 0) return 'MANTUL DOANG';
  return 'AKUMULASI SEHAT';
}
export async function buildInflow(memeOnly = false) {
  const spot = await binanceSpot(memeOnly).catch(() => null);
  if (spot && spot.length >= 3) {
    const f$ = v => { const a=Math.abs(v), s=v<0?'-':'+'; return a>=1e6?`${s}$${(a/1e6).toFixed(2)}jt`:a>=1e3?`${s}$${(a/1e3).toFixed(0)}rb`:`${s}$${a.toFixed(0)}`; };
    const fPx = p => !p ? '-' : p >= 1 ? `$${p.toLocaleString('en-US',{maximumFractionDigits:2})}` : `$${p.toPrecision(3)}`;
    const lines = [`🌊 Inflow ${memeOnly ? 'Memecoin ' : ''}Binance — ${todayWIB()}, ${nowWIB().slice(0,5)} WIB`, 'Skor: 40% inflow hari ini + 40% inflow 5 hari + 20% volume', ''];
    spot.slice(0,15).forEach((a,i)=>{
      const st = inflowStatus(a);
      lines.push(`${st==='SKIP'?'🔴':st==='PUMP SESAT'?'🟠':'🟢'} ${i+1}. ${a.base} ${fPx(a.px)} ${a.chg>=0?'+':''}${a.chg.toFixed(1)}% · ${st}`);
      lines.push(`   💵 hari ini ${f$(a.netIn)} · 5 hari ${f$(a.net5)} · vol $${(a.vol/1e6).toFixed(1)}jt`);
      lines.push(`   besar ${f$(a.big)} · kecil ${f$(a.small)}${st==='PUMP SESAT'?' ⚠️ udah telat, tunggu koreksi':''}`);
    });
    const safe = spot.filter(r=>inflowStatus(r)==='AKUMULASI SEHAT').slice(0,3).map(r=>r.base);
    lines.push('', `Top 3 paling aman: ${safe.join(', ')||'-'}`, 'Volume di bawah $500rb dibuang. Bukan sinyal entry, pasang SL sendiri.');
    return lines.join('\n');
  }
  return buildInflowFutures(memeOnly);
}
async function buildInflowFutures(memeOnly = false) {
  const exs = await tickers();
  if (!exs.length) return 'Data inflow lagi nggak bisa diambil, semua bursa gagal diakses. Coba lagi bentar.';
  const agg = new Map();
  for (const { rows } of exs) for (const [b, r] of rows) {
    if (STABLES.has(b) || !/^[A-Z0-9]+$/.test(b)) continue;
    if (memeOnly && !MEME.has(b)) continue;
    if (!memeOnly && exs.cryptoSet && !exs.cryptoSet.has(b)) continue;
    const a = agg.get(b) || { base: b, vol: 0, chgW: 0, px: r.px, n: 0 };
    a.vol += r.vol; if (r.chg !== null) a.chgW += r.chg * r.vol; a.n++; if (r.px) a.px = r.px;
    agg.set(b, a);
  }
  let list = [...agg.values()].map(a => ({ ...a, chg: a.vol ? a.chgW / a.vol : 0 }))
    .filter(a => a.vol >= 1e6 && a.chg >= 0.5 && a.chg <= 25 && a.n >= 2);
  // Skor awal: volume (log) + momentum, penalti kalau sudah naik >15%
  for (const a of list) a.score = Math.log10(a.vol) * 2 + Math.min(a.chg, 12) - Math.max(0, a.chg - 15);
  list.sort((x, y) => y.score - x.score);
  list = list.slice(0, 40);

  // Taker buy/sell buat 20 kandidat teratas (adapter bandar yang sudah ada)
  const adapters = makeAdapters(fetch);
  await Promise.all(list.map(async (a) => {
    const ms = await Promise.all(adapters.map(ad => ad.metrics(a.base).catch(() => null)));
    const tk = ms.map(m => m?.taker).filter(v => v !== null && v !== undefined);
    const oi = ms.map(m => m?.oi).filter(v => v !== null && v !== undefined);
    a.taker = tk.length ? tk.reduce((s, v) => s + v, 0) / tk.length : null;
    a.oi = oi.length ? oi.reduce((s, v) => s + v, 0) / oi.length : null;
    a.netIn = a.taker !== null ? a.vol * (a.taker - 1) / (a.taker + 1) : null;
    if (a.taker !== null) a.score += (a.taker - 1) * 10;
    if (a.oi !== null && a.oi > 3 && (a.taker ?? 0) >= 1) a.score += 2;
  }));
  list.sort((x, y) => y.score - x.score);
  const green = list.filter(a => a.taker !== null && a.taker >= 1);
  const top = (green.length >= 5 ? green.sort((x,y)=>(y.netIn||0)-(x.netIn||0)) : list).slice(0, 20);

  const fVol = v => v >= 1e9 ? `$${(v/1e9).toFixed(2)}M` : v >= 1e6 ? `$${(v/1e6).toFixed(1)}jt` : `$${(v/1e3).toFixed(0)}rb`;
  const fPx = p => !p ? '-' : p >= 1 ? `$${p.toLocaleString('en-US',{maximumFractionDigits:2})}` : `$${p.toPrecision(3)}`;
  const lines = [
    `🌊 Inflow ${memeOnly ? 'Memecoin ' : ''}Live — ${todayWIB()}, ${nowWIB().slice(0,5)} WIB`,
    `Bursa: ${exs.map(e => e.name).join(', ')}`,
    '',
  ];
  top.forEach((a, i) => {
    lines.push(`🟢 ${i+1}. ${a.base} ${fPx(a.px)}  +${a.chg.toFixed(1)}%  vol ${fVol(a.vol)}`);
    lines.push(`   💵 net inflow ${a.netIn===null?'-':'+'+fVol(a.netIn)} · taker ${a.taker===null?'-':a.taker.toFixed(2)} · OI ${a.oi===null?'-':(a.oi>=0?'+':'')+a.oi.toFixed(1)+'%'} · ${a.n} bursa`);
  });
  if (!top.length) lines.push('Belum ada koin yang lolos saringan inflow sekarang.');
  lines.push('', 'Net inflow = estimasi uang beli agresif dikurangi jual agresif 24j (dari taker buy/sell x volume). Saringan: vol ≥$1jt, naik 0,5-25%, 🟢 taker ≥1.', 'Bukan sinyal entry. Cek chart + pasang SL sendiri, jangan kejar yang sudah pump.');
  return lines.join('\n');
}

// /whale: MANUAL dari screenshot Binance, TANPA API.
// Angka yang dipakai: Inflow Besar, BUKAN Total Aliran Uang.
// Isi manual: hariIni = batang terakhir, limaHari = angka Inflow Besar 5 hari di atas.
// Data terakhir dari screenshot user 26 Des 2026. Update angka di sini tiap screenshot baru.
const WHALE_MANUAL = [
  { koin: 'PIXEL', hariIni: 1310000, limaHari: 52980000, naik: 2.51, gede: false },
  { koin: 'ENSO', hariIni: 110976.54, limaHari: 125707.52, naik: -3.20, gede: false },
];
export async function buildWhale() {
  const f$ = v => `${v<0?'-':'+'}${Math.abs(Math.round(v)).toLocaleString('en-US')} token`;
  const rows = WHALE_MANUAL.map(d => {
    const total = d.limaHari; // 5 Hari sudah termasuk Hari Ini, jangan ditambah lagi
    const rata = d.limaHari !== 0 ? d.limaHari/5 : 0;
    const ratio = rata > 0 ? d.hariIni/rata : 0;
    let label;
    if (total < 0) label = 'SKIP';
    else if ((d.gede && d.naik > 5) || (!d.gede && d.naik > 10)) label = 'PUMP SESAT';
    else if (ratio < 0.3) label = 'WHALE BERHENTI';
    else if (ratio >= 3) label = 'MANTUL DOANG';
    else if (ratio >= 0.8 && ratio <= 2.5) label = 'AKUMULASI SEHAT';
    else label = 'AKUMULASI SEHAT';
    return { ...d, total, ratio, label, warning: ratio >= 3 ? 'udah telat, tunggu koreksi' : '' };
  }).sort((a,b)=>b.total-a.total);
  const lines = ['TOTAL INFLOW WHALE - MANUAL SCREENSHOT BINANCE', 'Inflow Besar doang, bukan Total Aliran Uang', ''];
  for (const r of rows) {
    lines.push(`${r.koin} | Total: ${f$(r.total)} | ${r.label}`);
    lines.push(`Hari ini: ${f$(r.hariIni)} | 5 Hari: ${f$(r.limaHari)} | Ratio: ${r.ratio.toFixed(2).replace('.',',')}x`);
    if (r.warning) lines.push(r.warning);
    lines.push('');
  }
  lines.push('Total Whale = angka 5 Hari aja. Data manual screenshot Binance. Kirim screenshot Binance baru buat update angka.');
  return lines.join('\n');
}
