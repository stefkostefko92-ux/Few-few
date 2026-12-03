"use client";

// Странична навигация — групи по функционалните области от документацията.
// Ролевото скриване тук е само UX: сървърът проверява на всяка заявка.
//
// ПОД `lg` МЕНЮТО Е ЧЕКМЕДЖЕ, НЕ КОЛОНА. Дотогава беше постоянно отворено и на
// телефон взимаше 60 % от ширината: заглавията се пренасяха на три реда,
// бутоните се режеха отгоре и отдолу, таблицата — насред думата. Точно на
// телефона работи техникът, който сканира QR стикера пред машинното помещение.
// Мобилният E2E тест не го хвана, защото гледаше само за хоризонтален скрол —
// а съдържанието не се скролваше, то се РЕЖЕШЕ.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SquaresFour,
  Elevator,
  Buildings,
  UserGear,
  Users,
  Truck,
  Van,
  HardHat,
  UsersThree,
  Package,
  ArrowsLeftRight,
  FileText,
  Handshake,
  Wrench,
  Receipt,
  FileArrowDown,
  FileArrowUp,
  Files,
  ShieldCheck,
  ChartLineUp,
  Coins,
  Archive,
  PlugsConnected,
  QrCode,
  UserCircle,
  UserFocus,
  ClockCounterClockwise,
  Gear,
  Moon,
  Sun,
  SignOut,
  LockKey,
  CalendarCheck,
  CalendarBlank,
  List,
  X,
  SlidersHorizontal,
  House,
  PhoneCall,
  Siren,
  Path,
  SealWarning,
  Pulse,
  ListChecks,
  Stack,
  TrendUp,
  Factory,
  ShoppingCart,
  Bank,
  PaperPlaneRight,
} from "@phosphor-icons/react";
import { DIM } from "@/components/icone";
import { haPermesso, type Ruolo, RUOLO_LABEL, isRuolo } from "@/lib/roles";
import { apiFetch } from "@/lib/fetch-client";
import { statoDispositivo } from "@/lib/pwa-browser";

interface Voce {
  href: string;
  label: string;
  icona: React.ReactNode;
  minimo?: Ruolo;
  /** Само за това ниво (клиентът има СВОЯ страница, не подмножество). */
  solo?: Ruolo;
}

interface Gruppo {
  label: string | null;
  voci: Voce[];
}

const GRUPPI: Gruppo[] = [
  {
    label: null,
    voci: [
      {
        href: "/area-cliente",
        label: "Area cliente",
        icona: <House size={DIM.navigazione} />,
        solo: "CLIENTE",
      },
      {
        href: "/dashboard",
        label: "Dashboard",
        icona: <SquaresFour size={DIM.navigazione} />,
      },
    ],
  },
  {
    // Първата група след таблото: повикването е това, което не чака.
    label: "Pronto intervento",
    voci: [
      {
        href: "/chiamate",
        label: "Chiamate",
        icona: <PhoneCall size={DIM.navigazione} />,
      },
      {
        href: "/reperibilita",
        label: "Reperibilità",
        icona: <Siren size={DIM.navigazione} />,
      },
      {
        href: "/guasti",
        label: "Guasti ricorrenti",
        icona: <Pulse size={DIM.navigazione} />,
      },
    ],
  },
  {
    label: "Anagrafiche",
    voci: [
      {
        href: "/impianti",
        label: "Impianti",
        icona: <Elevator size={DIM.navigazione} />,
      },
      {
        href: "/scadenze",
        label: "Scadenze",
        icona: <CalendarCheck size={DIM.navigazione} />,
      },
      {
        href: "/verifiche-periodiche",
        label: "Verifiche periodiche",
        icona: <ListChecks size={DIM.navigazione} />,
      },
      {
        href: "/prescrizioni",
        label: "Prescrizioni",
        icona: <SealWarning size={DIM.navigazione} />,
      },
      {
        href: "/condomini",
        label: "Condomìni",
        icona: <Buildings size={DIM.navigazione} />,
      },
      {
        href: "/amministratori",
        label: "Amministratori",
        icona: <UserGear size={DIM.navigazione} />,
      },
      {
        href: "/dipendenti",
        label: "Dipendenti",
        icona: <Users size={DIM.navigazione} />,
      },
      {
        href: "/automezzi",
        label: "Automezzi",
        icona: <Truck size={DIM.navigazione} />,
      },
      {
        href: "/cottimisti",
        label: "Cottimisti",
        icona: <HardHat size={DIM.navigazione} />,
      },
      {
        href: "/squadre",
        label: "Squadre",
        icona: <UsersThree size={DIM.navigazione} />,
      },
    ],
  },
  {
    label: "Magazzino",
    voci: [
      {
        href: "/magazzino",
        label: "Articoli",
        icona: <Package size={DIM.navigazione} />,
      },
      {
        href: "/movimenti",
        label: "Movimenti",
        icona: <ArrowsLeftRight size={DIM.navigazione} />,
      },
      {
        href: "/furgoni",
        label: "Furgoni",
        icona: <Truck size={DIM.navigazione} />,
        minimo: "OPERATORE",
      },
      {
        href: "/il-mio-furgone",
        label: "Il mio furgone",
        icona: <Van size={DIM.navigazione} />,
        minimo: "TECNICO",
      },
      {
        href: "/ordini-fornitore",
        label: "Ordini a fornitore",
        icona: <ShoppingCart size={DIM.navigazione} />,
      },
      {
        href: "/fornitori",
        label: "Fornitori",
        icona: <Factory size={DIM.navigazione} />,
      },
    ],
  },
  {
    label: "Commesse",
    voci: [
      {
        href: "/contratti",
        label: "Contratti",
        icona: <Handshake size={DIM.navigazione} />,
      },
      {
        href: "/contratti/istat",
        label: "Adeguamento ISTAT",
        icona: <TrendUp size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/preventivi",
        label: "Preventivi",
        icona: <FileText size={DIM.navigazione} />,
      },
      {
        href: "/ordini",
        label: "Ordini di lavoro",
        icona: <Wrench size={DIM.navigazione} />,
        minimo: "TECNICO",
      },
      {
        href: "/giri",
        label: "Giri di manutenzione",
        icona: <Path size={DIM.navigazione} />,
        minimo: "TECNICO",
      },
      {
        href: "/impianti/etichette",
        label: "Etichette QR",
        icona: <QrCode size={DIM.navigazione} />,
        minimo: "TECNICO",
      },
    ],
  },
  {
    label: "Documentale",
    voci: [
      {
        href: "/fatture",
        label: "Fatture",
        icona: <Receipt size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/fatture/emissione",
        label: "Emissione fatture",
        icona: <Stack size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/fatture/sdi",
        label: "Fattura elettronica",
        icona: <PaperPlaneRight size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/incassi/riba",
        label: "Ricevute bancarie",
        icona: <Bank size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/ddt",
        label: "DDT",
        icona: <FileArrowDown size={DIM.navigazione} />,
      },
      {
        href: "/documenti",
        label: "Documenti",
        icona: <Files size={DIM.navigazione} />,
      },
      {
        href: "/calendario",
        label: "Calendario",
        icona: <CalendarBlank size={DIM.navigazione} />,
        minimo: "TECNICO",
      },
      {
        href: "/scadenzario",
        label: "Scadenzario",
        icona: <Coins size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/conservazione",
        label: "Conservazione",
        icona: <Archive size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
      {
        href: "/redditivita",
        label: "Redditività",
        icona: <ChartLineUp size={DIM.navigazione} />,
        minimo: "DIREZIONE",
      },
    ],
  },
  {
    label: "Sistema",
    voci: [
      {
        href: "/amministrazione",
        label: "Amministrazione",
        icona: <SlidersHorizontal size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/utenti",
        label: "Utenti",
        icona: <UserCircle size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/importa",
        label: "Importa dati",
        icona: <FileArrowUp size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/audit",
        label: "Registro operazioni",
        icona: <ClockCounterClockwise size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/impostazioni",
        label: "Dati aziendali",
        icona: <Gear size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/impostazioni/documenti",
        label: "Modello documenti",
        icona: <FileText size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/integrazioni",
        label: "Integrazioni",
        icona: <PlugsConnected size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/privacy",
        label: "Diritti privacy",
        icona: <UserFocus size={DIM.navigazione} />,
        minimo: "ADMIN",
      },
      {
        href: "/aziende",
        label: "Aziende",
        icona: <ShieldCheck size={DIM.navigazione} />,
        minimo: "MASTER",
      },
    ],
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [utente, setUtente] = useState<{ nome: string; ruolo: Ruolo } | null>(
    null,
  );
  const [scuro, setScuro] = useState(false);
  // „Installa l'app“ — само докато приложението не е отворено като инсталирано.
  const [daInstallare, setDaInstallare] = useState(false);
  useEffect(() => setDaInstallare(!statoDispositivo().installata), []);
  /** Само под `lg`: отворено ли е чекмеджето. Над `lg` менюто е винаги видимо. */
  const [aperto, setAperto] = useState(false);
  const bottoneMenu = useRef<HTMLButtonElement>(null);
  const bottoneChiudi = useRef<HTMLButtonElement>(null);
  const eraAperto = useRef(false);

  // Навигацията затваря чекмеджето: иначе новата страница се отваря ПОД него
  // и техникът не вижда, че е стигнал. И активната връзка се показва: менюто
  // е по-дълго от екрана, а „Integrazioni" стои под сгъвката — без това човек
  // не вижда къде е.
  useEffect(() => {
    setAperto(false);
    document
      .querySelector('#navigazione-principale [aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  // Фокусът влиза в чекмеджето и се връща на бутона, който го е отворил
  // (WCAG 2.4.3). Escape го затваря (2.1.2 — никакъв капан за клавиатурата).
  useEffect(() => {
    if (aperto) {
      bottoneChiudi.current?.focus();
      const tasto = (e: KeyboardEvent) => {
        if (e.key === "Escape") setAperto(false);
      };
      window.addEventListener("keydown", tasto);
      eraAperto.current = true;
      return () => window.removeEventListener("keydown", tasto);
    }
    if (eraAperto.current) {
      eraAperto.current = false;
      bottoneMenu.current?.focus();
    }
  }, [aperto]);

  useEffect(() => {
    setScuro(document.documentElement.classList.contains("dark"));
    void apiFetch<{ nome: string; ruolo: string; mfaRichiesto?: boolean }>(
      "/api/me",
    ).then((r) => {
      const d = r.ok ? r.dati : null;
      if (d && isRuolo(d.ruolo)) setUtente({ nome: d.nome, ruolo: d.ruolo });
      // Дължимият втори фактор не е подсказка: докато не е включен, всички
      // маршрути с роля отказват. Водим човека там, където може да го включи,
      // вместо да го оставим сред страници, които дават само грешки.
      if (d?.mfaRichiesto && window.location.pathname !== "/sicurezza")
        router.replace("/sicurezza");
    });
  }, [router]);

  function cambiaTema() {
    const nuovo = !scuro;
    setScuro(nuovo);
    document.documentElement.classList.toggle("dark", nuovo);
    try {
      localStorage.setItem("ea:tema", nuovo ? "dark" : "light");
    } catch {}
  }

  async function esci() {
    // Без проверка неуспешният изход (мрежа, 5xx) водеше към входа, а сесията
    // оставаше жива — на споделен компютър следващият влизаше като предишния.
    try {
      const r = await fetch("/api/auth/logout", { method: "POST" });
      if (!r.ok && r.status !== 401) throw new Error(String(r.status));
    } catch {
      window.alert("Uscita non riuscita: riprovare.");
      return;
    }
    router.push("/login");
    router.refresh();
  }

  const ruolo = utente?.ruolo;

  // Активна е НАЙ-ДЪЛГАТА съвпадаща връзка: иначе на /impostazioni/documenti
  // светеха и „Dati aziendali", и „Modello documenti".
  const voceAttiva = GRUPPI.flatMap((g) => g.voci)
    .map((v) => v.href)
    .filter((h) => pathname === h || pathname.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <>
      {/* Горна лента — само под `lg`. Фиксирана, защото главното съдържание е
          това, което се скролва (`main`), не документът. */}
      <header className="vetro fixed inset-x-0 top-0 z-20 flex h-14 items-center gap-2 border-b px-2 lg:hidden">
        <button
          ref={bottoneMenu}
          type="button"
          className="btn-ghost h-11 w-11 px-0"
          aria-label="Apri il menu"
          aria-expanded={aperto}
          aria-controls="navigazione-principale"
          onClick={() => setAperto(true)}
        >
          <List size={DIM.navigazione} aria-hidden />
        </button>
        <Marchio />
      </header>

      {/* Фонът затваря чекмеджето при докосване извън него. За екранния четец
          е без значение (`aria-hidden`) — там затварянето е с бутона или Esc. */}
      {aperto && (
        <div
          className="fixed inset-0 z-30 bg-[var(--velo)] lg:hidden"
          aria-hidden
          onClick={() => setAperto(false)}
        />
      )}

      {/* `invisible` при затворено: не само плъзга менюто извън екрана, а го
          маха и от реда на табулация и от дървото за достъпност — иначе
          клавиатурата минава през трийсет невидими връзки. */}
      <aside
        id="navigazione-principale"
        aria-label="Navigazione principale"
        className={`vetro fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col border-r transition-transform duration-200 motion-reduce:transition-none lg:static lg:z-auto lg:m-3 lg:h-[calc(100vh-1.5rem)] lg:w-60 lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:rounded-2xl lg:border lg:visible ${
          aperto ? "translate-x-0" : "invisible -translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 px-4 py-4">
          <Marchio />
          <button
            ref={bottoneChiudi}
            type="button"
            className="btn-ghost ml-auto h-11 w-11 px-0 lg:hidden"
            aria-label="Chiudi il menu"
            onClick={() => setAperto(false)}
          >
            <X size={DIM.navigazione} aria-hidden />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {GRUPPI.map((g, i) => {
            const visibili = g.voci.filter(
              // Без изрично ниво — OPERATORE: всички вътрешни API-та отказват
              // CLIENTE, тоест връзка за него води само до грешки.
              (v) =>
                ruolo &&
                (v.solo
                  ? ruolo === v.solo
                  : haPermesso(ruolo, v.minimo ?? "OPERATORE")),
            );
            if (visibili.length === 0) return null;
            return (
              <div key={i}>
                {g.label && (
                  <div className="mb-1 mt-5 px-3 text-[11px] font-medium uppercase tracking-wider text-text-3">
                    {g.label}
                  </div>
                )}
                {visibili.map((v) => {
                  const attiva = v.href === voceAttiva;
                  return (
                    <Link
                      key={v.href}
                      href={v.href}
                      onClick={() => setAperto(false)}
                      aria-current={attiva ? "page" : undefined}
                      className={`relative mb-0.5 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-150 ${
                        attiva
                          ? "bg-surface font-medium text-accent-text shadow-sm before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent"
                          : "text-text-2 hover:bg-[var(--vetro-hover)] hover:text-text-1"
                      }`}
                    >
                      {v.icona}
                      {v.label}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-[var(--vetro-bordo)] p-3">
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-text-1">
                {utente?.nome ?? "…"}
              </div>
              <div className="text-[11px] text-text-3">
                {ruolo ? RUOLO_LABEL[ruolo] : ""}
              </div>
            </div>
            <button
              className="btn-ghost h-8 w-8 px-0"
              onClick={cambiaTema}
              aria-label={scuro ? "Tema chiaro" : "Tema scuro"}
              title={scuro ? "Tema chiaro" : "Tema scuro"}
            >
              {scuro ? <Sun size={DIM.bottone} /> : <Moon size={DIM.bottone} />}
            </button>
          </div>
          <div className="flex gap-2">
            <Link
              href="/sicurezza"
              className="btn-secondary h-8 flex-1 text-xs"
              aria-current={pathname === "/sicurezza" ? "page" : undefined}
              onClick={() => setAperto(false)}
            >
              <LockKey size={DIM.bottone} /> Sicurezza
            </Link>
            <button
              className="btn-secondary h-8 flex-1 text-xs"
              onClick={() => void esci()}
            >
              <SignOut size={DIM.bottone} /> Esci
            </button>
          </div>
          {daInstallare && (
            <Link
              href="/installa"
              className="btn-ghost mt-2 h-8 w-full text-xs"
              onClick={() => setAperto(false)}
            >
              Installa l&apos;app
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}

/** Знакът и името — един компонент, защото стоят на две места. */
function Marchio() {
  return (
    <div className="flex items-center gap-2.5">
      {/* Същият знак като иконата в раздела на браузъра — една марка, не две. */}
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent bg-[image:var(--lustro)] text-text-inverse shadow-[inset_0_1px_0_oklch(100%_0_0/0.25),0_6px_14px_-6px_var(--bagliore-accento)]">
        <Elevator size={DIM.navigazione} weight="light" aria-hidden />
      </div>
      <div>
        <div className="text-sm font-semibold leading-4 text-text-1">
          ERP Ascensori
        </div>
        <div className="text-[11px] text-text-3">Enterprise</div>
      </div>
    </div>
  );
}
