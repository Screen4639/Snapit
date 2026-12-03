// Hidden page that stitches captured strips and encodes the final files.

const jobs = new Map();
const SLOW = new Set(['preview', 'finish']);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target !== 'offscreen') return;
  // Long encodes can exceed the service worker's 30s idle limit; pinging it keeps it alive to start the download.
  const ping = SLOW.has(msg.type)
    ? setInterval(() => chrome.runtime.sendMessage({ action: 'keepalive' }).catch(() => {}), 20000)
    : 0;
  handle(msg)
    .then(sendResponse, e => sendResponse({ error: String((e && e.message) || e) }))
    .finally(() => clearInterval(ping));
  return true;
});

function getJob(id) {
  const job = jobs.get(id);
  if (!job) throw new Error('This capture is no longer available. Take a new screenshot.');
  return job;
}

async function handle(msg) {
  switch (msg.type) {
    case 'begin':
      jobs.set(msg.jobId, { strips: [], ...msg.info });
      return { ok: true };
    case 'strip': {
      const blob = await (await fetch(msg.dataUrl)).blob(); // keep compressed, decode later
      getJob(msg.jobId).strips.push({ blob, y: msg.y });
      return { ok: true };
    }
    case 'set':
      Object.assign(getJob(msg.jobId), msg.info);
      return { ok: true };
    case 'preview':
      return preview(getJob(msg.jobId));
    case 'finish': {
      const job = getJob(msg.jobId);
      if (!msg.info.keep) jobs.delete(msg.jobId);
      return { files: await build(job, msg.info) };
    }
    case 'discard':
      jobs.delete(msg.jobId);
      return { ok: true };
    case 'writeFolder':
      return writeFolder(msg.files);
    case 'revoke':
      URL.revokeObjectURL(msg.url);
      return { ok: true };
  }
}

async function deviceScale(job) {
  if (!job.deviceScale) {
    const first = await createImageBitmap(job.strips[0].blob);
    job.deviceScale = first.width / job.vw;
    first.close();
  }
  return job.deviceScale;
}

const baseCrop = job => job.crop || { x: 0, y: 0, w: job.cw, h: job.totalCss };

// Which parts of strip i (viewport CSS px) end up in the image.
// Normal pages use the whole screen. For a page that scrolls inside a panel, the first strip gives
// everything above + the panel, later strips only the panel, and the last strip also what is below it.
// Strips after the first skip their top `trim` px; the previous strip (which overlaps) covers that band,
// so each join falls on clean interior pixels instead of the capture's edge rows.
function stripRects(job, i) {
  const n = job.strips.length, sc = job.scroller;
  const t = i > 0 ? (job.trim || 0) : 0;
  if (!sc || n === 1) return [{ x: 0, y: t, w: job.vw, h: job.vh - t }];
  // A selected range only ever uses the panel itself (the selection lies inside it).
  if (job.range) return [{ x: sc.x, y: sc.y + t, w: sc.w, h: sc.h - t }];
  const rects = [i === 0 ? { x: 0, y: 0, w: job.vw, h: sc.y + sc.h } : { x: sc.x, y: sc.y + t, w: sc.w, h: sc.h - t }];
  if (i === n - 1) rects.push({ x: 0, y: sc.y + sc.h, w: job.vw, h: job.vh - sc.y - sc.h });
  return rects;
}

// Draws any horizontal band of the final image, decoding strips only when needed.
class Renderer {
  constructor(job, scale, crop, W, anns = []) {
    Object.assign(this, { job, scale, crop, W, anns, cache: new Map(), pix: new Map() });
  }
  async bitmap(i) {
    if (!this.cache.has(i)) this.cache.set(i, await createImageBitmap(this.job.strips[i].blob));
    return this.cache.get(i);
  }
  release(i) {
    const b = this.cache.get(i);
    if (b) { b.close(); this.cache.delete(i); }
  }
  async slice(y0, h, plain = false) {
    const c = new OffscreenCanvas(this.W, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, this.W, h);
    ctx.imageSmoothingQuality = 'high';
    const s = this.scale, ds = this.job.deviceScale, cr = this.crop, strips = this.job.strips;
    // At full resolution (s === ds) every capture pixel is copied 1:1 with whole-pixel offsets, so nothing
    // gets resampled (resampling by even a fraction of a pixel makes text look soft).
    const k = s / ds, exact = Math.abs(k - 1) < 1e-6;
    for (let i = 0; i < strips.length; i++) {
      let lowest = -Infinity;
      for (const r of stripRects(this.job, i)) {
        if (r.w <= 0 || r.h <= 0) continue;
        const sx = Math.round(r.x * ds), sy = Math.round(r.y * ds);
        const dy = Math.round((strips[i].y - cr.y) * s + sy * k) - y0;
        const fullH = Math.ceil(r.h * s);
        lowest = Math.max(lowest, dy + fullH);
        if (dy + fullH <= 0 || dy >= h) continue;
        const bmp = await this.bitmap(i);
        const sw = Math.min(Math.round(r.w * ds), bmp.width - sx), sh = Math.min(Math.round(r.h * ds), bmp.height - sy);
        if (sw <= 0 || sh <= 0) continue;
        const dx = Math.round(sx * k - cr.x * s);
        ctx.drawImage(bmp, sx, sy, sw, sh, dx, dy, exact ? sw : Math.ceil(sw * k), exact ? sh : Math.ceil(sh * k));
      }
      if (lowest <= h) this.release(i); // not needed by later bands
    }
    if (!plain) await this.annotate(ctx, y0, h);
    return c;
  }
  async annotate(ctx, y0, h) {
    const s = this.scale, cr = this.crop;
    const f = (x, y) => [(x - cr.x) * s, (y - cr.y) * s - y0];
    const visible = a => {
      const b = shapeBounds(a);
      return !((b.bottom - cr.y) * s - y0 < 0 || (b.top - cr.y) * s - y0 > h);
    };
    // Same order as the preview: blurs, then spotlight dimming, then everything drawn on top.
    for (let k = 0; k < this.anns.length; k++) {
      const a = this.anns[k];
      if (a.type !== 'blur' || !visible(a)) continue;
      const p = await this.pixelated(k);
      if (p) ctx.drawImage(p.canvas, p.x, p.y - y0);
      else { const m = mapShape(a, f, s); ctx.fillStyle = '#777'; ctx.fillRect(m.x, m.y, m.w, m.h); }
    }
    drawSpotlights(ctx, this.anns.filter(a => a.type === 'spot').map(a => mapShape(a, f, s)), this.W, h, s);
    for (const a of this.anns) {
      if (a.type !== 'blur' && a.type !== 'spot' && visible(a)) drawShape(ctx, mapShape(a, f, s), s);
    }
  }
  // Pixelates a blur region once (from the clean image) so every band draws the same blocks.
  async pixelated(k) {
    if (this.pix.has(k)) return this.pix.get(k);
    const a = this.anns[k], s = this.scale, cr = this.crop;
    const x = Math.round((a.x - cr.x) * s), y = Math.round((a.y - cr.y) * s);
    const w = Math.round(a.w * s), h = Math.round(a.h * s);
    let out = null;
    if (w > 0 && h > 0 && w * h <= 64e6 && h <= 16000) {
      const src = await this.slice(y, h, true);
      const B = Math.max(4, Math.round(12 * s));
      const tiny = new OffscreenCanvas(Math.max(1, Math.ceil(w / B)), Math.max(1, Math.ceil(h / B)));
      const tc = tiny.getContext('2d');
      tc.imageSmoothingQuality = 'high';
      tc.drawImage(src, x, 0, w, h, 0, 0, tiny.width, tiny.height);
      const c = new OffscreenCanvas(w, h);
      const cc = c.getContext('2d');
      cc.imageSmoothingEnabled = false;
      cc.drawImage(tiny, 0, 0, w, h);
      out = { canvas: c, x, y };
    }
    this.pix.set(k, out);
    return out;
  }
  async rgba(y0, h) {
    const c = await this.slice(y0, h);
    return c.getContext('2d').getImageData(0, 0, this.W, h).data;
  }
}

// Low-res image for the preview page (no edits; the page draws those itself).
async function preview(job) {
  const ds = await deviceScale(job);
  const base = baseCrop(job);
  // Full resolution whenever the browser's canvas limits allow (32767px per side, ~268M pixels);
  // only extremely long pages get scaled down.
  const s = Math.min(ds, 16384 / base.w, 32000 / base.h, Math.sqrt(250e6 / (base.w * base.h)));
  const W = Math.max(1, Math.round(base.w * s)), H = Math.max(1, Math.round(base.h * s));
  const r = new Renderer(job, s, base, W);
  const c = await r.slice(0, H, true);
  // PNG keeps text crisp; very large previews use high-quality JPEG so they open quickly.
  const blob = await c.convertToBlob(W * H <= 40e6 ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.97 });
  return { url: URL.createObjectURL(blob), scale: s, w: base.w, h: base.h, baseName: job.baseName };
}

async function build(job, opts) {
  if (opts.totalCss) job.totalCss = opts.totalCss;
  const ds = await deviceScale(job);
  const base = baseCrop(job);
  const edits = opts.edits || {};
  // Edits are relative to the captured image; shift them into page coordinates.
  const crop = edits.crop
    ? { x: base.x + edits.crop.x, y: base.y + edits.crop.y, w: edits.crop.w, h: edits.crop.h }
    : base;
  const anns = (edits.annotations || []).map(a => mapShape(a, (x, y) => [x + base.x, y + base.y], 1));

  const outScale = opts.resolution === 'standard' ? 1 : ds;
  const W = Math.max(1, Math.round(crop.w * outScale));
  const H = Math.max(1, Math.round(crop.h * outScale));
  const r = new Renderer(job, outScale, crop, W, anns);
  const name = opts.baseName || job.baseName || 'snapit';
  const blobs = []; // [{blob, ext}]

  if (opts.format === 'png') {
    if (H <= 16000 && W <= 16000) {
      blobs.push({ blob: await (await r.slice(0, H)).convertToBlob({ type: 'image/png' }), ext: 'png' });
    } else {
      blobs.push({ blob: await encodePng(W, H, (y, h) => r.rgba(y, h)), ext: 'png' });
    }
  } else if (opts.format === 'jpeg' || opts.format === 'webp') {
    // These formats have hard height limits, so very tall pages become numbered parts.
    const maxH = opts.format === 'jpeg' ? 30000 : 16000;
    const count = Math.ceil(H / maxH);
    const partH = Math.ceil(H / count);
    for (let y0 = 0; y0 < H; y0 += partH) {
      const c = await r.slice(y0, Math.min(partH, H - y0));
      blobs.push({ blob: await c.convertToBlob({ type: 'image/' + opts.format, quality: 0.92 }), ext: opts.format === 'jpeg' ? 'jpg' : 'webp' });
    }
  } else if (opts.format === 'pdf') {
    const pageWidthPt = 612; // 8.5in wide
    const sliceH = opts.pdfLayout === 'letter'
      ? Math.round(W * 792 / 612)                         // 8.5 x 11 proportions
      : Math.min(Math.floor(W * 14400 / pageWidthPt), 30000); // one long page (200in PDF max)
    const pages = [];
    for (let y0 = 0; y0 < H; y0 += sliceH) {
      const h = Math.min(sliceH, H - y0);
      const c = await r.slice(y0, h);
      const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
      pages.push({ jpg, w: W, h });
    }
    blobs.push({ blob: buildPdf(pages, pageWidthPt), ext: 'pdf' });
  } else {
    throw new Error('Unknown format: ' + opts.format);
  }

  return blobs.map((b, i) => ({
    url: URL.createObjectURL(b.blob),
    filename: `${name}${blobs.length > 1 ? `_part${i + 1}-of-${blobs.length}` : ''}.${b.ext}`
  }));
}

// Save into the folder picked on folder.html. Returns { needsAccess } if the browser hasn't granted access
// this session (only a click on a SnapIt page can ask for it), so the caller can fall back to Downloads.
async function writeFolder(files) {
  const dir = await getFolderHandle();
  if (!dir) return { needsAccess: true, error: 'No folder chosen.' };
  if (await dir.queryPermission({ mode: 'readwrite' }) !== 'granted') return { needsAccess: true };
  const names = [];
  for (const f of files) {
    const blob = await (await fetch(f.url)).blob();
    const name = await freeName(dir, f.filename);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob);
    await w.close();
    URL.revokeObjectURL(f.url);
    names.push(name);
  }
  return { written: true, folder: dir.name, names };
}

// "name.png" -> "name (2).png" if it already exists, like Downloads does.
async function freeName(dir, filename) {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename, ext = dot > 0 ? filename.slice(dot) : '';
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? filename : `${stem} (${n})${ext}`;
    try { await dir.getFileHandle(name); } catch { return name; }
  }
  return `${stem}_${Date.now()}${ext}`;
}
