// SnapIt service worker: drives the page, captures strips, hands them to the offscreen encoder.
importScripts('settings.js');

const CAPTURE_GAP_MS = 600;  // captureVisibleTab is limited to ~2 calls per second
const SETTLE_MS = 150;       // extra repaint time after each scroll (images are awaited separately)
const MAX_STRIPS = 500;      // safety stop for endless-scroll pages

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Self-update for shared-folder installs ----------
// When loaded unpacked from a synced folder (Dropbox), check every minute whether manifest.json on disk
// has a new version. If so, reload, but only when idle: no preview tab open, no save in progress,
// and nothing used in the last 5 minutes (reloading would close previews and break a selection in progress).
const IDLE_BEFORE_RELOAD_MS = 5 * 60 * 1000;
// Kept in session storage because this worker is shut down between uses.
const touch = () => chrome.storage.session.set({ lastActive: Date.now() }).catch(() => {});

chrome.alarms.create('update-check', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== 'update-check') return;
  try {
    const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (disk.version === chrome.runtime.getManifest().version) return;
    const pending = await chrome.storage.session.get(null);
    if (Date.now() - (pending.lastActive || 0) < IDLE_BEFORE_RELOAD_MS) return;
    if ((await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).length) return;
    if (Object.keys(pending).some(k => k.startsWith('dl_'))) return;
    chrome.runtime.reload();
  } catch (e) {
    // manifest.json mid-sync or unreadable: try again next minute.
  }
});

// ---------- "Update available" notice for ZIP installs ----------
// People who installed from the GitHub ZIP can't be updated automatically (a browser can't replace the
// files of an unpacked extension). So just look at the version on GitHub every few hours and remember it;
// the popup shows a banner when it is newer than the installed one.
const GITHUB_MANIFEST_URL = 'https://raw.githubusercontent.com/Screen4639/Snapit/main/manifest.json';
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
async function checkGithubVersion() {
  try {
    const remote = (await (await fetch(GITHUB_MANIFEST_URL, { cache: 'no-store' })).json()).version;
    if (typeof remote === 'string') await chrome.storage.local.set({ latestVersion: remote });
  } catch (e) {
    // Offline or GitHub unreachable: keep what we knew and try again later.
  }
}
chrome.alarms.create('github-check', { delayInMinutes: 1, periodInMinutes: 360 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'github-check') checkGithubVersion(); });
chrome.runtime.onStartup.addListener(checkGithubVersion);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target === 'offscreen') return;
  touch();
  if (msg.action === 'start') {
    sendResponse({ ok: true });
    start(msg.mode, msg.tabId);
  } else if (msg.action === 'areaSelected' && sender.tab) {
    captureArea(sender.tab, msg).catch(flagError);
  } else if (msg.action === 'rangeSelected' && sender.tab) {
    captureRange(sender.tab, msg.range).catch(flagError);
  } else if (msg.action === 'save') {
    saveFromPreview(msg).then(r => sendResponse({ ok: true, ...r }), e => sendResponse({ error: errText(e) }));
    return true;
  }
  // 'keepalive' pings from the offscreen page need no reply: receiving them keeps this worker awake.
});

chrome.commands.onCommand.addListener((command, tab) => {
  touch();
  const mode = { 'capture-visible': 'visible', 'capture-full': 'full', 'capture-area': 'area' }[command];
  if (mode && tab) start(mode, tab.id);
});

// Free the file's memory once its download is done. Stored in session storage so it survives worker restarts.
chrome.downloads.onChanged.addListener(async d => {
  if (!d.state || d.state.current === 'in_progress') return;
  const key = 'dl_' + d.id;
  const { [key]: url } = await chrome.storage.session.get(key);
  if (url) { chrome.storage.session.remove(key); off({ type: 'revoke', url }).catch(() => {}); }
});

// Closing a preview tab throws its capture away.
chrome.tabs.onRemoved.addListener(async tabId => {
  const key = 'pv_' + tabId;
  const { [key]: jobId } = await chrome.storage.session.get(key);
  if (jobId) { chrome.storage.session.remove(key); off({ type: 'discard', jobId }).catch(() => {}); }
});

async function start(mode, tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (mode === 'visible') await captureVisible(tab);
    else if (mode === 'full') await captureFull(tab);
    else if (mode === 'area') await chrome.scripting.executeScript({ target: { tabId }, files: ['select.js'] });
  } catch (e) {
    flagError(e);
  }
}

// ---------- Visible area ----------
async function captureVisible(tab) {
  await ensureOffscreen();
  const m = await run(tab.id, getMetrics);
  const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const jobId = crypto.randomUUID();
  await off({ type: 'begin', jobId, info: { vw: m.vw, vh: m.vh, cw: m.cw, crop: { x: 0, y: 0, w: m.cw, h: m.ch } } });
  await off({ type: 'strip', jobId, dataUrl: shot, y: 0 });
  await finish(jobId, tab, 'visible', m.ch);
}

// ---------- Selected area ----------
async function captureArea(tab, msg) {
  await ensureOffscreen();
  const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const jobId = crypto.randomUUID();
  await off({ type: 'begin', jobId, info: { vw: msg.vw, vh: msg.vh, cw: msg.vw, crop: msg.rect } });
  await off({ type: 'strip', jobId, dataUrl: shot, y: 0 });
  await finish(jobId, tab, 'area', msg.rect.h);
}

// ---------- Selected range taller than the screen (scroll only through the selection, then crop) ----------
// range is in page coordinates: scroll position + viewport y, matching how strips are stitched.
async function captureRange(tab, r) {
  await ensureOffscreen();
  const tabId = tab.id;
  const m = await run(tabId, preparePage);
  const top = m.scroller ? m.scroller.y : 0;          // where the scrolling content starts on screen
  const viewH = m.scroller ? m.scroller.h : m.ch;
  const jobId = crypto.randomUUID();
  const crop = { x: r.x, y: r.y0, w: r.w, h: r.y1 - r.y0 };
  await off({ type: 'begin', jobId, info: { vw: m.vw, vh: m.vh, cw: m.cw, crop, scroller: m.scroller, trim: m.trim, range: true } });

  let y = Math.max(0, r.y0 - top), prevY = -1, first = true, lastCapture = 0, count = 0, covered = 0;
  try {
    setBadge('0%', '#555');
    while (count < MAX_STRIPS) {
      // Fixed/sticky bars are hidden unless the first strip is the very top of the page.
      const pos = await run(tabId, scrollToY, [y, !first || y > 0]);
      if (pos.y === prevY) break;
      await sleep(SETTLE_MS);
      const wait = CAPTURE_GAP_MS - (Date.now() - lastCapture);
      if (wait > 0) await sleep(wait);

      const current = await chrome.tabs.get(tabId);
      if (!current.active) throw new Error('Capture stopped because you switched tabs.');
      const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      lastCapture = Date.now();
      await off({ type: 'strip', jobId, dataUrl: shot, y: pos.y });
      count++;

      first = false;
      prevY = pos.y;
      covered = pos.y + top + viewH;
      setBadge(Math.min(99, Math.round((covered - r.y0) / crop.h * 100)) + '%', '#555');
      if (covered >= r.y1 - 0.5 || pos.y >= pos.maxY) break;
      y = pos.y + pos.step;
    }
  } catch (e) {
    off({ type: 'discard', jobId }).catch(() => {});
    throw e;
  } finally {
    await run(tabId, restorePage, [m.origX, m.origY]).catch(() => {});
  }
  // If the page got shorter while capturing, don't leave a blank band at the bottom.
  if (covered < r.y1) {
    crop.h = Math.max(1, covered - crop.y);
    await off({ type: 'set', jobId, info: { crop } });
  }
  await finish(jobId, tab, 'area', crop.h);
}

// ---------- Full page (scroll, capture strips, stitch offscreen) ----------
async function captureFull(tab) {
  await ensureOffscreen();
  const tabId = tab.id;
  const m = await run(tabId, preparePage);
  const jobId = crypto.randomUUID();
  await off({ type: 'begin', jobId, info: { vw: m.vw, vh: m.vh, cw: m.cw, crop: null, scroller: m.scroller, trim: m.trim } });

  let y = 0, prevY = -1, lastY = 0, first = true, lastCapture = 0, count = 0;
  try {
    setBadge('...', '#555');
    await run(tabId, preloadPage);               // trigger lazy-loaded images/sections first
    while (count < MAX_STRIPS) {
      const pos = await run(tabId, scrollToY, [y, !first]);
      if (pos.y === prevY) break;               // page stopped scrolling
      await sleep(SETTLE_MS);
      const wait = CAPTURE_GAP_MS - (Date.now() - lastCapture);
      if (wait > 0) await sleep(wait);

      const current = await chrome.tabs.get(tabId);
      if (!current.active) throw new Error('Capture stopped because you switched tabs.');
      const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      lastCapture = Date.now();
      await off({ type: 'strip', jobId, dataUrl: shot, y: pos.y });
      setBadge(String(++count), '#555');

      first = false;
      prevY = lastY = pos.y;
      if (pos.y >= pos.maxY) break;
      y = pos.y + pos.step;
    }
  } catch (e) {
    off({ type: 'discard', jobId }).catch(() => {});
    throw e;
  } finally {
    await run(tabId, restorePage, [m.origX, m.origY]).catch(() => {});
  }
  await finish(jobId, tab, 'full', m.ch + lastY);
}

async function finish(jobId, tab, kind, totalCss) {
  const s = await getSettings();
  const baseName = makeBaseName(tab, kind);
  if (s.after === 'preview') {
    await off({ type: 'set', jobId, info: { totalCss, baseName } });
    setBadge('', '#555');
    const pt = await chrome.tabs.create({ url: `preview.html#${jobId}`, index: tab.index + 1, openerTabId: tab.id });
    await chrome.storage.session.set({ ['pv_' + pt.id]: jobId });
  } else {
    await save(jobId, { totalCss, baseName, format: s.format, keep: false }, s);
  }
}

async function saveFromPreview(msg) {
  const s = await getSettings();
  return save(msg.jobId, { format: msg.format, edits: msg.edits, keep: true }, s);
}

async function save(jobId, info, s) {
  setBadge('...', '#555');
  try {
    const { files } = await off({ type: 'finish', jobId, info: { resolution: s.resolution, pdfLayout: s.pdfLayout, ...info } });
    // A folder picked on folder.html: the offscreen page writes straight into it.
    if (s.folderMode === 'custom' && !s.saveAs) {
      const res = await off({ type: 'writeFolder', files }).catch(e => ({ error: errText(e) }));
      if (res.written) {
        if (s.folderNeedsAccess) chrome.storage.local.set({ folderNeedsAccess: false });
        return { ids: [], folder: res.folder, names: res.names };
      }
      // No access right now (Brave asks again after a restart): save to Downloads instead and tell the popup.
      console.warn('SnapIt: could not write to the chosen folder, saving to Downloads.', res.error || '');
      chrome.storage.local.set({ folderNeedsAccess: true });
    }
    const sub = cleanSubfolder(s.folderMode === 'custom' ? DEFAULTS.subfolder : s.subfolder);
    const ids = [];
    for (const f of files) {
      const filename = sub ? `${sub}/${f.filename}` : f.filename;
      const id = await chrome.downloads.download({ url: f.url, filename, saveAs: !!s.saveAs, conflictAction: 'uniquify' });
      await chrome.storage.session.set({ ['dl_' + id]: f.url });
      ids.push(id);
    }
    return { ids, fellBack: s.folderMode === 'custom' && !s.saveAs };
  } finally {
    setBadge('', '#555');
  }
}

// ---------- Functions that run inside the web page (isolated world; state lives on window.__snap) ----------
function getMetrics() {
  const de = document.documentElement;
  // The element whose client size is the window minus scrollbars (body in quirks-mode pages).
  const vp = document.compatMode === 'BackCompat' && document.body ? document.body : de;
  return {
    vw: window.innerWidth, vh: window.innerHeight,
    cw: vp.clientWidth || window.innerWidth,   // width without the scrollbar
    ch: vp.clientHeight || window.innerHeight
  };
}

function preparePage() {
  const de = document.documentElement;
  // The element whose client size is the window minus scrollbars (body in quirks-mode pages).
  const vp = document.compatMode === 'BackCompat' && document.body ? document.body : de;
  const pageMaxY = () => Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0) - vp.clientHeight;
  const snap = window.__snap = { hidden: null, sc: null };

  // Finish animations instantly and turn off smooth scrolling, so strips line up without seams.
  snap.style = document.createElement('style');
  snap.style.textContent = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;' +
    'transition-duration:0s!important;transition-delay:0s!important;scroll-behavior:auto!important;caret-color:transparent!important}';
  de.appendChild(snap.style);

  // If the window itself doesn't scroll, the page probably scrolls inside a panel: use the biggest one.
  if (pageMaxY() < 8) {
    let best = null, bestArea = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (el.scrollHeight - el.clientHeight < 50 || el.clientHeight < window.innerHeight * 0.3) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea) { best = el; bestArea = area; }
    }
    snap.sc = best;
  }
  const sc = snap.sc;
  let scroller = null;
  if (sc) {
    snap.scOrig = sc.scrollTop;
    const b = sc.getBoundingClientRect();
    const x = Math.max(0, b.left + sc.clientLeft), y = Math.max(0, b.top + sc.clientTop);
    scroller = { x, y, w: Math.min(sc.clientWidth, window.innerWidth - x), h: Math.min(sc.clientHeight, window.innerHeight - y) };
  }

  // Strips overlap a little; the stitcher joins them in the middle of the overlap, so the edge rows of
  // each capture (often blended or off by a device pixel at fractional zoom) never show as a line.
  const viewH = sc ? sc.clientHeight : (vp.clientHeight || window.innerHeight);
  const overlap = Math.max(0, Math.min(16, Math.floor(viewH / 4)));
  snap.pos = () => sc
    ? { y: sc.scrollTop, maxY: sc.scrollHeight - sc.clientHeight, step: sc.clientHeight - overlap }
    : { y: window.scrollY, maxY: Math.max(0, pageMaxY()), step: (vp.clientHeight || window.innerHeight) - overlap };
  snap.scrollTo = y => { if (sc) sc.scrollTop = y; else window.scrollTo(window.scrollX, y); };
  // Wait (up to ms) for images on screen to load, then for two frames to paint.
  snap.settle = async ms => {
    const pending = [...document.images].filter(img => {
      if (img.complete) return false;
      const r = img.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;
    });
    if (pending.length) {
      await Promise.race([Promise.all(pending.map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, ms))]);
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  };

  return {
    vw: window.innerWidth, vh: window.innerHeight,
    cw: vp.clientWidth || window.innerWidth,
    ch: vp.clientHeight || window.innerHeight,
    origX: window.scrollX, origY: window.scrollY,
    scroller,
    trim: Math.floor(overlap / 2)   // CSS px skipped at the top of every strip after the first
  };
}

async function preloadPage() {
  // Quick scroll to the bottom (max 6s, for endless feeds) so lazy content starts loading, then back up.
  const snap = window.__snap, t0 = Date.now();
  let last = -1;
  while (Date.now() - t0 < 6000) {
    const p = snap.pos();
    if (p.y >= p.maxY || p.y === last) break;
    last = p.y;
    snap.scrollTo(p.y + p.step);
    await new Promise(r => setTimeout(r, 100));
  }
  snap.scrollTo(0);
  await snap.settle(2000);
}

async function scrollToY(y, hideFixed) {
  const snap = window.__snap;
  // After the first frame, hide fixed/sticky things (headers, chat bubbles) so they don't repeat.
  if (hideFixed && !snap.hidden) {
    snap.hidden = [];
    for (const el of document.querySelectorAll('body *')) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') {
        snap.hidden.push([el, el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')]);
        el.style.setProperty('visibility', 'hidden', 'important');
      }
    }
  }
  snap.scrollTo(y);
  await snap.settle(1500);
  return snap.pos();
}

function restorePage(x, y) {
  const snap = window.__snap;
  if (!snap) return;
  for (const [el, val, pri] of snap.hidden || []) {
    if (val) el.style.setProperty('visibility', val, pri); else el.style.removeProperty('visibility');
  }
  snap.style.remove();
  if (snap.sc) snap.sc.scrollTop = snap.scOrig;
  window.scrollTo(x, y);
  window.__snap = null;
}

// ---------- Helpers ----------
let creatingOffscreen = null;
async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (existing.length) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Stitch and encode screenshots'
    }).finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

async function off(msg) {
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
  if (res && res.error) throw new Error(res.error);
  return res;
}

async function run(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return res.result;
}

function makeBaseName(tab, kind) {
  let host = 'page';
  try { host = new URL(tab.url).hostname.replace(/^www\./, '') || 'page'; } catch {}
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${host}_${kind}_${stamp}`;
}

function setBadge(text, color) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
}

function errText(e) { return String((e && e.message) || e); }

function flagError(e) {
  console.error('SnapIt:', e);
  setBadge('!', '#d00');
  chrome.action.setTitle({ title: 'SnapIt error: ' + errText(e) });
  setTimeout(() => { setBadge('', '#555'); chrome.action.setTitle({ title: 'SnapIt screenshot' }); }, 8000);
}
