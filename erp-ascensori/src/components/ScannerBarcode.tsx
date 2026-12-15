"use client";

// Баркод на артикул (docs/spec/magazzino-furgone.md, т. 4). Полето работи
// навсякъде: ръчно въвеждане и скенер-клавиатура (пише кода и натиска Enter).
// Камерата е удобство — само където браузърът има `BarcodeDetector`;
// кадрите се четат локално, нищо не излиза от устройството.

import { useEffect, useRef, useState } from "react";
import { IcoBarcode } from "@/components/icone";

interface Rilevatore {
  detect(fonte: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type CostruttoreRilevatore = new (o?: { formats?: string[] }) => Rilevatore;

const FORMATI = ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "qr_code"];

export function ScannerBarcode({
  id,
  etichetta,
  onCodice,
  disabilitato = false,
}: {
  id: string;
  etichetta: string;
  onCodice: (codice: string) => void;
  disabilitato?: boolean;
}) {
  const [valore, setValore] = useState("");
  const [disponibile, setDisponibile] = useState(false);
  const [attiva, setAttiva] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Последният callback, без да рестартира камерата: родителят подава нова
  // функция при всеки рендер.
  const callback = useRef(onCodice);
  useEffect(() => {
    callback.current = onCodice;
  }, [onCodice]);

  // Проверката е след монтиране: на сървъра `window` няма, а различен първи
  // рендер чупи хидратацията.
  useEffect(() => {
    setDisponibile("BarcodeDetector" in window);
  }, []);

  useEffect(() => {
    if (!attiva) return;
    let flusso: MediaStream | null = null;
    let fermo = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const Ctor = (
      window as unknown as { BarcodeDetector: CostruttoreRilevatore }
    ).BarcodeDetector;
    const rilevatore = new Ctor({ formats: FORMATI });
    void (async () => {
      try {
        flusso = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        // Затворено, докато браузърът е питал за разрешение: потокът е дошъл
        // СЛЕД почистването — спира се тук, иначе камерата остава включена.
        if (fermo || !video.current) {
          flusso.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current.srcObject = flusso;
        await video.current.play();
        const giro = async () => {
          if (fermo || !video.current) return;
          const trovati = await rilevatore
            .detect(video.current)
            .catch(() => []);
          if (trovati[0]?.rawValue) {
            setAttiva(false);
            callback.current(trovati[0].rawValue);
            return;
          }
          timer = setTimeout(() => void giro(), 250);
        };
        void giro();
      } catch {
        setErrore(
          "Fotocamera non disponibile: inserire il codice a mano o con il lettore",
        );
        setAttiva(false);
      }
    })();
    return () => {
      fermo = true;
      if (timer) clearTimeout(timer);
      flusso?.getTracks().forEach((t) => t.stop());
    };
  }, [attiva]);

  function invia(e: React.FormEvent) {
    e.preventDefault();
    const v = valore.trim();
    if (!v) return;
    setValore("");
    onCodice(v);
  }

  return (
    <div>
      <form onSubmit={invia} className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor={id}>
            {etichetta}
          </label>
          <input
            id={id}
            className="input"
            value={valore}
            inputMode="text"
            autoComplete="off"
            placeholder="Codice a barre o codice articolo"
            disabled={disabilitato}
            onChange={(e) => setValore(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="btn-secondary h-9 px-3 text-sm"
          disabled={disabilitato}
        >
          Cerca
        </button>
        {disponibile && (
          <button
            type="button"
            className="btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-sm"
            disabled={disabilitato}
            aria-pressed={attiva}
            onClick={() => {
              setErrore(null);
              setAttiva((a) => !a);
            }}
          >
            <IcoBarcode />
            {attiva ? "Chiudi fotocamera" : "Fotocamera"}
          </button>
        )}
      </form>
      {attiva && (
        <video
          ref={video}
          className="mt-3 aspect-video w-full max-w-md rounded-md bg-surface-2"
          muted
          playsInline
          aria-label="Inquadrare il codice a barre"
        />
      )}
      {errore && (
        <p role="alert" className="mt-2 text-xs text-danger-text">
          {errore}
        </p>
      )}
    </div>
  );
}
