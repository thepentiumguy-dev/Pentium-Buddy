import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FolderOpen } from 'lucide-react';
import ItemIcon from './ItemIcon.jsx';
import { formatBytes, formatDate, formatNum, formatPct, pct } from '../lib/format.js';

const ROW = 36;
const COLS = [
  { key: 'name', label: 'Name', align: 'left' },
  { key: 'size', label: 'Size', align: 'right' },
  { key: 'size', label: '% of folder', align: 'left', id: 'pct' },
  { key: 'files', label: 'Files', align: 'right' },
  { key: 'dirs', label: 'Folders', align: 'right' },
  { key: 'mtime', label: 'Modified', align: 'right' },
];

function Check({ checked, indeterminate, onClick, title }) {
  return (
    <span
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      title={title}
      className={`cb ${checked ? 'on' : ''} ${indeterminate ? 'mixed' : ''}`}
      onClick={onClick}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <svg viewBox="0 0 12 12" width="10" height="10">
        {indeterminate ? <path d="M2.5 6h7" /> : <path d="M2.5 6.2 5 8.6 9.6 3.6" />}
      </svg>
    </span>
  );
}

export default function FileTable({ items, parentSize, loading, sel, focus, allSelected, someSelected, sort, setSort, onRowClick, onCheck, onToggleAll, onClear, onOpen, onContext, filter, listingKey }) {
  const scrollRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset scroll when entering a different folder.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [listingKey]);

  // Keep keyboard selection in view.
  useEffect(() => {
    const idx = items.findIndex((i) => i.path === focus);
    const el = scrollRef.current;
    if (idx < 0 || !el) return;
    const top = idx * ROW;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW - el.clientHeight;
  }, [focus, items]);

  const toggleSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));

  const start = Math.max(0, Math.floor(scrollTop / ROW) - 8);
  const end = Math.min(items.length, Math.ceil((scrollTop + height) / ROW) + 8);
  const visible = items.slice(start, end);
  const maxSize = items.reduce((m, i) => Math.max(m, i.size), 0);

  return (
    <div className="table">
      <div className="thead">
        <div className="th th-check">
          <Check checked={allSelected} indeterminate={someSelected && !allSelected} onClick={onToggleAll} title="Select all (Ctrl+A)" />
        </div>
        {COLS.map((c) => {
          const active = sort.key === c.key && c.id !== 'pct';
          return (
            <button
              key={c.id || c.key}
              className={`th th-${c.id || c.key} ${c.align === 'right' ? 'right' : ''} ${active ? 'active' : ''}`}
              onClick={() => toggleSort(c.key)}
            >
              <span>{c.label}</span>
              {active && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
            </button>
          );
        })}
      </div>

      <div className="tbody" ref={scrollRef} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} onClick={(e) => e.target === e.currentTarget && onClear()}>
        {loading && <div className="empty">Loading…</div>}
        {!loading && items.length === 0 && (
          <div className="empty">
            <FolderOpen size={28} strokeWidth={1.5} />
            <span>{filter ? `Nothing matches “${filter}”` : 'This folder is empty'}</span>
          </div>
        )}
        <div style={{ height: items.length * ROW, position: 'relative' }}>
          {visible.map((item, k) => {
            const i = start + k;
            const p = pct(item.size, parentSize);
            const rel = pct(item.size, maxSize);
            return (
              <div
                key={item.path}
                className={`tr ${sel.has(item.path) ? 'selected' : ''} ${focus === item.path ? 'focused' : ''} ${item.isDir ? 'is-dir' : ''}`}
                style={{ transform: `translateY(${i * ROW}px)` }}
                onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                onClick={(e) => onRowClick(item, e)}
                onDoubleClick={() => onOpen(item)}
                onContextMenu={(e) => onContext(e, item)}
              >
                <div className="td td-check">
                  <Check
                    checked={sel.has(item.path)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCheck(item, e);
                    }}
                  />
                </div>
                <div className="td td-name">
                  <ItemIcon item={item} />
                  <span className="name" title={item.name}>
                    {item.name}
                  </span>
                  {item.denied && <span className="pill">No access</span>}
                </div>
                <div className="td right mono strong">{formatBytes(item.size)}</div>
                <div className="td td-pct">
                  <div className="bar">
                    <div className={item.isDir ? 'bar-dir' : 'bar-file'} style={{ width: `${rel}%` }} />
                  </div>
                  <span className="mono muted">{formatPct(p)}</span>
                </div>
                <div className="td right mono muted">{item.isDir ? formatNum(item.files) : '—'}</div>
                <div className="td right mono muted">{item.isDir ? formatNum(item.dirs) : '—'}</div>
                <div className="td right muted">{formatDate(item.mtime)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
