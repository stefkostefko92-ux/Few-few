import { logoUrl, type Brand } from '@/api/brand';
import { initials, inkOn } from '@/lib/contrast';

/**
 * Логото на фирмата или кръг с инициалите в цвета ѝ; без цвят — неутрален (SPEC инв. 62). Цветът е само фон:
 * буквите върху него са бели или черни — което дава по-висок контраст.
 */
export function BrandMark({
  brand,
  size = 32,
  alt = '',
}: {
  brand: Brand;
  size?: number;
  alt?: string;
}) {
  const url = logoUrl(brand);
  if (url) {
    return (
      <img
        src={url}
        alt={alt}
        width={size}
        height={size}
        className="shrink-0 rounded-lg object-contain"
        style={{ width: size, height: size }}
      />
    );
  }
  const bg = brand.color;
  return (
    <span
      aria-hidden="true"
      data-testid="brand-initials"
      className={`grid shrink-0 place-items-center rounded-full font-bold ${bg ? '' : 'bg-road text-ink-2'}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.4),
        ...(bg ? { background: bg, color: inkOn(bg) } : {}),
      }}
    >
      {initials(brand.name)}
    </span>
  );
}
