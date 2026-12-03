SnapIt - Brave screenshot extension

INSTALL
1. Make sure the shared Dropbox SnapIt folder is synced to your computer (Brave loads it from there).
   In Dropbox, set the folder to "Available offline" so the files are always on disk.
2. Open brave://extensions
3. Turn on "Developer mode" (top right).
4. Click "Load unpacked" and pick the SnapIt folder.
5. Pin it: click the puzzle icon in the toolbar, then the pin next to SnapIt.

UPDATES
Updates arrive through Dropbox and install themselves: within a few minutes of a new version
syncing, SnapIt reloads on its own (it waits until no preview tab is open and you haven't used it
for 5 minutes). The version number on brave://extensions shows which one you have.

USE
- Click the icon and choose Select area, Full page, or Visible.
- SELECT AREA (any length):
    1. Click where the screenshot should start.
    2. Scroll (mouse wheel, Page Down, Space, or the arrow keys) and click where it should end.
       Shift+click the end point to capture straight away.
    3. Drag the edges to fine-tune (scroll to reach edges that are off screen), then press
       Enter or click Capture.
  Or just drag a box like a normal snipping tool; while dragging near the top or bottom of
  the window the page scrolls by itself.
  "Full width" (W) grabs the whole width of the page, so only the start and end height matter.
  Start over with R, cancel with Esc. The bar button (⇅) moves the toolbar to the other edge.
  Tall selections are captured by scrolling and stitching, just like Full page.
- Shortcuts: Alt+Shift+A (select area), Alt+Shift+F (full page), Alt+Shift+V (visible).
  Change them at brave://extensions/shortcuts
- Pick the format in the popup: PNG, JPEG, WebP or PDF. Your choice is remembered.
- After each capture a preview tab opens. There you can:
    Crop (C), Blur private info (B), and draw attention to things with:
      Box (R), Circle (O), Arrow (A), Pen (P, freehand),
      Highlight (H, a see-through marker; hold Shift for a straight line),
      Text (T, click, type, Enter to finish, Shift+Enter for a new line, Esc to cancel),
      1 2 3 (N, click to drop numbered steps),
      Spotlight (S, drag over what matters and everything else is dimmed).
    Pick a colour from the swatches and a thickness with the slider (1-40px; [ and ] adjust it,
    1/2/3 jump to thin/medium/thick). Text and number size follow the slider. Both are remembered.
    The highlighter keeps its own colour (yellow to start).
    Undo (Ctrl+Z), Clear removes all drawings (Undo brings them back),
    then Save (Ctrl+S) in any format or Copy (Ctrl+C) to paste into chat/email.
  Edits are applied at full resolution. Closing the preview tab discards the capture.
  Prefer the old behaviour? Set "After capture" to "Save right away" in the popup.
- SAVE LOCATION: files save to Downloads/Screenshots/ to start. To change it, click "Change" next to
  "Save to" in the popup (or right-click the icon > Options). Pick any folder on your computer
  (a Dropbox or project folder, for example), or type a folder name inside Downloads.
  With your own folder, Brave may ask you to allow access again after it restarts: click Allow
  when Save asks, or "Fix" in the popup. If it can't get access, the file goes to Downloads/Screenshots/.
  Tick "Ask where to save each file" to pick a location every time instead.

FORMATS
- PNG: sharpest, no height limit. Best for design review.
- PDF: no height limit, opens on any phone or computer. Best for sending to clients.
  "One long page" scrolls like the real site (splits into extra pages every 200 inches,
  the PDF maximum). "Letter-size pages" is better if they will print it.
- JPEG: smaller file. Pages over 30,000px tall save as numbered parts (JPEG limit).
- WebP: smallest file. Pages over 16,000px tall save as numbered parts (WebP limit).
- Resolution "Standard" makes files about 4x smaller on retina/HiDPI screens.

NOTES
- Full page works by scrolling and stitching. Fixed headers show only once (at the top).
- Before capturing, it quickly scrolls the page once so lazy-loaded images appear,
  and it finishes CSS animations instantly so the strips line up.
- Full page stops after 500 screens, so endless-scroll pages (social feeds) don't run forever.
- Pages that scroll inside a panel (web apps, docs sites) are detected and the panel is captured.
- Stay on the tab during a full-page capture; switching tabs stops it.
- Brave blocks extensions on brave:// pages and the Chrome Web Store.
- A red "!" on the icon means the capture failed. Details: brave://extensions > SnapIt > "service worker" > Console.
