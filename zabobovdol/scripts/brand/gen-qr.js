// Растерни QR кодове (PNG, без SVG) за листовете за печат.
//   node scripts/brand/gen-qr.js        (от zabobovdol/)
// Кодът води към страницата с ?s=print — статистиката брои само „от хартия“,
// без да се знае кой го е сканирал.
const path = require("node:path");
const QRCode = require("qrcode");

const BASE = "https://zabobovdol.carbonstealth.eu";
const JOBS = [{ out: "public/qr-ai.png", url: `${BASE}/ai?s=print` }];

(async () => {
  for (const j of JOBS) {
    await QRCode.toFile(path.resolve(__dirname, "../..", j.out), j.url, {
      type: "png",
      errorCorrectionLevel: "Q",
      margin: 4, // тихото поле по стандарт — без него някои телефони не разчитат от хартия
      width: 480,
      color: { dark: "#000000ff", light: "#ffffffff" },
    });
    console.log("✔", j.out, "→", j.url);
  }
})();
