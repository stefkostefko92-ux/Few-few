---
name: gsap
description: GSAP анимации в уеб — tween-ове и easing, timelines, ScrollTrigger, плъгини (Flip, SplitText, Draggable, Observer), помощни функции, React, Vue и Svelte, производителност — осем справки от официалните умения на GreenSock. Ползвай при „GSAP“, „ScrollTrigger“, „scroll анимация“, „pin на секция“, „анимирай заглавието буква по буква“, „timeline на hero-то“ или „анимацията насича при скрол“. Различно от motion-a11y (достъпност на движението) и animacia (видео клип). GSAP web animation.
license: MIT — пълният текст е в LICENSE (Copyright (c) 2026 GreenSock); промените от Carbon Stealth VCC са в бележката по-долу
---

> **Външно умение, проверено и адаптирано.** Източник: `greensock/gsap-skills` @ `aed9cfd32777`, осемте `skills/*/SKILL.md`,
> вписани по изрично „да“ на собственика (28.12.2026). **Променени от Carbon Stealth VCC:** махнати са DrawSVG, MorphSVG,
> MotionPathHelper и примерите за SVG (правило „никога SVG“), налагането на GSAP като избор по подразбиране, инсталационните
> редове, препратките към невнесени примери и рекламата; поправени са ред с несъществуващо `Max.max`, липсващ
> `scrub: true`, препратките между осемте справки, обърнатата посока на `refreshPriority`, подразбиращите се стойности
> на `Flip` (`scale`) и `Observer` (`type`), двоен `type Plugins` и пример с `clearProps` (сверени с `gsap` 3.15.1). Не са взети
> `AGENTS.md`, symlink-овете, `examples/`, `assets/` и конфигурациите на чужди редактори.
> Не е свързано с GreenSock или Webflow и не е одобрено от тях; имената са на притежателите им.
> Предимство имат: думите на собственика → доктрината (`agent-doctrine`) → нашите предпазители по-долу → справките.

Собственик = агентът **Дизайнера**.

## Наши предпазители (имат предимство пред справките)

1. **Никога SVG.** Графиката е canvas, WebGL или растер. Пример, който анимира SVG елемент или път, не се прилага.
2. **Достъпност.** `prefers-reduced-motion` е задължителен (`gsap.matchMedia()`), без стробоскоп и най-много 3 мигания в
   секунда; за сериозните сайтове (zabobovdol, medqr) — умението `motion-a11y`.
3. **Без CDN.** `gsap` идва от npm на самия продукт и влиза в билда; страницата не тегли код отвън.
4. **Лицензът на библиотеката не е MIT.** MIT покрива само тези справки. Пакетът `gsap` е под „Standard no charge license“:
   безплатен и за търговска употреба, но забранен в инструменти, с които потребители правят анимации визуално без код и
   които конкурират Webflow — за такъв продукт „да“ на собственика не стига: трябва предварително писмено съгласие от
   Webflow (или друга библиотека). Бележките за авторство в пакета не се махат. Условията може да се менят — прочети ги:
   https://gsap.com/community/standard-license/
5. **Изборът на библиотека е на продукта.** Има ли вече друга (Motion, CSS) — тя остава.
6. **Мери.** Анимират се `transform` и `opacity`; резултатът се проверява с числа (умение `web-vitals`, агентът Скоростника).

## Справки (чети само нужната)

| Файл | Кога |
|---|---|
| `references/core.md` | `gsap.to/from/fromTo`, easing, stagger, `matchMedia` |
| `references/timeline.md` | поредица от стъпки, позиции, вложени timelines |
| `references/scrolltrigger.md` | анимация по скрол, `pin`, `scrub`, хоризонтален скрол |
| `references/plugins.md` | Flip, Draggable, Observer, ScrollSmoother, SplitText, easing и физика |
| `references/utils.md` | `gsap.utils`: clamp, mapRange, random, snap, toArray |
| `references/react.md` | `useGSAP`, почистване, SSR в Next.js |
| `references/frameworks.md` | Vue, Nuxt, Svelte |
| `references/performance.md` | защо насича и как се поправя |
