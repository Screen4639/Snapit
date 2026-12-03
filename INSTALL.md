# Install SnapIt (about 2 minutes)

SnapIt is a screenshot extension for Chromium browsers. To set it up, you download the folder and add it from your browser's Extensions page using **Load unpacked**. It takes five short steps, and they're the same on every computer. Only the extensions page address and a couple of menu names differ.

_Screenshots are from Edge. Other browsers look very similar._

**Works on:** Windows, macOS, Linux and ChromeOS, in Chrome, Brave, Edge, Vivaldi, Opera and Arc.
**Doesn't work on:** Safari, Firefox, phones and tablets.

---

## Step 1. Download

Go to **https://github.com/Screen4639/Snapit**, click the green **Code** button, then **Download ZIP**.

Direct link: https://github.com/Screen4639/Snapit/archive/refs/heads/main.zip

## Step 2. Unzip it and keep the folder

Extract the ZIP. Move the folder somewhere it can stay, such as Documents. **The browser runs SnapIt straight from this folder, so don't delete or move it afterwards.**

| Your computer | How to extract |
|---|---|
| **Windows** | Right-click the ZIP, then **Extract All...**, then **Extract**. |
| **macOS** | Double-click the ZIP. |
| **Linux** | Right-click, then **Extract Here**. Or run `unzip Snapit-main.zip` in a terminal. |
| **ChromeOS** | Open **Files**, double-click the ZIP, then **Copy to My files** and drag the folder to **My files**. |

Open the extracted folder. You should see `manifest.json` right inside it. If you only see one more folder, use that inner one in Step 4.

## Step 3. Open the extensions page and turn on Developer mode

Click the **puzzle-piece icon** next to the address bar.

<img src="docs/images/step3a-puzzle-icon.png" alt="Puzzle-piece icon next to the address bar" width="700">

Choose **Manage extensions**.

<img src="docs/images/step3b-manage-extensions.png" alt="Manage extensions in the menu" width="300">

You can also paste the address for your browser into the address bar:

| Browser | Address |
|---|---|
| Chrome | `chrome://extensions` |
| Brave | `brave://extensions` |
| Edge | `edge://extensions` |
| Vivaldi | `vivaldi://extensions` |
| Opera | `opera://extensions` |
| Arc | `arc://extensions` |

Now turn on **Developer mode**. It's a switch on the Extensions page itself, not in the browser's main Settings. Where it sits depends on your browser:

| Browser | Where to find the Developer mode switch |
|---|---|
| **Chrome** | Top right of the Extensions page |
| **Brave** | Top right of the Extensions page |
| **Opera** | Top right of the Extensions page |
| **Vivaldi** | Top right of the Extensions page |
| **Arc** | Top right of the Extensions page |
| **Edge** | Bottom of the panel on the left side (shown below) |

Click the switch so it turns blue. New buttons appear: **Load unpacked**, **Pack extension** and **Update**. If you don't see them, the switch is still off.

<img src="docs/images/step3c-developer-mode.png" alt="Developer mode switch" width="700">

Developer mode is safe to leave on. It only unlocks the "Load unpacked" button.

## Step 4. Load the extension

Click **Load unpacked**, pick the unzipped SnapIt folder (the one containing `manifest.json`), and confirm.

<img src="docs/images/step4-load-unpacked.png" alt="Load unpacked button" width="700">

| Your computer | What you'll see |
|---|---|
| **Windows / Linux** | A file window. Click the folder once, then **Select Folder**. |
| **macOS** | A Finder window. Click the folder once, then **Select** (or **Open**). |
| **ChromeOS** | The Files picker. Pick the folder under **My files**, then **Open**. |

"SnapIt - Page Screenshot" now appears in your extension list.

## Step 5. Pin it to the toolbar

Click the puzzle-piece icon again, then the pin next to SnapIt.

<img src="docs/images/step5-pin.png" alt="Pin SnapIt to the toolbar" width="360">

Done. Click the SnapIt icon on any web page to start.

---

## Using it

- Click the icon, then choose **Select area**, **Full page** or **Visible**.
- Shortcuts: `Alt+Shift+A` select area, `Alt+Shift+F` full page, `Alt+Shift+V` visible.
  - **Mac:** use `Option+Shift` in place of `Alt+Shift`.
  - To change them, open `chrome://extensions/shortcuts` (use your browser's prefix, like `brave://`).
- A preview tab opens after each capture. You can crop, blur, draw, then **Save** or **Copy**.
- Screenshots save to your **Downloads/Screenshots** folder. Click **Change** next to "Save to" in the popup to pick another folder.

The full feature list is in [README.txt](README.txt).

## Updating

Because SnapIt is loaded from a folder, it doesn't update by itself.

When a newer version is released, a green **A new version is available** notice appears at the top of the SnapIt popup. It has **Download** and **How to update** links. To update:

1. Download the new ZIP (Step 1) and extract it.
2. Copy the new files over the old folder, replacing everything. Keep the **same folder location**.
3. On the extensions page, click the round **reload** arrow on the SnapIt card.

Check the version number on the SnapIt card to confirm. If you were given a shared (Dropbox) folder, updates reload on their own a few minutes after the files sync, so skip these steps.

## Troubleshooting

| Problem | Fix |
|---|---|
| **"Load unpacked" is missing** | Turn on **Developer mode** (Step 3). |
| **"Manifest file is missing or unreadable"** | You picked the wrong folder. Pick the one with `manifest.json` directly inside it. |
| **SnapIt disappeared or shows an error after a restart** | The folder was moved or deleted. Put it back and click **Load unpacked** again. Chrome and Edge may also show a "developer mode extensions" warning at startup: dismiss it, and don't choose to disable SnapIt. |
| **The icon isn't in the toolbar** | Click the puzzle icon and pin SnapIt (Step 5). |
| **Nothing happens on a page** | Browsers block extensions on internal pages (`chrome://`, `brave://`, the Web Store). Try a normal website. |
| **A red "!" on the icon** | The capture failed. Reload the page and try again. |
| **The extension is managed by your organization** | Work or school computers may block unpacked extensions. Ask your IT admin. |
| **Shortcut doesn't work** | Another app or extension may use it. Change it at `chrome://extensions/shortcuts`. |
