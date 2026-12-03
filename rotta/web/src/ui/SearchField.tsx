import { Icon } from './Icon';

/**
 * Търсене в списъка на страницата. Филтрира само заредените редове, без заявка към сървъра;
 * Esc изчиства полето (вграденото поведение на type="search").
 */
export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="relative inline-flex w-full items-center sm:w-64">
      <Icon name="Search" size={18} className="pointer-events-none absolute left-3 text-ink-3" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-full border border-line-strong bg-panel pr-3 pl-9 text-ink placeholder:text-ink-3 focus:border-sky-ink focus:outline-none"
      />
    </label>
  );
}
