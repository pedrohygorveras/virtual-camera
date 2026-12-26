import type { LibraryImage, SortKey } from '../../storage/types.ts';

interface View { search: string; onlyFavorites: boolean; sort: SortKey; ascending: boolean }

/** "Logo Ação" casa com "acao": ignora maiúsculas e acentos. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

const byName = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function filterImages(images: LibraryImage[], { search, onlyFavorites, sort, ascending }: View): LibraryImage[] {
  const query = normalize(search);
  const direction = ascending ? 1 : -1;
  return images
    .filter((i) => (!onlyFavorites || i.favorite) && (!query || normalize(i.name).includes(query)))
    .sort((a, b) => direction * (sort === 'name' ? byName.compare(a.name, b.name) : a.importedAt.localeCompare(b.importedAt)));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}
