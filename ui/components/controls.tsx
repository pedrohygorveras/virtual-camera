import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' };

const VARIANTS = {
  primary: 'bg-accent text-white hover:bg-accent-strong',
  secondary: 'bg-surface text-fg border border-line hover:border-line-strong',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  ghost: 'text-muted hover:bg-surface hover:text-fg',
};

export function Button({ variant = 'secondary', className = '', ...props }: ButtonProps) {
  return (
    <button type="button" {...props}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 ${VARIANTS[variant]} ${className}`} />
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { label: string; shortcut?: string; active?: boolean }

export function IconButton({ label, shortcut, active, className = '', children, ...props }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} aria-pressed={active} data-tip={shortcut ? `${label} (${shortcut})` : label} {...props}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-40 ${active ? 'bg-accent/20 text-accent-fg' : 'text-muted hover:bg-surface hover:text-fg'} ${className}`}>
      {children}
    </button>
  );
}

interface SwitchProps { label: string; checked: boolean; disabled?: boolean; tip?: string; onChange: (checked: boolean) => void }

export function Switch({ label, checked, disabled, tip, onChange }: SwitchProps) {
  return (
    <label data-tip={tip} className={`flex items-center justify-between font-medium ${disabled ? 'opacity-40' : ''}`}>
      {label}
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        className="relative h-5 w-9 shrink-0 appearance-none rounded-full bg-line-strong transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:bg-white before:transition-transform checked:bg-accent checked:before:translate-x-4" />
    </label>
  );
}

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly { value: T; label: string; tip?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: SegmentedProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-lg border border-line bg-base p-0.5 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      {options.map((o) => (
        <label key={o.value} data-tip={o.tip}
          className="relative flex h-7 flex-1 items-center justify-center rounded-md px-2 text-muted transition-colors hover:text-fg has-checked:bg-line has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-accent">
          <input type="radio" name={name} className="absolute inset-0 opacity-0" checked={o.value === value} disabled={disabled} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  neutral: number;
  /** Preenche a barra desde o começo, para valores que só crescem. Sem isso, preenche a partir do padrão. */
  fromStart?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function Slider({ label, value, min, max, step = 1, unit, neutral, fromStart, disabled, onChange }: SliderProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = Math.round(value * 10) / 10;
  const percent = (n: number) => `${((n - min) / (max - min)) * 100}%`;
  const commit = () => {
    const parsed = Number((draft ?? '').replace(',', '.'));
    if (draft?.trim() && Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
    setDraft(null);
  };
  return (
    <div className={disabled ? 'opacity-40' : ''}>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-muted" data-tip="Clique duas vezes para voltar ao padrão" onDoubleClick={() => !disabled && onChange(neutral)}>{label}</label>
        <span className="flex items-center font-mono text-xs text-fg">
          <input aria-label={`${label}, valor`} inputMode="decimal" disabled={disabled} value={draft ?? String(shown).replace('.', ',')}
            onFocus={(e) => { setDraft(String(shown).replace('.', ',')); e.target.select(); }}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            className="w-12 rounded border border-transparent bg-transparent px-1 text-right hover:border-line focus:border-accent focus:outline-none" />
          <span className="w-3.5 text-muted">{unit}</span>
        </span>
      </div>
      <input id={id} type="range" className="slider" min={min} max={max} step={step} value={value} disabled={disabled}
        style={{ '--fill': percent(value), '--origin': fromStart ? '0%' : percent(neutral) } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

interface DialogProps { title: string; onClose: () => void; children: ReactNode; className?: string }

/** <dialog> nativo: prende o foco, fecha com Esc e devolve o foco ao sair. */
export function Dialog({ title, onClose, children, className = 'w-[440px]' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className={`max-h-[calc(100vh-48px)] max-w-[calc(100vw-48px)] rounded-xl border border-line bg-panel p-0 text-fg ${className}`}>
      <div className="p-5">
        <h2 id={titleId} className="mb-3 text-[15px] font-semibold">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

interface ConfirmProps { title: string; text: string; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }

export function ConfirmDialog({ title, text, confirm, danger, onConfirm, onClose }: ConfirmProps) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mb-5 text-muted select-text">{text}</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} autoFocus>Cancelar</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={() => { onClose(); onConfirm(); }}>{confirm}</Button>
      </div>
    </Dialog>
  );
}

/** Uma única dica para toda a interface, ligada aos elementos com data-tip. */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean } | null>(null);
  useEffect(() => {
    let timer = 0;
    const hide = () => { window.clearTimeout(timer); setTip(null); };
    const show = (event: Event) => {
      const target = (event.target as Element | null)?.closest?.('[data-tip]');
      hide();
      if (!target || (event.type === 'focusin' && !target.matches(':focus-visible'))) return;
      timer = window.setTimeout(() => {
        const box = target.getBoundingClientRect();
        const above = box.bottom + 40 > window.innerHeight;
        setTip({ text: target.getAttribute('data-tip') ?? '', x: Math.min(window.innerWidth - 90, Math.max(90, box.left + box.width / 2)), y: above ? box.top - 6 : box.bottom + 6, above });
      }, 450);
    };
    const events = [['pointerover', show], ['focusin', show], ['pointerdown', hide], ['keydown', hide], ['wheel', hide]] as const;
    events.forEach(([name, fn]) => document.addEventListener(name, fn, { passive: true }));
    return () => { window.clearTimeout(timer); events.forEach(([name, fn]) => document.removeEventListener(name, fn)); };
  }, []);
  if (!tip) return null;
  return (
    <div role="tooltip" className="pointer-events-none fixed z-50 w-max max-w-[220px] rounded-lg border border-line bg-surface px-2 py-1 text-center text-xs text-fg"
      style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.above ? '-100%' : '0'})` }}>{tip.text}</div>
  );
}
