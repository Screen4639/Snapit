// Injected into the page. Lets the user pick a region of any length:
//   1. click where the screenshot should start (or drag a box, like before)
//   2. scroll as far as needed and click where it should end (Shift+click captures right away)
//   3. fine-tune the edges, then Capture (Enter)
// Selections are kept in page coordinates (scroll position + viewport y), the same coordinates the
// full-page stitcher uses, so the background can scroll and capture just that range.
(() => {
  if (window.__snapSelecting) return;
  window.__snapSelecting = true;

  const de = document.documentElement;
  // The element whose client size is the window minus scrollbars (body in quirks-mode pages).
  const vp = document.compatMode === 'BackCompat' && document.body ? document.body : de;
  const ACCENT = '#fb542b';

  // ---------- Scrolling (same scroller choice as preparePage in background.js) ----------
  const pageMaxY = () => Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0) - vp.clientHeight;
  let sc = null;
  if (pageMaxY() < 8) {
    let bestArea = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (el.scrollHeight - el.clientHeight < 50 || el.clientHeight < window.innerHeight * 0.3) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea) { sc = el; bestArea = area; }
    }
  }
  const scrollPos = () => sc ? sc.scrollTop : window.scrollY;
  const maxScroll = () => sc ? sc.scrollHeight - sc.clientHeight : Math.max(0, pageMaxY());
  const scrollTo = y => {
    y = Math.max(0, Math.min(maxScroll(), y));
    if (sc) sc.scrollTo({ top: y, behavior: 'instant' });
    else window.scrollTo({ left: window.scrollX, top: y, behavior: 'instant' });
  };
  const scrollBy = dy => scrollTo(scrollPos() + dy);
  // The visible part of the scrolling content, in viewport px.
  function view() {
    if (!sc) return { l: 0, t: 0, r: vp.clientWidth || innerWidth, b: vp.clientHeight || innerHeight };
    const b = sc.getBoundingClientRect();
    const l = Math.max(0, b.left + sc.clientLeft), t = Math.max(0, b.top + sc.clientTop);
    return { l, t, r: Math.min(innerWidth, l + sc.clientWidth), b: Math.min(innerHeight, t + sc.clientHeight) };
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const toPage = (cx, cy) => { const v = view(); return { x: clamp(cx, v.l, v.r), y: clamp(cy, v.t, v.b) + scrollPos() }; };
  const fmt = n => Math.round(n).toLocaleString();

  // ---------- UI (inside a shadow root so page styles can't interfere) ----------
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
<style>
  * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  [hidden] { display: none !important; }
  #surface { position: fixed; inset: 0; cursor: crosshair; background: rgba(0,0,0,.35); touch-action: none; }
  #surface.clear { background: transparent; }
  #box { position: fixed; display: none; border: 2px solid ${ACCENT}; pointer-events: none;
         box-shadow: 0 0 0 1px rgba(255,255,255,.7), 0 0 0 100000px rgba(0,0,0,.45); }
  .h { position: absolute; width: 12px; height: 12px; background: #fff; border: 2px solid ${ACCENT}; border-radius: 3px; display: none; }
  #box.adjust .h { display: block; }
  #box.fw .h.w, #box.fw .h.e, #box.fw .h.nw, #box.fw .h.ne, #box.fw .h.sw, #box.fw .h.se { display: none; }
  #box.offT .h.n, #box.offT .h.nw, #box.offT .h.ne, #box.offT .h.w, #box.offT .h.e,
  #box.offB .h.s, #box.offB .h.sw, #box.offB .h.se, #box.offB .h.w, #box.offB .h.e { display: none; }
  .h.n  { top: -7px; left: calc(50% - 6px); }   .h.s  { bottom: -7px; left: calc(50% - 6px); }
  .h.w  { left: -7px; top: calc(50% - 6px); }   .h.e  { right: -7px; top: calc(50% - 6px); }
  .h.nw { top: -7px; left: -7px; }  .h.ne { top: -7px; right: -7px; }
  .h.sw { bottom: -7px; left: -7px; } .h.se { bottom: -7px; right: -7px; }
  #gh, #gv { position: fixed; display: none; pointer-events: none; background: rgba(255,255,255,.9);
             box-shadow: 0 0 0 1px rgba(0,0,0,.25); }
  #gh { height: 1px; } #gv { width: 1px; }
  #size { position: fixed; display: none; pointer-events: none; background: ${ACCENT}; color: #fff;
          font-size: 11px; font-weight: 600; padding: 3px 7px; border-radius: 5px; white-space: nowrap;
          box-shadow: 0 2px 8px rgba(0,0,0,.3); }
  #bar { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 24px);
         background: rgba(24,25,30,.97); color: #f2f2f2; border: 1px solid #3a3c44; border-radius: 12px;
         box-shadow: 0 10px 34px rgba(0,0,0,.5); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;
         font-size: 13px; line-height: 1.35; }
  #bar.bottom { top: auto; bottom: 14px; }
  .steps { display: flex; gap: 4px; font-size: 11px; }
  .steps span { padding: 2px 9px; border-radius: 999px; background: #2b2d34; color: #aaa; }
  .steps span.on { background: ${ACCENT}; color: #fff; font-weight: 600; }
  .steps span.done { color: #eee; }
  #title { font-weight: 600; font-size: 14px; }
  #sub { color: #aaa; font-size: 12px; }
  #warn { color: #ffb199; font-size: 12px; }
  .btns { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  button, .toggle { font: inherit; font-size: 12px; color: #eee; background: #2b2d34; border: 1px solid #3a3c44;
                    border-radius: 7px; padding: 5px 10px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
  button:hover, .toggle:hover { border-color: #777; }
  button.primary { background: ${ACCENT}; border-color: ${ACCENT}; color: #fff; font-weight: 600; }
  button.primary:hover { background: #ff6d47; }
  .toggle input { accent-color: ${ACCENT}; margin: 0; }
  kbd { font: 10px ui-monospace, Consolas, monospace; opacity: .6; }
  .spacer { flex: 1; min-width: 8px; }
</style>
<div id="surface"></div>
<div id="gh"></div><div id="gv"></div>
<div id="box"><i class="h n"></i><i class="h s"></i><i class="h w"></i><i class="h e"></i>
  <i class="h nw"></i><i class="h ne"></i><i class="h sw"></i><i class="h se"></i></div>
<div id="size"></div>
<div id="bar">
  <div class="steps"><span data-s="start">1 · Start</span><span data-s="end">2 · End</span><span data-s="adjust">3 · Capture</span></div>
  <div><div id="title"></div><div id="sub"></div><div id="warn" hidden></div></div>
  <div class="btns">
    <button id="toTop" title="Scroll back to the start of the selection">↑ Go to start</button>
    <button id="toBottom" title="Scroll to the end of the selection">↓ Go to end</button>
    <label class="toggle" title="Capture the whole width of the page (W)"><input type="checkbox" id="fw"> Full width <kbd>W</kbd></label>
    <button id="redo" title="Start over (R)">Start over <kbd>R</kbd></button>
    <span class="spacer"></span>
    <button id="flip" title="Move this bar to the other edge of the screen">⇅</button>
    <button id="cancel" title="Cancel (Esc)">Cancel <kbd>Esc</kbd></button>
    <button id="go" class="primary" title="Capture (Enter)">Capture <kbd style="opacity:.85">Enter</kbd></button>
  </div>
</div>`;
  const $ = id => root.getElementById(id);
  const surface = $('surface'), box = $('box'), bar = $('bar'), size = $('size'), gh = $('gh'), gv = $('gv');

  // ---------- State ----------
  let mode = 'start';   // start | end | adjust
  let sel = null;       // { x0, y0, x1, y1 } page coords
  let drag = null;      // { kind: new|edge|move, p0, moved, edges, orig }
  let mouse = null;     // { x, y, inside } viewport coords
  let fullWidth = false;
  let autoRaf = 0, warnTimer = 0;

  chrome.storage.local.get(['areaFullWidth', 'areaBarBottom']).then(s => {
    fullWidth = !!s.areaFullWidth;
    $('fw').checked = fullWidth;
    bar.classList.toggle('bottom', !!s.areaBarBottom);
    render();
  }).catch(() => {});

  const TEXT = {
    start: ['Click where your screenshot should start',
            'Or drag a box. Scroll with the mouse wheel, Page Down or Space.'],
    end: ['Scroll to where it should end, then click',
          'Shift+click to capture straight away. Esc cancels.'],
    adjust: ['Drag the edges to fine-tune, then Capture',
             'Scroll to reach edges that are off screen. Drag inside the box to move it.']
  };

  function rectOf() {
    if (!sel) return null;
    const v = view();
    let x0 = Math.min(sel.x0, sel.x1), x1 = Math.max(sel.x0, sel.x1);
    if (fullWidth) { x0 = v.l; x1 = v.r; }
    return { x0, x1, y0: Math.min(sel.y0, sel.y1), y1: Math.max(sel.y0, sel.y1) };
  }
  const normalize = () => { const r = rectOf(); if (r) sel = { ...r }; };
  const boxVisible = () => sel && (mode !== 'start' || (drag && drag.moved));

  // ---------- Drawing ----------
  function render() {
    const v = view(), s = scrollPos();
    $('title').textContent = TEXT[mode][0];
    $('sub').textContent = TEXT[mode][1];
    const order = ['start', 'end', 'adjust'];
    root.querySelectorAll('.steps span').forEach(el => {
      const i = order.indexOf(el.dataset.s), cur = order.indexOf(mode);
      el.className = i === cur ? 'on' : i < cur ? 'done' : '';
    });

    const r = rectOf();
    const top = r ? r.y0 - s : 0, bot = r ? r.y1 - s : 0;
    $('go').hidden = mode !== 'adjust';
    $('redo').hidden = mode === 'start';
    $('toTop').hidden = !(mode !== 'start' && r && top < v.t);
    $('toBottom').hidden = !(mode === 'adjust' && r && bot > v.b);

    // Crosshair guides while choosing the start point.
    const guides = mode === 'start' && !boxVisible() && mouse && mouse.inside;
    gh.style.display = guides ? 'block' : 'none';
    gv.style.display = guides && !fullWidth ? 'block' : 'none';
    if (guides) {
      Object.assign(gh.style, { top: mouse.y + 'px', left: v.l + 'px', width: (v.r - v.l) + 'px' });
      Object.assign(gv.style, { left: mouse.x + 'px', top: v.t + 'px', height: (v.b - v.t) + 'px' });
    }

    if (!boxVisible()) {
      box.style.display = 'none';
      surface.classList.remove('clear');
      size.style.display = 'none';
      return;
    }
    surface.classList.add('clear');
    // Edges that are off screen are drawn just past the window, so the box reads as "continues".
    const H = innerHeight;
    const dt = clamp(top, -4, H + 4), db = clamp(bot, -4, H + 4);
    Object.assign(box.style, {
      display: 'block', left: r.x0 + 'px', top: dt + 'px',
      width: Math.max(0, r.x1 - r.x0) + 'px', height: Math.max(0, db - dt) + 'px'
    });
    box.classList.toggle('adjust', mode === 'adjust');
    box.classList.toggle('fw', fullWidth);
    box.classList.toggle('offT', top < -4);
    box.classList.toggle('offB', bot > H + 4);

    size.textContent = `${fmt(r.x1 - r.x0)} × ${fmt(r.y1 - r.y0)} px`;
    size.style.display = 'block';
    const sw = size.offsetWidth, sh = size.offsetHeight;
    let lx, ly;
    if (mode === 'end' && mouse) { lx = mouse.x + 16; ly = mouse.y + 16; }
    else { lx = r.x1 - sw - 6; ly = Math.min(db, v.b) - sh - 6; }
    size.style.left = clamp(lx, v.l + 4, v.r - sw - 4) + 'px';
    size.style.top = clamp(ly, v.t + 4, v.b - sh - 4) + 'px';
  }

  function warn(text) {
    $('warn').textContent = text;
    $('warn').hidden = false;
    clearTimeout(warnTimer);
    warnTimer = setTimeout(() => { $('warn').hidden = true; }, 3500);
  }

  // ---------- Pointer ----------
  function hitTest(cx, cy) {
    const r = rectOf();
    if (!r) return null;
    const s = scrollPos(), T = r.y0 - s, B = r.y1 - s, L = r.x0, R = r.x1, tol = 9;
    if (cx < L - tol || cx > R + tol || cy < T - tol || cy > B + tol) return null;
    const e = {
      t: Math.abs(cy - T) <= tol, b: Math.abs(cy - B) <= tol,
      l: !fullWidth && Math.abs(cx - L) <= tol, r: !fullWidth && Math.abs(cx - R) <= tol
    };
    if (e.t && e.b) { if (Math.abs(cy - T) < Math.abs(cy - B)) e.b = false; else e.t = false; }
    if (e.l && e.r) { if (Math.abs(cx - L) < Math.abs(cx - R)) e.r = false; else e.l = false; }
    if (e.t || e.b || e.l || e.r) return { kind: 'edge', edges: e };
    return cx >= L && cx <= R && cy >= T && cy <= B ? { kind: 'move' } : null;
  }

  function cursorFor(hit) {
    if (!hit) return 'default';
    if (hit.kind === 'move') return 'move';
    const { t, b, l, r } = hit.edges;
    if ((t && l) || (b && r)) return 'nwse-resize';
    if ((t && r) || (b && l)) return 'nesw-resize';
    return t || b ? 'ns-resize' : 'ew-resize';
  }

  // Recompute whatever follows the mouse (also called after every scroll, so the box grows as you scroll).
  function track() {
    if (!mouse) return render();
    const p = toPage(mouse.x, mouse.y);
    if (drag) {
      if (drag.kind === 'new') {
        if (!drag.moved && Math.hypot(p.x - drag.p0.x, p.y - drag.p0.y) > 4) drag.moved = true;
        if (drag.moved) sel = { x0: drag.p0.x, y0: drag.p0.y, x1: p.x, y1: p.y };
      } else if (drag.kind === 'edge') {
        const e = drag.edges;
        if (e.t) sel.y0 = p.y;
        if (e.b) sel.y1 = p.y;
        if (e.l) sel.x0 = p.x;
        if (e.r) sel.x1 = p.x;
      } else if (drag.kind === 'move') {
        const v = view(), o = drag.orig, w = o.x1 - o.x0, h = o.y1 - o.y0;
        const x0 = clamp(o.x0 + p.x - drag.p0.x, v.l, v.r - w);
        const y0 = clamp(o.y0 + p.y - drag.p0.y, v.t, maxScroll() + v.b - h);
        sel = { x0, x1: x0 + w, y0, y1: y0 + h };
      }
    } else if (mode === 'end') {
      sel.x1 = p.x; sel.y1 = p.y;
    }
    render();
  }

  // While dragging near the top/bottom edge, scroll the page so the selection can keep growing.
  function autoScroll() {
    autoRaf = 0;
    if (!drag || !mouse) return;
    const v = view(), zone = 48;
    let dy = 0;
    if (mouse.y < v.t + zone) dy = -(v.t + zone - mouse.y) / 2;
    else if (mouse.y > v.b - zone) dy = (mouse.y - (v.b - zone)) / 2;
    if (dy) scrollBy(clamp(dy, -70, 70));
    autoRaf = requestAnimationFrame(autoScroll);
  }

  surface.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    mouse = { x: e.clientX, y: e.clientY, inside: true };
    const p = toPage(mouse.x, mouse.y);
    if (mode === 'start') {
      drag = { kind: 'new', p0: p, moved: false };
    } else if (mode === 'end') {
      sel.x1 = p.x; sel.y1 = p.y;
      return finishEnd(e.shiftKey);
    } else {
      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) return;
      normalize();
      drag = { ...hit, p0: p, orig: { ...sel } };
    }
    surface.setPointerCapture(e.pointerId);
    if (!autoRaf) autoRaf = requestAnimationFrame(autoScroll);
    render();
  });

  surface.addEventListener('pointermove', e => {
    mouse = { x: e.clientX, y: e.clientY, inside: true };
    if (mode === 'adjust' && !drag) surface.style.cursor = cursorFor(hitTest(e.clientX, e.clientY));
    else if (mode !== 'adjust') surface.style.cursor = 'crosshair';
    track();
  });

  surface.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(autoRaf); autoRaf = 0;
    if (d.kind === 'new') {
      if (d.moved) { normalize(); mode = 'adjust'; if (e.shiftKey) return capture(); }
      else { sel = { x0: d.p0.x, y0: d.p0.y, x1: d.p0.x, y1: d.p0.y }; mode = 'end'; }
    } else {
      normalize();
    }
    render();
  });

  surface.addEventListener('pointerleave', () => { if (mouse && !drag) { mouse.inside = false; render(); } });

  function finishEnd(captureNow) {
    normalize();
    const r = rectOf();
    if (r.y1 - r.y0 < 5 || r.x1 - r.x0 < 5) {
      // A second click right on the start point: wait for a real end point instead.
      sel = { x0: sel.x0, y0: sel.y0, x1: sel.x0, y1: sel.y0 };
      warn('That is the same spot as the start. Scroll down a bit and click where the screenshot should end.');
      return render();
    }
    mode = 'adjust';
    if (captureNow) return capture();
    surface.style.cursor = 'default';
    render();
  }

  // Wheel over the overlay scrolls the page (or the page's main panel) underneath it.
  host.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? (view().b - view().t) : 1;
    scrollBy(e.deltaY * k);
  }, { passive: false });

  // ---------- Buttons and keys ----------
  function toggleFull() {
    fullWidth = !fullWidth;
    $('fw').checked = fullWidth;
    chrome.storage.local.set({ areaFullWidth: fullWidth }).catch(() => {});
    render();
  }
  function restart() { mode = 'start'; sel = null; drag = null; surface.style.cursor = 'crosshair'; render(); }
  function jump(edge) {
    const r = rectOf(), v = view(), h = v.b - v.t;
    if (!r) return;
    scrollTo(edge === 'top' ? r.y0 - v.t - h * 0.25 : r.y1 - v.t - h * 0.75);
  }

  $('fw').addEventListener('change', e => { e.preventDefault(); if ($('fw').checked !== fullWidth) toggleFull(); });
  $('redo').addEventListener('click', restart);
  $('cancel').addEventListener('click', cleanup);
  $('go').addEventListener('click', capture);
  $('toTop').addEventListener('click', () => jump('top'));
  $('toBottom').addEventListener('click', () => jump('bottom'));
  $('flip').addEventListener('click', () => {
    const bottom = bar.classList.toggle('bottom');
    chrome.storage.local.set({ areaBarBottom: bottom }).catch(() => {});
  });
  // Keep button focus from swallowing Space/Enter meant for the page.
  bar.addEventListener('mousedown', e => { if (e.target.tagName === 'BUTTON') e.preventDefault(); });

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, v = view(), page = (v.b - v.t) * 0.9;
    let handled = true;
    if (k === 'Escape') cleanup();
    else if (k === 'Enter') {
      if (mode === 'adjust') capture();
      else if (mode === 'end' && mouse) { const p = toPage(mouse.x, mouse.y); sel.x1 = p.x; sel.y1 = p.y; finishEnd(e.shiftKey); }
    }
    else if (k === 'w' || k === 'W') toggleFull();
    else if ((k === 'r' || k === 'R') && mode !== 'start') restart();
    else if (k === 'PageDown' || (k === ' ' && !e.shiftKey)) scrollBy(page);
    else if (k === 'PageUp' || (k === ' ' && e.shiftKey)) scrollBy(-page);
    else if (k === 'ArrowDown') scrollBy(60);
    else if (k === 'ArrowUp') scrollBy(-60);
    else if (k === 'Home') scrollTo(0);
    else if (k === 'End') scrollTo(maxScroll());
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---------- Finish ----------
  function capture() {
    const r = rectOf();
    if (!r) return;
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    if (w < 5 || h < 5) return warn('The selection is too small. Drag its edges out a little.');
    const v = view(), s = scrollPos();
    const top = r.y0 - s, bot = r.y1 - s;
    cleanup();
    // Wait two frames so the overlay is gone from the screen before capture.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const msg = top >= v.t - 0.5 && bot <= v.b + 0.5
        ? { action: 'areaSelected', rect: { x: r.x0, y: top, w, h }, vw: innerWidth, vh: innerHeight } // all on screen
        : { action: 'rangeSelected', range: { x: r.x0, w, y0: r.y0, y1: r.y1 } };                     // needs scrolling
      chrome.runtime.sendMessage(msg).catch(() => {});
    }));
  }

  const onScroll = () => track();
  const onResize = () => render();

  function cleanup() {
    cancelAnimationFrame(autoRaf);
    clearTimeout(warnTimer);
    host.remove();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onResize);
    window.__snapSelecting = false;
  }

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', onScroll, true);   // capture phase also sees scrolling panels
  window.addEventListener('resize', onResize);
  de.appendChild(host);
  render();
})();
