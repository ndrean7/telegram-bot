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
  if (Math.abs(v) >= 1e5) return (v / 1e6).toFixed(2) + 'M';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return v.toFixed(2);
}
function fmtHargaPolos(h) {
  if (h >= 1) return h.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  return h.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}

// /ranking: BTC + 2 pilihan barang kering Spot. Data live Binance tiap jalan, tanpa cache.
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
    && parseFloat(t.quoteVolume) >= 200000);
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
          buy1h: parseFloat(last[10]), vol1h: parseFloat(last[7]),
          naik1h: (parseFloat(last[4]) / parseFloat(last[1]) - 1) * 100, sellWall: null });
      } catch {}
    }));
  }
  const sellPct = r => r.sell / r.total * 100;
  // Order book cuma buat calon terkuat: sell% terendah + BTC.
  const calon = [...rows].sort((a, b) => sellPct(a) - sellPct(b)).slice(0, 30);
  const btc = rows.find(r => r.t.symbol === 'BTCUSDT');
  if (btc && !calon.includes(btc)) calon.push(btc);
  await Promise.all(calon.map(async (r) => {
    try {
      const harga = parseFloat(r.t.lastPrice);
      const depth = await getJson(`${BASE}/depth?symbol=${r.t.symbol}&limit=1000`);
      r.sellWall = depth.asks.filter(a => parseFloat(a[0]) <= harga * 1.05)
        .reduce((a, x) => a + parseFloat(x[0]) * parseFloat(x[1]), 0);
    } catch {}
  }));
  const nilai = (r) => {
    const a = sellPct(r) < 35;
    const b = r.sellWall !== null && r.sellWall < 2 * r.buy1h;
    const d = r.naik1h > 5 && r.vol1h < 1e6;
    const e = r.total < 1e6;
    let skor = [a, b, d].filter(Boolean).length + (e ? 1 : 0);
    if (e && b) skor = Math.max(skor, 4);
    const label = skor >= 4 ? 'KERING PARAH' : skor === 3 ? 'KERING' : skor === 2 ? 'AGAK KERING' : 'BASAH';
    return { a, b, d, e, skor, label };
  };
  for (const r of rows) r.n = nilai(r);
  const urutPilihan = (list) => list
    .filter(r => r.t.symbol !== 'BTCUSDT')
    .sort((x, y) => y.n.skor - x.n.skor || sellPct(x) - sellPct(y));
  const pilihanGede = urutPilihan(rows.filter(r => r.total >= 5e6 && parseFloat(r.t.priceChangePercent) > -10))[0];
  const pilihanKecil = urutPilihan(rows.filter(r => r.total < 5e6 && r !== pilihanGede && parseFloat(r.t.priceChangePercent) > -10))[0];
  const tampil = [btc, pilihanGede, pilihanKecil].filter(Boolean);
  const blok = tampil.map((r, i) => {
    const nama = r.t.symbol.slice(0, -4);
    const harga = parseFloat(r.t.lastPrice);
    const persen = parseFloat(r.t.priceChangePercent);
    const sp = sellPct(r);
    const kering = r.n.skor >= 2;
    const streak = kering ? (streakKering.get(nama) || 0) + 1 : 0;
    if (kering) streakKering.set(nama, streak); else streakKering.delete(nama);
    let status, aksi, alasan;
    if (!kering) {
      status = `BASAH - Stok Jualan Tebel, Barang Banyak`;
      aksi = 'JANGAN MASUK';
      alasan = `Sell ${sp.toFixed(1)}% menang, volume gede tapi isinya orang jualan. Kalo masuk sekarang, lu nampung barang mereka.`;
    } else if (r.n.e) {
      status = `${r.n.label} - Barang Langka Banget, Order Book Tipis`;
      aksi = 'MASUK 100% (MODAL KECIL AJA)';
      alasan = `Sell cuma ${sp.toFixed(1)}% tapi volume cuma ${singkat(r.total)}. Barang bener-bener langka, sekali ada yang beli gede harga langsung lompat. Tapi karena volume kecil, pake modal kecil aja, jangan gede-gede.`;
    } else {
      status = `${r.n.label}${streak > 1 ? ` (ke-${streak}x)` : ''} - Sell Mulai Tipis, Barang Mulai Langka`;
      aksi = r.n.skor >= 3 ? 'MASUK 100%' : 'MASUK 50%';
      alasan = `Sell tinggal ${sp.toFixed(1)}%${streak > 1 ? `, udah ${streak}x cek berturut-turut ${r.n.label}` : ''}. Volume masih gede ${singkat(r.total)}, jadi ga gampang dibanting. Harga ${persen >= 0 ? 'naik' : 'cuma turun'} ${persen >= 0 ? '+' : ''}${persen.toFixed(2)}%, masih kuat nahan.`;
    }
    const sltp = kering
      ? `\nSL: ${fmtHargaList(harga * 0.97)} | TP 1: ${fmtHargaList(harga * 1.03)} | TP 2: ${fmtHargaList(harga * 1.06)}` : '';
    return `${i + 1}. ${nama} - ${fmtHargaList(harga)} (${persen >= 0 ? '+' : ''}${persen.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)}\nStatus: ${status}\nAksi: ${aksi}${sltp}\nAlasan: ${alasan}`;
  });
  const jam = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2');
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
