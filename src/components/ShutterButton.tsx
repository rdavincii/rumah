import { cx } from './ui';

/** The round camera button. Gold once what it is for is in view. */
export function ShutterButton({ label, onClick, disabled, ready }: { label: string; onClick: () => void; disabled?: boolean; ready?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cx('mx-auto flex size-16 items-center justify-center rounded-full border-[3.5px] p-1 disabled:opacity-40', ready ? 'border-cam' : 'border-ink')}
    >
      <span className={cx('size-full rounded-full transition-colors duration-(--duration-fast)', ready ? 'bg-cam' : 'bg-ink')} />
    </button>
  );
}
