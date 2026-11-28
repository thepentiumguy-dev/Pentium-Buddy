import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react';

const ICONS = { success: CircleCheck, error: X, warn: TriangleAlert, info: Info };

export default function Toasts({ toasts }) {
  return (
    <div className="toasts">
      {toasts.map((t) => {
        const Icon = ICONS[t.kind] || Info;
        return (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <Icon size={15} />
            <span>{t.text}</span>
          </div>
        );
      })}
    </div>
  );
}
