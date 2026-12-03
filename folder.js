const $ = id => document.getElementById(id);
const radios = [...document.querySelectorAll('input[name=mode]')];

function msg(text, kind = '') { $('msg').textContent = text; $('msg').className = 'msg ' + kind; }

async function render() {
  const s = await getSettings();
  const dir = await getFolderHandle().catch(() => null);
  radios.forEach(r => { r.checked = r.value === (s.folderMode === 'custom' && dir ? 'custom' : 'downloads'); });
  if (document.activeElement !== $('subfolder')) $('subfolder').value = s.subfolder;
  $('picked').textContent = dir ? dir.name : 'No folder chosen yet';
  $('pick').textContent = dir ? 'Change folder…' : 'Choose folder…';
  $('now').textContent = saveLocationText({ ...s, folderMode: dir ? s.folderMode : 'downloads' });
  let access = 'granted';
  if (dir && s.folderMode === 'custom') access = await dir.queryPermission({ mode: 'readwrite' });
  $('allow').hidden = access === 'granted';
  if (access !== 'granted') msg('Brave needs your OK to save into this folder again. Click "Allow access again".', 'warn');
}

$('pick').addEventListener('click', async e => {
  e.preventDefault();
  try {
    const dir = await window.showDirectoryPicker({ id: 'snapit', mode: 'readwrite', startIn: 'pictures' });
    await setFolderHandle(dir);
    await chrome.storage.local.set({ folderMode: 'custom', folderName: dir.name, folderNeedsAccess: false });
    await render();
    msg(`Screenshots will now save to "${dir.name}".`, 'ok');
  } catch (err) {
    if (err.name !== 'AbortError') msg('Could not use that folder: ' + err.message, 'warn');
  }
});

$('allow').addEventListener('click', async e => {
  e.preventDefault();
  const dir = await getFolderHandle();
  if (dir && await dir.requestPermission({ mode: 'readwrite' }) === 'granted') {
    await chrome.storage.local.set({ folderNeedsAccess: false });
    await render();
    msg('Access allowed.', 'ok');
  }
});

radios.forEach(r => r.addEventListener('change', async () => {
  if (r.value === 'custom' && !(await getFolderHandle())) { $('pick').click(); return render(); }
  await chrome.storage.local.set({ folderMode: r.value });
  await render();
  msg('Saved.', 'ok');
}));

let typing;
$('subfolder').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(async () => {
    await chrome.storage.local.set({ subfolder: cleanSubfolder($('subfolder').value), folderMode: 'downloads' });
    await render();
    msg('Saved.', 'ok');
  }, 400);
});
$('subfolder').addEventListener('change', () => { $('subfolder').value = cleanSubfolder($('subfolder').value); });

render();
