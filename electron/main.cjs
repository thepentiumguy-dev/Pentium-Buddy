const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, nativeTheme, net } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { Worker } = require('worker_threads');
const os = require('os');
const { execFile, spawn } = require('child_process');

let win = null;
let worker = null;
let reqId = 0;
const pending = new Map();

const isDev = !!process.env.VITE_DEV_SERVER_URL;

function workerPath() {
  // Worker scripts cannot be loaded from inside an asar archive.
  return path.join(__dirname, 'scanner.cjs').replace('app.asar', 'app.asar.unpacked');
}

// Saved scans moved with the app rename (DiskLens -> Pentium Buddy): bring them over once.
function migrateOldScans(dest) {
  try {
    if (fs.existsSync(dest)) return;
    const old = path.join(app.getPath('appData'), 'DiskLens', 'scans');
    if (fs.existsSync(old)) fs.cpSync(old, dest, { recursive: true });
  } catch {}
}

function startWorker() {
  const cacheDir = path.join(app.getPath('userData'), 'scans');
  migrateOldScans(cacheDir);
  worker = new Worker(workerPath(), { workerData: { cacheDir } });
  worker.on('message', (msg) => {
    if (msg.type === 'reply') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.result);
    } else if (msg.type === 'progress' || msg.type === 'done') {
      win?.webContents.send(msg.type === 'done' ? 'scan:done' : 'scan:progress', msg.stats);
    }
  });
  worker.on('error', (e) => console.error('Scanner error', e));
}

function ask(type, payload = {}) {
  return new Promise((resolve, reject) => {
    const id = ++reqId;
    pending.set(id, { resolve, reject });
    worker.postMessage({ type, id, ...payload });
  });
}

const TITLEBAR = {
  dark: { color: '#0f1115', symbolColor: '#c9ced8', height: 44 },
  light: { color: '#f6f7f9', symbolColor: '#3a3f4b', height: 44 },
};

function createWindow() {
  const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 600,
    show: false,
    backgroundColor: TITLEBAR[theme].color,
    titleBarStyle: 'hidden',
    titleBarOverlay: TITLEBAR[theme],
    title: 'Pentium Buddy',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/* ---------- IPC ---------- */
ipcMain.handle('drives:list', async () => {
  const out = [];
  for (let c = 65; c <= 90; c++) {
    const root = String.fromCharCode(c) + ':\\';
    if (!fs.existsSync(root)) continue;
    try {
      const s = await fsp.statfs(root);
      out.push({ path: root, letter: String.fromCharCode(c), total: s.blocks * s.bsize, free: s.bavail * s.bsize });
    } catch {
      out.push({ path: root, letter: String.fromCharCode(c), total: 0, free: 0 });
    }
  }
  return out;
});

ipcMain.handle('scan:start', (_e, root) => ask('scan', { root }));
ipcMain.handle('scan:cancel', () => ask('cancel'));
ipcMain.handle('scan:rescan', (_e, p) => ask('rescan', { path: p }));
ipcMain.handle('tree:list', (_e, p) => ask('list', { path: p }));
ipcMain.handle('tree:types', (_e, p) => ask('types', { path: p }));
ipcMain.handle('tree:largest', (_e, p, limit) => ask('largest', { path: p, limit }));

/* ---------- jobs: copy / delete with live progress ---------- */
let jobSeq = 0;
const jobs = new Map();

function makeJob(kind, title, totalFiles, totalBytes) {
  const job = {
    id: ++jobSeq, kind, title, dest: null, totalFiles, totalBytes,
    doneFiles: 0, doneBytes: 0, failed: 0, current: '', startedAt: Date.now(),
    state: 'running', error: null, cancelled: false, child: null, _last: 0,
  };
  jobs.set(job.id, job);
  return job;
}

function emitJob(job, force) {
  const now = Date.now();
  if (!force && now - job._last < 120) return;
  job._last = now;
  const { id, kind, title, dest, totalFiles, totalBytes, doneFiles, doneBytes, failed, current, startedAt, state, error, phone } = job;
  win?.webContents.send('job:progress', { id, kind, title, dest, totalFiles, totalBytes, doneFiles, doneBytes, failed, current, startedAt, state, error, phone: !!phone, now });
}

function finishJob(job, error) {
  job.state = job.cancelled ? 'cancelled' : error ? 'error' : 'done';
  job.error = error ? String(error.message || error) : null;
  job.current = '';
  emitJob(job, true);
  setTimeout(() => jobs.delete(job.id), 60000);
}

ipcMain.handle('job:cancel', (_e, id) => {
  const job = jobs.get(id);
  if (!job) return;
  job.cancelled = true;
  try {
    job.child?.kill();
  } catch {}
});

// Run adb and let the job's Cancel button kill it.
function adbJob(job, args) {
  return new Promise((resolve) => {
    if (!adbPath) adbPath = findAdb();
    const child = spawn(adbPath, args, { windowsHide: true });
    job.child = child;
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => resolve({ code: -1, stdout, stderr: String(e.message) }));
    child.on('close', (code) => {
      job.child = null;
      resolve({ code, stdout, stderr });
    });
  });
}

const fileCount = (it) => (it.isDir ? it.files || 0 : 1);
const baseName = (p) => p.slice(p.lastIndexOf('\\') + 1);

// Deletes on this PC go to the Recycle Bin; phone deletes are permanent (the UI confirms first).
ipcMain.handle('fs:deleteMany', async (_e, items) => {
  const phone = isPhone(items[0]?.path);
  const failed = [];
  let freed = 0;
  let done = 0;

  if (phone) {
    const { serial } = phoneOf(items[0].path);
    const { files } = await ask('filesUnder', { items });
    const job = makeJob('delete', items.length === 1 ? baseName(items[0].path) : `${items.length} items`, files.length, files.reduce((s, f) => s + f.size, 0));
    job.phone = true;
    emitJob(job, true);
    // Delete files in batches so progress is real, then remove the emptied folders.
    let batch = [];
    let len = 0;
    const flush = async () => {
      if (!batch.length) return;
      job.current = batch[batch.length - 1].dev;
      emitJob(job);
      await adbJob(job, ['-s', serial, 'shell', 'rm -f -- ' + batch.map((f) => shq(f.dev)).join(' ')]);
      if (!job.cancelled) {
        job.doneFiles += batch.length;
        job.doneBytes += batch.reduce((s, f) => s + f.size, 0);
      }
      emitJob(job);
      batch = [];
      len = 0;
    };
    for (const f of files) {
      if (job.cancelled) break;
      batch.push(f);
      len += f.dev.length + 4;
      if (batch.length >= 150 || len > 6000) await flush();
    }
    if (!job.cancelled) await flush();
    if (!job.cancelled) {
      const devs = await Promise.all(items.map((it) => ask('toDevice', { path: it.path })));
      const r = await adbJob(job, ['-s', serial, 'shell', devs.map((d) => `rm -rf -- ${shq(d)}; [ -e ${shq(d)} ] && echo LEFT:${shq(d)}`).join('; ') + '; true']);
      const left = new Set(r.stdout.split(/\r?\n/).filter((l) => l.startsWith('LEFT:')).map((l) => l.slice(5)));
      for (let i = 0; i < items.length; i++) {
        if (left.has(devs[i])) {
          failed.push({ path: items[i].path, error: 'The phone refused to delete it.' });
          continue;
        }
        await ask('remove', { path: items[i].path, isDir: !!items[i].isDir, size: items[i].size || 0 });
        freed += items[i].size || 0;
        done++;
      }
    }
    job.failed = failed.length;
    finishJob(job);
    return { freed: job.cancelled ? job.doneBytes : freed, done, failed, cancelled: job.cancelled };
  }

  const job = makeJob(
    'delete',
    items.length === 1 ? baseName(items[0].path) : `${items.length} items`,
    items.reduce((s, it) => s + fileCount(it), 0),
    items.reduce((s, it) => s + (it.size || 0), 0)
  );
  job.items = items.length;
  emitJob(job, true);
  for (const it of items) {
    if (job.cancelled) break;
    const target = it.path;
    job.current = target;
    emitJob(job, true);
    try {
      const st = await fsp.lstat(target);
      const isDir = st.isDirectory();
      const size = isDir ? (await ask('nodeInfo', { path: target }))?.size || 0 : await ask('diskSize', { path: target, size: st.size });
      await shell.trashItem(target);
      await ask('remove', { path: target, isDir, size });
      freed += size;
      done++;
    } catch (e) {
      failed.push({ path: target, error: String(e?.message || e) });
    }
    job.doneFiles += fileCount(it);
    job.doneBytes += it.size || 0;
    emitJob(job, true);
  }
  job.failed = failed.length;
  finishJob(job);
  return { freed, done, failed, cancelled: job.cancelled };
});

ipcMain.handle('scan:load', (_e, root) => ask('load', { root }));
ipcMain.handle('scan:cacheInfo', () => ask('cacheInfo'));

ipcMain.handle('fs:rename', async (_e, target, newName) => {
  if (isPhone(target)) {
    if (!newName || newName.includes('/') || /^\.+$/.test(newName)) throw new Error('That name is not allowed.');
    const dev = await ask('toDevice', { path: target });
    const destDev = dev.slice(0, dev.lastIndexOf('/') + 1) + newName;
    const { serial } = phoneOf(target);
    const r = await adb(['-s', serial, 'shell', `if [ -e ${shq(destDev)} ]; then echo EXISTS; else mv -- ${shq(dev)} ${shq(destDev)} && echo DONE_OK; fi`]);
    if (/EXISTS/.test(r.stdout)) throw new Error('An item with that name already exists.');
    if (!/DONE_OK/.test(r.stdout)) throw new Error(r.stderr.trim() || 'Rename failed on the phone.');
    const dest = path.win32.join(path.win32.dirname(target), newName);
    const info = await ask('nodeInfo', { path: target });
    await ask('rename', { oldPath: target, newPath: dest, isDir: !!info, size: 0 });
    return dest;
  }
  if (!newName || /[<>:"/\\|?*\x00-\x1f]/.test(newName) || /^\.+$/.test(newName)) {
    throw new Error('That name contains characters Windows does not allow.');
  }
  const st = await fsp.lstat(target);
  const dest = path.join(path.dirname(target), newName);
  if (dest.toLowerCase() !== target.toLowerCase() && fs.existsSync(dest)) {
    throw new Error('An item with that name already exists.');
  }
  const size = st.isDirectory() ? 0 : await ask('diskSize', { path: target, size: st.size });
  await fsp.rename(target, dest);
  await ask('rename', { oldPath: target, newPath: dest, isDir: st.isDirectory(), size });
  return dest;
});

ipcMain.handle('shell:open', async (_e, p) => {
  if (!isPhone(p)) return shell.openPath(p);
  // Copy the phone file to a temp folder, then open it with the default app.
  const dev = await ask('toDevice', { path: p });
  const dir = path.join(os.tmpdir(), 'PentiumBuddy');
  fs.mkdirSync(dir, { recursive: true });
  const local = path.join(dir, path.win32.basename(p));
  await adb(['-s', phoneOf(p).serial, 'pull', dev, local], 0);
  return shell.openPath(local);
});
ipcMain.handle('shell:reveal', (_e, p) => (isPhone(p) ? null : shell.showItemInFolder(p)));

/* ---------- Android phones (ADB) ---------- */
// Phone items use virtual paths like \\phone\<serial>\DCIM\Camera
const isPhone = (p) => /^\\\\phone\\/i.test(p || '');
const phoneOf = (p) => ({ serial: p.split('\\')[3] });
const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
let adbPath = null;

function findAdb() {
  const exe = 'adb.exe';
  const candidates = [
    path.join(app.getPath('userData'), 'platform-tools', exe),
    process.env.ANDROID_HOME && path.join(process.env.ANDROID_HOME, 'platform-tools', exe),
    process.env.ANDROID_SDK_ROOT && path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', exe),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', exe),
    ...String(process.env.PATH || '').split(';').filter(Boolean).map((d) => path.join(d, exe)),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

function adb(args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    if (!adbPath) adbPath = findAdb();
    if (!adbPath) return reject(new Error('ADB is not installed.'));
    execFile(adbPath, args, { windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err && !stdout) return reject(new Error((stderr || err.message).trim()));
      resolve({ stdout, stderr });
    });
  });
}

ipcMain.handle('phone:list', async () => {
  adbPath = findAdb();
  if (!adbPath) return { adb: false, devices: [] };
  let out;
  try {
    out = (await adb(['devices', '-l'], 10000)).stdout;
  } catch {
    return { adb: true, devices: [] };
  }
  const devices = [];
  for (const line of out.split(/\r?\n/).slice(1)) {
    const m = line.match(/^(\S+)\s+(\S+)(.*)$/);
    if (!m) continue;
    const [, serial, state, rest] = m;
    const model = ((rest.match(/model:(\S+)/) || [])[1] || 'Android phone').replace(/_/g, ' ');
    const d = { serial, state, model, total: 0, free: 0 };
    if (state === 'device') {
      try {
        const r = await adb(['-s', serial, 'shell', 'df -k /data; getprop ro.product.model'], 10000);
        const lines = r.stdout.trim().split(/\r?\n/);
        const dfLine = lines.find((l) => /^\S+\s+\d+\s+\d+\s+\d+\s+\d+%/.test(l.trim())) || '';
        const cols = dfLine.trim().split(/\s+/);
        d.total = (parseInt(cols[1], 10) || 0) * 1024;
        d.free = (parseInt(cols[3], 10) || 0) * 1024;
        const name = lines[lines.length - 1].trim();
        if (name && !/\d+%/.test(name)) d.model = name;
      } catch {}
    }
    devices.push(d);
  }
  return { adb: true, devices };
});

ipcMain.handle('phone:scan', (_e, serial, model) => {
  if (!adbPath) adbPath = findAdb();
  return ask('scanPhone', { serial, model, adb: adbPath });
});

// Copy phone files / folders to a folder on this PC.
// Names Android allows but Windows doesn't get a safe local spelling.
const safeName = (n) => n.replace(/[<>:"|?*\\\x00-\x1f]/g, '_').replace(/[. ]+$/, (m) => '_'.repeat(m.length));
const localOf = (dest, rel) => path.join(dest, ...rel.split('/').map(safeName));

ipcMain.handle('phone:pull', async (_e, items) => {
  const r = await dialog.showOpenDialog(win, { title: 'Save to this PC', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return null;
  const dest = r.filePaths[0];
  const { serial } = phoneOf(items[0].path);
  const { files, dirs } = await ask('filesUnder', { items });
  const job = makeJob('copy', items.length === 1 ? baseName(items[0].path) : `${items.length} items`, files.length, files.reduce((s, f) => s + f.size, 0));
  job.dest = dest;
  emitJob(job, true);
  try {
    for (const d of dirs) fs.mkdirSync(localOf(dest, d.rel), { recursive: true });

    // Pull files in small batches (same folder, ≤64 files / 48 MB), watching the
    // copied files grow on disk so speed and progress stay live even for one big file.
    const batches = [];
    let cur = null;
    for (const f of files) {
      const parent = f.rel.slice(0, f.rel.lastIndexOf('/') + 1);
      const name = f.rel.slice(parent.length);
      const odd = safeName(name) !== name;
      if (!cur || odd || cur.odd || cur.parent !== parent || cur.files.length >= 64 || cur.bytes + f.size > 48 * 2 ** 20) {
        cur = { parent, files: [], bytes: 0, odd };
        batches.push(cur);
      }
      cur.files.push(f);
      cur.bytes += f.size;
    }

    let base = 0;
    for (const b of batches) {
      if (job.cancelled) break;
      const locals = b.files.map((f) => localOf(dest, f.rel));
      job.current = b.files[0].dev;
      const poll = setInterval(() => {
        let partial = 0;
        b.files.forEach((f, i) => {
          try {
            partial += Math.min(fs.statSync(locals[i]).size, f.size);
          } catch {}
        });
        job.doneBytes = base + partial;
        emitJob(job);
      }, 150);
      const args =
        b.files.length === 1
          ? ['-s', serial, 'pull', '-a', b.files[0].dev, locals[0]]
          : ['-s', serial, 'pull', '-a', ...b.files.map((f) => f.dev), path.dirname(locals[0])];
      await adbJob(job, args);
      clearInterval(poll);
      if (job.cancelled) {
        // Don't leave half-copied files behind.
        b.files.forEach((f, i) => {
          try {
            if (fs.statSync(locals[i]).size !== f.size) fs.rmSync(locals[i], { force: true });
          } catch {}
        });
        job.doneBytes = base;
        break;
      }
      b.files.forEach((f, i) => {
        let ok = false;
        try {
          ok = fs.statSync(locals[i]).size === f.size;
        } catch {}
        ok ? job.doneFiles++ : job.failed++;
      });
      base += b.bytes;
      job.doneBytes = base;
      emitJob(job, true);
    }
    finishJob(job);
  } catch (e) {
    finishJob(job, e);
  }
  return { done: job.doneFiles, failed: job.failed, dest, cancelled: job.cancelled };
});

ipcMain.handle('shell:openFolder', (_e, p) => shell.openPath(p));

// One-time download of Google's official platform-tools (contains adb).
ipcMain.handle('phone:installAdb', async () => {
  const dir = app.getPath('userData');
  const zip = path.join(dir, 'platform-tools.zip');
  const res = await net.fetch('https://dl.google.com/android/repository/platform-tools-latest-windows.zip');
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  await new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dir}' -Force`], { windowsHide: true }, (e) => (e ? reject(e) : resolve()))
  );
  fs.rmSync(zip, { force: true });
  adbPath = findAdb();
  return !!adbPath;
});
ipcMain.handle('clipboard:write', (_e, text) => clipboard.writeText(text));
ipcMain.handle('dialog:folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('theme:get', () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light'));
ipcMain.handle('theme:set', (_e, theme) => {
  try {
    win?.setTitleBarOverlay(TITLEBAR[theme] || TITLEBAR.dark);
    win?.setBackgroundColor((TITLEBAR[theme] || TITLEBAR.dark).color);
  } catch {}
});

app.setAppUserModelId('com.pentiumbuddy.app');

app.whenReady().then(() => {
  startWorker();
  createWindow();
});

app.on('window-all-closed', async () => {
  // Make sure the latest results (after deletes / renames) are saved.
  try {
    await Promise.race([ask('flush'), new Promise((r) => setTimeout(r, 4000))]);
  } catch {}
  worker?.terminate();
  app.quit();
});
