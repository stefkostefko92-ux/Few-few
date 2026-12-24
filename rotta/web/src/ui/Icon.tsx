import { Icons, type IconName } from './icons';

/** Икона от отрязания шрифт Material Symbols — никога SVG (правило на собственика). Декоративна по подразбиране. */
export function Icon({
  name,
  size = 20,
  className = '',
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`icon ${className}`}
      style={{ fontSize: size, width: size, height: size }}
    >
      {Icons[name]}
    </span>
  );
}
