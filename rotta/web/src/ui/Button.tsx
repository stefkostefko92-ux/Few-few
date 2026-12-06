import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  // Небесно синьо за „действай“ с тъмен текст — като бутоните в приложението на шофьора.
  primary: 'bg-sky text-on-sky hover:bg-sky-top shadow-[0_6px_18px_-8px_var(--sky)]',
  secondary: 'bg-panel text-ink border border-line-strong hover:border-ink-3',
  ghost: 'text-ink-2 hover:bg-road',
  danger: 'bg-panel text-danger border border-line-strong hover:border-danger',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: IconName;
  children?: ReactNode;
  small?: boolean;
}

export function Button({
  variant = 'secondary',
  icon,
  children,
  small,
  className = '',
  type = 'button',
  ...rest
}: Props) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        // Минимална, не фиксирана височина: дълъг надпис на тесен екран минава на втори ред в рамката.
        small ? 'min-h-8 px-3 py-1 text-[13px] leading-tight' : 'min-h-10 px-4 py-2 leading-tight'
      } ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} size={small ? 16 : 18} />}
      {children}
    </button>
  );
}

/** Само иконка, с име за екранния четец. */
export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  className = '',
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-road disabled:opacity-50 ${className}`}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}
