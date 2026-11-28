import { useEffect, useRef, useState } from 'react';
import { TriangleAlert, Trash2, Pencil } from 'lucide-react';
import ItemIcon from './ItemIcon.jsx';
import { formatBytes } from '../lib/format.js';
import { isSystemPath, displayPath } from '../lib/safety.js';

function Modal({ children, onCancel }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onCancel]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal">{children}</div>
    </div>
  );
}

export function SystemDeleteDialog({ items, phone, onCancel, onConfirm }) {
  const total = items.reduce((s, i) => s + i.size, 0);
  const sys = items.filter((i) => isSystemPath(i.path));
  return (
    <Modal onCancel={onCancel}>
      <div className="modal-head">
        <div className="modal-icon warn">
          <TriangleAlert size={18} />
        </div>
        <div>
          <h3>{phone ? `Permanently delete ${items.length === 1 ? 'from phone' : `${items.length} items from phone`}?` : 'Delete from a system location?'}</h3>
          {phone ? (
            <p>Phones don't have a Recycle Bin over USB, so this can't be undone. {formatBytes(total)} will be freed.</p>
          ) : (
            <p>
              {items.length === 1 ? 'This item' : `${sys.length} of ${items.length} items`} {sys.length === 1 ? 'is' : 'are'} used by Windows or installed apps. Removing {sys.length === 1 ? 'it' : 'them'} can break things.
            </p>
          )}
        </div>
      </div>
      <div className="modal-list">
        {items.slice(0, 5).map((item) => (
          <div className="modal-item" key={item.path}>
            <ItemIcon item={item} size={18} />
            <div className="modal-item-text">
              <div className="modal-item-name">{item.name}</div>
              <div className="modal-item-path">{displayPath(item.path)}</div>
            </div>
            <div className="modal-item-size">
              <b>{formatBytes(item.size)}</b>
            </div>
          </div>
        ))}
        {items.length > 5 && <div className="hint">+ {items.length - 5} more · {formatBytes(total)} in total</div>}
      </div>
      <div className="modal-actions">
        <button className="ghost-btn" onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button className="danger-btn" onClick={onConfirm}>
          <Trash2 size={14} /> {phone ? 'Delete permanently' : 'Move to Recycle Bin'}
        </button>
      </div>
    </Modal>
  );
}

export function RenameDialog({ item, onCancel, onConfirm }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = item.isDir ? -1 : item.name.lastIndexOf('.');
    el.setSelectionRange(0, dot > 0 ? dot : item.name.length);
  }, [item]);
  const invalid = /[<>:"/\\|?*]/.test(name);
  const unchanged = name.trim() === item.name;
  const submit = async (e) => {
    e.preventDefault();
    if (invalid || unchanged || !name.trim()) return;
    setBusy(true);
    await onConfirm(item, name.trim());
    setBusy(false);
  };
  return (
    <Modal onCancel={onCancel}>
      <form onSubmit={submit}>
        <div className="modal-head">
          <div className="modal-icon">
            <Pencil size={17} />
          </div>
          <div>
            <h3>Rename {item.isDir ? 'folder' : 'file'}</h3>
            <p className="ellipsis">{displayPath(item.path)}</p>
          </div>
        </div>
        <input ref={ref} className={`text-input ${invalid ? 'invalid' : ''}`} value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
        <div className={`hint ${invalid ? 'hint-error' : ''}`}>{invalid ? 'Names can’t contain  \\ / : * ? " < > |' : 'Press Enter to rename'}</div>
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary-btn" disabled={busy || invalid || unchanged || !name.trim()}>
            Rename
          </button>
        </div>
      </form>
    </Modal>
  );
}
