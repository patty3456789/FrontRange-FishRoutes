import { useState } from 'react';
import { Route, X } from 'lucide-react';
import { CUSTOM_LINE_META } from '../data/coloradoRivers';
import type { CustomDrawnLine, CustomLineCategory } from '../types';
import { computePolylineMiles } from '../utils/geo';

interface LineEditorModalProps {
  coordinates: [number, number][];
  existingLine?: CustomDrawnLine | null;
  onCancel: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    category: CustomLineCategory;
    color: string;
    notes: string;
    coordinates: [number, number][];
    lengthMiles: number;
  }) => void;
}

const CATEGORIES: CustomLineCategory[] = [
  'Favorite Beat',
  'Hike-In Trail',
  'Private / No-Trespass Boundary',
];

export function LineEditorModal({
  coordinates,
  existingLine,
  onCancel,
  onSave,
}: LineEditorModalProps) {
  const [name, setName] = useState(existingLine?.name ?? '');
  const [category, setCategory] = useState<CustomLineCategory>(
    existingLine?.category ?? 'Favorite Beat'
  );
  const [notes, setNotes] = useState(existingLine?.notes ?? '');
  const [error, setError] = useState('');

  const lengthMiles = existingLine?.lengthMiles ?? computePolylineMiles(coordinates);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a name for this line.');
      return;
    }
    const meta = CUSTOM_LINE_META[category];
    onSave({
      id: existingLine?.id,
      name: trimmed,
      category,
      color: meta.color,
      notes: notes.trim(),
      coordinates,
      lengthMiles,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="line-editor-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full md:max-w-md max-h-[90dvh] rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 pt-3 pb-4 md:pt-5 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2
              id="line-editor-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {existingLine ? 'Edit Drawn Line' : 'Save Beat or Access Line'}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <Route className="w-3.5 h-3.5" aria-hidden="true" />
              {lengthMiles.toFixed(2)} mi · {coordinates.length} points
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cancel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto frflow-scroll flex-1">
          <div>
            <label
              htmlFor="line-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              Line Name
            </label>
            <input
              id="line-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g., Upper Canyon Nymphing Beat"
              maxLength={80}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            {error && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{error}</p>}
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Category &amp; Line Color
            </span>
            <div className="space-y-2">
              {CATEGORIES.map((cat) => {
                const meta = CUSTOM_LINE_META[cat];
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-teal-500'
                        : 'bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className="w-5 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: meta.color }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold leading-tight">{cat}</span>
                      <span
                        className={`block text-[11px] leading-tight mt-0.5 ${
                          active ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {meta.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="line-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              Notes
            </label>
            <textarea
              id="line-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Steep scree drop from turnout; stay river left past the wire fence."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
            />
          </div>
        </div>

        <div className="px-5 py-4 pb-safe border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-1 min-h-[46px] rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
          >
            {existingLine ? 'Save Changes' : 'Save Line Locally'}
          </button>
        </div>
      </form>
    </div>
  );
}
