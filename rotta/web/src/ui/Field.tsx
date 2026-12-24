import {
  useId,
  useRef,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const control =
  'w-full rounded-xl border border-line-strong bg-panel px-3 text-ink placeholder:text-ink-3 focus:border-sky-ink';

interface Labelled {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

/**
 * Етикетът и звездичката за задължително поле. Звездичката е само за окото (CSS съдържание с празен
 * алтернативен текст): екранният четец вече казва „задължително“ от атрибута `required` на полето, а името
 * на полето остава точно етикетът.
 */
function Label({ id, label, required }: { id: string; label: string; required?: boolean }) {
  return (
    <label
      htmlFor={id}
      className={`mb-1 block text-[13px] font-semibold text-ink-2 ${
        required ? "after:ml-0.5 after:text-danger after:content-['*'_/_'']" : ''
      }`}
    >
      {label}
    </label>
  );
}

/** Подсказката или грешката под полето, свързани с него през `aria-describedby`. */
function Describe({ id, hint, error }: { id: string; hint?: ReactNode; error?: string | null }) {
  if (!hint && !error) return null;
  return (
    <p id={`${id}-d`} className={`mt-1 text-[13px] ${error ? 'text-danger' : 'text-ink-3'}`}>
      {error ?? hint}
    </p>
  );
}

const described = (id: string, hint?: ReactNode, error?: string | null) => ({
  'aria-invalid': error ? true : undefined,
  'aria-describedby': hint || error ? `${id}-d` : undefined,
});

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
      <Label id={id} label={label} required={rest.required} />
      <input
        id={id}
        {...described(id, hint, error)}
        className={`${control} h-10 ${error ? 'border-danger' : ''}`}
        {...rest}
      />
      <Describe id={id} hint={hint} error={error} />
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
      <Label id={id} label={label} required={rest.required} />
      <select
        id={id}
        {...described(id, hint, error)}
        className={`${control} h-10 ${error ? 'border-danger' : ''}`}
        {...rest}
      >
        {children}
      </select>
      <Describe id={id} hint={hint} error={error} />
    </div>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className = '',
  ...rest
}: Labelled & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={className}>
      <Label id={id} label={label} required={rest.required} />
      <textarea
        id={id}
        {...described(id, hint, error)}
        className={`${control} min-h-20 py-2 ${error ? 'border-danger' : ''}`}
        {...rest}
      />
      <Describe id={id} hint={hint} error={error} />
    </div>
  );
}

const NEXT: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Един от няколко варианта (тема, език, вид спирка). Като радиобутоните на браузъра: в реда на Tab е само
 * избраният, стрелките сменят избора (WAI-ARIA radiogroup).
 */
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
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // Without a match the first option stays reachable by Tab.
  const focusable = options.some((o) => o.value === value) ? value : options[0]?.value;
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = NEXT[e.key];
    if (!step || options.length === 0) return;
    e.preventDefault();
    const at = Math.max(
      0,
      options.findIndex((o) => o.value === value),
    );
    const to = (at + step + options.length) % options.length;
    const next = options[to];
    if (!next) return;
    onChange(next.value);
    refs.current[to]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      className="inline-flex max-w-full flex-wrap rounded-3xl border border-line-strong bg-panel p-1"
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === focusable ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={`h-8 rounded-full px-3 text-[13px] font-semibold whitespace-nowrap ${
            o.value === value ? 'bg-sky text-on-sky' : 'text-ink-2 hover:bg-road'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
