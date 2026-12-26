import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import type { Toast } from '../lib/use-studio.ts';

const ICONS = {
  info: <Info size={16} className="mt-px shrink-0 text-accent-fg" />,
  success: <CircleCheck size={16} className="mt-px shrink-0 text-live" />,
  error: <TriangleAlert size={16} className="mt-px shrink-0 text-danger" />,
};

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed top-14 left-1/2 z-30 flex w-[380px] -translate-x-1/2 flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="enter pointer-events-auto flex gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5">
          {ICONS[t.tone]}
          <div className="min-w-0 flex-1">
            <p>{t.text}</p>
            {t.details?.slice(0, 4).map((d) => <p key={d} className="text-xs break-words text-muted">{d}</p>)}
            {(t.details?.length ?? 0) > 4 && <p className="text-xs text-muted">e mais {t.details!.length - 4}</p>}
          </div>
          <button type="button" aria-label="Fechar aviso" className="self-start text-muted hover:text-fg" onClick={() => onDismiss(t.id)}><X size={15} /></button>
        </div>
      ))}
    </div>
  );
}
