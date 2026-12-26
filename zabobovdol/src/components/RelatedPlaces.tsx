import Link from "next/link";
import { TelLink } from "@/components/TelLink";
import { displayPhone } from "@/lib/seo-directory";

export type RelatedPlace = { slug: string; name: string; phone: string };
export type HelpfulLink = { href: string; label: string };

/**
 * Краят на страница от справочника: „Още таксита в Бобов дол“ (с телефоните —
 * ако първият не вдига, следващият е на един ред) и 2–3 полезни страници.
 * Без него страницата на услуга беше ~30 думи и с една входяща връзка.
 */
export function RelatedPlaces({
  title,
  base,
  places,
  links,
}: {
  title: string;
  base: "/uslugi" | "/biznes";
  places: RelatedPlace[];
  links: HelpfulLink[];
}) {
  if (places.length === 0 && links.length === 0) return null;
  return (
    <div className="mt-10 space-y-8">
      {places.length > 0 && (
        <section aria-labelledby="oshte-zaglavie">
          <h2 id="oshte-zaglavie" className="text-2xl font-bold text-slate-900">
            {title}
          </h2>
          <ul role="list" className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
            {places.map((p) => {
              const phone = displayPhone(p.phone);
              return (
                <li key={p.slug} className="flex flex-wrap items-center justify-between gap-x-4">
                  <Link href={`${base}/${p.slug}`} className="link-quiet inline-flex min-h-tap items-center text-lg font-medium text-slate-900">
                    {p.name}
                  </Link>
                  {phone && (
                    <TelLink phone={p.phone} className="link inline-flex min-h-tap items-center whitespace-nowrap text-lg tabular-nums">
                      {phone}
                    </TelLink>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {links.length > 0 && (
        <nav aria-labelledby="polezno-zaglavie" className="no-print">
          <h2 id="polezno-zaglavie" className="h-card">
            Може да ви е полезно
          </h2>
          <ul role="list" className="mt-2 flex flex-wrap gap-x-6">
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="link inline-flex min-h-tap items-center text-base">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
