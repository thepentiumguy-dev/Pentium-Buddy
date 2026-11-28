<p align="center">
  <img src="build/icon.png" width="96" alt="Pentium Buddy icon" />
</p>

<h1 align="center">Pentium Buddy</h1>

<p align="center"><b>See what's filling up your PC and your Android phone — and clean it up in a few clicks.</b></p>

<p align="center">
  <a href="https://github.com/thepentiumguy-dev/Pentium-Buddy/releases/latest/download/Pentium-Buddy-Setup.exe"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="#-downloads">All downloads</a>
</p>

---

## What is it?

Pentium Buddy is a simple Windows app that shows you **exactly where your storage is going**.

It scans your drive (or your phone) and lists every folder from **biggest to smallest**, so the space hogs are always at the top. You can click into any folder, keep drilling down, and remove what you don't need — all from one clean window.

## Why it was made

"Your disk is almost full" is a common problem, and Windows doesn't make it easy to answer the obvious question: **what is actually taking up all that space?**

File Explorer won't tell you how big a folder is until you open its properties one by one. Old downloads, forgotten videos, game files and app caches pile up quietly in folders you never look at.

Phones have the same problem, only worse. When you plug an Android phone into a PC, Windows shows its files, but browsing them is slow, folder sizes aren't shown at all, and copying lots of photos or videos off the phone can take a very long time.

Pentium Buddy was built to fix both: **one place to find the big stuff, understand it, and deal with it.**

## What it does

### 💻 For your PC

- **Scan any drive or folder** and see every folder sorted by size, with the number of files inside it.
- **Drill down like File Explorer**: double-click a folder to go inside; the same view follows you everywhere.
- **See what kind of files are using the space**: videos, music, photos, documents, apps, archives, and every extension (MP4, MP3, JPG, PDF, APK…) with how many there are and how much space they take.
- **Largest files list**: the biggest individual files in whatever folder you're looking at.
- **Clean up safely**: right-click to rename or delete. Deleted items go to the **Recycle Bin**, so nothing is lost by accident. Select many items at once with checkboxes, Ctrl+click or Shift+click.
- **Results are remembered**: open the app and your last scan is right there. Scan again only when you want fresh numbers.

### 📱 For your Android phone

Connect your phone with a USB cable and it appears in the app, next to your drives. You get the same view as on the PC: folders by size, file types, largest files, rename and delete.

#### ⚡ Save to PC — fast

The standout phone feature is **Save to this PC**.

Right-click any file or folder on the phone, choose **Save to this PC…**, pick a destination, and Pentium Buddy copies it over using **ADB** (Android Debug Bridge), which is Android's own direct connection for developers.

Why that matters:

- **It's much faster than the usual way.** The normal Windows phone connection (the one File Explorer uses) handles files one at a time and slows to a crawl with large folders like your camera roll. ADB copies straight from the phone's storage, so big folders full of photos and videos come across quickly.
- **You can see exactly what's happening.** A small progress card shows the percentage, copy speed, files and size remaining, time elapsed and time left (ETA). You can cancel at any moment.
- **Folders keep their structure**, and file dates are preserved.

It's the easy way to back up your phone's photos and videos before freeing up space on it.

Scanning is fast too: reading a whole phone's storage takes **seconds**, where the normal connection can take many minutes.

## 📦 Downloads

| File | What it is |
|---|---|
| [**Pentium-Buddy-Setup.exe**](https://github.com/thepentiumguy-dev/Pentium-Buddy/releases/latest/download/Pentium-Buddy-Setup.exe) | Installer (recommended). Adds Pentium Buddy to your Start menu and desktop. |
| [**Pentium-Buddy-Portable.exe**](https://github.com/thepentiumguy-dev/Pentium-Buddy/releases/latest/download/Pentium-Buddy-Portable.exe) | Portable version. No install, just double-click and run (great for a USB stick). |

Works on Windows 10 and 11 (64-bit). Older versions and release notes are on the [Releases page](https://github.com/thepentiumguy-dev/Pentium-Buddy/releases).

> Windows may show a SmartScreen warning the first time because the app isn't code-signed. Click **More info → Run anyway**.

## How to use it

### Install

Download [**Pentium-Buddy-Setup.exe**](https://github.com/thepentiumguy-dev/Pentium-Buddy/releases/latest/download/Pentium-Buddy-Setup.exe) and run it, or grab the portable version from [Downloads](#-downloads).

### Scan your PC

1. Open Pentium Buddy.
2. Click a drive (for example **Local Disk (C:)**) and wait for the scan to finish.
3. Browse: the biggest folders are always at the top. Double-click to go inside.
4. Right-click anything to **open**, **show in File Explorer**, **rename** or **delete**.

**Tip:** right-click the app and choose **Run as administrator** to include protected system folders in the scan.

### Connect your Android phone (one-time setup)

1. On your phone, open **Settings → About phone** and tap **Build number** 7 times until it says you're a developer.
2. Go to **Settings → System → Developer options** and turn on **USB debugging**.
3. Plug the phone into your PC. When the phone asks **"Allow USB debugging?"**, tick **Always allow from this computer** and tap **Allow**.
4. The phone now shows up on Pentium Buddy's home screen. Click **Scan phone**.

If your PC doesn't have Android's tools yet, the app shows a **Set up** button that downloads them for you (a small, one-time download from Google).

### Copy files from your phone

1. Scan your phone and find the folder you want (for example `DCIM` for camera photos).
2. Right-click it → **Save to this PC…**
3. Choose where to save it, then watch the progress card until it's done.

### Good to know

- On your **PC**, deleted items go to the **Recycle Bin**.
- On your **phone**, deletes are **permanent** (phones have no Recycle Bin over USB), so the app always asks you first. Save anything important to your PC before deleting it.

### Keyboard shortcuts

| Key | Action |
|---|---|
| Enter / double-click | Open a folder or file |
| Backspace | Go up one level |
| Alt + ← / → | Back / Forward |
| Ctrl + click, Shift + click | Select several items |
| Ctrl + A | Select everything |
| Delete | Delete the selection |
| F2 | Rename |
| Ctrl + F | Filter the current folder |
| F5 | Rescan the current folder |

## Build it yourself

You'll need [Node.js](https://nodejs.org/) installed.

```bash
npm install
npm start        # run the app
npm run dist     # create the Windows installer in the release folder
```

Built with Electron and React.

## License

MIT
