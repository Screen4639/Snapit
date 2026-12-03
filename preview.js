// Preview page: shows the capture, lets the user crop/annotate, then saves or copies at full resolution.

const jobId = location.hash.slice(1);
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');

let info = null;      // { url, scale, w, h, baseName } from the offscreen page; w/h in CSS px
let img = null;
let tool = null;      // crop | blur | rect | ellipse | arrow | pen | hl | text | step | spot
let anns = [];        // annotations, CSS px of the image
let crop = null;      // { x, y, w, h } CSS px, or null
let history = [];     // undo stack: { kind: 'ann' } | { kind: 'crop', prev }
let cur = null;       // shape being dragged
let busy = false;

async function off(msg) {
  let res;
  try { res = await chrome.runtime.sendMessage({ target: 'offscreen', ...msg }); }
  catch { throw new Error('This capture is no longer available. Take a new screenshot.'); }
  if (!res) throw new Error('This capture is no longer available. Take a new screenshot.');
  if (res.error) throw new Error(res.error);
  return res;
}

function status(text, isErr = false) {
  $('status').textContent = text;
  $('status').className = isErr ? 'err' : '';
}

async function init() {
  const s = await getSettings();
  $('format').value = s.format;
  try {
    if (!jobId) throw new Error('Nothing to preview.');
    info = await off({ type: 'preview', jobId });
    img = new Image();
    img.src = info.url;
    await img.decode();
  } catch (e) {
    $('msg').textContent = e.message;
    return;
  }
  const name = info.baseName ? info.baseName.split('/').pop() : '';
  if (name) document.title = 'SnapIt – ' + name;
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  // Show at CSS size (so retina captures don't look huge), but never wider than the window.
  cv.style.width = info.w + 'px';
  $('msg').hidden = true;
  $('wrap').hidden = false;
  $('hint').hidden = false;
  $('save').disabled = $('copy').disabled = false;
  redraw();
}

// ---------- Drawing ----------
const S = () => info.scale;
const toPx = a => mapShape(a, (x, y) => [x * S(), y * S()], S());

const PALETTE = ['#ff2d55', '#ff9500', '#ffe14d', '#34c759', '#0a84ff', '#af52de', '#111111', '#ffffff'];
let colors = { ink: ANNOTATION_COLOR, hl: HIGHLIGHT_COLOR }; // the highlighter keeps its own colour
let size = 1;
const colorGroup = () => tool === 'hl' ? 'hl' : 'ink';

function pixelate(a) {
  const p = toPx(a);
  const x = Math.round(p.x), y = Math.round(p.y), w = Math.round(p.w), h = Math.round(p.h);
  if (w < 1 || h < 1) return;
  const B = Math.max(3, Math.round(12 * S()));
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.ceil(w / B));
  t.height = Math.max(1, Math.ceil(h / B));
  const tc = t.getContext('2d');
  tc.imageSmoothingQuality = 'high';
  tc.drawImage(img, x, y, w, h, 0, 0, t.width, t.height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(t, x, y, w, h);
  ctx.restore();
}

// Same order as the saved file (offscreen.js): blurs, spotlight dimming, then everything else.
function drawAll(list) {
  for (const a of list) if (a.type === 'blur') pixelate(a);
  drawSpotlights(ctx, list.filter(a => a.type === 'spot').map(toPx), cv.width, cv.height, S());
  for (const a of list) if (a.type !== 'blur' && a.type !== 'spot') drawShape(ctx, toPx(a), S());
}

function redraw() {
  ctx.drawImage(img, 0, 0);
  drawAll(cur && cur.type !== 'crop' ? [...anns, normalize(cur)] : anns);
  const c = cur && cur.type === 'crop' ? normalize(cur) : crop;
  if (c) {
    const p = toPx({ type: 'rect', ...c });
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.rect(0, 0, cv.width, cv.height);
    ctx.rect(p.x, p.y, p.w, p.h);
    ctx.fill('evenodd');
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = Math.max(1.5, 2 * S());
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(p.x, p.y, p.w, p.h);
    ctx.restore();
  }
}

// Drag in progress -> stored shape (rects get positive width/height).
function normalize(d) {
  const style = { color: d.color, size: d.size };
  if (d.points) return { type: d.type, points: d.points, ...style };
  if (d.type === 'arrow') return { type: 'arrow', x1: d.x0, y1: d.y0, x2: d.x, y2: d.y, ...style };
  const r = { type: d.type, x: Math.min(d.x0, d.x), y: Math.min(d.y0, d.y), w: Math.abs(d.x - d.x0), h: Math.abs(d.y - d.y0) };
  return d.type === 'crop' || d.type === 'blur' || d.type === 'spot' ? r : { ...r, ...style };
}

function addAnn(a) {
  anns.push(a);
  history.push({ kind: 'ann' });
  syncButtons();
  redraw();
}

function syncButtons() {
  $('undo').disabled = !history.length;
  $('clear').disabled = !anns.length;
}

const nextStep = () => anns.reduce((n, a) => a.type === 'step' ? Math.max(n, a.n) : n, 0) + 1;

// ---------- Text ----------
let textEd = null; // { el, x, y, color, size }

function openText(x, y) {
  const el = document.createElement('textarea');
  el.id = 'textEdit';
  el.spellcheck = false;
  el.rows = 1;
  textEd = { el, x, y, color: colors.ink, size };
  $('wrap').append(el);
  layoutText();
  el.addEventListener('input', layoutText);
  el.addEventListener('keydown', e => {
    e.stopPropagation(); // typing must not trigger tool shortcuts
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeText(); }
  });
  // Dragging the size slider keeps the text open so its size can be adjusted while typing.
  el.addEventListener('blur', e => { if (!(e.relatedTarget && e.relatedTarget.id === 'size')) commitText(); });
  setTimeout(() => el.focus(), 0);
}

// Places the editor exactly over where the text will be drawn, at the on-screen zoom.
function layoutText() {
  if (!textEd) return;
  const { el, x, y, color } = textEd;
  const k = cv.getBoundingClientRect().width / info.w;
  el.style.left = x * k + 'px';
  el.style.top = y * k + 'px';
  el.style.fontSize = textSize({ size: textEd.size }) * k + 'px';
  el.style.color = color;
  el.style.width = '0';
  el.style.height = '0';
  el.style.width = el.scrollWidth + 4 + 'px';
  el.style.height = el.scrollHeight + 'px';
}

function closeText() {
  if (!textEd) return null;
  const t = textEd;
  textEd = null;
  t.el.remove();
  return t;
}

function commitText() {
  const t = closeText();
  if (!t) return;
  const text = t.el.value.replace(/\s+$/, '');
  if (text.trim()) addAnn({ type: 'text', x: t.x, y: t.y, text, color: t.color, size: t.size });
}

// ---------- Mouse ----------
function point(e) {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * info.w;
  const y = (e.clientY - r.top) / r.height * info.h;
  return [Math.max(0, Math.min(info.w, x)), Math.max(0, Math.min(info.h, y))];
}

cv.addEventListener('pointerdown', e => {
  if (!info || !tool || e.button !== 0) return;
  e.preventDefault();
  commitText();
  const [x, y] = point(e);
  const style = { color: colors[colorGroup()], size };
  if (tool === 'text') return openText(x, y);
  if (tool === 'step') return addAnn({ type: 'step', x, y, n: nextStep(), ...style });
  cv.setPointerCapture(e.pointerId);
  cur = { type: tool, x0: x, y0: y, x, y, ...style };
  if (tool === 'pen' || tool === 'hl') cur.points = [[x, y]];
});

cv.addEventListener('pointermove', e => {
  if (!cur) return;
  const [x, y] = point(e);
  cur.x = x; cur.y = y;
  if (cur.points) {
    if (cur.type === 'hl' && e.shiftKey) cur.points = [[cur.x0, cur.y0], [x, y]]; // straight highlight
    else {
      const last = cur.points[cur.points.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) >= 1.5) cur.points.push([x, y]);
    }
  }
  redraw();
});

cv.addEventListener('pointerup', () => {
  if (!cur) return;
  const d = cur;
  cur = null;
  const moved = Math.hypot(d.x - d.x0, d.y - d.y0) >= 4 || (d.points && d.points.length > 2);
  if (d.type === 'pen' || moved) {
    const shape = normalize(d);
    if (d.type === 'crop') {
      history.push({ kind: 'crop', prev: crop });
      const { x, y, w, h } = shape;
      crop = { x, y, w, h };
    } else {
      anns.push(shape);
      history.push({ kind: 'ann' });
    }
  }
  syncButtons();
  redraw();
});

// ---------- Toolbar ----------
function setTool(t) {
  commitText();
  tool = tool === t ? null : t;
  document.querySelectorAll('button.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  cv.classList.toggle('drawing', !!tool && tool !== 'text');
  cv.classList.toggle('typing', tool === 'text');
  showStyle();
}
document.querySelectorAll('button.tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

for (const c of PALETTE) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.dataset.color = c;
  b.style.background = c;
  b.title = 'Colour';
  b.addEventListener('mousedown', e => e.preventDefault()); // keep the text editor focused
  b.addEventListener('click', () => setColor(c));
  $('colors').append(b);
}
// Thickness slider: 1-40 px of pen/border width (size = px / 4; text and number badges scale with it).
// The slider is squared so the thin end, where small changes matter, gets most of its travel.
const MIN_PX = 1, MAX_PX = 40;
const sliderToSize = v => (MIN_PX + (MAX_PX - MIN_PX) * (v / 100) ** 2) / 4;
const sizeToSlider = z => Math.round(100 * Math.sqrt(Math.max(0, Math.min(1, (z * 4 - MIN_PX) / (MAX_PX - MIN_PX)))));
const clampSize = z => Math.max(MIN_PX / 4, Math.min(MAX_PX / 4, z));
$('size').addEventListener('input', () => setSize(sliderToSize(+$('size').value)));
$('size').addEventListener('change', () => { if (textEd) textEd.el.focus(); }); // back to typing

function showStyle() {
  const c = colors[colorGroup()];
  document.querySelectorAll('.swatch').forEach(b => b.classList.toggle('on', b.dataset.color === c));
  const px = Math.round(size * 4 * 10) / 10;
  if (document.activeElement !== $('size')) $('size').value = sizeToSlider(size);
  const dot = $('sizeDot').firstElementChild, d = Math.max(2, Math.min(40, px)) + 'px';
  dot.style.width = dot.style.height = d;
  dot.style.background = c;
  $('sizeVal').textContent = (px < 10 ? px.toFixed(1).replace(/\.0$/, '') : Math.round(px)) + 'px';
}
function setColor(c) {
  colors[colorGroup()] = c;
  if (textEd) { textEd.color = c; layoutText(); }
  chrome.storage.local.set({ annInk: colors.ink, annHl: colors.hl });
  showStyle();
}
function setSize(z) {
  size = z = clampSize(z);
  if (textEd) { textEd.size = z; layoutText(); }
  chrome.storage.local.set({ annSize: z });
  showStyle();
}
chrome.storage.local.get(['annInk', 'annHl', 'annSize']).then(v => {
  if (v.annInk) colors.ink = v.annInk;
  if (v.annHl) colors.hl = v.annHl;
  if (v.annSize) size = clampSize(v.annSize);
  showStyle();
});
showStyle();
window.addEventListener('resize', layoutText);

function undo() {
  if (textEd) return closeText();
  const h = history.pop();
  if (!h) return;
  if (h.kind === 'ann') anns.pop();
  else if (h.kind === 'clear') anns = h.prev;
  else crop = h.prev;
  syncButtons();
  redraw();
}
$('undo').addEventListener('click', undo);

$('clear').addEventListener('click', () => {
  if (!anns.length) return;
  history.push({ kind: 'clear', prev: anns });
  anns = [];
  syncButtons();
  redraw();
});

$('format').addEventListener('change', () => chrome.storage.local.set({ format: $('format').value }));

const edits = () => ({ crop, annotations: anns });

async function save() {
  if (busy || !info) return;
  busy = true;
  status('Saving…');
  try {
    await allowFolder();
    const res = await chrome.runtime.sendMessage({ action: 'save', jobId, format: $('format').value, edits: edits() });
    if (!res || res.error) throw new Error((res && res.error) || 'Save failed.');
    const ids = res.ids || [];
    $('status').className = '';
    if (res.folder) {
      const n = (res.names || []).length;
      $('status').textContent = n > 1 ? `Saved ${n} files to ${res.folder}.` : `Saved to ${res.folder}.`;
      return;
    }
    $('status').textContent = (res.fellBack ? 'No access to your folder, saved to Downloads. ' : '') +
      (ids.length > 1 ? `Saved ${ids.length} files. ` : 'Saved. ');
    const a = document.createElement('a');
    a.textContent = 'Show in folder';
    a.onclick = () => chrome.downloads.show(ids[0]);
    if (ids.length) $('status').append(a);
  } catch (e) {
    status(e.message, true);
  } finally {
    busy = false;
  }
}

// If a custom folder is set, make sure we may write to it. This runs on the Save click/keypress,
// which is what lets the browser show its "allow access" prompt.
async function allowFolder() {
  const s = await getSettings();
  if (s.folderMode !== 'custom' || s.saveAs) return;
  try {
    const dir = await getFolderHandle();
    if (dir && await dir.queryPermission({ mode: 'readwrite' }) !== 'granted') await dir.requestPermission({ mode: 'readwrite' });
  } catch (e) {
    console.warn('SnapIt: folder access request failed', e);
  }
}
$('save').addEventListener('click', save);

function copy() {
  if (busy || !info) return;
  busy = true;
  status('Copying…');
  // The clipboard call must start right away (while the click still counts); the image arrives as a promise.
  const blob = getSettings()
    .then(s => off({ type: 'finish', jobId, info: { format: 'png', resolution: s.resolution, edits: edits(), keep: true, baseName: 'copy' } }))
    .then(async ({ files }) => {
      const b = await (await fetch(files[0].url)).blob();
      off({ type: 'revoke', url: files[0].url }).catch(() => {});
      return b;
    });
  navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    .then(() => status('Copied to clipboard.'))
    .catch(e => status('Copy failed: ' + ((e && e.message) || e), true))
    .finally(() => { busy = false; });
}
$('copy').addEventListener('click', copy);

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  else if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copy(); }
  else if (!mod && !e.altKey) {
    const t = { c: 'crop', b: 'blur', r: 'rect', o: 'ellipse', a: 'arrow', p: 'pen', h: 'hl',
                t: 'text', n: 'step', s: 'spot' }[e.key.toLowerCase()];
    const z = { 1: 0.6, 2: 1, 3: 1.6 }[e.key]; // quick presets
    if (t) setTool(t);
    else if (z) setSize(z);
    else if (e.key === '[' || e.key === ']') { // nudge the slider, finer at the thin end
      const v = Math.max(0, Math.min(100, sizeToSlider(size) + (e.key === ']' ? 5 : -5)));
      setSize(sliderToSize(v));
    }
    else if (e.key === 'Escape') { cur = null; if (tool) setTool(tool); redraw(); }
  }
});

init();
