const SYSTEM = [
  /^[a-z]:\\windows(\\|$)/i,
  /^[a-z]:\\program files( \(x86\))?(\\|$)/i,
  /^[a-z]:\\programdata(\\|$)/i,
  /^[a-z]:\\(pagefile|hiberfil|swapfile)\.sys$/i,
  /^[a-z]:\\(users|recovery|boot|system volume information|\$recycle\.bin)$/i,
  /^[a-z]:\\users\\[^\\]+$/i,
  /\\appdata\\(local|roaming)\\microsoft(\\|$)/i,
];

export const isSystemPath = (p) => SYSTEM.some((r) => r.test(p));

export function timeAgo(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

// Show phone paths the way Android shows them (/sdcard/...), not the internal \\phone\<serial>\ form.
export function displayPath(p) {
  const m = /^\\\\phone\\[^\\]+(\\.*)?$/.exec(p || '');
  if (!m) return p;
  return '/sdcard' + (m[1] || '').split('\\').join('/');
}
