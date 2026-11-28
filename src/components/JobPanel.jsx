import { useEffect, useState } from 'react';
import { Download, Trash2, X, FolderOpen, CircleCheck, TriangleAlert } from 'lucide-react';
import { formatBytes, formatNum } from '../lib/format.js';
import { displayPath } from '../lib/safety.js';

const clock = (ms) => {
  if (!isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

// Rate per second over the last few seconds (falls back to the overall average).
// Copies are measured in bytes; deletes in files, since each file costs about the same to remove.
function rateOf(job, key) {
  const s = job.samples || [];
  if (s.length >= 2 && s[s.length - 1].t - s[0].t >= 600) {
    const a = s[0];
    const b = s[s.length - 1];
    return ((b[key] - a[key]) / (b.t - a.t)) * 1000;
  }
  const el = (job.now || Date.now()) - job.startedAt;
  const done = key === 'b' ? job.doneBytes : job.doneFiles;
  return el > 300 ? (done / el) * 1000 : 0;
}

function Job({ job, onCancel, onClose, onOpenFolder }) {
  const running = job.state === 'running';
  const copy = job.kind === 'copy';
  const byFiles = !copy && job.totalFiles > 0;
  const pct = job.state === 'done' ? 100 : byFiles ? (job.doneFiles / job.totalFiles) * 100 : job.totalBytes > 0 ? (job.doneBytes / job.totalBytes) * 100 : 0;
  const rate = rateOf(job, byFiles ? 'f' : 'b');
  const elapsed = (running ? Date.now() : job.now) - job.startedAt;
  const leftBytes = Math.max(0, job.totalBytes - job.doneBytes);
  const leftFiles = Math.max(0, job.totalFiles - job.doneFiles);
  const eta = rate > 0 ? ((byFiles ? leftFiles : leftBytes) / rate) * 1000 : NaN;
  const speedText = rate > 0 ? (byFiles ? `${formatNum(Math.round(rate))} files/s` : `${formatBytes(rate)}/s`) : '—';
  const stopped = job.state === 'cancelled';
  const verb = copy ? (running ? 'Copying' : stopped ? 'Stopped copying' : 'Copied') : running ? 'Deleting' : stopped ? 'Stopped deleting' : 'Deleted';
  const Icon = copy ? Download : Trash2;
  const where = copy ? `to ${job.dest}` : job.phone ? 'from phone' : 'to Recycle Bin';

  let status;
  if (job.state === 'done')
    status = (
      <span className="job-ok">
        <CircleCheck size={13} /> {verb} {formatNum(job.doneFiles)} file{job.doneFiles === 1 ? '' : 's'} · {formatBytes(job.doneBytes)} in {clock(elapsed)}
        {job.failed > 0 && <span className="job-warn"> · {job.failed} failed</span>}
      </span>
    );
  else if (job.state === 'cancelled') status = <span className="job-warn">Stopped · {formatNum(job.doneFiles)} file{job.doneFiles === 1 ? "" : "s"} done ({formatBytes(job.doneBytes)})</span>;
  else if (job.state === 'error')
    status = (
      <span className="job-warn">
        <TriangleAlert size={13} /> {job.error}
      </span>
    );

  return (
    <div className={`job is-${job.state} ${copy ? 'job-copy' : 'job-delete'}`}>
      <div className="job-head">
        <div className="job-icon">
          <Icon size={15} />
        </div>
        <div className="job-titles">
          <div className="job-title" title={job.title}>
            {verb} “{job.title}”
          </div>
          <div className="job-sub" title={where}>
            {where}
          </div>
        </div>
        <div className="job-pct">{Math.floor(pct)}%</div>
        {running ? (
          <button className="job-btn" onClick={() => onCancel(job.id)} title="Cancel">
            <X size={14} />
          </button>
        ) : (
          <button className="job-btn" onClick={() => onClose(job.id)} title="Close">
            <X size={14} />
          </button>
        )}
      </div>

      <div className="job-bar">
        <div style={{ width: `${Math.min(100, pct)}%` }} />
      </div>

      {running ? (
        <>
          <div className="job-stats">
            <div>
              <span>Speed</span>
              <b>{speedText}</b>
            </div>
            <div>
              <span>Remaining</span>
              <b>
                {formatNum(leftFiles)} files · {formatBytes(leftBytes)}
              </b>
            </div>
            <div>
              <span>Elapsed</span>
              <b>{clock(elapsed)}</b>
            </div>
            <div>
              <span>ETA</span>
              <b>{pct > 0 && pct < 100 ? clock(eta) : '—'}</b>
            </div>
          </div>
          {job.current && <div className="job-current">{'\u200e' + displayPath(job.current).replace(/^\/storage\/emulated\/0/, '/sdcard') + '\u200e'}</div>}
        </>
      ) : (
        <div className="job-finish">
          {status}
          {copy && job.state !== 'error' && (
            <button className="ghost-btn small" onClick={() => onOpenFolder(job.dest)}>
              <FolderOpen size={13} /> Open folder
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function JobPanel({ jobs, onCancel, onClose, onOpenFolder }) {
  const [, tick] = useState(0);
  const anyRunning = jobs.some((j) => j.state === 'running');
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [anyRunning]);
  if (!jobs.length) return null;
  return (
    <div className="jobs">
      {jobs.map((j) => (
        <Job key={j.id} job={j} onCancel={onCancel} onClose={onClose} onOpenFolder={onOpenFolder} />
      ))}
    </div>
  );
}
