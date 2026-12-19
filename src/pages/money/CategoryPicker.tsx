// Category picker for the add expense / income sheet: a grid of categories, plus an edit mode to
// add, rename, re-icon or remove the member's own categories (saved in their money prefs).
import { useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { Sheet, cx } from '@/components/ui';
import { addCat, removeCat, renameCat, setCatIcon, type CatOption, type EntryKind, type MoneyPrefs } from '@/lib/moneyForm';
import { CAT_ICONS, entryCatStyle } from './catIcons';

function CatDot({ kind, opt, size = 48 }: { kind: EntryKind; opt: { name: string; icon?: string }; size?: number }) {
  const { icon: Icon, color } = entryCatStyle(kind, opt.name, opt.icon);
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full text-white" style={{ background: color, width: size, height: size }}>
      <Icon size={Math.round(size * 0.46)} aria-hidden="true" />
    </span>
  );
}

function IconStrip({ value, onPick }: { value?: string; onPick: (key: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="Icon">
      {Object.entries(CAT_ICONS).map(([key, Icon]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={key}
          onClick={() => onPick(key)}
          className={cx(
            'flex aspect-square items-center justify-center rounded-xl transition-colors',
            value === key ? 'bg-accent text-accent-ink' : 'bg-bg text-ink-2',
          )}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

function EditRow({
  kind,
  opt,
  onRename,
  onRemove,
  onIcon,
}: {
  kind: EntryKind;
  opt: CatOption;
  onRename: (to: string) => void;
  onRemove: () => void;
  onIcon: (key: string) => void;
}) {
  const [name, setName] = useState(opt.name);
  const [icons, setIcons] = useState(false);
  const commitName = () => {
    const n = name.trim();
    if (!n) setName(opt.name);
    else if (n !== opt.name) onRename(n);
  };
  return (
    <li className="py-2">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setIcons((v) => !v)} aria-label={`Change icon for ${opt.name}`} aria-expanded={icons} className="rounded-full active:opacity-60">
          <CatDot kind={kind} opt={opt} size={40} />
        </button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label={`Rename ${opt.name}`}
          autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-xl bg-bg px-3 text-base outline-none focus:ring-2 focus:ring-accent/30"
        />
        <button type="button" onClick={onRemove} aria-label={`Remove ${opt.name}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger active:opacity-60">
          <Trash2 size={17} />
        </button>
      </div>
      {icons && (
        <div className="mt-2">
          <IconStrip
            value={opt.icon}
            onPick={(k) => {
              onIcon(k);
              setIcons(false);
            }}
          />
        </div>
      )}
    </li>
  );
}

export function CategoryPicker({
  open,
  kind,
  value,
  options,
  prefs,
  onSavePrefs,
  onPick,
  onRenamed,
  onClose,
}: {
  open: boolean;
  kind: EntryKind;
  value: string;
  options: CatOption[];
  prefs: MoneyPrefs;
  onSavePrefs: (next: MoneyPrefs) => void;
  onPick: (name: string) => void;
  /** A category was renamed (so the sheet can follow it if it was the picked one). */
  onRenamed: (from: string, to: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('tag');
  const title = kind === 'expense' ? 'Category' : 'Income category';
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

  function add() {
    const n = newName.trim();
    if (!n) return;
    onSavePrefs(addCat(prefs, kind, n, newIcon));
    setNewName('');
    setNewIcon('tag');
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      header={
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pb-2 pt-2">
          <button type="button" onClick={editing ? () => setEditing(false) : onClose} className="justify-self-start px-1 py-2 text-[17px] text-ink-2">
            {editing ? 'Done' : 'Close'}
          </button>
          <h3 className="text-[17px] font-semibold">{editing ? 'Edit categories' : title}</h3>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-label={editing ? 'Finish editing' : 'Edit categories'}
            aria-pressed={editing}
            className={cx('flex h-9 w-9 items-center justify-center justify-self-end rounded-full', editing ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}
          >
            {editing ? <Check size={18} /> : <Pencil size={17} />}
          </button>
        </div>
      }
    >
      {!editing ? (
        <div className="grid grid-cols-4 gap-x-2 gap-y-4 pt-2">
          {options.map((o) => {
            const on = same(o.name, value);
            return (
              <button
                key={o.name}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  onPick(o.name);
                  onClose();
                }}
                className="flex flex-col items-center gap-1.5 active:opacity-60"
              >
                <span className={cx('rounded-full p-0.5 ring-2', on ? 'ring-accent' : 'ring-transparent')}>
                  <CatDot kind={kind} opt={o} />
                </span>
                <span className={cx('line-clamp-2 text-center text-[12px] leading-tight', on ? 'font-semibold text-ink' : 'text-ink-2')}>{o.name}</span>
              </button>
            );
          })}
          <button type="button" onClick={() => setEditing(true)} className="flex flex-col items-center gap-1.5 active:opacity-60">
            <span className="p-0.5">
              <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-line text-ink-3">
                <Plus size={22} aria-hidden="true" />
              </span>
            </span>
            <span className="text-[12px] text-ink-3">Add</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4 pt-1">
          <div className="rounded-2xl bg-muted p-3">
            <p className="mb-2 text-[13px] font-medium text-ink-2">New category</p>
            <div className="mb-3 flex items-center gap-3">
              <CatDot kind={kind} opt={{ name: newName || 'New', icon: newIcon }} size={40} />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    add();
                  }
                }}
                placeholder={kind === 'expense' ? 'e.g. Pets' : 'e.g. Rental'}
                aria-label="New category name"
                autoComplete="off"
                className="h-10 min-w-0 flex-1 rounded-xl bg-bg px-3 text-base outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/30"
              />
              <button
                type="button"
                onClick={add}
                disabled={!newName.trim()}
                className="h-10 shrink-0 rounded-full bg-accent px-4 text-[15px] font-semibold text-accent-ink disabled:opacity-40"
              >
                Add
              </button>
            </div>
            <IconStrip value={newIcon} onPick={setNewIcon} />
          </div>
          <ul className="divide-y divide-line rounded-2xl bg-muted px-3">
            {options.map((o) => (
              <EditRow
                key={o.name}
                kind={kind}
                opt={o}
                onRename={(to) => {
                  onSavePrefs(renameCat(prefs, kind, o.name, to, o.icon));
                  onRenamed(o.name, to);
                }}
                onRemove={() => onSavePrefs(removeCat(prefs, kind, o.name))}
                onIcon={(k) => onSavePrefs(setCatIcon(prefs, kind, o.name, k))}
              />
            ))}
          </ul>
          <p className="text-[12px] text-ink-3">Renaming or removing a category doesn't change past entries.</p>
        </div>
      )}
    </Sheet>
  );
}
