// Инсталирането на ERP-то като приложение (PWA) — чистите решения: кое устройство е, инсталирано ли е вече и
// стъпките за него. Без браузъра: компонентът подава `userAgent`, `maxTouchPoints` и `matchMedia`.
//
// Защо има инструкции: Safari на iPhone/iPad не показва бутон „Инсталирай“ — само ръчното „Aggiungi alla
// schermata Home“. Chrome и Edge имат бутон, но в менюто, където техникът не го търси.

export const PIATTAFORME = ["ios", "android", "desktop"] as const;
export type Piattaforma = (typeof PIATTAFORME)[number];

/** iPadOS 13+ се представя като Mac — различава го докосването. */
export function piattaforma(
  userAgent: string,
  maxTouchPoints: number,
): Piattaforma {
  if (/iPhone|iPad|iPod/.test(userAgent)) return "ios";
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return "ios";
  if (/Android/.test(userAgent)) return "android";
  return "desktop";
}

/** Отворено като инсталирано приложение: в собствен прозорец, или от началния екран на iOS. */
export function installata(s: {
  standalone: boolean;
  iosStandalone?: boolean;
}): boolean {
  return s.standalone || s.iosStandalone === true;
}

export const ISTRUZIONI: Record<
  Piattaforma,
  { titolo: string; passi: string[] }
> = {
  ios: {
    titolo: "iPhone e iPad",
    passi: [
      "Apri il gestionale con Safari: su iPhone e iPad solo Safari installa le app web.",
      "Tocca il pulsante Condividi (il quadrato con la freccia verso l'alto), in basso su iPhone o in alto su iPad.",
      "Scorri e tocca «Aggiungi alla schermata Home», poi «Aggiungi».",
      "Apri ERP Ascensori dall'icona sulla schermata Home: si apre a tutto schermo e accedi una volta.",
    ],
  },
  android: {
    titolo: "Android",
    passi: [
      "Apri il gestionale con Chrome.",
      "Tocca «Installa l'app» in questa pagina, oppure il menu ⋮ in alto a destra e poi «Installa app» o «Aggiungi a schermata Home».",
      "Conferma con «Installa».",
      "Apri ERP Ascensori dall'icona: si apre a tutto schermo, come un'app.",
    ],
  },
  desktop: {
    titolo: "Computer (Chrome o Edge)",
    passi: [
      "Apri il gestionale con Chrome o con Edge.",
      "Clicca «Installa l'app» in questa pagina, oppure l'icona di installazione a destra nella barra degli indirizzi.",
      "Conferma con «Installa»: l'app si apre in una finestra propria e la trovi tra i programmi.",
    ],
  },
};

/** Първо устройството в ръката, после другите — в постоянен ред. */
export function ordineIstruzioni(p: Piattaforma): Piattaforma[] {
  return [p, ...PIATTAFORME.filter((x) => x !== p)];
}
