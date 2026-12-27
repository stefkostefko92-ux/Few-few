// frontend/src/components/LoadFailed.jsx
// „Данните не се заредиха“ + „Опитай пак“ — един вид на всички страници (3.24.1).
//
// Преди провалена заявка изглеждаше като празен списък („Нямаш форми“) или като вечно зареждане:
// човекът създава наново нещо, което вече има. Ползвай `isLoadingError` от useQuery (грешка И няма
// данни): при неуспешно фоново обновяване показаното остава.
import { RefreshCw } from "./icons";
import { useT } from "../contexts/I18nContext";

/** @param {{ onRetry: Function, message?: string, card?: boolean, className?: string }} props `card={false}` — вътре в друга карта */
export default function LoadFailed({ onRetry, message, card = true, className = "" }) {
  const { t } = useT();
  return (
    <div role="alert" className={`${card ? "cs-card text-center py-10 items-center" : "items-start"} flex flex-col gap-3 ${className}`}>
      <p className="text-sm text-danger">{message || t("common.loadFailed")}</p>
      <button type="button" onClick={() => onRetry()} className="cs-btn-secondary cs-btn-sm flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> {t("common.retry")}
      </button>
    </div>
  );
}
