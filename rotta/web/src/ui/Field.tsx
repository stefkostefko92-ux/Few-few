import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const control =
  'w-full rounded-xl border border-line-strong bg-panel px-3 text-ink placeholder:text-ink-3 focus:border-sky-ink focus:outline-none';

interface Labelled {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

export function TextField({
  label,
  hint,
  error,
  className = '',
  ...rest
}: Labelled & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-d` : undefined}
        className={`${control} h-10 ${error ? 'border-danger' : ''}`}
        {...rest}
      />
      {(hint || error) && (
        <p id={`${id}-d`} className={`mt-1 text-[13px] ${error ? 'text-danger' : 'text-ink-3'}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  hint,
  error,
  className = '',
  children,
  ...rest
}: Labelled & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      <select id={id} className={`${control} h-10`} {...rest}>
        {children}
      </select>
      {(hint || error) && (
        <p className={`mt-1 text-[13px] ${error ? 'text-danger' : 'text-ink-3'}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function TextArea({
  label,
  className = '',
  ...rest
}: Labelled & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      <textarea id={id} className={`${control} min-h-20 py-2`} {...rest} />
    </div>
  );
}

/** Един от няколко варианта (тема, език, вид спирка). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-full border border-line-strong bg-panel p-1"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`h-8 rounded-full px-3 text-[13px] font-semibold ${
            o.value === value ? 'bg-sky text-on-sky' : 'text-ink-2 hover:bg-road'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
