import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-white hover:bg-primary-hover focus-visible:ring-primary border border-primary hover:border-primary-hover',
  secondary:
    'bg-surface-muted text-ink hover:bg-border/75 focus-visible:ring-ink border border-border',
  outline:
    'bg-surface text-ink border border-border-strong hover:bg-surface-muted hover:border-ink/40 focus-visible:ring-ink',
  ghost:
    'bg-transparent text-ink-muted hover:bg-surface-muted hover:text-ink border border-transparent focus-visible:ring-ink',
  danger:
    'bg-danger text-white hover:bg-danger/90 focus-visible:ring-danger border border-danger',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 text-xs font-medium rounded-md gap-1.5',
  md: 'min-h-10 px-4 text-sm font-medium rounded-md gap-2',
  lg: 'min-h-11 px-5 text-sm font-semibold rounded-md gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'primary',
    size = 'md',
    type = 'button',
    isLoading = false,
    disabled,
    children,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(
        'inline-flex items-center justify-center transition-[background-color,border-color,color,transform] duration-150 cursor-pointer',
        'active:translate-y-px',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        'disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-y-0',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {isLoading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
});
