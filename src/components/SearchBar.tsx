import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SearchIndexItem } from '../types';

interface SearchBarProps {
  items: SearchIndexItem[];
  onSelect: (item: SearchIndexItem) => void;
}

const KIND_LABELS: Record<SearchIndexItem['kind'], { text: string; dot: string }> = {
  gold_medal: { text: 'Gold Medal', dot: 'bg-amber-500' },
  river: { text: 'River / Creek', dot: 'bg-sky-600' },
  lake: { text: 'Lake', dot: 'bg-sky-400' },
  gauge: { text: 'Flowmeter', dot: 'bg-teal-600' },
};

export function SearchBar({ items, onSelect }: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const prefixHits: SearchIndexItem[] = [];
    const subHits: SearchIndexItem[] = [];

    for (const item of items) {
      const n = item.name.toLowerCase();
      if (n.startsWith(q)) {
        prefixHits.push(item);
      } else if (n.includes(q)) {
        subHits.push(item);
      }
      if (prefixHits.length >= 12) break;
    }

    const kindRank: Record<SearchIndexItem['kind'], number> = {
      gold_medal: 0,
      gauge: 1,
      river: 2,
      lake: 3,
    };

    const combined = [...prefixHits, ...subHits];
    combined.sort((a, b) => {
      const aStart = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStart = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      if (kindRank[a.kind] !== kindRank[b.kind]) return kindRank[a.kind] - kindRank[b.kind];
      return a.name.localeCompare(b.name);
    });

    return combined.slice(0, 10);
  }, [items, query]);

  return (
    <div ref={wrapRef} className="relative w-full max-w-[300px]">
      <div className="flex items-center gap-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 rounded-2xl px-3 min-h-[42px] shadow-lg">
        <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        <label htmlFor="co-water-search" className="sr-only">
          Search any Colorado river or lake
        </label>
        <input
          id="co-water-search"
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Search Colorado rivers or lakes…"
          className="w-full bg-transparent text-xs md:text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none min-w-0"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && query.trim().length >= 2 && (
        <div className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden z-50 max-h-[320px] overflow-y-auto frflow-scroll">
          {results.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
              No Colorado river or lake matching “{query.trim()}”.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((item) => {
                const meta = KIND_LABELS[item.kind];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      setQuery(item.name);
                      setOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      <span className={`w-2 h-2 rounded-full ${meta.dot}`} aria-hidden="true" />
                      {meta.text}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
