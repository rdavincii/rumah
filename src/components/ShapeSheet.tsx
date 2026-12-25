import { commitWithUndo } from './toast';
import { SHAPES, guessShape, isShape, shapeLabel, shapeOf } from '@/lib/shapes';
import type { Item } from '@/lib/types';
import { ShapeGauge } from './ItemGauge';
import { Button, Sheet, cx } from './ui';

/** Pick what an item looks like on the shelf. */
export function ShapeSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const now = shapeOf(item);
  const pick = (shape: string) => {
    commitWithUndo([{ t: 'upsert', table: 'items', row: { id: item.id, shape } }], shape ? 'Shape changed' : 'Shape follows the name again');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={`How ${item.name} looks`}>
      <div role="radiogroup" aria-label="Shape" className="grid grid-cols-4 gap-1 sm:grid-cols-6">
        {SHAPES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === now}
            onClick={() => pick(s)}
            className={cx('flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-1 py-2.5', s === now ? 'bg-accent-soft' : 'hover:bg-muted')}
          >
            <ShapeGauge shape={s} live tone={s === now ? 'hot' : 'lit'} className="h-14" />
            <span className={cx('w-full truncate text-center text-[13px]', s === now ? 'font-semibold text-accent' : 'text-ink-2')}>{shapeLabel(s)}</span>
          </button>
        ))}
      </div>
      {isShape(item.shape) && (
        <Button variant="plain" className="mt-3 w-full" onClick={() => pick('')}>
          Go by the name ({shapeLabel(guessShape(item)).toLowerCase()})
        </Button>
      )}
    </Sheet>
  );
}
