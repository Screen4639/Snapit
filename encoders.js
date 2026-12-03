// Pure encoders with no size limit. Used by offscreen.js (and testable in Node).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bufs) {
  let c = 0xFFFFFFFF;
  for (const b of bufs) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, datas) {
  const t = new TextEncoder().encode(type);
  const len = datas.reduce((a, d) => a + d.length, 0);
  const head = new Uint8Array(8);
  new DataView(head.buffer).setUint32(0, len);
  head.set(t, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32([t, ...datas]));
  return [head, ...datas, crc];
}

/**
 * Streaming PNG encoder for any height.
 * getRGBA(y0, h) must resolve to a Uint8ClampedArray/Uint8Array of W*h*4 RGBA bytes.
 */
async function encodePng(W, H, getRGBA, rowsPerSlice = 1024) {
  const cs = new CompressionStream('deflate'); // zlib format, which PNG needs
  const writer = cs.writable.getWriter();
  const compressed = [];
  const reading = (async () => {
    const rd = cs.readable.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      compressed.push(value);
    }
  })();

  const rowLen = W * 3 + 1;
  for (let y0 = 0; y0 < H; y0 += rowsPerSlice) {
    const h = Math.min(rowsPerSlice, H - y0);
    const px = await getRGBA(y0, h);
    const out = new Uint8Array(rowLen * h);
    for (let y = 0; y < h; y++) {
      let o = y * rowLen;
      let p = y * W * 4;
      out[o++] = 1; // "Sub" filter: good for flat UI colors
      let pr = 0, pg = 0, pb = 0;
      for (let x = 0; x < W; x++, p += 4) {
        const r = px[p], g = px[p + 1], b = px[p + 2];
        out[o++] = (r - pr) & 255; out[o++] = (g - pg) & 255; out[o++] = (b - pb) & 255;
        pr = r; pg = g; pb = b;
      }
    }
    await writer.write(out);
  }
  await writer.close();
  await reading;

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W); dv.setUint32(4, H);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB

  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...pngChunk('IHDR', [ihdr])];
  let group = [], size = 0;
  for (const c of compressed) {
    group.push(c); size += c.length;
    if (size >= 8 * 1024 * 1024) { parts.push(...pngChunk('IDAT', group)); group = []; size = 0; }
  }
  if (group.length) parts.push(...pngChunk('IDAT', group));
  parts.push(...pngChunk('IEND', []));
  return new Blob(parts, { type: 'image/png' });
}

/**
 * Builds a PDF out of JPEG slices.
 * pages: [{ jpg: Uint8Array, w: pixelWidth, h: pixelHeight }]
 */
function buildPdf(pages, pageWidthPt = 612) {
  const enc = new TextEncoder();
  const parts = [], offsets = [];
  let pos = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };

  add('%PDF-1.4\n');
  add(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const n = pages.length;
  const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
  offsets[1] = pos; add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offsets[2] = pos; add(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  pages.forEach((p, i) => {
    const pw = pageWidthPt;
    const ph = +(p.h * pageWidthPt / p.w).toFixed(2);
    const pid = 3 + 3 * i, cid = pid + 1, iid = pid + 2;
    offsets[pid] = pos;
    add(`${pid} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] ` +
        `/Resources << /XObject << /Im${i} ${iid} 0 R >> >> /Contents ${cid} 0 R >>\nendobj\n`);
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
    offsets[cid] = pos;
    add(`${cid} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    offsets[iid] = pos;
    add(`${iid} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`);
    add(p.jpg);
    add('\nendstream\nendobj\n');
  });

  const total = 3 + 3 * n;
  const xrefPos = pos;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  add(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

if (typeof module !== 'undefined') module.exports = { encodePng, buildPdf };
