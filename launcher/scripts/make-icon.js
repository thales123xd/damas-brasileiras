/*
 * Gera os ícones e a arte lateral do instalador sem dependências externas.
 * Uso: node launcher/scripts/make-icon.js
 * Saídas: build/icon.png, build/icon.ico, build/installerSidebar.bmp, launcher/assets/icon.png
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const BUILD = path.join(ROOT, 'build');
const ASSETS = path.join(ROOT, 'launcher', 'assets');

function hex(str) {
  const s = str.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function mix(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
  }
  blend(x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const sa = Math.max(0, Math.min(1, a));
    const da = this.px[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    this.px[i] = Math.round((r * sa + this.px[i] * da * (1 - sa)) / oa);
    this.px[i + 1] = Math.round((g * sa + this.px[i + 1] * da * (1 - sa)) / oa);
    this.px[i + 2] = Math.round((b * sa + this.px[i + 2] * da * (1 - sa)) / oa);
    this.px[i + 3] = Math.round(oa * 255);
  }
  // retângulo com cantos arredondados e preenchimento sólido ou gradiente vertical
  roundRect(x, y, w, h, r, fillTop, fillBottom, alpha) {
    const top = Array.isArray(fillTop) ? fillTop : hex(fillTop);
    const bottom = Array.isArray(fillBottom) ? fillBottom : (Array.isArray(fillTop) ? fillTop : hex(fillTop));
    for (let py = Math.floor(y); py < y + h; py++) {
      for (let pxx = Math.floor(x); pxx < x + w; pxx++) {
        const dx = pxx + 0.5;
        const dy = py + 0.5;
        let inside = false;
        if (dx >= x + r && dx <= x + w - r) inside = dy >= y && dy <= y + h;
        else if (dy >= y + r && dy <= y + h - r) inside = dx >= x && dx <= x + w;
        else {
          const cx = dx < x + r ? x + r : x + w - r;
          const cy = dy < y + r ? y + r : y + h - r;
          inside = (dx - cx) * (dx - cx) + (dy - cy) * (dy - cy) <= r * r;
        }
        if (!inside) continue;
        const t = (dy - y) / h;
        const c = mix(top, bottom, Math.max(0, Math.min(1, t)));
        this.blend(pxx, py, c[0], c[1], c[2], alpha == null ? 1 : alpha);
      }
    }
  }
  roundRectStroke(x, y, w, h, r, fill, thickness, alpha) {
    const c = Array.isArray(fill) ? fill : hex(fill);
    const outer = new Canvas(this.w, this.h);
    outer.roundRect(x, y, w, h, r, c, c, 1);
    const inner = new Canvas(this.w, this.h);
    inner.roundRect(x + thickness, y + thickness, w - 2 * thickness, h - 2 * thickness, Math.max(0, r - thickness), c, c, 1);
    for (let py = 0; py < this.h; py++) {
      for (let px = 0; px < this.w; px++) {
        const i = (py * this.w + px) * 4;
        if (outer.px[i + 3] > 0 && inner.px[i + 3] === 0) {
          this.blend(px, py, c[0], c[1], c[2], alpha == null ? 1 : alpha);
        }
      }
    }
  }
  circle(cx, cy, r, fillTop, fillBottom, alpha) {
    const top = Array.isArray(fillTop) ? fillTop : hex(fillTop);
    const bottom = Array.isArray(fillBottom) ? fillBottom : top;
    for (let py = Math.floor(cy - r); py <= cy + r; py++) {
      for (let px = Math.floor(cx - r); px <= cx + r; px++) {
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (d > r) continue;
        const edge = Math.min(1, r - d);
        const t = (py + 0.5 - (cy - r)) / (2 * r);
        const c = mix(top, bottom, Math.max(0, Math.min(1, t)));
        this.blend(px, py, c[0], c[1], c[2], (alpha == null ? 1 : alpha) * edge);
      }
    }
  }
  ring(cx, cy, r, thickness, color, alpha) {
    const c = Array.isArray(color) ? color : hex(color);
    for (let py = Math.floor(cy - r); py <= cy + r; py++) {
      for (let px = Math.floor(cx - r); px <= cx + r; px++) {
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (d > r || d < r - thickness) continue;
        const edge = Math.min(1, Math.min(r - d, d - (r - thickness)));
        this.blend(px, py, c[0], c[1], c[2], (alpha == null ? 1 : alpha) * Math.max(0, edge));
      }
    }
  }
  polygon(points, color, alpha) {
    const c = Array.isArray(color) ? color : hex(color);
    const xs = points.map(function (p) { return p[0]; });
    const ys = points.map(function (p) { return p[1]; });
    for (let py = Math.floor(Math.min.apply(null, ys)); py <= Math.ceil(Math.max.apply(null, ys)); py++) {
      for (let pxx = Math.floor(Math.min.apply(null, xs)); pxx <= Math.ceil(Math.max.apply(null, xs)); pxx++) {
        if (pointInPoly(pxx + 0.5, py + 0.5, points)) this.blend(pxx, py, c[0], c[1], c[2], alpha == null ? 1 : alpha);
      }
    }
  }
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    const hit = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function drawLogo(size) {
  const c = new Canvas(size, size);
  const s = size / 256;
  // fundo arredondado com gradiente azul-marinho
  c.roundRect(6 * s, 6 * s, 244 * s, 244 * s, 52 * s, '#1d3060', '#080e20', 1);
  // brilho dourado no topo
  c.roundRect(10 * s, 10 * s, 236 * s, 86 * s, 46 * s, '#34509a', '#1d3060', 0.35);
  // borda dourada
  c.roundRectStroke(6 * s, 6 * s, 244 * s, 244 * s, 52 * s, '#e0b45a', 7 * s, 1);
  c.roundRectStroke(15 * s, 15 * s, 226 * s, 226 * s, 43 * s, '#f6d68a', 2 * s, 0.55);

  // tabuleiro 8x8 em perspectiva simples (quadrado central)
  const bx = 58 * s, by = 58 * s, cell = 17.5 * s, n = 8;
  const boardSize = cell * n;
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      const light = (r + col) % 2 === 0;
      const x = bx + col * cell;
      const y = by + r * cell;
      c.roundRect(x, y, cell + 0.4, cell + 0.4, 1.2 * s, light ? '#f4e4c1' : '#7a4a27', light ? '#e6cf9f' : '#5c3419', 1);
    }
  }
  // moldura do tabuleiro
  c.roundRectStroke(bx, by, boardSize, boardSize, 4 * s, '#3a2412', 5 * s, 0.95);

  // peça dourada (dama) no centro
  const cx = 128 * s, cy = 128 * s;
  c.circle(cx, cy + 5 * s, 33 * s, '#3a2412', '#3a2412', 0.45); // sombra
  c.circle(cx, cy, 31 * s, '#f7dc8b', '#c98f2e', 1);
  c.ring(cx, cy, 31 * s, 5 * s, '#8a5a16', 1);
  c.ring(cx, cy, 22 * s, 2.5 * s, '#fff0c0', 0.8);
  // coroa simples
  const crown = [
    [cx - 14 * s, cy + 9 * s], [cx - 16 * s, cy - 7 * s], [cx - 7 * s, cy + 1 * s],
    [cx, cy - 12 * s], [cx + 7 * s, cy + 1 * s], [cx + 16 * s, cy - 7 * s],
    [cx + 14 * s, cy + 9 * s]
  ];
  c.polygon(crown, '#5a3410', 0.95);
  c.roundRect(cx - 15 * s, cy + 8 * s, 30 * s, 5 * s, 2 * s, '#5a3410', '#5a3410', 0.95);

  return c;
}

function encodePNG(canvas) {
  const w = canvas.w, h = canvas.h;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w * 4; x++) raw[y * (w * 4 + 1) + 1 + x] = canvas.px[y * w * 4 + x];
  }
  function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
      c = (crc ^ buf[n]) & 0xff;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function encodeICO(png, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // tipo ícone
  header.writeUInt16LE(1, 4); // 1 imagem
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, png]);
}

function encodeBMP24(canvas, flipY) {
  const w = canvas.w, h = canvas.h;
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const dataSize = rowSize * h;
  const buf = Buffer.alloc(54 + dataSize);
  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(54 + dataSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(dataSize, 34);
  for (let y = 0; y < h; y++) {
    const srcY = y; // já desenhamos pensando na orientação final
    const dstRow = h - 1 - srcY;
    for (let x = 0; x < w; x++) {
      const i = (srcY * w + x) * 4;
      const o = 54 + dstRow * rowSize + x * 3;
      buf[o] = canvas.px[i + 2];
      buf[o + 1] = canvas.px[i + 1];
      buf[o + 2] = canvas.px[i];
    }
  }
  void flipY;
  return buf;
}

function drawSidebar() {
  const c = new Canvas(164, 314);
  c.roundRect(0, 0, 164, 314, 0, '#16264d', '#070c1a', 1);
  // padrão de tabuleiro suave no fundo
  for (let r = 0; r < 14; r++) {
    for (let col = 0; col < 8; col++) {
      if ((r + col) % 2 === 0) continue;
      c.roundRect(col * 20.5, r * 22.5, 20.5, 22.5, 0, '#ffffff', '#ffffff', 0.035);
    }
  }
  c.roundRect(0, 0, 164, 6, 0, '#e0b45a', '#e0b45a', 1);
  c.roundRect(0, 308, 164, 6, 0, '#e0b45a', '#e0b45a', 1);
  // logo
  const logo = drawLogo(100);
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const i = ((y + 0) * 100 + x) * 4;
      const a = logo.px[i + 3] / 255;
      if (a > 0) c.blend(x + 32, y + 70, logo.px[i], logo.px[i + 1], logo.px[i + 2], a);
    }
  }
  // "peças" decorativas no rodapé
  c.circle(52, 252, 17, '#f7dc8b', '#c98f2e', 1);
  c.ring(52, 252, 17, 3, '#8a5a16', 1);
  c.circle(112, 252, 17, '#f4e4c1', '#d9bd86', 1);
  c.ring(112, 252, 17, 3, '#7a4a27', 1);
  return c;
}

fs.mkdirSync(BUILD, { recursive: true });
fs.mkdirSync(ASSETS, { recursive: true });

const logo256 = drawLogo(256);
const png256 = encodePNG(logo256);
fs.writeFileSync(path.join(BUILD, 'icon.png'), png256);
fs.writeFileSync(path.join(ASSETS, 'icon.png'), png256);
fs.writeFileSync(path.join(BUILD, 'icon.ico'), encodeICO(png256, 256));

// ícone menor para a barra de título (PNG 64)
const logo64 = drawLogo(64);
fs.writeFileSync(path.join(ASSETS, 'icon-64.png'), encodePNG(logo64));

fs.writeFileSync(path.join(BUILD, 'installerSidebar.bmp'), encodeBMP24(drawSidebar()));

console.log('Ícones gerados em build/ e launcher/assets/.');
