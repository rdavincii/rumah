import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/features/me/ui/cn';
import { DateInput, TimeInput } from '@/components/ui';

const CONTROL = 'w-full min-w-0 bg-muted text-ink text-[17px] border-0 rounded-xl px-3 min-h-11 placeholder:text-ink-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/40 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger';

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block px-1 text-[13px] text-ink-3">{label}</label>
      {children}
      {hint && !error && <p className="px-1 text-[13px] text-ink-3">{hint}</p>}
      {error && <p role="alert" className="px-1 text-[13px] text-danger">{error}</p>}
    </div>
  );
}

interface TextProps extends InputHTMLAttributes<HTMLInputElement> { label?: string; hint?: string; error?: string | null }
export const TextInput = forwardRef<HTMLInputElement, TextProps>(function TextInput({ label, hint, error, className, id, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const input = <input ref={ref} id={iid} aria-invalid={!!error || undefined} aria-describedby={error ? `${iid}-e` : undefined} className={cn(CONTROL, className)} {...rest} />;
  if (!label) return input;
  return <Field label={label} hint={hint} error={error} htmlFor={iid}>{input}</Field>;
});

/** Labelled date field that opens the phone's own date picker (value YYYY-MM-DD or ''). */
export function DateField({ label, hint, value, onChange, min, max, clearable = true, placeholder }: {
  label: string; hint?: string; value: string; onChange: (v: string) => void; min?: string; max?: string; clearable?: boolean; placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <DateInput value={value} onChange={onChange} min={min} max={max} clearable={clearable} placeholder={placeholder} aria-label={label} />
    </Field>
  );
}

/** Labelled time field that opens the phone's own time picker (value HH:mm or ''). */
export function TimeField({ label, hint, value, onChange, disabled, clearable = false, placeholder }: {
  label: string; hint?: string; value: string; onChange: (v: string) => void; disabled?: boolean; clearable?: boolean; placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <TimeInput value={value} onChange={onChange} disabled={disabled} clearable={clearable} placeholder={placeholder} aria-label={label} />
    </Field>
  );
}

interface AreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; hint?: string; error?: string | null }
export const TextArea = forwardRef<HTMLTextAreaElement, AreaProps>(function TextArea({ label, hint, error, className, id, rows = 3, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const input = <textarea ref={ref} id={iid} rows={rows} aria-invalid={!!error || undefined} className={cn(CONTROL, 'py-2.5 leading-relaxed resize-y', className)} {...rest} />;
  if (!label) return input;
  return <Field label={label} hint={hint} error={error} htmlFor={iid}>{input}</Field>;
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { label?: string; hint?: string }
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, hint, className, id, children, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const sel = <select ref={ref} id={iid} className={cn(CONTROL, 'appearance-auto pr-8', className)} {...rest}>{children}</select>;
  if (!label) return sel;
  return <Field label={label} hint={hint} htmlFor={iid}>{sel}</Field>;
});

/** An on/off switch. */
export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={cn('flex items-center justify-between gap-4 min-h-11', disabled && 'opacity-50')}>
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[17px] text-ink">{label}</label>
        {description && <p className="text-[13px] text-ink-3 mt-0.5">{description}</p>}
      </div>
      <button
        id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative shrink-0 w-[51px] h-[31px] rounded-full transition-colors duration-200', checked ? 'bg-[#34c759] dark:bg-[#30d158]' : 'bg-muted')}
      >
        <span className={cn('absolute top-0.5 left-0.5 size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_3px_1px_rgba(0,0,0,0.06)] transition-transform duration-200', checked && 'translate-x-5')} />
      </button>
    </div>
  );
}

/** A row of mutually exclusive options. */
export function Segmented<T extends string | number>({ value, onChange, options, label, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; aria?: string }[]; label: string; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex w-full min-w-0 p-0.5 rounded-[9px] bg-muted', className)}>
      {options.map(o => (
        <button
          key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} aria-label={o.aria}
          onClick={() => onChange(o.value)}
          className={cn('min-w-0 flex-1 min-h-8 truncate px-2 rounded-[7px] text-[13px] font-medium transition-[background-color,box-shadow] duration-200',
            o.value === value ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink')}
        >{o.label}</button>
      ))}
    </div>
  );
}

export function Chip({ selected, onClick, children, className, ...rest }: { selected?: boolean; onClick?: () => void; children: ReactNode; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={cn('press inline-flex max-w-full items-center gap-1.5 min-h-8 px-3 rounded-full text-[15px] font-medium transition-colors',
        selected ? 'bg-accent text-accent-ink' : 'bg-muted text-ink', className)}
      {...rest}>{children}</button>
  );
}
