import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FolderOpen, ExternalLink, Copy, Pencil, Trash2, SquareArrowOutUpRight, Download } from 'lucide-react';
import { formatBytes } from '../lib/format.js';
import { displayPath } from '../lib/safety.js';

export default function ContextMenu({ x, y, targets, phone, onAction, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const multi = targets.length > 1;
  const item = targets[0];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.min(x, window.innerWidth - width - 8),
      top: Math.min(y, window.innerHeight - height - 8),
    });
  }, [x, y]);

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const total = targets.reduce((s, t) => s + (t.size || 0), 0);
  const entries = multi
    ? [
        ...(phone ? [{ id: 'save', label: 'Save to this PC…', icon: Download }] : []),
        { id: 'copy', label: 'Copy paths', icon: Copy },
        'sep',
        { id: 'delete', label: `Delete ${targets.length} items`, icon: Trash2, hint: 'Del', danger: true },
      ]
    : [
        { id: 'open', label: item.isDir ? 'Open' : phone ? 'Open on PC' : 'Open file', icon: item.isDir ? FolderOpen : SquareArrowOutUpRight, hint: 'Enter' },
        phone ? { id: 'save', label: 'Save to this PC…', icon: Download } : { id: 'reveal', label: 'Show in File Explorer', icon: ExternalLink },
        { id: 'copy', label: 'Copy path', icon: Copy },
        'sep',
        { id: 'rename', label: 'Rename…', icon: Pencil, hint: 'F2' },
        { id: 'delete', label: 'Delete', icon: Trash2, hint: 'Del', danger: true },
      ];

  return (
    <div className="menu" ref={ref} style={pos} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu-title" title={multi ? '' : displayPath(item.path)}>
        {multi ? `${targets.length} items · ${formatBytes(total)}` : item.name}
      </div>
      {entries.map((e, i) =>
        e === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button key={e.id} className={`menu-item ${e.danger ? 'danger' : ''}`} onClick={() => onAction(e.id, targets)}>
            <e.icon size={14} />
            <span>{e.label}</span>
            {e.hint && <kbd>{e.hint}</kbd>}
          </button>
        )
      )}
      <div className={`menu-foot ${phone ? 'menu-foot-warn' : ''}`}>{phone ? 'Deleting from the phone is permanent' : 'Deleted items go to the Recycle Bin'}</div>
    </div>
  );
}
