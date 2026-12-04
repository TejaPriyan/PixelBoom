// Zero-dependency ISO/IEC 18004 QR Code encoder (Versions 1–10, Error Correction Level M, UTF-8 Byte mode)
// + styled rounded-module canvas renderer. Pure JS so it works 100% offline in browser and Node tests.
import { makeCanvas } from './assets.js';

// [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters]
const V_M = [
  null,
  [26, 10, 1, 16, 0, 0, []],
  [44, 16, 1, 28, 0, 0, [6, 18]],
  [70, 26, 1, 44, 0, 0, [6, 22]],
  [100, 18, 2, 32, 0, 0, [6, 26]],
  [134, 24, 2, 43, 0, 0, [6, 30]],
  [172, 16, 4, 27, 0, 0, [6, 34]],
  [196, 18, 4, 31, 0, 0, [6, 22, 38]],
  [242, 22, 2, 38, 2, 39, [6, 24, 42]],
  [292, 22, 3, 36, 2, 37, [6, 26, 46]],
  [346, 26, 4, 43, 1, 44, [6, 28, 50]],
];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
})();
const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function rsGenerator(deg) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < deg; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen), rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
  }
  return rem;
}

function formatBitsM(mask) {
  // EC Level M = 00, combined with 3-bit mask -> 5-bit data, BCH(15,5) with generator 0x537, XOR mask 0x5412
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  return ((data << 10) | rem) ^ 0x5412;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penaltyScore(modules, size) {
  let score = 0;
  // Rule 1: runs of >= 5 identical modules in rows and cols
  for (let i = 0; i < size; i++) {
    let runR = 1, runC = 1;
    for (let j = 1; j < size; j++) {
      if (modules[i * size + j] === modules[i * size + j - 1]) { runR++; if (runR === 5) score += 3; else if (runR > 5) score++; } else runR = 1;
      if (modules[j * size + i] === modules[(j - 1) * size + i]) { runC++; if (runC === 5) score += 3; else if (runC > 5) score++; } else runC = 1;
    }
  }
  // Rule 2: 2x2 solid blocks
  for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
    const v = modules[r * size + c];
    if (v === modules[r * size + c + 1] && v === modules[(r + 1) * size + c] && v === modules[(r + 1) * size + c + 1]) score += 3;
  }
  // Rule 4: dark/light balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) if (modules[i]) dark++;
  score += Math.floor(Math.abs((dark * 100) / modules.length - 50) / 5) * 10;
  return score;
}

export function encodeQr(text) {
  const bytes = new TextEncoder().encode(String(text ?? '').trim());
  if (!bytes.length) throw new Error('Enter a link or short message for the QR code.');

  // Pick smallest version 1..10 that fits UTF-8 payload
  let ver = 0;
  for (let v = 1; v <= 10; v++) {
    const [, , g1b, g1d, g2b, g2d] = V_M[v];
    const dataCap = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 <= dataCap * 8) { ver = v; break; }
  }
  if (!ver) throw new Error('That text is too long for a compact QR code (keep it under 210 characters).');

  const [, ecLen, g1b, g1d, g2b, g2d, align] = V_M[ver];
  const totalData = g1b * g1d + g2b * g2d;

  // Bitstream: Mode 0100 (Byte), char count, bytes, terminator, pad bytes 0xEC / 0x11
  const bits = [];
  const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  pushBits(0b0100, 4);
  pushBits(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataWords = new Uint8Array(totalData);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataWords[i] = v;
  }
  for (let i = bits.length / 8, alt = 0; i < totalData; i++, alt ^= 1) dataWords[i] = alt ? 0x11 : 0xec;

  // Split into blocks, compute Reed-Solomon EC, and interleave
  const blocks = [], ecs = [];
  let off = 0;
  for (let i = 0; i < g1b; i++) { const b = dataWords.slice(off, off + g1d); off += g1d; blocks.push(b); ecs.push(rsRemainder(b, ecLen)); }
  for (let i = 0; i < g2b; i++) { const b = dataWords.slice(off, off + g2d); off += g2d; blocks.push(b); ecs.push(rsRemainder(b, ecLen)); }
  const codewords = [];
  const maxD = Math.max(g1d, g2d);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) codewords.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) codewords.push(e[i]);

  // Build matrix & function-pattern reservation mask
  const size = 17 + ver * 4;
  const base = new Uint8Array(size * size), reserved = new Uint8Array(size * size);
  const setFn = (r, c, dark) => { if (r < 0 || r >= size || c < 0 || c >= size) return; base[r * size + c] = dark ? 1 : 0; reserved[r * size + c] = 1; };

  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark = inOuter && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      setFn(r0 + dr, c0 + dc, dark);
    }
  };
  placeFinder(0, 0); placeFinder(0, size - 7); placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }

  for (const ar of align) for (const ac of align) {
    if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= size - 9) || (ar >= size - 9 && ac <= 8)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      setFn(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }

  // Reserve format areas + dark module
  for (let i = 0; i < 9; i++) { if (i !== 6) { reserved[8 * size + i] = 1; reserved[i * size + 8] = 1; } }
  for (let i = 0; i < 8; i++) { reserved[8 * size + (size - 1 - i)] = 1; reserved[(size - 1 - i) * size + 8] = 1; }
  setFn(size - 8, 8, true);

  // Place data bits in upward/downward 2-column zig-zags
  let bitIdx = 0, up = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc, idx = r * size + c;
        if (reserved[idx]) continue;
        const byteIdx = bitIdx >> 3;
        const dark = byteIdx < codewords.length ? ((codewords[byteIdx] >>> (7 - (bitIdx & 7))) & 1) === 1 : false;
        base[idx] = dark ? 1 : 0;
        bitIdx++;
      }
    }
    up = !up;
  }

  const writeFormat = (grid, mask) => {
    const f = formatBitsM(mask);
    const bit = (i) => ((f >>> i) & 1);
    const rCoords = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0];
    const cCoords = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8];
    for (let i = 0; i < 15; i++) grid[rCoords[i] * size + cCoords[i]] = bit(14 - i);
    for (let i = 0; i < 7; i++) grid[(size - 1 - i) * size + 8] = bit(i);
    for (let i = 7; i < 15; i++) grid[8 * size + (size - 15 + i)] = bit(i);
  };

  // Pick lowest-penalty mask
  let best = null, bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const cand = base.slice(), fn = MASKS[m];
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (!reserved[idx] && fn(r, c)) cand[idx] ^= 1;
    }
    writeFormat(cand, m);
    const sc = penaltyScore(cand, size);
    if (sc < bestScore) { bestScore = sc; best = cand; }
  }
  return { version: ver, size, modules: best };
}

// Render QR matrix to a crisp canvas with rounded quiet-zone card and optional centre icon/emoji badge.
export function renderQrCanvas(text, { pixelSize = 512, fg = '#2b2250', bg = '#ffffff', rounded = true, badgeText = '' } = {}) {
  const { size, modules } = encodeQr(text);
  const quiet = 3, total = size + quiet * 2;
  const c = makeCanvas(pixelSize, pixelSize), g = c.getContext('2d');
  const cell = pixelSize / total, pad = pixelSize * 0.04;

  g.clearRect(0, 0, pixelSize, pixelSize);
  if (bg && bg !== 'transparent') {
    g.fillStyle = bg;
    g.beginPath();
    const rr = rounded ? pixelSize * 0.08 : 0;
    g.moveTo(rr, 0); g.arcTo(pixelSize, 0, pixelSize, pixelSize, rr); g.arcTo(pixelSize, pixelSize, 0, pixelSize, rr);
    g.arcTo(0, pixelSize, 0, 0, rr); g.arcTo(0, 0, pixelSize, 0, rr); g.closePath();
    g.fill();
  }

  // Reserve a small centre zone (< 14% area, well within Level M 15% recovery) when badgeText is set
  const mid = size / 2, badgeRad = badgeText ? size * 0.14 : 0;
  g.fillStyle = fg;
  for (let r = 0; r < size; r++) {
    for (let col = 0; col < size; col++) {
      if (!modules[r * size + col]) continue;
      if (badgeRad && Math.hypot(r + 0.5 - mid, col + 0.5 - mid) < badgeRad) continue;
      const x = (col + quiet) * cell, y = (r + quiet) * cell;
      if (rounded) {
        const rad = cell * 0.32;
        g.beginPath();
        g.moveTo(x + rad, y); g.arcTo(x + cell, y, x + cell, y + cell, rad); g.arcTo(x + cell, y + cell, x, y + cell, rad);
        g.arcTo(x, y + cell, x, y, rad); g.arcTo(x, y, x + cell, y, rad); g.closePath();
        g.fill();
      } else {
        g.fillRect(x, y, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  if (badgeText) {
    const bx = pixelSize / 2, by = pixelSize / 2, br = badgeRad * cell * 1.05;
    g.fillStyle = bg && bg !== 'transparent' ? bg : '#ffffff';
    g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill();
    g.strokeStyle = fg; g.lineWidth = Math.max(2, cell * 0.35); g.stroke();
    g.fillStyle = fg; g.font = `700 ${Math.round(br * 1.15)}px Poppins, "Segoe UI Emoji", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(badgeText).slice(0, 2), bx, by + br * 0.04);
  }
  void pad;
  return c;
}
