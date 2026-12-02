// Предложението на браузъра за инсталиране (`beforeinstallprompt` — Chrome и Edge; Safari го няма). Идва ВЕДНЪЖ при
// зареждане, затова се хваща в корена (`RegistraSw`) и се пази тук, а страницата „Installa l'app“ го ползва, когато
// човекът натисне бутона. Без него остават инструкциите (`pwa.ts`).

import { installata, piattaforma, type Piattaforma } from "@/lib/pwa";

interface EventoInstallazione extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const EVENTO_INSTALLAZIONE = "ea:installazione";

let attesa: EventoInstallazione | null = null;

/** Слуша предложението и инсталирането; връща функцията за спиране. */
export function catturaInstallazione(): () => void {
  const prendi = (e: Event) => {
    // Без мини-лентата на Chrome: бутонът е в страницата, където човекът го търси.
    e.preventDefault();
    attesa = e as EventoInstallazione;
    window.dispatchEvent(new Event(EVENTO_INSTALLAZIONE));
  };
  const fatto = () => {
    attesa = null;
    window.dispatchEvent(new Event(EVENTO_INSTALLAZIONE));
  };
  window.addEventListener("beforeinstallprompt", prendi);
  window.addEventListener("appinstalled", fatto);
  return () => {
    window.removeEventListener("beforeinstallprompt", prendi);
    window.removeEventListener("appinstalled", fatto);
  };
}

export const puoInstallare = (): boolean => attesa !== null;

/** Показва прозореца на браузъра; `true`, ако човекът е приел. */
export async function installa(): Promise<boolean> {
  const e = attesa;
  if (!e) return false;
  await e.prompt();
  const { outcome } = await e.userChoice;
  attesa = null;
  window.dispatchEvent(new Event(EVENTO_INSTALLAZIONE));
  return outcome === "accepted";
}

/** Устройството и дали приложението вече е отворено като инсталирано. */
export function statoDispositivo(): {
  piattaforma: Piattaforma;
  installata: boolean;
} {
  return {
    piattaforma: piattaforma(navigator.userAgent, navigator.maxTouchPoints),
    installata: installata({
      standalone: window.matchMedia("(display-mode: standalone)").matches,
      iosStandalone: (navigator as { standalone?: boolean }).standalone,
    }),
  };
}
