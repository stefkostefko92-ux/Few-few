"use client";

// Сверка (Прил. № 29, т. 2) — само за управител. Показва се, когато има продажба, спряла по
// време на плащане, или сторно, спряло по време на печата/записа. Решението се взема по
// контролната лента на ФУ: има ли издаден бон или няма. Правилата са на сървъра (lib/reconcile.ts).

import { useCallback, useEffect, useState } from "react";
import { WarningOctagon, CheckCircle, ArrowCounterClockwise } from "@phosphor-icons/react";
import { Modal, Field, apiJson } from "@/components/ui";
import { formatEur } from "@/lib/money";
import { PAYMENT_TYPES, STORNO_REASONS, type StornoReasonKey } from "@/lib/constants";

interface PendingSale {
  id: string;
  unp: string;
  state: "PAYING" | "RECONCILE";
  stale: boolean;
  /** ФУ е започнало бона („печата се“) — дали е излязъл, се вижда само по контролната лента. */
  printing: boolean;
  openedAt: string;
  payingAt: string | null;
  operator: { name: string; operatorCode: number };
  lines: number;
  payment: { type: keyof typeof PAYMENT_TYPES; totalCents: number; paidCard: number } | null;
  fiscalReceiptNo: string | null;
  terminalRef: string | null;
}

interface PendingStorno {
  saleId: string;
  unp: string;
  /** PRINTING — изходът на сторно бона е неизвестен; RECONCILE — бонът е издаден, записът не е. */
  state: "PRINTING" | "RECONCILE";
  stale: boolean;
  at: string;
  reason: StornoReasonKey | null;
  receiptNo: string | null;
  totalCents: number;
  cardCents: number;
}

type Target = { kind: "sale"; item: PendingSale } | { kind: "storno"; item: PendingStorno };

/** Печатът на бона не е започвал (PAYING без маркер) — бон няма, записът е забранен (F1, #553). */
const neverPrinted = (d: PendingSale) => d.state === "PAYING" && !d.fiscalReceiptNo;

export function ReconcilePanel({ onChanged }: { onChanged?: () => void }) {
  const [sales, setSales] = useState<PendingSale[] | null>(null);
  const [stornos, setStornos] = useState<PendingStorno[]>([]);
  const [target, setTarget] = useState<Target | null>(null);
  const [receiptNo, setReceiptNo] = useState("");
  const [reason, setReason] = useState<StornoReasonKey | "">("");
  const [confirmNotPrinted, setConfirmNotPrinted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await apiJson<{ drafts: PendingSale[]; stornos?: PendingStorno[] }>(
        await fetch("/api/sales/reconcile", { cache: "no-store" })
      );
      setSales(r.drafts);
      setStornos(r.stornos ?? []);
    } catch {
      setSales([]); // касиер — няма достъп; панелът просто не се показва
      setStornos([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function open(t: Target) {
    setTarget(t);
    setReceiptNo("");
    setReason("");
    setConfirmNotPrinted(false);
    setError(null);
    setInfo(null);
  }

  async function resolve(action: "record" | "release") {
    if (!target) return;
    setBusy(true);
    setError(null);
    const no = receiptNo.trim() ? { receiptNumber: receiptNo.trim() } : {};
    const body =
      target.kind === "sale"
        ? action === "record"
          ? { draftId: target.item.id, resolution: "record", ...no }
          : { draftId: target.item.id, resolution: "release", ...(target.item.printing ? { confirmNotPrinted } : {}) }
        : action === "record"
          ? { saleId: target.item.saleId, resolution: "storno-record", ...no, ...(reason ? { reason } : {}) }
          : { saleId: target.item.saleId, resolution: "storno-release", confirmNotPrinted };
    try {
      const r = await apiJson<{ manualCardRefund?: boolean }>(
        await fetch("/api/sales/reconcile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      const unp = target.item.unp;
      const refund = r.manualCardRefund ? " Върнете сумата по картата ръчно от терминала." : "";
      setInfo(
        target.kind === "sale"
          ? action === "record"
            ? `Продажба ${unp} е записана по издадения бон.`
            : r.manualCardRefund
              ? `Продажба ${unp} е върната за ново плащане. Картата е таксувана — върнете сумата ръчно от терминала.`
              : `Продажба ${unp} е върната за ново плащане.`
          : action === "record"
            ? `Сторното на ${unp} е записано по издадения сторно бон.${refund}`
            : `Резервацията на сторното на ${unp} е освободена — сторното може да се направи отново.`
      );
      setTarget(null);
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Сверката не успя.");
    } finally {
      setBusy(false);
    }
  }

  if (!sales || (sales.length === 0 && stornos.length === 0 && !info)) return null;

  const confirmBox = (text: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" checked={confirmNotPrinted} onChange={(e) => setConfirmNotPrinted(e.target.checked)} />
      <span>{text}</span>
    </label>
  );
  const receiptField = (label: string) => (
    <Field label={label}>
      <input value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} className="input w-full font-mono" inputMode="numeric" />
    </Field>
  );

  return (
    <section className="card p-5 space-y-3 border border-coral-600/30">
      <div className="flex items-start gap-3">
        <WarningOctagon size={24} weight="duotone" className="text-coral-600 shrink-0" />
        <div>
          <h2 className="font-bold text-lg">Прекъснати плащания и сторна</h2>
          <p className="text-sm text-ink-400">
            Проверете контролната лента на ФУ: ако бонът е издаден — запишете го с номера му; ако няма бон — освободете продажбата.
          </p>
        </div>
      </div>
      {info && <p className="text-sm font-medium text-mint-600">{info}</p>}
      <div className="divide-y divide-ink-800/60">
        {sales.map((d) => (
          <div key={d.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
            <div className="flex-1 min-w-[14rem]">
              <div className="font-semibold tabular-nums selectable">{d.unp}</div>
              <div className="text-ink-400">
                {d.operator.name}, {d.lines} арт.
                {d.payment ? `, ${formatEur(d.payment.totalCents)} ${PAYMENT_TYPES[d.payment.type].toLowerCase()}` : ""}
                {d.printing
                  ? ", бонът е започнал да се печата"
                  : d.fiscalReceiptNo
                    ? `, бон № ${d.fiscalReceiptNo}`
                    : ", печатът не е започвал"}
              </div>
            </div>
            <button
              className="btn-ghost text-sm"
              disabled={!d.stale}
              title={d.stale ? "Сверка" : "Плащането още тече — изчакайте пет минути"}
              onClick={() => open({ kind: "sale", item: d })}
            >
              {d.stale ? "Сверка" : "Плащането тече…"}
            </button>
          </div>
        ))}
        {stornos.map((st) => (
          <div key={st.saleId} className="py-3 flex flex-wrap items-center gap-3 text-sm">
            <div className="flex-1 min-w-[14rem]">
              <div className="font-semibold tabular-nums selectable">Сторно на {st.unp}</div>
              <div className="text-ink-400">
                {formatEur(st.totalCents)}
                {st.reason ? `, ${STORNO_REASONS[st.reason].toLowerCase()}` : ""}
                {st.state === "RECONCILE"
                  ? `, сторно бон${st.receiptNo ? ` № ${st.receiptNo}` : ""} е издаден, записът не е`
                  : ", сторно бонът не е потвърден"}
              </div>
            </div>
            <button
              className="btn-ghost text-sm"
              disabled={!st.stale}
              title={st.stale ? "Сверка" : "Сторното още тече — изчакайте пет минути"}
              onClick={() => open({ kind: "storno", item: st })}
            >
              {st.stale ? "Сверка" : "Сторното тече…"}
            </button>
          </div>
        ))}
      </div>

      <Modal
        open={!!target}
        onClose={() => !busy && setTarget(null)}
        title={target ? (target.kind === "sale" ? `Сверка на ${target.item.unp}` : `Сверка на сторно на ${target.item.unp}`) : ""}
      >
        {target?.kind === "sale" && (
          <div className="space-y-4 text-sm">
            <p className="text-ink-400">
              Операторът е {target.item.operator.name}. {target.item.payment ? `Сума ${formatEur(target.item.payment.totalCents)}.` : ""}{" "}
              {target.item.terminalRef ? "Картата е таксувана." : ""}
            </p>
            {neverPrinted(target.item) ? (
              <p>Печатът на бона не е започвал — бон за тази продажба няма. Върнете я за ново плащане.</p>
            ) : !target.item.fiscalReceiptNo || target.item.fiscalReceiptNo === "(без номер)" || target.item.printing ? (
              receiptField("Номер на издадения бон (от контролната лента)")
            ) : (
              <p>
                ФУ е издало бон № <b className="text-ink-100">{target.item.fiscalReceiptNo}</b>.
              </p>
            )}
            {target.item.printing &&
              confirmBox("Бонът е започнал да се печата. Проверих контролната лента на ФУ — бон за тази продажба няма.")}
            {error && <p className="text-coral-600 font-medium">{error}</p>}
            <div className="grid sm:grid-cols-2 gap-2">
              <button
                className="btn-success h-12"
                disabled={busy || neverPrinted(target.item)}
                title={neverPrinted(target.item) ? "Печатът не е започвал — бон няма" : undefined}
                onClick={() => void resolve("record")}
              >
                <CheckCircle size={18} /> Бонът е издаден — запиши
              </button>
              <button
                className="btn-ghost h-12"
                disabled={
                  busy ||
                  target.item.state === "RECONCILE" ||
                  (target.item.printing ? !confirmNotPrinted : Boolean(target.item.fiscalReceiptNo))
                }
                onClick={() => void resolve("release")}
                title={
                  target.item.printing
                    ? "Първо проверете контролната лента на ФУ"
                    : target.item.state === "RECONCILE" || target.item.fiscalReceiptNo
                      ? "Има издаден бон — продажбата се записва"
                      : undefined
                }
              >
                <ArrowCounterClockwise size={18} /> Няма бон — върни за плащане
              </button>
            </div>
          </div>
        )}
        {target?.kind === "storno" && (
          <div className="space-y-4 text-sm">
            <p className="text-ink-400">
              Сума {formatEur(target.item.totalCents)}.
              {target.item.cardCents > 0 ? " Част е по карта — при запис я върнете ръчно от терминала." : ""}
            </p>
            {target.item.receiptNo ? (
              <p>
                ФУ е издало сторно бон № <b className="text-ink-100">{target.item.receiptNo}</b>.
              </p>
            ) : (
              receiptField("Номер на сторно бона (от контролната лента)")
            )}
            {!target.item.reason && (
              <Field label="Причина за сторно (както е на бона)">
                <select className="input w-full" value={reason} onChange={(e) => setReason(e.target.value as StornoReasonKey | "")}>
                  <option value="">Изберете…</option>
                  {(Object.keys(STORNO_REASONS) as StornoReasonKey[]).map((k) => (
                    <option key={k} value={k}>
                      {STORNO_REASONS[k]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {target.item.state === "PRINTING" &&
              confirmBox("Проверих контролната лента на ФУ — сторно бон за тази продажба няма.")}
            {error && <p className="text-coral-600 font-medium">{error}</p>}
            <div className="grid sm:grid-cols-2 gap-2">
              <button className="btn-success h-12" disabled={busy} onClick={() => void resolve("record")}>
                <CheckCircle size={18} /> Сторно бонът е издаден — запиши
              </button>
              <button
                className="btn-ghost h-12"
                disabled={busy || target.item.state === "RECONCILE" || !confirmNotPrinted}
                title={target.item.state === "RECONCILE" ? "Сторно бонът е издаден — сторното се записва" : "Първо проверете контролната лента на ФУ"}
                onClick={() => void resolve("release")}
              >
                <ArrowCounterClockwise size={18} /> Няма сторно бон — освободи
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
