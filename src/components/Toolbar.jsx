import { ArrowLeft, ArrowRight, ArrowUp, ChevronRight, HardDrive, RotateCw, Search, X, LayoutGrid, ScanSearch, Smartphone } from 'lucide-react';
import { displayPath } from '../lib/safety.js';

function crumbs(root, current, rootLabel) {
  if (!root || !current) return [];
  const base = root.replace(/\\+$/, '');
  const out = [{ label: rootLabel || (root.length <= 3 ? root.slice(0, 2) : base.split('\\').pop()), path: root, root: true }];
  const rest = current.slice(base.length).split('\\').filter(Boolean);
  let acc = base;
  for (const seg of rest) {
    acc = `${acc}\\${seg}`;
    out.push({ label: seg, path: acc });
  }
  return out;
}

export default function Toolbar(props) {
  const { root, current, canBack, canFwd, canUp, onBack, onFwd, onUp, onHome, onNavigate, filter, setFilter, searchRef, onRescan, rescanning, onRescanAll, rootLabel, isPhone } = props;
  let list = crumbs(root, current, rootLabel);
  if (list.length > 5) list = [list[0], { label: '…', path: list[list.length - 4].path, ellipsis: true }, ...list.slice(-3)];

  return (
    <div className="toolbar">
      <div className="nav-group">
        <button className="icon-btn" onClick={onHome} title="All drives">
          <LayoutGrid size={16} />
        </button>
        <span className="sep" />
        <button className="icon-btn" disabled={!canBack} onClick={onBack} title="Back (Alt+←)">
          <ArrowLeft size={16} />
        </button>
        <button className="icon-btn" disabled={!canFwd} onClick={onFwd} title="Forward (Alt+→)">
          <ArrowRight size={16} />
        </button>
        <button className="icon-btn" disabled={!canUp} onClick={onUp} title="Up one level (Backspace)">
          <ArrowUp size={16} />
        </button>
      </div>

      <nav className="crumbs" title={displayPath(current)}>
        {list.map((c, i) => (
          <span key={c.path + i} className="crumb-wrap">
            {i > 0 && <ChevronRight size={14} className="crumb-sep" />}
            <button
              className={`crumb ${i === list.length - 1 ? 'crumb-active' : ''}`}
              onClick={() => onNavigate(c.path)}
            >
              {c.root && (isPhone ? <Smartphone size={13} /> : <HardDrive size={13} />)}
              <span>{c.label}</span>
            </button>
          </span>
        ))}
      </nav>

      <div className="search">
        <Search size={14} />
        <input
          ref={searchRef}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter this folder"
          spellCheck={false}
        />
        {filter ? (
          <button className="search-clear" onClick={() => setFilter('')}>
            <X size={13} />
          </button>
        ) : (
          <kbd>Ctrl F</kbd>
        )}
      </div>

      <button className="icon-btn" onClick={onRescan} disabled={rescanning} title="Rescan this folder (F5)">
        <RotateCw size={16} className={rescanning ? 'spin' : ''} />
      </button>
      <button className="ghost-btn scan-all" onClick={onRescanAll} disabled={rescanning} title={isPhone ? 'Scan the whole phone again' : `Scan ${root} again from scratch`}>
        <ScanSearch size={14} /> {isPhone ? 'Scan phone' : `Scan ${root && root.length <= 3 ? root.slice(0, 2) : 'again'}`}
      </button>
    </div>
  );
}
