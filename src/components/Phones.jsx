import { Smartphone, ScanSearch, Download, Usb, ShieldCheck, Loader } from 'lucide-react';
import { formatBytes, pct } from '../lib/format.js';

function SetupSteps() {
  return (
    <ol className="phone-steps">
      <li>Connect the phone with a USB cable.</li>
      <li>
        On the phone: <b>Settings → About phone</b> → tap <b>Build number</b> 7 times.
      </li>
      <li>
        <b>Settings → System → Developer options</b> → turn on <b>USB debugging</b>.
      </li>
      <li>
        Tap <b>Allow</b> on the “Allow USB debugging?” prompt (tick “Always allow”).
      </li>
    </ol>
  );
}

export default function Phones({ phones, onScan, onInstall, installing }) {
  const ready = phones.devices.filter((d) => d.state === 'device');
  const waiting = phones.devices.filter((d) => d.state !== 'device');

  return (
    <>
      <div className="section-head" style={{ marginTop: 32 }}>
        <span>Phones</span>
      </div>

      {!phones.adb ? (
        <div className="phone-card phone-setup">
          <div className="drive-top">
            <div className="drive-icon">
              <Smartphone size={20} />
            </div>
            <div className="drive-name">
              <div className="drive-title">Scan an Android phone</div>
              <div className="drive-sub">Needs Google's free Android platform tools (about 7 MB, one-time download).</div>
            </div>
            <button className="primary-btn small" onClick={onInstall} disabled={installing}>
              {installing ? <Loader size={13} className="spin" /> : <Download size={13} />}
              {installing ? 'Downloading…' : 'Set up'}
            </button>
          </div>
        </div>
      ) : (
        <div className="drive-grid">
          {ready.map((d) => {
            const used = d.total - d.free;
            const p = pct(used, d.total);
            const level = p > 90 ? 'crit' : p > 75 ? 'high' : 'ok';
            return (
              <div key={d.serial} className="drive-card" role="button" tabIndex={0} onClick={() => onScan(d)}>
                <div className="drive-top">
                  <div className="drive-icon phone-icon">
                    <Smartphone size={20} />
                  </div>
                  <div className="drive-name">
                    <div className="drive-title">{d.model}</div>
                    <div className="drive-sub">{d.total ? `${formatBytes(d.free)} free of ${formatBytes(d.total)}` : 'Connected over USB'}</div>
                  </div>
                </div>
                {d.total > 0 && (
                  <>
                    <div className={`meter meter-${level}`}>
                      <div style={{ width: `${p}%` }} />
                    </div>
                    <div className="drive-foot">
                      <span>{formatBytes(used)} used</span>
                      <span>{p.toFixed(0)}%</span>
                    </div>
                  </>
                )}
                <div className="drive-actions">
                  <span className="drive-saved">
                    <Usb size={13} /> Connected · scans take seconds
                  </span>
                  <button className="primary-btn small">
                    <ScanSearch size={13} /> Scan phone
                  </button>
                </div>
              </div>
            );
          })}

          {waiting.map((d) => (
            <div key={d.serial} className="drive-card phone-wait">
              <div className="drive-top">
                <div className="drive-icon phone-icon">
                  <ShieldCheck size={20} />
                </div>
                <div className="drive-name">
                  <div className="drive-title">{d.state === 'unauthorized' ? 'Allow this PC on your phone' : 'Phone not ready'}</div>
                  <div className="drive-sub">
                    {d.state === 'unauthorized'
                      ? 'Unlock the phone and tap Allow on the “Allow USB debugging?” prompt.'
                      : `The phone reports “${d.state}”. Try unplugging and reconnecting it.`}
                  </div>
                </div>
              </div>
            </div>
          ))}

          {phones.devices.length === 0 && (
            <div className="drive-card phone-wait">
              <div className="drive-top">
                <div className="drive-icon phone-icon">
                  <Smartphone size={20} />
                </div>
                <div className="drive-name">
                  <div className="drive-title">No phone detected</div>
                  <div className="drive-sub">Turn on USB debugging once — it appears here automatically.</div>
                </div>
              </div>
              <SetupSteps />
            </div>
          )}
        </div>
      )}
    </>
  );
}
