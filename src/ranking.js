// Data terverifikasi saja. TANPA skor, TANPA Buy Ratio, TANPA label whale.
// Spot: Binance via data-api.binance.vision. Futures: OKX swap (OI + funding).
const BASE = 'https://data-api.binance.vision/api/v3';
const STABLE = ['USDT','USDC','RLUSD','USD1','FDUSD','TUSD','USDD','DAI','U','EUR','AEUR','XUSD','RWUSD','USDE','USDS','USD0','PYUSD','GUSD','BUSD','USDP','USDX','EURI'];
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
  if (Math.abs(v) >= 1e5) return (v / 1e6).toFixed(2) + 'M';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return v.toFixed(2);
}
function fmtHargaPolos(h) {
  if (h >= 1) return h.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  return h.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}

// /ranking: scanner Spot Binance live tanpa cache. 1 KERING + 1 BASAH.
// KERING = Taker Sell < 40% Total, BASAH = Taker Sell > 55% Total, Total 24j minimal 2M.
// Buy = taker buy Binance Spot, Sell = Spot Volume - Buy, Total = Buy + Sell.
const streakKering = new Map();
function fmtHargaList(h) {
  if (h >= 1000) return Math.round(h).toLocaleString('id-ID');
  if (h >= 1) return h.toFixed(2);
  return Number(h.toPrecision(3)).toString();
}
export async function buildRanking() {
  let semua;
  try { semua = await getJson(`${BASE}/ticker/24hr`); }
  catch { return 'RANKING SPOT BINANCE\nSpot Volume 24h: DATA TIDAK TERSEDIA'; }
  const kandidat = semua.filter(t => t.symbol.endsWith('USDT')
    && !STABLE.includes(t.symbol.slice(0, -4)) && !SAHAM_TOKEN.includes(t.symbol.slice(0, -4))
    && parseFloat(t.quoteVolume) >= 2e6);
  const rows = [];
  for (let i = 0; i < kandidat.length; i += 10) {
    await Promise.all(kandidat.slice(i, i + 10).map(async (t) => {
      try {
        const kl = await getJson(`${BASE}/klines?symbol=${t.symbol}&interval=1h&limit=25`);
        const k24 = kl.slice(-24), last = kl[kl.length - 1];
        let total = 0, buy = 0;
        for (const k of k24) { total += parseFloat(k[7]); buy += parseFloat(k[10]); }
        const totalR = Math.round(total), buyR = Math.round(buy);
        rows.push({ t, total: totalR, buy: buyR, sell: totalR - buyR,
          naik1h: (parseFloat(last[4]) / parseFloat(last[1]) - 1) * 100 });
      } catch {}
    }));
  }
  const sellPct = r => r.sell / r.total * 100;
  const lolos = rows.filter(r => r.total >= 2e6);
  const kering = lolos.filter(r => sellPct(r) < 40 && r.naik1h > -2)
    .sort((a, b) => sellPct(a) - sellPct(b))[0];
  if (!kering) { streakKering.clear(); return 'Ga ada yang KERING. Pegang USDT dulu.'; }
  const namaKering = kering.t.symbol.slice(0, -4);
  const streak = (streakKering.get(namaKering) || 0) + 1;
  streakKering.clear(); streakKering.set(namaKering, streak);
  const basah = lolos.filter(r => sellPct(r) > 55 && r !== kering)
    .sort((a, b) => sellPct(b) - sellPct(a))[0];
  const jam = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2');
  const blokKering = (r) => {
    const harga = parseFloat(r.t.lastPrice), persen = parseFloat(r.t.priceChangePercent);
    return `1. ${r.t.symbol.slice(0, -4)} - ${fmtHargaList(harga)} (24h: ${persen >= 0 ? '+' : ''}${persen.toFixed(2)}%, 1h: ${r.naik1h >= 0 ? '+' : ''}${r.naik1h.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)}\nStatus: KERING (ke-${streak}x) - ${streak >= 2 ? 'Barang Langka' : 'Pantau doang'}\nAksi: ${streak >= 2 ? 'MASUK 70%' : 'PANTAU DOANG, JANGAN MASUK'}\nSL: ${fmtHargaList(harga * 0.97)} | TP 1: ${fmtHargaList(harga * 1.03)} | TP 2: ${fmtHargaList(harga * 1.06)}`;
  };
  const blokBasah = (r) => {
    const harga = parseFloat(r.t.lastPrice), persen = parseFloat(r.t.priceChangePercent);
    return `2. ${r.t.symbol.slice(0, -4)} - ${fmtHargaList(harga)} (24h: ${persen >= 0 ? '+' : ''}${persen.toFixed(2)}%, 1h: ${r.naik1h >= 0 ? '+' : ''}${r.naik1h.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)}\nStatus: BASAH - Barang Banyak\nAksi: JANGAN MASUK`;
  };
  return `RANKING SPOT BINANCE - ${jam}\n\n${blokKering(kering)}${basah ? '\n\n' + blokBasah(basah) : ''}`;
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
