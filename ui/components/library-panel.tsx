import { ArrowDownAZ, ArrowDownUp, CalendarDays, Ellipsis, ImagePlus, Pencil, Search, Star, Trash2, X } from 'lucide-react';
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LibraryImage } from '../../storage/types.ts';
import { isDefaultImage } from '../../storage/validation.ts';
import { formatBytes } from '../lib/library-view.ts';
import type { Studio } from '../lib/use-studio.ts';
import { Button, IconButton } from './controls.tsx';

interface Props {
  studio: Studio;
  searchRef: RefObject<HTMLInputElement | null>;
  renaming: string | null;
  setRenaming: (id: string | null) => void;
  onDelete: (image: LibraryImage) => void;
}

export function LibraryPanel({ studio, searchRef, renaming, setRenaming, onDelete }: Props) {
  const { images, visible, settings, search, onlyFavorites, progress } = studio;
  const [menu, setMenu] = useState<{ image: LibraryImage; x: number; y: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeId = visible.some((i) => i.id === settings.selectedId) ? settings.selectedId : visible[0]?.id;

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [settings.selectedId]);

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).tagName === 'INPUT') return;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2, Home: -Infinity, End: Infinity }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    studio.step(Number.isFinite(delta) ? delta : Math.sign(delta) * visible.length);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  return (
    <aside aria-label="Biblioteca" className="flex min-h-0 flex-col border-r border-line bg-panel">
      <div className="space-y-2.5 p-3">
        <Button variant="secondary" className="w-full" onClick={() => void studio.pickImages()} disabled={progress !== null} data-tip="Importar JPG ou PNG (Ctrl+I)">
          <ImagePlus size={16} />
          {progress ? `Importando ${progress.done} de ${progress.total}` : 'Importar imagens'}
        </Button>
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input ref={searchRef} type="text" placeholder="Pesquisar" aria-label="Pesquisar imagens pelo nome" value={search}
              onChange={(e) => studio.setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { studio.setSearch(''); e.currentTarget.blur(); } }}
              className="h-8 w-full rounded-lg border border-line bg-base pr-7 pl-8 placeholder:text-muted focus:border-accent focus:outline-none" />
            {search && (
              <button type="button" aria-label="Limpar pesquisa" onClick={() => studio.setSearch('')} className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-fg"><X size={14} /></button>
            )}
          </div>
          <IconButton label={onlyFavorites ? 'Mostrar todas' : 'Mostrar só favoritas'} active={onlyFavorites} onClick={() => studio.setOnlyFavorites(!onlyFavorites)}>
            <Star size={16} fill={onlyFavorites ? 'currentColor' : 'none'} />
          </IconButton>
        </div>
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{visible.length === 1 ? '1 imagem' : `${visible.length} imagens`}</span>
          <span className="flex">
            <button type="button" className="flex h-6 items-center gap-1.5 rounded-md px-1.5 transition-colors hover:bg-surface hover:text-fg" data-tip="Alternar entre data e nome"
              onClick={() => studio.updateSettings(settings.sort === 'date' ? { sort: 'name', ascending: true } : { sort: 'date', ascending: false })}>
              {settings.sort === 'date' ? <CalendarDays size={13} /> : <ArrowDownAZ size={13} />}
              {settings.sort === 'date' ? 'Data' : 'Nome'}
            </button>
            <button type="button" aria-label="Inverter ordem" className="flex size-6 items-center justify-center rounded-md transition-colors hover:bg-surface hover:text-fg"
              data-tip={orderTip(settings.sort, settings.ascending)} onClick={() => studio.updateSettings({ ascending: !settings.ascending })}>
              <ArrowDownUp size={13} />
            </button>
          </span>
        </div>
      </div>
      <div ref={listRef} role="listbox" aria-label="Imagens" onKeyDown={onKeyDown} className="min-h-0 flex-1 overflow-y-auto px-3 pt-0.5 pb-3">
        {visible.length > 0 ? (
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
            {visible.map((image) => (
              <Item key={image.id} image={image} selected={image.id === settings.selectedId} tabbable={image.id === activeId} renaming={renaming === image.id}
                onSelect={() => studio.select(image.id)}
                onRename={(name) => { setRenaming(null); if (name && name !== image.name) void studio.rename(image.id, name); }}
                onMenu={(x, y) => setMenu({ image, x, y })} />
            ))}
          </div>
        ) : (
          <p className="px-2 pt-6 text-center text-muted">
            {images.length === 0 ? 'As imagens importadas aparecem aqui.' : search ? `Nada encontrado para “${search}”.` : 'Nenhuma imagem favorita.'}
          </p>
        )}
      </div>
      {menu && (
        <ItemMenu {...menu} onClose={() => setMenu(null)} onRename={() => setRenaming(menu.image.id)}
          onFavorite={() => void studio.toggleFavorite(menu.image)} onDelete={() => onDelete(menu.image)} />
      )}
    </aside>
  );
}

function orderTip(sort: 'date' | 'name', ascending: boolean): string {
  if (sort === 'name') return ascending ? 'De A a Z' : 'De Z a A';
  return ascending ? 'Mais antigas primeiro' : 'Mais recentes primeiro';
}

interface ItemProps {
  image: LibraryImage;
  selected: boolean;
  tabbable: boolean;
  renaming: boolean;
  onSelect: () => void;
  onRename: (name: string | null) => void;
  onMenu: (x: number, y: number) => void;
}

function Item({ image, selected, tabbable, renaming, onSelect, onRename, onMenu }: ItemProps) {
  const details = `${image.name}\n${image.format === 'jpeg' ? 'JPG' : 'PNG'}, ${image.width} × ${image.height}, ${formatBytes(image.bytes)}, ${new Date(image.importedAt).toLocaleDateString('pt-BR')}`;
  return (
    <div role="option" aria-selected={selected} aria-label={image.name} tabIndex={tabbable ? 0 : -1} data-id={image.id}
      onClick={onSelect} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(); } }}
      onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}
      className="group min-w-0 rounded-lg [content-visibility:auto] [contain-intrinsic-size:auto_96px]">
      <div className={`relative aspect-video overflow-hidden rounded-lg border bg-base transition-colors ${selected ? 'border-accent ring-1 ring-accent ring-inset' : 'border-line group-hover:border-line-strong'}`}>
        <img src={`/thumb/${image.id}`} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
        {selected && <span className="absolute inset-0 rounded-lg ring-2 ring-accent ring-inset" />}
        {image.favorite && <Star size={13} fill="currentColor" aria-label="Favorita" className="absolute bottom-1.5 left-1.5 text-amber-300 drop-shadow" />}
        <button type="button" aria-label={`Ações de ${image.name}`} aria-haspopup="menu" data-tip="Ações" tabIndex={tabbable ? 0 : -1}
          onClick={(e) => { e.stopPropagation(); const box = e.currentTarget.getBoundingClientRect(); onMenu(box.left, box.bottom + 4); }}
          className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-md bg-base/80 text-fg opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
          <Ellipsis size={15} />
        </button>
      </div>
      {renaming ? <NameField name={image.name} onDone={onRename} />
        : <p data-tip={details} className={`mt-1 truncate px-0.5 text-xs ${selected ? 'text-fg' : 'text-muted'}`}>{image.name}</p>}
    </div>
  );
}

function NameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => { ref.current?.select(); }, []);
  const finish = (value: string | null) => {
    if (finished.current) return; // Enter e Esc também disparam o blur
    finished.current = true;
    onDone(value?.trim() || null);
  };
  return (
    <input ref={ref} autoFocus aria-label="Novo nome" defaultValue={name} maxLength={120} onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(e.currentTarget.value); if (e.key === 'Escape') finish(null); }}
      className="mt-1 h-5 w-full rounded border border-accent bg-base px-1 text-xs select-text focus:outline-none" />
  );
}

interface MenuProps { image: LibraryImage; x: number; y: number; onClose: () => void; onRename: () => void; onFavorite: () => void; onDelete: () => void }

function ItemMenu({ image, x, y, onClose, onRename, onFavorite, onDelete }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    setPosition({ left: Math.min(x, window.innerWidth - box.width - 8), top: Math.min(y, window.innerHeight - box.height - 8) });
    ref.current!.querySelector('button')?.focus();
  }, [x, y]);
  useEffect(() => {
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('blur', onClose);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('blur', onClose); };
  }, [onClose]);
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const items = [...ref.current!.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
  };
  const run = (action: () => void) => () => { onClose(); action(); };
  const item = 'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors hover:bg-line focus-visible:bg-line focus-visible:outline-none';
  return (
    <div ref={ref} role="menu" aria-label={`Ações de ${image.name}`} style={position} onKeyDown={onKeyDown}
      className="enter fixed z-40 w-48 rounded-lg border border-line bg-surface p-1">
      <button type="button" role="menuitem" className={item} onClick={run(onFavorite)}><Star size={15} />{image.favorite ? 'Remover dos favoritos' : 'Favoritar'}</button>
      <button type="button" role="menuitem" className={item} onClick={run(onRename)}><Pencil size={15} />Renomear</button>
      {!isDefaultImage(image.id) && <button type="button" role="menuitem" className={`${item} text-danger`} onClick={run(onDelete)}><Trash2 size={15} />Excluir</button>}
    </div>
  );
}
