import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Sun, Trash2, X } from 'lucide-react';
import Home from './components/Home.jsx';
import Scanning from './components/Scanning.jsx';
import Toolbar from './components/Toolbar.jsx';
import FileTable from './components/FileTable.jsx';
import SidePanel from './components/SidePanel.jsx';
import ContextMenu from './components/ContextMenu.jsx';
import { SystemDeleteDialog, RenameDialog } from './components/Dialogs.jsx';
import Toasts from './components/Toasts.jsx';
import JobPanel from './components/JobPanel.jsx';
import { formatBytes, formatDuration, formatNum } from './lib/format.js';
import { isSystemPath, timeAgo } from './lib/safety.js';

const api = window.api;
const EMPTY = new Set();
const parentOf = (p) => {
  const t = p.replace(/\\+$/, '');
  const i = t.lastIndexOf('\\');
  if (i < 0) return null;
  return i === 2 ? t.slice(0, 3) : t.slice(0, i);
};
const isPhonePath = (p) => !!p && p.startsWith('\\\\phone\\');
const samePath = (a, b) => !!a && !!b && a.replace(/\\+$/, '').toLowerCase() === b.replace(/\\+$/, '').toLowerCase();

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('theme') || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [view, setView] = useState('loading'); // loading | home | scanning | explore
  const [drives, setDrives] = useState([]);
  const [cache, setCache] = useState({});
  const [scanRoot, setScanRoot] = useState(null);
  const [progress, setProgress] = useState(null);
  const [summary, setSummary] = useState(null);

  const [current, setCurrent] = useState(null);
  const [back, setBack] = useState([]);
  const [fwd, setFwd] = useState([]);
  const [listing, setListing] = useState(null);
  const [types, setTypes] = useState([]);
  const [largest, setLargest] = useState([]);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  const [sel, setSel] = useState(EMPTY);
  const [anchor, setAnchor] = useState(null);
  const [focus, setFocus] = useState(null);
  const [sort, setSort] = useState({ key: 'size', dir: 'desc' });
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [rescanning, setRescanning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [phones, setPhones] = useState({ adb: true, devices: [] });
  const [phone, setPhone] = useState(null); // device being explored, if any
  const [installingAdb, setInstallingAdb] = useState(false);
  const [jobs, setJobs] = useState({}); // copy / delete progress, by job id
  const searchRef = useRef(null);

  /* ---------- theme ---------- */
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    api.setTheme(theme);
    try {
      localStorage.setItem('theme', theme);
    } catch {}
  }, [theme]);

  /* ---------- toasts ---------- */
  const toast = useCallback((text, kind = 'info') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  /* ---------- drives & saved scans ---------- */
  const loadDrives = useCallback(() => api.drives().then(setDrives), []);
  const loadCache = useCallback(() => api.cacheInfo().then((i) => {
    setCache(i?.scans || {});
    return i;
  }), []);

  const resetExplorer = (root) => {
    setScanRoot(root);
    setCurrent(root);
    setBack([]);
    setFwd([]);
    setListing(null);
    setSel(EMPTY);
    setFocus(null);
    setAnchor(null);
    setFilter('');
  };

  /* ---------- copy / delete progress ---------- */
  useEffect(
    () =>
      api.onJob((j) =>
        setJobs((all) => {
          const prev = all[j.id];
          const samples = [...(prev?.samples || []), { t: j.now, b: j.doneBytes, f: j.doneFiles }].filter((x) => j.now - x.t <= 3000);
          return { ...all, [j.id]: { ...j, samples, shown: prev?.shown || j.state !== 'running' ? prev?.shown ?? false : false } };
        })
      ),
    []
  );
  const closeJob = (id) =>
    setJobs((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
  // Quick jobs never flash a panel: show one only if it runs for more than ~400 ms.
  const visibleJobs = Object.values(jobs).filter((j) => (j.state === 'running' ? j.now - j.startedAt > 400 : j.wasVisible || j.now - j.startedAt > 400));
  useEffect(() => {
    for (const j of Object.values(jobs)) {
      if (j.state === 'running' && !j.wasVisible && j.now - j.startedAt > 400) setJobs((all) => ({ ...all, [j.id]: { ...all[j.id], wasVisible: true } }));
      // Finished deletes tidy themselves away; finished copies stay until closed (they offer "Open folder").
      if (j.state !== 'running' && j.kind === 'delete' && !j.closing) {
        setJobs((all) => ({ ...all, [j.id]: { ...all[j.id], closing: true } }));
        setTimeout(() => closeJob(j.id), 5000);
      }
    }
  }, [jobs]);

  /* ---------- phones ---------- */
  const loadPhones = useCallback(() => api.phones().then(setPhones).catch(() => {}), []);
  useEffect(() => {
    if (view !== 'home') return;
    loadPhones();
    const t = setInterval(loadPhones, 3000);
    return () => clearInterval(t);
  }, [view, loadPhones]);

  const installAdb = async () => {
    setInstallingAdb(true);
    try {
      await api.installAdb();
      toast('Phone tools installed', 'success');
      loadPhones();
    } catch (e) {
      toast(cleanErr(e), 'error');
    } finally {
      setInstallingAdb(false);
    }
  };

  const startPhoneScan = useCallback(async (dev) => {
    resetExplorer('\\\\phone\\' + dev.serial);
    setPhone(dev);
    setProgress(null);
    setSummary(null);
    setView('scanning');
    await api.scanPhone(dev.serial, dev.model);
  }, []);

  /* Open saved results for a drive/folder — no rescan. */
  const openResults = useCallback(async (root) => {
    setPhone(null);
    setView('loading');
    try {
      const s = await api.load(root);
      resetExplorer(s.root);
      setSummary(s);
      setView('explore');
      return true;
    } catch {
      setView('home');
      return false;
    }
  }, []);

  // On startup, reopen the last results automatically.
  useEffect(() => {
    loadDrives();
    loadCache().then(async (info) => {
      if (info?.last && info.scans?.[info.last.toLowerCase()]) {
        if (await openResults(info.last)) return;
      }
      setView('home');
    });
  }, [loadDrives, loadCache, openResults]);

  /* ---------- scanning ---------- */
  useEffect(() => {
    const offP = api.onProgress(setProgress);
    const offD = api.onDone((s) => {
      setProgress(s);
      setSummary(s);
      if (s.cancelled) toast('Scan stopped — showing partial results', 'warn');
      setView('explore');
      setTimeout(loadCache, 3000);
    });
    return () => {
      offP();
      offD();
    };
  }, [toast, loadCache]);

  const startScan = useCallback(async (root) => {
    if (!root) return;
    setPhone(null);
    resetExplorer(root);
    setProgress(null);
    setSummary(null);
    setView('scanning');
    await api.scan(root);
  }, []);

  const pickAndScan = useCallback(async () => {
    const p = await api.pickFolder();
    if (p) startScan(p);
  }, [startScan]);

  /* ---------- data for current folder ---------- */
  useEffect(() => {
    if (view !== 'explore' || !current) return;
    let alive = true;
    setLoading(true);
    Promise.all([api.list(current), api.types(current), api.largest(current, 100)]).then(([l, t, g]) => {
      if (!alive) return;
      setLoading(false);
      if (!l) {
        if (current !== scanRoot) setCurrent(scanRoot);
        return;
      }
      setListing(l);
      setTypes(t || []);
      setLargest(g || []);
    });
    return () => {
      alive = false;
    };
  }, [view, current, version, scanRoot]);

  const refresh = () => setVersion((v) => v + 1);

  /* ---------- navigation ---------- */
  const clearSel = () => {
    setSel(EMPTY);
    setAnchor(null);
    setFocus(null);
  };
  const navigate = useCallback(
    (p) => {
      if (!p || p === current) return;
      setBack((b) => [...b, current]);
      setFwd([]);
      setCurrent(p);
      clearSel();
      setFilter('');
    },
    [current]
  );
  const goBack = () => {
    if (!back.length) return;
    setFwd((f) => [current, ...f]);
    setCurrent(back[back.length - 1]);
    setBack((b) => b.slice(0, -1));
    clearSel();
  };
  const goFwd = () => {
    if (!fwd.length) return;
    setBack((b) => [...b, current]);
    setCurrent(fwd[0]);
    setFwd((f) => f.slice(1));
    clearSel();
  };
  const canUp = current && scanRoot && !samePath(current, scanRoot);
  const goUp = () => {
    if (!canUp) return;
    const from = current;
    navigate(parentOf(current));
    setSel(new Set([from]));
    setFocus(from);
    setAnchor(from);
  };

  /* ---------- items ---------- */
  const items = useMemo(() => {
    if (!listing) return [];
    const q = filter.trim().toLowerCase();
    const arr = q ? listing.items.filter((i) => i.name.toLowerCase().includes(q)) : listing.items.slice();
    const { key, dir } = sort;
    const m = dir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      let r;
      if (key === 'name') r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      else if (key === 'files') r = (a.isDir ? a.files : -1) - (b.isDir ? b.files : -1);
      else if (key === 'dirs') r = (a.isDir ? a.dirs : -1) - (b.isDir ? b.dirs : -1);
      else if (key === 'mtime') r = (a.mtime || 0) - (b.mtime || 0);
      else r = a.size - b.size;
      return r * m || a.name.localeCompare(b.name);
    });
    return arr;
  }, [listing, filter, sort]);

  const selectedItems = useMemo(() => items.filter((i) => sel.has(i.path)), [items, sel]);
  const selectedSize = useMemo(() => selectedItems.reduce((s, i) => s + i.size, 0), [selectedItems]);
  const focusItem = items.find((i) => i.path === focus) || null;

  /* ---------- selection ---------- */
  const rangeBetween = (a, b) => {
    const ia = items.findIndex((i) => i.path === a);
    const ib = items.findIndex((i) => i.path === b);
    if (ia < 0 || ib < 0) return [b];
    const [lo, hi] = ia < ib ? [ia, ib] : [ib, ia];
    return items.slice(lo, hi + 1).map((i) => i.path);
  };

  const selectRow = (item, e = {}) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchor) {
      const range = rangeBetween(anchor, item.path);
      setSel(new Set(ctrl ? [...sel, ...range] : range));
    } else if (ctrl) {
      const next = new Set(sel);
      next.has(item.path) ? next.delete(item.path) : next.add(item.path);
      setSel(next);
      setAnchor(item.path);
    } else {
      setSel(new Set([item.path]));
      setAnchor(item.path);
    }
    setFocus(item.path);
  };

  const toggleCheck = (item, e) => {
    if (e?.shiftKey && anchor) {
      setSel(new Set([...sel, ...rangeBetween(anchor, item.path)]));
    } else {
      const next = new Set(sel);
      next.has(item.path) ? next.delete(item.path) : next.add(item.path);
      setSel(next);
      setAnchor(item.path);
    }
    setFocus(item.path);
  };

  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const toggleAll = () => setSel(allSelected ? EMPTY : new Set(items.map((i) => i.path)));

  const openItem = useCallback(
    (item) => {
      if (!item) return;
      if (item.isDir) navigate(item.path);
      else api.open(item.path);
    },
    [navigate]
  );

  /* ---------- actions ---------- */
  const doRescan = async (p = current, quiet = false) => {
    if (!p || rescanning) return;
    setRescanning(true);
    try {
      const s = await api.rescan(p);
      if (s) setSummary({ ...s });
      refresh();
      loadDrives();
      if (!quiet) toast('Folder rescanned', 'success');
    } finally {
      setRescanning(false);
    }
  };

  // Delete always goes to the Recycle Bin. System locations get one confirmation.
  const requestDelete = (list) => {
    if (!list.length || deleting) return;
    if (isPhonePath(list[0].path)) setDialog({ type: 'phone', items: list });
    else if (list.some((i) => isSystemPath(i.path))) setDialog({ type: 'system', items: list });
    else performDelete(list);
  };

  const performDelete = async (list) => {
    setDialog(null);
    setDeleting(true);
    try {
      const r = await api.removeMany(list.map((i) => ({ path: i.path, isDir: i.isDir, size: i.size, files: i.files })));
      if (r.cancelled) toast(`Delete stopped · ${formatBytes(r.freed)} freed`, 'warn');
      if (r.done) {
        const what = r.done === 1 ? `“${list.length === 1 ? list[0].name : '1 item'}”` : `${r.done} items`;
        toast(isPhonePath(list[0].path) ? `Deleted ${what} from phone · freed ${formatBytes(r.freed)}` : `Moved ${what} to Recycle Bin · freed ${formatBytes(r.freed)}`, 'success');
      }
      if (r.failed.length) toast(`${r.failed.length} item${r.failed.length > 1 ? 's' : ''} couldn't be deleted — ${cleanErr(r.failed[0].error)}`, 'error');
      clearSel();
      refresh();
      loadDrives();
      // Rescan just this folder so its figures are exact (the drive root is already updated in place).
      if (r.cancelled || (r.done && current && !samePath(current, scanRoot))) await doRescan(current, true);
    } catch (e) {
      toast(cleanErr(e), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const doRename = async (item, name) => {
    try {
      const dest = await api.rename(item.path, name);
      setDialog(null);
      setSel(new Set([dest]));
      setFocus(dest);
      setAnchor(dest);
      refresh();
      toast(`Renamed to “${name}”`, 'success');
    } catch (e) {
      toast(cleanErr(e), 'error');
    }
  };

  const runAction = (action, targets) => {
    setMenu(null);
    const item = targets[0];
    switch (action) {
      case 'open':
        if (!item.isDir && isPhonePath(item.path)) toast('Copying from phone and opening…');
        return openItem(item);
      case 'save':
        // Progress, speed and ETA are shown by the job panel.
        return api.pullFromPhone(targets.map((t) => ({ path: t.path, isDir: t.isDir, size: t.size }))).catch((e) => toast(cleanErr(e), 'error'));
      case 'reveal':
        return api.reveal(item.path);
      case 'copy':
        api.copy(targets.map((t) => (isPhonePath(t.path) ? toDevicePath(t.path) : t.path)).join('\r\n'));
        return toast(targets.length > 1 ? `${targets.length} paths copied` : 'Path copied to clipboard');
      case 'rename':
        return setDialog({ type: 'rename', item });
      case 'delete':
        return requestDelete(targets);
      default:
    }
  };

  const onRowContext = (e, item) => {
    e.preventDefault();
    let targets;
    if (sel.has(item.path) && sel.size > 1) targets = selectedItems;
    else {
      setSel(new Set([item.path]));
      setAnchor(item.path);
      setFocus(item.path);
      targets = [item];
    }
    setMenu({ x: e.clientX, y: e.clientY, targets });
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    if (view !== 'explore') return;
    const onKey = (e) => {
      if (dialog) return;
      const inInput = e.target.tagName === 'INPUT' && e.target.type !== 'checkbox';
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        if (menu) setMenu(null);
        else if (inInput) {
          setFilter('');
          e.target.blur();
        } else clearSel();
        return;
      }
      if (e.altKey && e.key === 'ArrowLeft') return goBack();
      if (e.altKey && e.key === 'ArrowRight') return goFwd();
      if (e.altKey && e.key === 'ArrowUp') return goUp();
      if (inInput && !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
      if (e.ctrlKey && k === 'a') {
        e.preventDefault();
        setSel(new Set(items.map((i) => i.path)));
        return;
      }
      if (e.key === 'F5') return doRescan();
      if (e.key === 'Backspace') return goUp();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        const idx = items.findIndex((i) => i.path === focus);
        const next = idx < 0 ? 0 : e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
        selectRow(items[next], { shiftKey: e.shiftKey });
        return;
      }
      if (e.key === 'Enter' && focusItem) return openItem(focusItem);
      if (e.key === 'Delete' && selectedItems.length) return requestDelete(selectedItems);
      if (e.key === 'F2' && selectedItems.length === 1) return setDialog({ type: 'rename', item: selectedItems[0] });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toDevicePath = (p) => '/storage/emulated/0' + p.slice(scanRoot.length).split('\\').join('/');
  const rootDrive = phone || drives.find((d) => scanRoot && scanRoot.toUpperCase().startsWith(d.letter + ':'));

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          <img className="logo-img" src="./icon.png" alt="" draggable={false} />
          <span>Pentium Buddy</span>
        </div>
        <div className="titlebar-actions">
          <button className="icon-btn" title={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {view === 'loading' && (
        <div className="loading-screen">
          <div className="loader" />
          <span>Loading saved results…</span>
        </div>
      )}

      {view === 'home' && (
        <Home
          drives={drives}
          cache={cache}
          phones={phones}
          onScanPhone={startPhoneScan}
          onInstallAdb={installAdb}
          installingAdb={installingAdb}
          onOpen={openResults}
          onScan={startScan}
          onPick={pickAndScan}
          onReload={() => {
            loadDrives();
            loadCache();
            loadPhones();
          }}
        />
      )}

      {view === 'scanning' && <Scanning root={phone ? phone.model : scanRoot} phone={!!phone} progress={progress} onCancel={() => api.cancel()} />}

      {view === 'explore' && (
        <>
          <Toolbar
            root={scanRoot}
            current={current}
            canBack={back.length > 0}
            canFwd={fwd.length > 0}
            canUp={canUp}
            onBack={goBack}
            onFwd={goFwd}
            onUp={goUp}
            onHome={() => {
              loadDrives();
              loadCache();
              setView('home');
            }}
            onNavigate={navigate}
            filter={filter}
            setFilter={setFilter}
            searchRef={searchRef}
            onRescan={() => doRescan()}
            rescanning={rescanning}
            onRescanAll={() => (phone ? startPhoneScan(phone) : startScan(scanRoot))}
            rootLabel={phone ? phone.model : null}
            isPhone={!!phone}
          />
          <main className="workspace">
            <section className="pane pane-left">
              <FileTable
                items={items}
                parentSize={listing?.size || 0}
                loading={loading && !listing}
                sel={sel}
                focus={focus}
                allSelected={allSelected}
                someSelected={selectedItems.length > 0}
                sort={sort}
                setSort={setSort}
                onRowClick={selectRow}
                onCheck={toggleCheck}
                onToggleAll={toggleAll}
                onClear={clearSel}
                onOpen={openItem}
                onContext={onRowContext}
                filter={filter}
                listingKey={current}
              />
              {selectedItems.length > 0 && (
                <div className="selbar">
                  <span className="selbar-count">{selectedItems.length}</span>
                  <span>
                    selected · <b>{formatBytes(selectedSize)}</b>
                  </span>
                  <button className="selbar-delete" onClick={() => requestDelete(selectedItems)} disabled={deleting}>
                    <Trash2 size={14} />
                    {deleting ? 'Deleting…' : 'Delete'}
                  </button>
                  <button className="selbar-clear" onClick={clearSel} title="Clear selection (Esc)">
                    <X size={14} />
                  </button>
                </div>
              )}
            </section>
            <aside className="pane pane-right">
              <SidePanel
                listing={listing}
                types={types}
                largest={largest}
                rootSize={summary?.bytes || 0}
                drive={rootDrive}
                onOpenFile={(f) => api.open(f.path)}
                onContext={(e, f) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, targets: [{ ...f, isDir: false }] });
                }}
              />
            </aside>
          </main>
          <footer className="statusbar">
            <span>
              {summary && (
                <>
                  Scanned <b>{timeAgo(summary.scannedAt)}</b> · {formatNum(summary.files)} files · {formatBytes(summary.bytes)}
                  {summary.elapsed ? ` · took ${formatDuration(summary.elapsed)}` : ''}
                  {summary.cancelled && <span className="warn-text"> · partial scan</span>}
                  {summary.denied > 0 && <span className="warn-text"> · {formatNum(summary.denied)} folders {phone ? 'not readable' : 'need admin rights'}</span>}
                  {phone && <span> · deletions on the phone are permanent</span>}
                </>
              )}
            </span>
            <span className="status-right">
              {rescanning ? 'Rescanning folder…' : `${items.length} items`}
              {selectedItems.length > 0 && (
                <>
                  {' '}
                  · <b>{selectedItems.length} selected</b> {formatBytes(selectedSize)}
                </>
              )}
            </span>
          </footer>
        </>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} targets={menu.targets} phone={isPhonePath(menu.targets[0]?.path)} onAction={runAction} onClose={() => setMenu(null)} />}
      {dialog?.type === 'phone' && <SystemDeleteDialog phone items={dialog.items} onCancel={() => setDialog(null)} onConfirm={() => performDelete(dialog.items)} />}
      {dialog?.type === 'system' && <SystemDeleteDialog items={dialog.items} onCancel={() => setDialog(null)} onConfirm={() => performDelete(dialog.items)} />}
      {dialog?.type === 'rename' && <RenameDialog item={dialog.item} onCancel={() => setDialog(null)} onConfirm={doRename} />}
      <JobPanel jobs={visibleJobs} onCancel={(id) => api.cancelJob(id)} onClose={closeJob} onOpenFolder={(p) => api.openFolder(p)} />
      <Toasts toasts={toasts} />
    </div>
  );
}

function cleanErr(e) {
  const m = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  if (/EPERM|EACCES/.test(m)) return 'access denied (in use or needs administrator rights).';
  if (/EBUSY/.test(m)) return 'the item is in use by another program.';
  return m;
}
