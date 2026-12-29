// Data terverifikasi saja. TANPA skor, TANPA Buy Ratio, TANPA label whale.
// Spot: Binance via data-api.binance.vision. Futures: OKX swap (OI + funding).
const BASE = 'https://data-api.binance.vision/api/v3';
const STABLE = ['USDT','USDC','RLUSD','USD1','FDUSD','TUSD','USDD','DAI','U','EUR','AEUR','XUSD','RWUSD','USDE','USDS','USD0','PYUSD','GUSD','BUSD','USDP','USDX','EURI'];
// Saham token Binance (bukan coin crypto) — jangan dimasukkan.
const SAHAM_TOKEN = ['NVDAB','SOXLB','SNDKB','SOXSB','MSTRB','SPCXB','CRCLB','KORUB','SNXXB','GOOGLB','QQQB','EWYB','NBISB','INTCB','SKHYB','TSLAB','IRENB','TQQQB','BMNRB','AAPLB','COINB','NVDLB','TSLLB','MSTLB','MSFTB','AMZNB','METAB','SPYB','USARB','DRAMB','LITEB','ANTB'];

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

// /ranking: scanner swing Spot Binance live tanpa cache.
// KERING = Sell 24h <40% 2x cek (jeda 15 menit), Volume >2M, 1h ijo & 24h <+8%,
// Bid% > Ask% order book, bukan saham token. Inflow: DATA TIDAK TERSEDIA (tidak ada sumber netflow).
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
    && parseFloat(t.quoteVolume) > 2e6);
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
          naik1h: (parseFloat(last[4]) / parseFloat(last[1]) - 1) * 100, bidPct: null, askPct: null });
      } catch {}
    }));
  }
  const sellPct = r => r.sell / r.total * 100;
  const lolosAwal = rows.filter(r => r.total > 2e6 && sellPct(r) < 40
    && r.naik1h > 0 && parseFloat(r.t.priceChangePercent) < 8);
  await Promise.all(lolosAwal.map(async (r) => {
    try {
      const depth = await getJson(`${BASE}/depth?symbol=${r.t.symbol}&limit=1000`);
      const bid = depth.bids.reduce((a, x) => a + parseFloat(x[0]) * parseFloat(x[1]), 0);
      const ask = depth.asks.reduce((a, x) => a + parseFloat(x[0]) * parseFloat(x[1]), 0);
      r.bidPct = bid / (bid + ask) * 100; r.askPct = ask / (bid + ask) * 100;
    } catch {}
  }));
  const lolos = lolosAwal.filter(r => r.bidPct !== null && r.bidPct > r.askPct)
    .sort((a, b) => sellPct(a) - sellPct(b));
  const jam = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2');
  if (!lolos.length) {
    streakKering.clear();
    const watch = rows.filter(r => r.total > 2e6).sort((a, b) => sellPct(a) - sellPct(b)).slice(0, 2);
    const baris = watch.map((r, i) =>
      `${i + 1}. ${r.t.symbol.slice(0, -4)} - ${fmtHargaList(parseFloat(r.t.lastPrice))} (24h: ${parseFloat(r.t.priceChangePercent) >= 0 ? '+' : ''}${parseFloat(r.t.priceChangePercent).toFixed(2)}%, 1h: ${r.naik1h >= 0 ? '+' : ''}${r.naik1h.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)} | Sell ${sellPct(r).toFixed(1)}%`);
    return `ga ada yang KERING\n\nWatchlist paling deket:\n${baris.join('\n\n')}`;
  }
  const sekarang = Date.now();
  const blok = lolos.map((r, i) => {
    const nama = r.t.symbol.slice(0, -4), harga = parseFloat(r.t.lastPrice);
    const prev = streakKering.get(nama);
    let cek = 1, sellCek1 = sellPct(r);
    if (prev && sekarang - prev.waktu >= 15 * 60 * 1000) { cek = prev.cek + 1; sellCek1 = prev.sellPct; }
    else if (prev) { cek = prev.cek; sellCek1 = prev.sellCek1; }
    streakKering.set(nama, { cek, waktu: sekarang, sellPct: sellPct(r), sellCek1 });
    return `${i + 1}. ${nama} - entry ${fmtHargaList(harga)} (24h: ${parseFloat(r.t.priceChangePercent) >= 0 ? '+' : ''}${parseFloat(r.t.priceChangePercent).toFixed(2)}%, 1h: +${r.naik1h.toFixed(2)}%)\nSell cek 1: ${sellCek1.toFixed(1)}% | Sell cek 2: ${sellPct(r).toFixed(1)}% (ke-${cek}x)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)}\nBid: ${r.bidPct.toFixed(1)}% | Ask: ${r.askPct.toFixed(1)}%\nInflow: DATA TIDAK TERSEDIA\nSL swing: ${fmtHargaList(harga * 0.91)} (-9%) | TP1: ${fmtHargaList(harga * 1.14)} (+14%) | TP2: ${fmtHargaList(harga * 1.33)} (+33%)\nAlasan: Sell di bawah 40%, volume di atas 2M, 1h ijo belum kepompa, Bid menang dari Ask.`;
  });
  return `RANKING SPOT BINANCE - ${jam}\n\n${blok.join('\n\n')}`;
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
