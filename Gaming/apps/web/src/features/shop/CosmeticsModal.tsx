import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { makeCustomCosmeticId, PROFILE_SCOPE, type CosmeticScope, type CosmeticType } from "@aso/shared";
import { AvatarFrame, Badge, Button, Modal } from "../../ui";
import { cosmeticName } from "./cosmeticName";
import { ApiError, api, type CosmeticView } from "../../lib/api";
import { useAuthStore, useCosmeticsModal, useCosmeticsStore, useStoreModal } from "../../lib/store";
import { gameTitle } from "../lobby/games";

const TYPE_ORDER: CosmeticType[] = ["FRAME", "WINFX", "FELT", "CARDBACK", "BOARD", "CUE", "ESTATE"];
/** Типовете с кратко пояснение под заглавието (какво точно купуваш). */
const TYPE_HINT = new Set<CosmeticType>(["FRAME", "WINFX"]);
const VIP_TIERS = ["SILVER", "GOLD", "PLATINUM"];

/** Per-game cosmetics shop (modal). Opened from the lobby tile or in-match via
 *  `useCosmeticsModal`; the same catalog lives in the shop's „Облици“ section. */
export function CosmeticsModal() {
  const { t } = useTranslation();
  const game = useCosmeticsModal((s) => s.game);
  const close = useCosmeticsModal((s) => s.closeCosmetics);
  if (!game) return null;
  const title = gameTitle(t, game);
  return (
    <Modal open onClose={close} title={`${t("cosmetics.title")} · ${title}`}>
      <CosmeticsCatalog game={game} scroll />
    </Modal>
  );
}

/**
 * Каталогът на един обхват (игра или PROFILE): купуване с камъни, слагане,
 * собствена палитра за VIP. Ползват го модалът и магазинът.
 */
export function CosmeticsCatalog({ game, scroll = false }: { game: CosmeticScope; scroll?: boolean }) {
  const { t } = useTranslation();
  const openStore = useStoreModal((s) => s.openStore);
  const setEquipped = useCosmeticsStore((s) => s.setEquipped);
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [items, setItems] = useState<CosmeticView[]>([]);
  const [gems, setGems] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setError(null);
    setLoading(true);
    api
      .cosmetics(game)
      .then((r) => {
        setItems(r.items);
        setGems(r.gems);
      })
      .catch(() => setError(t("shop.error")))
      .finally(() => setLoading(false));
  }, [game, t]);

  async function buy(item: CosmeticView) {
    setBusy(item.id);
    setError(null);
    try {
      const r = await api.buyCosmetic(item.id);
      setGems(r.gems);
      if (user) setUser({ ...user, gems: r.gems });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "insufficient_gems" ? t("cosmetics.needGems") : t("shop.error"));
      setBusy(null);
      return;
    }
    // Покупката е минала: провал при слагането или презареждането не е „Грешка“
    // при купуването — предметът е твой, само го сложи ръчно.
    try {
      // Auto-equip the freshly bought item for immediate gratification.
      const eq = await api.equipCosmetic(item.id);
      setEquipped(eq.equipped);
    } catch {
      setError(t("cosmetics.boughtNotEquipped"));
    }
    try {
      const fresh = await api.cosmetics(game);
      setItems(fresh.items);
    } catch {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, owned: true } : i)));
    } finally {
      setBusy(null);
    }
  }

  async function equip(item: CosmeticView) {
    setBusy(item.id);
    try {
      const eq = await api.equipCosmetic(item.id);
      setEquipped(eq.equipped);
      setItems((prev) =>
        prev.map((c) => ({
          ...c,
          equipped: c.id === item.id ? true : c.type === item.type ? false : c.equipped,
        })),
      );
    } catch {
      setError(t("shop.error"));
    } finally {
      setBusy(null);
    }
  }

  const isVip = !!user && VIP_TIERS.includes(user.vipTier);

  async function equipCustom(type: CosmeticType, a: string, b: string) {
    if (game === PROFILE_SCOPE) return; // собствени палитри има само за масите
    const id = makeCustomCosmeticId(game, type, a, b);
    setBusy(id);
    setError(null);
    try {
      const eq = await api.equipCustomCosmetic(id);
      setEquipped(eq.equipped);
      // A custom palette wins the slot — clear the catalog "equipped" flags.
      setItems((prev) => prev.map((c) => (c.type === type ? { ...c, equipped: false } : c)));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "forbidden" ? t("cosmetics.customVip") : t("shop.error"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{t("cosmetics.subtitle")}</p>
        <button
          type="button"
          onClick={() => openStore("gems")}
          aria-label={t("cosmetics.buyGems")}
          className="flex items-center gap-1 rounded-full border border-brass-400/25 px-2.5 py-1 text-sm text-ink-100 hover:border-brass-300"
        >
          💎 {gems} <span className="text-brass-300" aria-hidden>+</span>
        </button>
      </div>

      {error ? (
        <p role="alert" className="mb-3 rounded-card bg-loss/10 px-3 py-2 text-sm text-loss-ink">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="py-6 text-center text-sm text-ink-muted" role="status">
          {t("common.loading")}
        </p>
      ) : null}

      <div className={scroll ? "max-h-[60vh] overflow-y-auto pr-1" : undefined}>
        {TYPE_ORDER.map((type) => {
          const group = items.filter((i) => i.type === type);
          if (!group.length) return null;
          return (
            <div key={type} className="mb-5">
              <h3 className="mb-1 text-sm font-semibold text-ink-300">{t(`cosmetics.type.${type}`)}</h3>
              {TYPE_HINT.has(type) ? (
                <p className="mb-2 text-xs text-ink-muted">{t(`cosmetics.typeHint.${type}`)}</p>
              ) : null}
              {game !== PROFILE_SCOPE ? (
                <CustomPalette
                  type={type}
                  isVip={isVip}
                  busy={busy}
                  onEquip={(a, b) => equipCustom(type, a, b)}
                  onNeedVip={() => openStore("vip")}
                  t={t}
                />
              ) : null}
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {group.map((item) => (
                  <li key={item.id}>
                    <CosmeticCard
                      item={item}
                      busy={busy === item.id}
                      onBuy={() => buy(item)}
                      onEquip={() => equip(item)}
                      t={t}
                    />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** VIP creative perk: pick two colours and equip a custom palette for a slot. */
function CustomPalette({
  type,
  isVip,
  busy,
  onEquip,
  onNeedVip,
  t,
}: {
  type: CosmeticType;
  isVip: boolean;
  busy: string | null;
  onEquip: (a: string, b: string) => void;
  onNeedVip: () => void;
  t: (k: string) => string;
}) {
  const [a, setA] = useState("#173a63");
  const [b, setB] = useState("#0b0f24");
  const preview =
    type === "BOARD"
      ? undefined
      : type === "CARDBACK"
        ? `linear-gradient(135deg, ${a}, ${b})`
        : `radial-gradient(120% 120% at 40% 20%, ${a}, ${b})`;
  const pending = busy?.includes(".custom-") ?? false;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-card border border-violet-400/25 bg-felt-800/50 p-2.5">
      <span
        className="h-11 w-16 shrink-0 rounded-md border border-brass-400/25"
        style={
          type === "BOARD"
            ? { display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr", overflow: "hidden" }
            : { background: preview }
        }
      >
        {type === "BOARD" ? (
          <>
            <span style={{ background: a }} />
            <span style={{ background: b }} />
            <span style={{ background: b }} />
            <span style={{ background: a }} />
          </>
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-100">
          {t("cosmetics.custom")} <Badge tone="vip">VIP</Badge>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <input type="color" value={a} onChange={(e) => setA(e.target.value)} aria-label={t("cosmetics.colorA")} className="h-6 w-9 cursor-pointer rounded border-0 bg-transparent p-0" />
          <input type="color" value={b} onChange={(e) => setB(e.target.value)} aria-label={t("cosmetics.colorB")} className="h-6 w-9 cursor-pointer rounded border-0 bg-transparent p-0" />
        </div>
      </div>
      <Button
        variant="felt"
        loading={pending}
        onClick={() => (isVip ? onEquip(a, b) : onNeedVip())}
        className="shrink-0"
      >
        {isVip ? t("cosmetics.equip") : `🔒 ${t("cosmetics.vipOnly")}`}
      </Button>
    </div>
  );
}

function Swatch({ item }: { item: CosmeticView }) {
  const { a, b } = item.colors;
  if (item.type === "FRAME") {
    // Рамката около аватар с инициал — както я виждат другите на масата.
    return (
      <span className="grid h-16 w-full place-items-center rounded-md border border-brass-400/15 bg-felt-900/60">
        <AvatarFrame frame={item.id} className="size-11">
          <span className="grid size-full place-items-center rounded-full bg-gradient-to-br from-brass-300 via-brass-400 to-charcoal-900 text-sm font-bold text-charcoal-900">
            А
          </span>
        </AvatarFrame>
      </span>
    );
  }
  if (item.type === "WINFX") {
    // Шепа конфети в цветовете на зарята.
    const bits = [a, b, "#fff3d8", a, b, a, b, "#fff3d8", b];
    return (
      <span className="relative block h-16 w-full overflow-hidden rounded-md border border-brass-400/15 bg-felt-900/70" aria-hidden>
        {bits.map((c, i) => (
          <span
            key={i}
            className="absolute h-3 w-1.5 rounded-[2px]"
            style={{ background: c, left: `${8 + ((i * 37) % 84)}%`, top: `${10 + ((i * 53) % 70)}%`, transform: `rotate(${(i * 47) % 180}deg)` }}
          />
        ))}
      </span>
    );
  }
  if (item.type === "CARDBACK") {
    return (
      <span
        className="grid h-16 w-full place-items-center rounded-md border border-brass-400/40 font-display text-xl text-brass-300"
        style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}
      >
        A
      </span>
    );
  }
  if (item.type === "BOARD") {
    return (
      <span className="grid h-16 w-full grid-cols-2 grid-rows-2 overflow-hidden rounded-md border border-brass-400/20">
        <span style={{ background: a }} />
        <span style={{ background: b }} />
        <span style={{ background: b }} />
        <span style={{ background: a }} />
      </span>
    );
  }
  // FELT
  return (
    <span
      className="block h-16 w-full rounded-md border border-brass-400/20"
      style={{ background: `radial-gradient(120% 120% at 40% 20%, ${a}, ${b})` }}
    />
  );
}

function CosmeticCard({
  item,
  busy,
  onBuy,
  onEquip,
  t,
}: {
  item: CosmeticView;
  busy: boolean;
  onBuy: () => void;
  onEquip: () => void;
  t: (k: string, opts?: Record<string, unknown>) => string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-brass-400/15 bg-felt-800/60 p-2">
      <Swatch item={item} />
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-xs text-ink-100" title={cosmeticName(t, item)}>
          {cosmeticName(t, item)}
        </span>
        {item.vipExclusive ? <Badge tone="vip">VIP</Badge> : null}
      </div>

      {item.equipped ? (
        <Button variant="ghost" disabled className="w-full text-win">
          ✓ {t("cosmetics.equipped")}
        </Button>
      ) : item.owned ? (
        <Button variant="felt" loading={busy} onClick={onEquip} className="w-full">
          {t("cosmetics.equip")}
        </Button>
      ) : item.locked ? (
        <Button variant="ghost" disabled className="w-full">
          🔒 {t("cosmetics.vipOnly")}
        </Button>
      ) : (
        <Button
          loading={busy}
          onClick={onBuy}
          className="w-full"
          aria-label={t("cosmetics.buyLabel", { name: cosmeticName(t, item), price: item.gemPrice })}
        >
          <span aria-hidden>💎</span> {item.gemPrice}
        </Button>
      )}
    </div>
  );
}
