// Ranking tekanan beli/jual Binance. BUKAN prediksi pump.
// Binance Public API tanpa key via data-api.binance.vision.
const BASE = 'https://data-api.binance.vision/api/v3';
const STABLE = ['USDT','USDC','RLUSD','USD1','FDUSD','TUSD','USDD','DAI','U','EUR','AEUR','XUSD','RWUSD'];
export async function topVolume() {
  const semua = await getJson(`${BASE}/ticker/24hr`);
  return semua.filter(t => t.symbol.endsWith('USDT') && !STABLE.includes(t.symbol.slice(0,-4)))
    .sort((a,b) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume))
    .slice(0,20).map(t => t.symbol);
}

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('binance ' + r.status);
  return r.json();
}

// Nilai 1 koin: ticker 24j + tekanan dari 100 aggTrades terakhir (m=true taker SELL).
const cache = new Map(); // symbol -> {waktu, data}, cache 5 menit
export async function nilaiKoin(symbol) {
  const c = cache.get(symbol);
  if (c && Date.now() - c.waktu < 5 * 60 * 1000) return c.data;
  const [t, trades, klines] = await Promise.all([
    getJson(`${BASE}/ticker/24hr?symbol=${symbol}`),
    getJson(`${BASE}/aggTrades?symbol=${symbol}&limit=100`),
    getJson(`${BASE}/klines?symbol=${symbol}&interval=1h&limit=1`),
  ]);
  const vol1j = klines?.[0] ? parseFloat(klines[0][7]) : 0;
  let buy = 0, sell = 0;
  for (const tr of trades) {
    const nilai = parseFloat(tr.p) * parseFloat(tr.q);
    if (tr.m) sell += nilai; else buy += nilai;
  }
  const buyRatio = buy + sell > 0 ? buy / (buy + sell) * 100 : 50;
  const volume = parseFloat(t.quoteVolume);
  const skor = Math.round(buyRatio * 0.7 + Math.min(volume / 100000000 * 30, 30));
  const label = buyRatio > 55 ? 'BUY DOMINAN' : buyRatio < 45 ? 'SELL DOMINAN' : 'NETRAL';
  const data = { nama: symbol.replace('USDT',''), harga: parseFloat(t.lastPrice),
    persen: parseFloat(t.priceChangePercent), volume, buy, sell,
    net: buy - sell, buyRatio, skor, label, vol1j, volGede: vol1j > 2 * (volume / 24) };
  cache.set(symbol, { waktu: Date.now(), data });
  return data;
}

function formatHarga(h) {
  if (h >= 100) return '$' + Math.round(h).toLocaleString('id-ID');
  if (h >= 1) return '$' + h.toFixed(2).replace('.', ',');
  if (h >= 0.0001) return '$' + h.toFixed(5).replace(/0+$/, '').replace('.', ',');
  return '$' + h.toFixed(8).replace(/0+$/, '').replace('.', ',');
}
function baris(no, k) {
  const persen = (k.persen >= 0 ? '+' : '') + k.persen.toFixed(2).replace('.', ',') + '%';
  const vol = '$' + (k.volume / 1e6).toFixed(1).replace('.', ',') + 'M';
  const vol1 = '$' + (k.vol1j / 1e6).toFixed(1).replace('.', ',') + 'M';
  let label = '';
  if (k.skor > 75 && k.persen >= 0 && k.persen <= 5 && k.volGede) label = ' | 🚀 MAU NAIK';
  else if (k.skor > 75 && k.persen <= -8 && k.volGede) label = ' | 🔥 MAU MANTUL';
  else if (k.skor > 65 && k.persen >= 15) label = ' | ⚠️ UDAH NAIK JANGAN KEJAR';
  else if (k.skor < 35) label = ' | 📉 WHALE KELUAR';
  return `${no}. ${k.nama} | Skor ${k.skor} | Buy ${Math.round(k.buyRatio)}% | Vol ${vol} | Vol 1j ${vol1}${k.volGede ? ' VOL GEDE' : ''} | Harga ${persen}${label}`;
}

// /ranking: 20 koin top volume, urut skor tertinggi.
export async function buildRanking() {
  const hasil = (await Promise.all((await topVolume()).map(nilaiKoin)))
    .sort((a, b) => b.skor - a.skor);
  const waktu = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2');
  return [`🏆 RANKING BINANCE - ${waktu}`,
    ...hasil.map((k, i) => baris(i + 1, k))].join('\n');
}

// /cek PIXEL: detail 1 koin + alasan 1 kalimat.
export async function buildCek(arg) {
  const nama = String(arg || '').trim().toUpperCase().replace(/USDT$/, '');
  if (!nama) return 'Pakai: /cek PIXEL';
  if (!RANKING_KOIN.includes(nama + 'USDT'))
    return 'Koin tidak dipantau. Pilihan: ' + RANKING_KOIN.map(s => s.slice(0, -4)).join(', ');
  const k = await nilaiKoin(nama + 'USDT');
  const alasan = k.label === 'BUY DOMINAN'
    ? `Pembeli taker mendominasi ${Math.round(k.buyRatio)}% dari 100 trade terakhir, jadi tekanan belinya lebih kuat dari tekanan jual.`
    : k.label === 'SELL DOMINAN'
    ? `Penjual taker mendominasi ${Math.round(100 - k.buyRatio)}% dari 100 trade terakhir, jadi tekanan jualnya lebih kuat dari tekanan beli.`
    : `Beli dan jual taker hampir seimbang (${Math.round(k.buyRatio)}% beli) di 100 trade terakhir, jadi belum ada pihak yang dominan.`;
  return `${baris(1, k).replace(/^1\. /, '')}\nNet Buy Volume: ${Math.round(k.net).toLocaleString('id-ID')} USDT\n${alasan}`;
}

export async function alertWhale() {
  const hasil = await Promise.all((await topVolume()).map(nilaiKoin));
  const kena = hasil.filter(k => k.buyRatio > 65).sort((a,b)=>b.buyRatio-a.buyRatio);
  if (!kena.length) return null;
  return '🐋 WHALE MASUK (Buy Ratio > 65%)\n' + kena.map(k =>
    `${k.nama} ${formatHarga(k.harga)} | ${k.persen>=0?'+':''}${k.persen.toFixed(2).replace('.',',')}% | Buy ${Math.round(k.buyRatio)}% | Skor ${k.skor}`).join('\n');
}
