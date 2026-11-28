/* Pentium Buddy scanner — runs in a worker thread.
 * Builds an in-memory tree of folders with aggregated sizes / counts and
 * per-folder extension stats. Answers queries from the main process. */
// Treat .asar archives as plain files (Electron otherwise exposes them as folders).
process.noAsar = true;
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const zlib = require('zlib');
const cacheDir = (workerData && workerData.cacheDir) || '.';
const fsp = require('fs/promises');
const path = require('path').win32;

/* Size on disk: sparse files (VM / emulator images), NTFS-compressed files and
 * cloud placeholders (OneDrive, Google Drive) report a logical size far larger
 * than the space they really occupy. Ask Windows for the allocated size of any
 * file over 1 MiB so totals match actual disk usage. */
const ALLOC_MIN = 1024 * 1024;
let allocSize = null;
try {
  const koffi = require('koffi');
  const k32 = koffi.load('kernel32.dll');
  const fn = k32.func('uint32 __stdcall GetCompressedFileSizeW(str16 lpFileName, _Out_ uint32 *lpFileSizeHigh)');
  allocSize = (p) => {
    const hi = [0];
    const lo = fn(p.length >= 250 ? '\\\\?\\' + p : p, hi);
    if (lo === 0xffffffff && hi[0] === 0) return -1;
    return hi[0] * 4294967296 + lo;
  };
} catch {}

function diskSize(full, size) {
  if (!allocSize || size < ALLOC_MIN) return size;
  try {
    const a = allocSize(full);
    return a >= 0 && a < size ? a : size;
  } catch {
    return size;
  }
}

const CONCURRENCY = 48;
const TOP_FILES = 3000;

let root = null; // { node, path }
let cancelled = false;
let scanning = false;
let stats = null;
let topFiles = [];
let topMin = 0;
const typesCache = new Map();

/* ---------- concurrency limiter ---------- */
let active = 0;
const waiting = [];
function limit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          active--;
          const next = waiting.shift();
          if (next) next();
        });
    };
    if (active < CONCURRENCY) run();
    else waiting.push(run);
  });
}

function extOf(name) {
  const i = name.lastIndexOf('.');
  if (i <= 0 || i === name.length - 1) return '';
  const e = name.slice(i + 1).toLowerCase();
  return e.length > 12 ? '' : e;
}

function makeNode(name, parent) {
  return { name, parent, size: 0, files: 0, dirs: 0, ownFiles: 0, mtime: 0, ext: Object.create(null), children: [], denied: false };
}

function pushTop(p, size, mtime) {
  if (size < topMin && topFiles.length >= TOP_FILES) return;
  topFiles.push({ path: p, size, mtime });
  if (topFiles.length > TOP_FILES * 2) trimTop();
}
function trimTop() {
  topFiles.sort((a, b) => b.size - a.size);
  if (topFiles.length > TOP_FILES) topFiles.length = TOP_FILES;
  topMin = topFiles.length ? topFiles[topFiles.length - 1].size : 0;
}

/* ---------- scanning ---------- */
async function scanDir(node, full) {
  if (cancelled) return;
  stats.current = full;
  let entries;
  try {
    entries = await limit(() => fsp.readdir(full, { withFileTypes: true }));
  } catch {
    node.denied = true;
    stats.denied++;
    return;
  }
  const subdirs = [];
  const fileNames = [];
  for (const e of entries) {
    if (e.isSymbolicLink()) continue; // skip junctions / symlinks (avoids double counting & loops)
    if (e.isDirectory()) subdirs.push(e.name);
    else if (e.isFile()) fileNames.push(e.name);
  }

  await Promise.all(
    fileNames.map((name) =>
      limit(() => fsp.lstat(path.join(full, name))).then(
        (st) => {
          const fp = path.join(full, name);
          const size = diskSize(fp, st.size);
          const ext = extOf(name);
          const rec = node.ext[ext] || (node.ext[ext] = [0, 0]);
          rec[0]++;
          rec[1] += size;
          node.size += size;
          node.files++;
          node.ownFiles++;
          stats.files++;
          stats.bytes += size;
          pushTop(fp, size, st.mtimeMs);
        },
        () => {}
      )
    )
  );

  await Promise.all(
    subdirs.map(async (name) => {
      const child = makeNode(name, node);
      node.children.push(child);
      const childPath = path.join(full, name);
      try {
        const st = await limit(() => fsp.lstat(childPath));
        child.mtime = st.mtimeMs;
      } catch {}
      stats.dirs++;
      await scanDir(child, childPath);
      node.size += child.size;
      node.files += child.files;
      node.dirs += child.dirs + 1;
    })
  );
}

function progress(done) {
  parentPort.postMessage({
    type: done ? 'done' : 'progress',
    stats: {
      files: stats.files,
      dirs: stats.dirs,
      bytes: stats.bytes,
      denied: stats.denied,
      current: stats.current,
      elapsed: Date.now() - stats.start,
      cancelled,
    },
  });
}

async function startScan(rootPath) {
  cancelled = false;
  scanning = true;
  typesCache.clear();
  topFiles = [];
  topMin = 0;
  stats = { files: 0, dirs: 0, bytes: 0, denied: 0, current: rootPath, start: Date.now() };
  const node = makeNode(rootPath, null);
  root = { node, path: rootPath };
  summary = null;
  const timer = setInterval(() => progress(false), 120);
  try {
    await scanDir(node, rootPath);
  } finally {
    clearInterval(timer);
    trimTop();
    scanning = false;
    summary = {
      root: rootPath,
      files: stats.files,
      dirs: stats.dirs,
      bytes: stats.bytes,
      denied: stats.denied,
      elapsed: Date.now() - stats.start,
      cancelled,
      scannedAt: Date.now(),
    };
    parentPort.postMessage({ type: 'done', stats: summary });
    // A stopped scan never replaces a complete one saved earlier.
    if (!cancelled || !readIndex().scans[rootPath.toLowerCase()]) saveCache().catch(() => {});
  }
}

/* ---------- persistence: last scan results are kept on disk ---------- */
let summary = null;
let saveTimer = null;
const INDEX = () => path.join(cacheDir, 'index.json');
const cacheFile = (r) => path.join(cacheDir, r.replace(/[:\\/]+/g, '_').replace(/_+$/, '').toLowerCase() + '.json.gz');

function readIndex() {
  try {
    return JSON.parse(fs.readFileSync(INDEX(), 'utf8'));
  } catch {
    return { scans: {}, last: null };
  }
}
function writeIndex(idx) {
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(INDEX(), JSON.stringify(idx));
}

function markDirty() {
  typesCache.clear();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveCache().catch(() => {}), 2500);
}

async function saveCache() {
  if (!root || !summary || root.phone) return;
  const names = [], mt = [], fl = [], cc = [], ex = [];
  const stack = [root.node];
  while (stack.length) {
    const n = stack.pop();
    names.push(n.name);
    mt.push(Math.round(n.mtime) || 0);
    fl.push(n.denied ? 1 : 0);
    cc.push(n.children.length);
    let s = '';
    for (const k in n.ext) s += `${k}/${n.ext[k][0]}/${n.ext[k][1]}|`;
    ex.push(s);
    for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
  }
  summary.bytes = root.node.size;
  summary.files = root.node.files;
  summary.dirs = root.node.dirs;
  const data = JSON.stringify({ v: 1, summary, names, mt, fl, cc, ex, top: topFiles });
  const gz = await new Promise((res, rej) => zlib.gzip(data, { level: 4 }, (e, b) => (e ? rej(e) : res(b))));
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = cacheFile(root.path);
  await fsp.writeFile(file + '.tmp', gz);
  await fsp.rename(file + '.tmp', file);
  const idx = readIndex();
  idx.scans[root.path.toLowerCase()] = { root: root.path, scannedAt: summary.scannedAt, bytes: summary.bytes, files: summary.files, cancelled: summary.cancelled };
  idx.last = root.path;
  writeIndex(idx);
}

async function loadCache(rootPath) {
  if (root && summary && samePath(root.path, rootPath)) return summary; // already in memory
  const buf = await fsp.readFile(cacheFile(rootPath));
  const d = JSON.parse(zlib.gunzipSync(buf).toString());
  let i = 0;
  const build = (parent) => {
    const n = makeNode(d.names[i], parent);
    n.mtime = d.mt[i];
    n.denied = !!d.fl[i];
    for (const part of d.ex[i].split('|')) {
      if (!part) continue;
      const [k, c, s] = part.split('/');
      const cnt = +c, sz = +s;
      n.ext[k] = [cnt, sz];
      n.size += sz;
      n.files += cnt;
      n.ownFiles += cnt;
    }
    const kids = d.cc[i++];
    for (let k = 0; k < kids; k++) {
      const c = build(n);
      n.children.push(c);
      n.size += c.size;
      n.files += c.files;
      n.dirs += c.dirs + 1;
    }
    return n;
  };
  const node = build(null);
  root = { node, path: d.summary.root };
  topFiles = d.top || [];
  topMin = 0;
  trimTop();
  typesCache.clear();
  summary = d.summary;
  const idx = readIndex();
  idx.last = root.path;
  writeIndex(idx);
  return summary;
}

/* ---------- Android phones over ADB ----------
 * Phone storage is shown under a virtual path \\phone\<serial>, mapped to
 * /storage/emulated/0 on the device. One `find` call lists every file and
 * folder with size and date, which is far faster than MTP. */
const { spawn } = require('child_process');
const readline = require('readline');
const PHONE_BASE = '/storage/emulated/0';
let adbPath = 'adb';

const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

function toDevice(p) {
  const rel = path.relative(root.path, p);
  return rel ? root.phone.base + '/' + rel.split('\\').join('/') : root.phone.base;
}

/* Every file (and folder) under the given phone items, for copy / delete jobs
 * that report per-file progress. `rel` is the path relative to the item's parent. */
function filesUnder(items) {
  const files = [];
  const dirs = [];
  for (const it of items) {
    const dev = toDevice(it.path);
    const name = path.basename(it.path);
    const node = it.isDir ? findNode(it.path) : null;
    if (!node) {
      files.push({ dev, rel: name, size: it.size || 0 });
      continue;
    }
    const stack = [[node, dev, name]];
    while (stack.length) {
      const [n, d, r] = stack.pop();
      dirs.push({ dev: d, rel: r });
      for (const f of n.fileList || []) files.push({ dev: d + '/' + f.name, rel: r + '/' + f.name, size: f.size });
      for (const c of n.children) stack.push([c, d + '/' + c.name, r + '/' + c.name]);
    }
  }
  return { files, dirs };
}

function scanPhoneDir(top, devDir, winDir) {
  return new Promise((resolve) => {
    const cmd =
      'find ' + shq(devDir + '/') +
      " \\( -type f -printf 'f\\t%s\\t%T@\\t%p\\n' \\) -o \\( -type d -printf 'd\\t%T@\\t%p\\n' \\)";
    const child = spawn(adbPath, ['-s', root.phone.serial, 'shell', cmd], { windowsHide: true });
    const nodes = new Map([[devDir, top]]);
    const ensure = (dp) => {
      let n = nodes.get(dp);
      if (n) return n;
      const i = dp.lastIndexOf('/');
      const parent = ensure(dp.slice(0, i));
      n = makeNode(dp.slice(i + 1), parent);
      n.fileList = [];
      parent.children.push(n);
      nodes.set(dp, n);
      stats.dirs++;
      return n;
    };
    top.fileList = [];
    const winOf = (dp) => winDir + dp.slice(devDir.length).split('/').join('\\');
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (cancelled) return;
      const parts = line.replace(/\r$/, '').split('\t');
      if (parts[0] === 'd' && parts.length >= 3) {
        const dp = parts.slice(2).join('\t').replace(/\/+$/, '');
        if (dp.length < devDir.length) return;
        const n = dp === devDir ? top : ensure(dp);
        n.mtime = parseFloat(parts[1]) * 1000 || 0;
        stats.current = winOf(dp);
      } else if (parts[0] === 'f' && parts.length >= 4) {
        const fp = parts.slice(3).join('\t');
        const i = fp.lastIndexOf('/');
        const parent = ensure(fp.slice(0, i));
        const name = fp.slice(i + 1);
        const size = parseInt(parts[1], 10) || 0;
        const mtime = parseFloat(parts[2]) * 1000 || 0;
        parent.fileList.push({ name, size, mtime });
        const ext = extOf(name);
        const rec = parent.ext[ext] || (parent.ext[ext] = [0, 0]);
        rec[0]++;
        rec[1] += size;
        parent.size += size;
        parent.files++;
        parent.ownFiles++;
        stats.files++;
        stats.bytes += size;
        pushTop(winOf(fp), size, mtime);
      }
    });
    child.stderr.on('data', (d) => {
      const m = String(d).match(/Permission denied/g);
      if (m) stats.denied += m.length;
    });
    const finish = () => {
      // Roll file sizes / counts up the tree (post-order).
      const roll = (n) => {
        for (const c of n.children) {
          roll(c);
          n.size += c.size;
          n.files += c.files;
          n.dirs += c.dirs + 1;
        }
      };
      roll(top);
      resolve();
    };
    child.on('error', finish);
    child.on('close', () => setTimeout(finish, 0));
    const stopper = setInterval(() => {
      if (cancelled) child.kill();
    }, 200);
    child.on('close', () => clearInterval(stopper));
  });
}

async function startPhoneScan(serial, model) {
  cancelled = false;
  scanning = true;
  typesCache.clear();
  topFiles = [];
  topMin = 0;
  const rootPath = '\\\\phone\\' + serial;
  stats = { files: 0, dirs: 0, bytes: 0, denied: 0, current: rootPath, start: Date.now() };
  const node = makeNode(model, null);
  root = { node, path: rootPath, phone: { serial, model, base: PHONE_BASE } };
  summary = null;
  const timer = setInterval(() => progress(false), 120);
  try {
    await scanPhoneDir(node, PHONE_BASE, rootPath);
  } finally {
    clearInterval(timer);
    trimTop();
    scanning = false;
    summary = {
      root: rootPath,
      files: root.node.files,
      dirs: root.node.dirs,
      bytes: root.node.size,
      denied: stats.denied,
      elapsed: Date.now() - stats.start,
      cancelled,
      scannedAt: Date.now(),
      phone: { serial, model },
    };
    parentPort.postMessage({ type: 'done', stats: summary });
  }
}

/* ---------- queries ---------- */
function samePath(a, b) {
  return a.replace(/\\+$/, '').toLowerCase() === b.replace(/\\+$/, '').toLowerCase();
}

function findNode(p) {
  if (!root) return null;
  if (samePath(p, root.path)) return root.node;
  const rel = path.relative(root.path, p);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  let node = root.node;
  for (const seg of rel.split('\\')) {
    const s = seg.toLowerCase();
    node = node.children.find((c) => c.name.toLowerCase() === s);
    if (!node) return null;
  }
  return node;
}

async function list(p) {
  const node = findNode(p);
  if (!node) return null;
  const items = node.children.map((c) => ({
    name: c.name,
    path: path.join(p, c.name),
    isDir: true,
    size: c.size,
    files: c.files,
    dirs: c.dirs,
    mtime: c.mtime,
    denied: c.denied,
  }));
  if (root.phone) {
    for (const f of node.fileList || []) {
      items.push({ name: f.name, path: path.join(p, f.name), isDir: false, size: f.size, mtime: f.mtime, ext: extOf(f.name) });
    }
  } else
  // Files are read fresh from disk so the view is always accurate.
  try {
    const entries = await fsp.readdir(p, { withFileTypes: true });
    const files = entries.filter((e) => e.isFile() && !e.isSymbolicLink());
    const stats = await Promise.all(
      files.map((e) => limit(() => fsp.lstat(path.join(p, e.name))).catch(() => null))
    );
    files.forEach((e, i) => {
      const st = stats[i];
      items.push({
        name: e.name,
        path: path.join(p, e.name),
        isDir: false,
        size: st ? diskSize(path.join(p, e.name), st.size) : 0,
        mtime: st ? st.mtimeMs : 0,
        ext: extOf(e.name),
      });
    });
  } catch {}
  return {
    path: p,
    name: node.parent ? node.name : root.phone ? root.phone.model : root.path,
    size: node.size,
    files: node.files,
    dirs: node.dirs,
    denied: node.denied,
    isRoot: !node.parent,
    rootPath: root.path,
    phone: root.phone ? { serial: root.phone.serial, model: root.phone.model, devPath: toDevice(p) } : null,
    items,
  };
}

function types(p) {
  const node = findNode(p);
  if (!node) return null;
  const key = p.toLowerCase();
  if (typesCache.has(key)) return typesCache.get(key);
  const agg = Object.create(null);
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    for (const k in n.ext) {
      const a = agg[k] || (agg[k] = [0, 0]);
      a[0] += n.ext[k][0];
      a[1] += n.ext[k][1];
    }
    for (const c of n.children) stack.push(c);
  }
  const out = Object.keys(agg).map((ext) => ({ ext, count: agg[ext][0], size: agg[ext][1] }));
  out.sort((a, b) => b.size - a.size);
  typesCache.set(key, out);
  return out;
}

function largest(p, n = 100) {
  const prefix = p.replace(/\\+$/, '').toLowerCase() + '\\';
  const out = [];
  for (const f of topFiles) {
    if (f.path.toLowerCase().startsWith(prefix)) {
      out.push({ ...f, name: path.basename(f.path) });
      if (out.length >= n) break;
    }
  }
  return out;
}

/* ---------- mutations (after delete / rename) ---------- */
function bubble(node, dSize, dFiles, dDirs) {
  for (let n = node; n; n = n.parent) {
    n.size += dSize;
    n.files += dFiles;
    n.dirs += dDirs;
  }
}

function removePath(p, isDir, size) {
  typesCache.clear();
  const lower = p.toLowerCase();
  if (isDir) {
    const node = findNode(p);
    if (node && node.parent) {
      const parent = node.parent;
      parent.children = parent.children.filter((c) => c !== node);
      bubble(parent, -node.size, -node.files, -(node.dirs + 1));
    }
    topFiles = topFiles.filter((f) => !f.path.toLowerCase().startsWith(lower + '\\'));
  } else {
    const parent = findNode(path.dirname(p));
    if (parent) {
      const ext = extOf(path.basename(p));
      const rec = parent.ext[ext];
      if (rec) {
        rec[0]--;
        rec[1] -= size;
        if (rec[0] <= 0) delete parent.ext[ext];
      }
      parent.ownFiles--;
      if (parent.fileList) parent.fileList = parent.fileList.filter((f) => f.name.toLowerCase() !== path.basename(lower));
      bubble(parent, -size, -1, 0);
    }
    topFiles = topFiles.filter((f) => f.path.toLowerCase() !== lower);
  }
}

function renamePath(oldPath, newPath, isDir, size) {
  typesCache.clear();
  const newName = path.basename(newPath);
  const lowerOld = oldPath.toLowerCase();
  if (isDir) {
    const node = findNode(oldPath);
    if (node) node.name = newName;
    topFiles.forEach((f) => {
      if (f.path.toLowerCase().startsWith(lowerOld + '\\')) f.path = newPath + f.path.slice(oldPath.length);
    });
  } else {
    const parent = findNode(path.dirname(oldPath));
    const oe = extOf(path.basename(oldPath));
    const ne = extOf(newName);
    if (parent && oe !== ne) {
      const rec = parent.ext[oe];
      if (rec) {
        rec[0]--;
        rec[1] -= size;
        if (rec[0] <= 0) delete parent.ext[oe];
      }
      const nr = parent.ext[ne] || (parent.ext[ne] = [0, 0]);
      nr[0]++;
      nr[1] += size;
    }
    topFiles.forEach((f) => {
      if (f.path.toLowerCase() === lowerOld) f.path = newPath;
    });
    const fl = parent && parent.fileList && parent.fileList.find((f) => f.name.toLowerCase() === path.basename(lowerOld));
    if (fl) fl.name = newName;
  }
}

async function rescan(p) {
  const node = findNode(p);
  if (!node || scanning) return false;
  scanning = true;
  cancelled = false;
  typesCache.clear();
  const lower = p.replace(/\\+$/, '').toLowerCase() + '\\';
  topFiles = topFiles.filter((f) => !f.path.toLowerCase().startsWith(lower));
  topMin = 0;
  const saved = stats;
  stats = { files: 0, dirs: 0, bytes: 0, denied: 0, current: p, start: Date.now() };
  const fresh = makeNode(node.name, node.parent);
  fresh.mtime = node.mtime;
  try {
    if (root.phone) await scanPhoneDir(fresh, toDevice(p), p);
    else await scanDir(fresh, p);
  } finally {
    scanning = false;
  }
  trimTop();
  const dSize = fresh.size - node.size;
  const dFiles = fresh.files - node.files;
  const dDirs = fresh.dirs - node.dirs;
  Object.assign(node, { size: fresh.size, files: fresh.files, dirs: fresh.dirs, ownFiles: fresh.ownFiles, ext: fresh.ext, denied: fresh.denied, children: fresh.children, fileList: fresh.fileList });
  node.children.forEach((c) => (c.parent = node));
  if (node.parent) bubble(node.parent, dSize, dFiles, dDirs);
  stats = saved;
  if (summary) {
    summary.bytes = root.node.size;
    summary.files = root.node.files;
    summary.dirs = root.node.dirs;
  }
  markDirty();
  return summary;
}

/* ---------- message loop ---------- */
parentPort.on('message', async (msg) => {
  const reply = (result, error) => parentPort.postMessage({ type: 'reply', id: msg.id, result, error });
  try {
    switch (msg.type) {
      case 'scan':
        startScan(msg.root);
        return reply(true);
      case 'cancel':
        cancelled = true;
        return reply(true);
      case 'list':
        return reply(await list(msg.path));
      case 'types':
        return reply(types(msg.path));
      case 'largest':
        return reply(largest(msg.path, msg.limit));
      case 'remove':
        removePath(msg.path, msg.isDir, msg.size);
        if (summary) Object.assign(summary, { bytes: root.node.size, files: root.node.files, dirs: root.node.dirs });
        markDirty();
        return reply(summary);
      case 'rename':
        renamePath(msg.oldPath, msg.newPath, msg.isDir, msg.size);
        markDirty();
        return reply(true);
      case 'rescan':
        return reply(await rescan(msg.path));
      case 'scanPhone':
        adbPath = msg.adb;
        startPhoneScan(msg.serial, msg.model);
        return reply(true);
      case 'filesUnder':
        return reply(filesUnder(msg.items));
      case 'toDevice':
        return reply(root && root.phone ? toDevice(msg.path) : null);
      case 'load':
        return reply(await loadCache(msg.root));
      case 'cacheInfo':
        return reply(readIndex());
      case 'flush':
        clearTimeout(saveTimer);
        if (saveTimer) await saveCache();
        saveTimer = null;
        return reply(true);
      case 'diskSize':
        return reply(diskSize(msg.path, msg.size));
      case 'nodeInfo': {
        const n = findNode(msg.path);
        return reply(n ? { size: n.size, files: n.files, dirs: n.dirs } : null);
      }
      default:
        return reply(null, 'Unknown request');
    }
  } catch (e) {
    reply(null, String((e && e.message) || e));
  }
});
