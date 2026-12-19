import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink',
  // Same system as Button in components/ui.tsx: filled (primary), tinted (secondary/soft), plain (ghost), destructive (danger).
  secondary: 'bg-accent-soft text-accent',
  soft: 'bg-accent-soft text-accent',
  ghost: 'text-accent',
  danger: 'bg-danger-soft text-danger',
};
const SIZES: Record<Size, string> = {
  sm: 'hit-44 min-h-[34px] px-3.5 text-[15px] rounded-xl',
  md: 'min-h-11 px-4 text-[17px] rounded-xl',
  lg: 'min-h-[50px] px-5 text-[17px] rounded-xl',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode; block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'primary', size = 'md', loading, icon, block, className, children, disabled, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cn(
        'press inline-flex items-center justify-center gap-2 font-semibold select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        VARIANTS[variant], SIZES[size], block && 'w-full', className,
      )}
      {...rest}
    >
      {loading ? <span className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: 'ghost' | 'soft' | 'secondary' }>(
  function IconButton({ label, variant = 'ghost', className, children, type = 'button', ...rest }, ref) {
    return (
      <button
        ref={ref} type={type} aria-label={label} title={label}
        className={cn(
          'press inline-grid place-items-center size-11 rounded-full shrink-0',
          variant === 'ghost' && 'text-accent',
          variant === 'soft' && 'bg-accent-soft text-accent',
          variant === 'secondary' && 'bg-muted text-ink',
          className,
        )}
        {...rest}
      >{children}</button>
    );
  },
);
