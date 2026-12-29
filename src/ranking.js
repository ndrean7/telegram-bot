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

// /ranking: scanner 4H Spot Binance live tanpa cache, volume 24h >2M.
// KERING = Sell 4H <40%, SEMI-KERING = Sell 40-45%. Top 10 Sell% terkecil.
function fmtHargaList(h) {
  if (h >= 1000) return String(Math.round(h));
  if (h >= 1) return h.toFixed(2);
  return Number(h.toPrecision(3)).toString();
}
export async function buildRanking() {
  let semua;
  try { semua = await getJson(`${BASE}/ticker/24hr`); }
  catch { return 'RANKING SPOT BINANCE\nSpot Volume 24h: DATA TIDAK TERSEDIA'; }
  const kandidat = semua.filter(t => t.symbol.endsWith('USDT')
    && !STABLE.includes(t.symbol.slice(0, -4)) && !['PAXG','XAUT'].includes(t.symbol.slice(0, -4)) && !SAHAM_TOKEN.includes(t.symbol.slice(0, -4))
    && parseFloat(t.quoteVolume) > 2e6);
  const rows = [];
  for (let i = 0; i < kandidat.length; i += 10) {
    await Promise.all(kandidat.slice(i, i + 10).map(async (t) => {
      try {
        const kl = await getJson(`${BASE}/klines?symbol=${t.symbol}&interval=1h&limit=5`);
        const k4 = kl.slice(-4), last = kl[kl.length - 1];
        let total = 0, buy = 0;
        for (const k of k4) { total += parseFloat(k[7]); buy += parseFloat(k[10]); }
        const totalR = Math.round(total), buyR = Math.round(buy);
        rows.push({ t, total: totalR, buy: buyR, sell: totalR - buyR,
          naik1h: (parseFloat(last[4]) / parseFloat(last[1]) - 1) * 100 });
      } catch {}
    }));
  }
  const sellPct = r => r.sell / r.total * 100;
  const urut = rows.sort((a, b) => sellPct(a) - sellPct(b));
  const top = urut.filter(r => parseFloat(r.t.priceChangePercent) <= 8).slice(0, 10);
  const pump = urut.filter(r => parseFloat(r.t.priceChangePercent) > 8).slice(0, 5);
  const jam = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).replace(' pukul ', ' ').replace(',', '').replace(/(\d{2})\.(\d{2})$/, '$1:$2');
  const adaKering = top.some(r => sellPct(r) < 40);
  const blok = top.map((r, i) => {
    const status = sellPct(r) < 40 ? 'KERING' : sellPct(r) <= 45 ? 'SEMI-KERING' : 'NETRAL';
    return `${i + 1}. ${r.t.symbol.slice(0, -4)} - ${fmtHargaList(parseFloat(r.t.lastPrice))} (24h: ${parseFloat(r.t.priceChangePercent) >= 0 ? '+' : ''}${parseFloat(r.t.priceChangePercent).toFixed(2)}%, 1h: ${r.naik1h >= 0 ? '+' : ''}${r.naik1h.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)} | Sell ${sellPct(r).toFixed(1)}% | ${status}`;
  });
  const blokPump = pump.map((r, i) =>
    `${i + 1}. ${r.t.symbol.slice(0, -4)} - ${fmtHargaList(parseFloat(r.t.lastPrice))} (24h: +${parseFloat(r.t.priceChangePercent).toFixed(2)}%, 1h: ${r.naik1h >= 0 ? '+' : ''}${r.naik1h.toFixed(2)}%)\nBuy: ${singkat(r.buy)} | Sell: ${singkat(r.sell)} | Total: ${singkat(r.total)} | Sell ${sellPct(r).toFixed(1)}% | BASAH / UDAH PUMP`);
  return `${adaKering ? 'KERING 4H' : 'ga ada yang KERING\nSEMI-KERING 4H'} - ${jam}\n\n${blok.join('\n\n')}${blokPump.length ? '\n\nBASAH / UDAH PUMP:\n' + blokPump.join('\n\n') : ''}`;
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
