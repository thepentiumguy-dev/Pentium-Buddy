import { useEffect, useMemo, useState } from 'react';
import { Folder, HardDrive, Smartphone, X } from 'lucide-react';
import ItemIcon from './ItemIcon.jsx';
import { CATEGORIES, categoryOf, groupByCategory } from '../lib/fileTypes.js';
import { formatBytes, formatNum, formatPct, pct } from '../lib/format.js';
import { displayPath } from '../lib/safety.js';

function Donut({ groups, total, active, onPick }) {
  const [hover, setHover] = useState(null);
  const R = 62;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const focus = groups.find((g) => g.key === (hover || active));
  return (
    <div className="donut">
      <svg viewBox="0 0 160 160" width="160" height="160">
        <circle cx="80" cy="80" r={R} className="donut-track" />
        {groups.map((g) => {
          const frac = total ? g.size / total : 0;
          const len = Math.max(0, frac * C - (frac * C > 3 ? 1.5 : 0));
          const seg = (
            <circle
              key={g.key}
              cx="80"
              cy="80"
              r={R}
              fill="none"
              stroke={g.color}
              strokeWidth={hover === g.key || active === g.key ? 20 : 16}
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-offset}
              className="donut-seg"
              style={{ opacity: active && active !== g.key && hover !== g.key ? 0.3 : 1 }}
              onMouseEnter={() => setHover(g.key)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onPick(active === g.key ? null : g.key)}
            />
          );
          offset += frac * C;
          return seg;
        })}
      </svg>
      <div className="donut-center">
        <b>{formatBytes(focus ? focus.size : total)}</b>
        <span>{focus ? focus.label : 'All files'}</span>
      </div>
    </div>
  );
}

export default function SidePanel({ listing, types, largest, rootSize, drive, onOpenFile, onContext }) {
  const [tab, setTab] = useState('types');
  const [cat, setCat] = useState(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setCat(null);
    setShowAll(false);
  }, [listing?.path]);

  const groups = useMemo(() => groupByCategory(types), [types]);
  const total = useMemo(() => types.reduce((s, t) => s + t.size, 0), [types]);
  const exts = useMemo(() => (cat ? types.filter((t) => categoryOf(t.ext) === cat) : types), [types, cat]);
  const extTotal = cat ? groups.find((g) => g.key === cat)?.size || 0 : total;
  const shown = showAll ? exts : exts.slice(0, 40);

  if (!listing) return <div className="side-empty">Loading…</div>;

  const driveUsed = drive ? drive.total - drive.free : 0;

  return (
    <div className="side">
      <div className="summary">
        <div className="summary-head">
          <div className="summary-icon">{listing.isRoot ? listing.phone ? <Smartphone size={18} /> : <HardDrive size={18} /> : <Folder size={18} />}</div>
          <div className="summary-title">
            <div className="summary-name" title={displayPath(listing.path)}>
              {listing.name}
            </div>
            <div className="summary-sub">
              {formatNum(listing.files)} files · {formatNum(listing.dirs)} folders
            </div>
          </div>
        </div>
        <div className="summary-size">{formatBytes(listing.size, 2)}</div>
        {!listing.isRoot && rootSize > 0 && (
          <div className="summary-share">
            <div className="meter meter-accent">
              <div style={{ width: `${pct(listing.size, rootSize)}%` }} />
            </div>
            <span>{formatPct(pct(listing.size, rootSize))} of scanned total</span>
          </div>
        )}
        {listing.isRoot && drive && drive.total > 0 && (
          <div className="summary-share">
            <div className="meter meter-accent">
              <div style={{ width: `${pct(driveUsed, drive.total)}%` }} />
            </div>
            <span>
              {formatBytes(driveUsed)} used · {formatBytes(drive.free)} free
            </span>
          </div>
        )}
      </div>

      <div className="tabs">
        <button className={tab === 'types' ? 'active' : ''} onClick={() => setTab('types')}>
          File types
        </button>
        <button className={tab === 'largest' ? 'active' : ''} onClick={() => setTab('largest')}>
          Largest files
        </button>
      </div>

      {tab === 'types' && (
        <div className="side-scroll">
          {types.length === 0 ? (
            <div className="side-empty">No files in this folder</div>
          ) : (
            <>
              <div className="donut-wrap">
                <Donut groups={groups} total={total} active={cat} onPick={setCat} />
                <div className="legend">
                  {groups.map((g) => (
                    <button
                      key={g.key}
                      className={`legend-row ${cat === g.key ? 'active' : ''} ${cat && cat !== g.key ? 'dim' : ''}`}
                      onClick={() => setCat(cat === g.key ? null : g.key)}
                    >
                      <i style={{ background: g.color }} />
                      <span className="legend-label">{g.label}</span>
                      <span className="legend-val mono">{formatPct(pct(g.size, total))}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="section-head side-head">
                <span>
                  {cat ? CATEGORIES[cat].label : 'All extensions'} <em>{exts.length}</em>
                </span>
                {cat && (
                  <button className="chip" onClick={() => setCat(null)}>
                    {CATEGORIES[cat].label} <X size={11} />
                  </button>
                )}
              </div>

              <div className="ext-list">
                <div className="ext-row ext-header">
                  <span>Type</span>
                  <span className="right">Files</span>
                  <span className="right">Size</span>
                </div>
                {shown.map((t) => {
                  const c = categoryOf(t.ext);
                  return (
                    <div key={t.ext} className="ext-row">
                      <div className="ext-name">
                        <span className="ext-badge" style={{ '--c': CATEGORIES[c].color }}>
                          {t.ext ? t.ext.toUpperCase() : '—'}
                        </span>
                        <div className="ext-bar">
                          <div style={{ width: `${pct(t.size, extTotal)}%`, background: CATEGORIES[c].color }} />
                        </div>
                      </div>
                      <span className="right mono muted">{formatNum(t.count)}</span>
                      <span className="right mono strong">{formatBytes(t.size)}</span>
                    </div>
                  );
                })}
                {exts.length > 40 && (
                  <button className="ghost-btn small full" onClick={() => setShowAll(!showAll)}>
                    {showAll ? 'Show less' : `Show all ${exts.length} types`}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'largest' && (
        <div className="side-scroll">
          {largest.length === 0 ? (
            <div className="side-empty">No large files found here</div>
          ) : (
            <div className="big-list">
              {largest.map((f, i) => (
                <div
                  key={f.path}
                  className="big-row"
                  onDoubleClick={() => onOpenFile(f)}
                  onContextMenu={(e) => onContext(e, f)}
                  title={displayPath(f.path)}
                >
                  <span className="big-rank mono">{i + 1}</span>
                  <ItemIcon item={{ name: f.name, isDir: false }} size={15} />
                  <div className="big-text">
                    <div className="big-name">{f.name}</div>
                    <div className="big-path">{f.path.slice(0, f.path.length - f.name.length - 1).slice((listing.path.replace(/\\+$/, '')).length) || '\\'}</div>
                  </div>
                  <span className="mono strong">{formatBytes(f.size)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
