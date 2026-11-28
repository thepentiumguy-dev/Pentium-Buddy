import { formatBytes, formatDuration, formatNum } from '../lib/format.js';

export default function Scanning({ root, phone, progress, onCancel }) {
  const p = progress || { files: 0, dirs: 0, bytes: 0, elapsed: 0, current: root };
  return (
    <div className="scanning">
      <div className="scan-card">
        <div className="radar">
          <div className="radar-sweep" />
          <div className="radar-ring r1" />
          <div className="radar-ring r2" />
          <div className="radar-core">{formatBytes(p.bytes)}</div>
        </div>
        <h2>Scanning {root}</h2>
        {phone && <p className="scan-note">Reading files over USB — keep the phone connected and unlocked.</p>}
        <div className="scan-stats">
          <div>
            <b>{formatNum(p.files)}</b>
            <span>Files</span>
          </div>
          <div>
            <b>{formatNum(p.dirs)}</b>
            <span>Folders</span>
          </div>
          <div>
            <b>{formatDuration(p.elapsed)}</b>
            <span>Elapsed</span>
          </div>
        </div>
        <div className="scan-path" title={p.current}>
          {'\u200e' + p.current + '\u200e'}
        </div>
        <button className="ghost-btn" onClick={onCancel}>
          Stop and show results
        </button>
      </div>
    </div>
  );
}
