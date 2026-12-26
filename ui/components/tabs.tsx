import type { LucideIcon } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';

export interface Tab { id: string; label: string; icon: LucideIcon; content: ReactNode }

/** Abas acessíveis por setas, Home e End. Se não couberem na largura, a faixa rola na horizontal. */
export function Tabs({ label, tabs, active, onActive }: { label: string; tabs: Tab[]; active: string; onActive: (id: string) => void }) {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const current = tabs.find((t) => t.id === active) ?? tabs[0]!;

  const onKeyDown = (e: KeyboardEvent) => {
    const at = tabs.indexOf(current);
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const index = (next + tabs.length) % tabs.length;
    onActive(tabs[index]!.id);
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[index]?.focus();
  };

  return (
    <>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex shrink-0 overflow-x-auto border-b border-line px-1 [scrollbar-width:none]">
        {tabs.map(({ id, label: text, icon: Icon }) => {
          const selected = id === current.id;
          return (
            <button key={id} type="button" role="tab" id={`${base}-${id}`} aria-selected={selected} aria-controls={`${base}-panel`} tabIndex={selected ? 0 : -1}
              onClick={(e) => { onActive(id); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
              className={`relative flex h-14 min-w-[58px] flex-1 flex-col items-center justify-center gap-1 text-xs transition-colors focus-visible:-outline-offset-2 ${selected ? 'text-fg' : 'text-muted hover:text-fg'}`}>
              <Icon size={16} />
              {text}
              <span className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-accent transition-opacity ${selected ? '' : 'opacity-0'}`} />
            </button>
          );
        })}
      </div>
      <div key={current.id} role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-${current.id}`} className="enter min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {current.content}
      </div>
    </>
  );
}
