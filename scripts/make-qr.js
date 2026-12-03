// 產生電腦版「用手機掃描預約」的 QR code（qr.svg）。網址固定，只要跑一次：node scripts/make-qr.js
// 不用外部程式庫：位元組模式、版本 3、錯誤更正等級 M（可容許約 15% 損毀），演算法依 ISO/IEC 18004。
// 回傳模組陣列時另附自我檢查：從畫好的矩陣把資料讀回來，確認與原文一致，順序或遮罩寫錯就會失敗。
'use strict';
const fs = require('fs');
const path = require('path');

const URL_TEXT = 'https://adigu2025.github.io/book/';
const VER = 3, SIZE = VER * 4 + 17;           // 29 × 29
const DATA_CW = 44, EC_CW = 26;               // 版本 3-M：一個區塊，44 個資料字、26 個更正字
const EC_FORMAT_BITS = 0;                     // M 等級的格式碼是 00
const ALIGN = [6, 22];                        // 版本 3 對齊圖案中心

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(deg) {
  const r = new Array(deg).fill(0); r[deg - 1] = 1;
  let root = 1;
  for (let i = 0; i < deg; i++) {
    for (let j = 0; j < deg; j++) { r[j] = gfMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; }
    root = gfMul(root, 2);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift(); r.push(0);
    div.forEach((d, i) => { r[i] ^= gfMul(d, f); });
  }
  return r;
}

function codewords(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  if (bytes.length > DATA_CW - 2) throw new Error('網址太長，版本 3-M 最多 42 個位元組');
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0xec; data.length < DATA_CW; p ^= 0xec ^ 0x11) data.push(p);
  return data.concat(rsRemainder(data, rsDivisor(EC_CW)));
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
];

function build(text, mask) {
  const m = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const fn = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const set = (x, y, v) => { m[y][x] = v; fn[y][x] = true; };
  for (let i = 0; i < SIZE; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]].forEach(([cx, cy]) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) set(x, y, d !== 2 && d !== 4);
    }
  });
  ALIGN.forEach(ay => ALIGN.forEach(ax => {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === ALIGN[1]) || (ax === ALIGN[1] && ay === 6)) return; // 與定位圖案重疊
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // 格式資訊（先佔位，最後依遮罩寫入）
  const fmt = (() => {
    const d = (EC_FORMAT_BITS << 3) | mask; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    return ((d << 10) | r) ^ 0x5412;
  })();
  const fb = i => ((fmt >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, fb(i));
  set(8, 7, fb(6)); set(8, 8, fb(7)); set(7, 8, fb(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i));
  for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, fb(i));
  for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, fb(i));
  set(8, SIZE - 8, true); // 固定的深色模組
  // 資料：由右下角開始，兩欄一組上下來回
  const cw = codewords(text);
  let i = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < SIZE; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? SIZE - 1 - v : v;
      if (fn[y][x]) continue;
      const bit = i < cw.length * 8 ? ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1 : false;
      m[y][x] = bit !== MASKS[mask](x, y);
      i++;
    }
  }
  return { m, fn };
}

// 遮罩評分（四條規則），挑最低分的
function penalty(m) {
  let p = 0;
  const line = get => {
    for (let a = 0; a < SIZE; a++) {
      let run = 1;
      for (let b = 1; b <= SIZE; b++) {
        if (b < SIZE && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) p += run - 2; run = 1; }
      }
      const s = Array.from({ length: SIZE }, (_, b) => get(a, b) ? 1 : 0).join('');
      for (const pat of ['10111010000', '00001011101']) { let k = s.indexOf(pat); while (k >= 0) { p += 40; k = s.indexOf(pat, k + 1); } }
    }
  };
  line((a, b) => m[a][b]); line((a, b) => m[b][a]);
  for (let y = 0; y < SIZE - 1; y++) for (let x = 0; x < SIZE - 1; x++) {
    const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
  }
  const dark = m.flat().filter(Boolean).length;
  p += Math.floor(Math.abs(dark * 20 - SIZE * SIZE * 10) / (SIZE * SIZE)) * 10;
  return p;
}

// 自我檢查：讀回格式資訊與資料位元，解開遮罩後比對
function readBack(m, fn) {
  let fmt = 0;
  for (let i = 0; i < 8; i++) if (m[8][SIZE - 1 - i]) fmt |= 1 << i;
  for (let i = 8; i < 15; i++) if (m[SIZE - 15 + i][8]) fmt |= 1 << i;
  const mask = ((fmt ^ 0x5412) >>> 10) & 7;
  const bits = [];
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < SIZE; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? SIZE - 1 - v : v;
      if (!fn[y][x]) bits.push(m[y][x] !== MASKS[mask](x, y) ? 1 : 0);
    }
  }
  const num = (a, n) => parseInt(bits.slice(a, a + n).join(''), 2);
  const len = num(4, 8);
  const out = [];
  for (let k = 0; k < len; k++) out.push(num(12 + k * 8, 8));
  const cw = []; for (let k = 0; k < (DATA_CW + EC_CW) * 8; k += 8) cw.push(num(k, 8));
  const ecOk = rsRemainder(cw.slice(0, DATA_CW), rsDivisor(EC_CW)).every((v, k) => v === cw[DATA_CW + k]);
  return { mode: num(0, 4), text: Buffer.from(out).toString('utf8'), ecOk };
}

function make(text) {
  let best = null;
  for (let k = 0; k < 8; k++) { const b = build(text, k); const p = penalty(b.m); if (!best || p < best.p) best = { ...b, p, k }; }
  const back = readBack(best.m, best.fn);
  if (back.mode !== 4 || back.text !== text || !back.ecOk) throw new Error('QR code 自我檢查失敗：' + JSON.stringify(back));
  return best;
}

function svg(m, color) {
  const Q = 4, N = SIZE + Q * 2;
  let d = '';
  m.forEach((row, y) => row.forEach((c, x) => { if (c) d += 'M' + (x + Q) + ' ' + (y + Q) + 'h1v1h-1z'; }));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + N + ' ' + N + '" shape-rendering="crispEdges">' +
    '<title>' + URL_TEXT + '</title><rect width="' + N + '" height="' + N + '" fill="#fff"/><path fill="' + color + '" d="' + d + '"/></svg>\n';
}

if (require.main === module) {
  const b = make(URL_TEXT);
  fs.writeFileSync(path.join(__dirname, '..', 'qr.svg'), svg(b.m, '#152831'));
  console.log('已產生 qr.svg（版本 3-M、遮罩 ' + b.k + '），自我檢查通過');
}
module.exports = { make, svg, URL_TEXT };
