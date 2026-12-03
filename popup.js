const el = id => document.getElementById(id);
const NOTES = {
  png: 'Best quality. No height limit.',
  jpeg: 'Smaller file. Very tall captures split into parts.',
  webp: 'Smallest file. Over ~16,000px tall splits into parts.',
  pdf: 'Easy for anyone to open. No height limit.'
};
const SELECTS = ['resolution', 'pdfLayout', 'after'];
const radios = [...document.querySelectorAll('input[name=format]')];
const format = () => (radios.find(r => r.checked) || { value: 'png' }).value;

function refresh() {
  el('pdfRow').hidden = format() !== 'pdf';
  el('formatNote').textContent = NOTES[format()];
}

getSettings().then(s => {
  radios.forEach(r => { r.checked = r.value === s.format; });
  SELECTS.forEach(id => { el(id).value = s[id]; });
  el('saveAs').checked = !!s.saveAs;
  refresh();
  showWhere(s);
});

function showWhere(s) {
  el('where').textContent = el('where').title = s.saveAs ? 'Ask each time' : saveLocationText(s);
  el('folderWarn').hidden = !(s.folderMode === 'custom' && s.folderNeedsAccess && !s.saveAs);
}
const openFolderPage = () => { chrome.tabs.create({ url: 'folder.html' }); window.close(); };
el('changeFolder').addEventListener('click', openFolderPage);
el('fixFolder').addEventListener('click', openFolderPage);
try { el('more').open = localStorage.getItem('moreOpen') === '1'; } catch {}
el('more').addEventListener('toggle', () => { try { localStorage.setItem('moreOpen', el('more').open ? '1' : '0'); } catch {} });

radios.forEach(r => r.addEventListener('change', () => { chrome.storage.local.set({ format: format() }); refresh(); }));
SELECTS.forEach(id => el(id).addEventListener('change', () => chrome.storage.local.set({ [id]: el(id).value })));
el('saveAs').addEventListener('change', async () => {
  await chrome.storage.local.set({ saveAs: el('saveAs').checked });
  showWhere(await getSettings());
});

// Show the shortcuts actually assigned (the user may have changed them).
chrome.commands.getAll().then(cmds => {
  for (const c of cmds) {
    const k = document.querySelector(`kbd[data-cmd="${c.name}"]`);
    if (k) k.textContent = c.shortcut || 'No shortcut';
  }
});
el('shortcuts').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  window.close();
});

document.querySelectorAll('button[data-mode]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.runtime.sendMessage({ action: 'start', mode: btn.dataset.mode, tabId: tab.id });
    window.close();
  });
});
