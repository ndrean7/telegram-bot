// Data terverifikasi saja. TANPA skor, TANPA Buy Ratio, TANPA label whale.
// Spot: Binance via data-api.binance.vision. Futures: OKX swap (OI + funding).
const BASE = 'https://data-api.binance.vision/api/v3';
const STABLE = ['USDT','USDC','RLUSD','USD1','FDUSD','TUSD','USDD','DAI','U','EUR','AEUR','XUSD','RWUSD'];
// Saham token Binance (bukan coin crypto) — jangan dimasukkan.
const SAHAM_TOKEN = ['NVDAB','SOXLB','SNDKB','SOXSB','MSTRB','SPCXB','CRCLB','KORUB','SNXXB','GOOGLB','QQQB','EWYB','NBISB','INTCB','SKHYB','TSLAB','IRENB','TQQQB','BMNRB','AAPLB','COINB','NVDLB','TSLLB','MSTLB','MSFTB','AMZNB','METAB','SPYB','USARB','DRAMB','LITEB'];

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('api ' + r.status);
  return r.json();
}
function waktuWIB() {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2') + ' WIB';
}
function fmtHarga(h) {
  if (h >= 100) return '$' + h.toLocaleString('id-ID', { maximumFractionDigits: 2 });
  if (h >= 1) return '$' + h.toFixed(2).replace('.', ',');
  return '$' + h.toFixed(6).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}
function fmtPersen(p) { return (p >= 0 ? '+' : '') + p.toFixed(2).replace('.', ',') + '%'; }
function fmtUsd(v) {
  if (v >= 1e9) return '$' + (v/1e9).toFixed(2).replace('.', ',') + 'B';
  if (v >= 1e6) return '$' + (v/1e6).toFixed(2).replace('.', ',') + 'M';
  return '$' + Math.round(v).toLocaleString('id-ID');
}
function singkat(v) {
  if (v === null) return 'DATA TIDAK TERSEDIA';
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return v.toFixed(2);
}
function fmtHargaPolos(h) {
  if (h >= 1) return h.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  return h.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}

// /ranking: 20 koin Spot Binance volume 24j terbesar + deteksi barang kering Spot.
// Buy = taker buy Binance Spot, Sell = Spot Volume - Buy, Total = Buy + Sell.
export async function buildRanking() {
  let semua;
  try { semua = await getJson(`${BASE}/ticker/24hr`); }
  catch { return `RANKING SPOT BINANCE - ${waktuWIB()}\nSpot Volume 24h: DATA TIDAK TERSEDIA`; }
  const top = semua
    .filter(t => t.symbol.endsWith('USDT') && !STABLE.includes(t.symbol.slice(0, -4)) && !SAHAM_TOKEN.includes(t.symbol.slice(0, -4)))
    .sort((a, b) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume))
    .slice(0, 20);
  const rows = [];
  for (const t of top) {
    try {
      let kl;
      try { kl = await getJson(`${BASE}/klines?symbol=${t.symbol}&interval=1h&limit=25`); }
      catch { await new Promise(r => setTimeout(r, 500)); kl = await getJson(`${BASE}/klines?symbol=${t.symbol}&interval=1h&limit=25`); }
      const k24 = kl.slice(-24), last = kl[kl.length - 1];
      let total = 0, buy = 0;
      for (const k of k24) { total += parseFloat(k[7]); buy += parseFloat(k[10]); }
      const totalR = Math.round(total), buyR = Math.round(buy);
      let sellWall = null;
      try {
        const harga = parseFloat(t.lastPrice);
        const depth = await getJson(`${BASE}/depth?symbol=${t.symbol}&limit=1000`);
        sellWall = depth.asks.filter(a => parseFloat(a[0]) <= harga * 1.05)
          .reduce((a, x) => a + parseFloat(x[0]) * parseFloat(x[1]), 0);
      } catch {}
      rows.push({ t, total: totalR, buy: buyR, sell: totalR - buyR,
        buy1h: parseFloat(last[10]), vol1h: parseFloat(last[7]),
        naik1h: (parseFloat(last[4]) / parseFloat(last[1]) - 1) * 100, sellWall });
    } catch { rows.push({ t, total: null, buy: null, sell: null }); }
  }
  rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  const statusKering = (r) => {
    if (r.total === null) return 'BASAH - Data Tidak Tersedia';
    const a = r.sell / r.total < 0.35;
    const b = r.sellWall !== null && r.sellWall < 2 * r.buy1h;
    const d = r.naik1h > 5 && r.vol1h < 1e6;
    const skor = [a, b, d].filter(Boolean).length;
    const label = skor >= 4 ? 'KERING PARAH' : skor === 3 ? 'KERING' : skor === 2 ? 'AGAK KERING' : 'BASAH';
    const kering = [a && 'Sell Tipis', b && 'Order Book Tipis', d && 'Naik Gampang'].filter(Boolean);
    const basah = [!a && 'Stok Jualan Tebel', !b && 'Order Book Tebal', !d && 'Naik Butuh Volume'].filter(Boolean);
    return `${label} - ${(skor >= 2 ? kering : basah).slice(0, 2).join(', ')}`;
  };
  const baris = rows.map((r, i) =>
    `${i+1}. ${r.t.symbol.slice(0,-4)} - ${fmtHargaPolos(parseFloat(r.t.lastPrice))} (${parseFloat(r.t.priceChangePercent) >= 0 ? '+' : ''}${parseFloat(r.t.priceChangePercent).toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)}\nStatus: ${statusKering(r)}`);
  return [`RANKING SPOT BINANCE - ${waktuWIB()}`, 'Sumber: Binance Spot, urut Spot Volume 24h', ...baris].join('\n');
}

// /cek HOME: format laporan terverifikasi. Spot dan Futures dipisah jelas.
export async function buildCek(arg) {
  const nama = String(arg || '').trim().toUpperCase().replace(/USDT$/, '');
  if (!nama) return 'Pakai: /cek HOME';
  if (SAHAM_TOKEN.includes(nama)) return `${nama} itu saham token, bukan coin crypto spot Binance. Tidak dimasukkan.`;
  let t;
  try { t = await getJson(`${BASE}/ticker/24hr?symbol=${nama}USDT`); }
  catch { return `${nama} - DATA TIDAK TERSEDIA\nSumber harga: Binance Spot, ${waktuWIB()}\nSpot Volume 24h: DATA TIDAK TERSEDIA\nFutures Open Interest: DATA TIDAK TERSEDIA\nFunding Rate: DATA TIDAK TERSEDIA\nBukti Whale: TIDAK ADA\nTidak ada bukti whale masuk\n\nKesimpulan: NETRAL - Tidak ada bukti whale`; }
  let oi = 'DATA TIDAK TERSEDIA', funding = 'DATA TIDAK TERSEDIA';
  try {
    const [oiR, fR] = await Promise.all([
      getJson(`https://www.okx.com/api/v5/public/open-interest?instId=${nama}-USDT-SWAP`),
      getJson(`https://www.okx.com/api/v5/public/funding-rate?instId=${nama}-USDT-SWAP`),
    ]);
    if (oiR?.data?.[0]?.oiUsd) oi = fmtUsd(parseFloat(oiR.data[0].oiUsd)) + ' (OKX Futures)';
    if (fR?.data?.[0]?.fundingRate) funding = (parseFloat(fR.data[0].fundingRate) * 100).toFixed(4).replace('.', ',') + '% (OKX Futures)';
  } catch {}
  return [
    `${nama} - ${fmtHarga(parseFloat(t.lastPrice))} (24h: ${fmtPersen(parseFloat(t.priceChangePercent))})`,
    `Sumber harga: Binance Spot, ${waktuWIB()}`,
    `Spot Volume 24h: ${fmtUsd(parseFloat(t.quoteVolume))} (Binance Spot)`,
    `Futures Open Interest: ${oi}`,
    `Funding Rate: ${funding}`,
    'Bukti Whale: TIDAK ADA',
    'Tidak ada bukti whale masuk',
    '',
    'Kesimpulan: NETRAL - Tidak ada bukti whale',
  ].join('\n');
}
