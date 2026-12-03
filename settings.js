// Shared settings, loaded by the service worker, popup, preview, folder and offscreen pages.
const DEFAULTS = {
  format: 'png',          // png | jpeg | webp | pdf
  resolution: 'full',     // full (retina) | standard
  pdfLayout: 'continuous',// continuous | letter
  saveAs: false,
  after: 'preview',       // preview | save
  folderMode: 'downloads',// downloads (a subfolder of Downloads) | custom (any folder, picked on folder.html)
  subfolder: 'Screenshots',
  folderName: '',         // display name of the custom folder
  folderNeedsAccess: false// set when a save fell back to Downloads because folder access had lapsed
};

async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

// Clean a typed subfolder path ("Clients\Acme" -> "Clients/Acme") so chrome.downloads accepts it.
function cleanSubfolder(p) {
  return String(p || '').split(/[\\/]+/)
    .map(s => s.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/^[.\s]+|[.\s]+$/g, ''))
    .filter(Boolean).join('/');
}

function saveLocationText(s) {
  if (s.folderMode === 'custom' && s.folderName) return s.folderName;
  const sub = cleanSubfolder(s.subfolder);
  return sub ? 'Downloads/' + sub : 'Downloads';
}

// The custom folder's handle can't go in chrome.storage, so it lives in IndexedDB (shared by all extension pages).
function folderDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('snapit', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function getFolderHandle() {
  const db = await folderDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('kv').objectStore('kv').get('folder');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
async function setFolderHandle(handle) {
  const db = await folderDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    if (handle) tx.objectStore('kv').put(handle, 'folder'); else tx.objectStore('kv').delete('folder');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
