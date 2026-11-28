import { HardDrive, FolderSearch, RefreshCw, ArrowRight, ShieldAlert, History, ScanSearch, Folder } from 'lucide-react';
import { formatBytes, pct } from '../lib/format.js';
import Phones from './Phones.jsx';
import { timeAgo } from '../lib/safety.js';

export default function Home({ drives, cache, onOpen, onScan, onPick, onReload, phones, onScanPhone, onInstallAdb, installingAdb }) {
  const driveRoots = new Set(drives.map((d) => d.path.toLowerCase()));
  const folderScans = Object.values(cache)
    .filter((c) => !driveRoots.has(c.root.toLowerCase()))
    .sort((a, b) => b.scannedAt - a.scannedAt);

  return (
    <div className="home">
      <div className="home-inner">
        <div className="home-hero">
          <h1>What's taking up your space?</h1>
          <p>Pick a drive to analyze. Results are saved, so next time they open instantly — scan again whenever you want fresh numbers.</p>
        </div>

        <div className="section-head">
          <span>Drives</span>
          <button className="ghost-btn small" onClick={onReload}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        <div className="drive-grid">
          {drives.map((d) => {
            const used = d.total - d.free;
            const p = pct(used, d.total);
            const level = p > 90 ? 'crit' : p > 75 ? 'high' : 'ok';
            const saved = cache[d.path.toLowerCase()];
            return (
              <div
                key={d.path}
                className="drive-card"
                role="button"
                tabIndex={0}
                onClick={() => (saved ? onOpen(d.path) : onScan(d.path))}
              >
                <div className="drive-top">
                  <div className="drive-icon">
                    <HardDrive size={20} />
                  </div>
                  <div className="drive-name">
                    <div className="drive-title">{d.letter === 'C' ? 'Local Disk' : 'Drive'} ({d.letter}:)</div>
                    <div className="drive-sub">{d.total ? `${formatBytes(d.free)} free of ${formatBytes(d.total)}` : 'Unavailable'}</div>
                  </div>
                </div>
                <div className={`meter meter-${level}`}>
                  <div style={{ width: `${p}%` }} />
                </div>
                <div className="drive-foot">
                  <span>{formatBytes(used)} used</span>
                  <span>{p.toFixed(0)}%</span>
                </div>
                <div className="drive-actions">
                  {saved ? (
                    <>
                      <span className="drive-saved">
                        <History size={13} /> Scanned {timeAgo(saved.scannedAt)}
                      </span>
                      <button
                        className="ghost-btn small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onScan(d.path);
                        }}
                      >
                        <ScanSearch size={13} /> Rescan
                      </button>
                      <button className="primary-btn small">
                        Open results <ArrowRight size={13} />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="drive-saved muted">Not scanned yet</span>
                      <button className="primary-btn small">
                        <ScanSearch size={13} /> Scan drive
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          <button className="drive-card drive-card-folder" onClick={onPick}>
            <div className="drive-top">
              <div className="drive-icon">
                <FolderSearch size={20} />
              </div>
              <div className="drive-name">
                <div className="drive-title">Scan a folder…</div>
                <div className="drive-sub">Analyze any specific folder</div>
              </div>
              <span className="drive-go">
                Browse <ArrowRight size={14} />
              </span>
            </div>
          </button>
        </div>

        <Phones phones={phones} onScan={onScanPhone} onInstall={onInstallAdb} installing={installingAdb} />

        {folderScans.length > 0 && (
          <>
            <div className="section-head" style={{ marginTop: 32 }}>
              <span>Saved folder scans</span>
            </div>
            <div className="recent-list">
              {folderScans.map((c) => (
                <div key={c.root} className="recent-row" onClick={() => onOpen(c.root)}>
                  <Folder size={16} className="ico-folder" />
                  <span className="recent-path">{c.root}</span>
                  <span className="muted">{formatBytes(c.bytes)}</span>
                  <span className="muted">{timeAgo(c.scannedAt)}</span>
                  <button
                    className="ghost-btn small"
                    onClick={(e) => {
                      e.stopPropagation();
                      onScan(c.root);
                    }}
                  >
                    <ScanSearch size={13} /> Rescan
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="home-tip">
          <ShieldAlert size={14} />
          <span>Some system folders need administrator rights. Run Pentium Buddy as administrator for a complete picture of C:.</span>
        </div>
      </div>
    </div>
  );
}
