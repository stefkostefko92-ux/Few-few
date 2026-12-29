// frontend/src/components/AccountErased.jsx
// Екранът след изтриване на акаунта, когато абонамент може да продължава (3.25.1, ТС1.6). Замества
// цялата страница: сесията вече я няма, затова нищо друго на нея не работи, а човекът трябва да
// прочете как се спира таксуването.

/** Какво да прочете човекът: null — няма платен план; непроверено (null/undefined) не значи „няма“. */
export function erasedText(activeSubscriptions, t) {
  if (activeSubscriptions === 0) return null;
  if (activeSubscriptions > 0) return t("privacy.deletedStillBilled");
  return `${t("privacy.deletedUnchecked")} ${t("privacy.subscriptionStays")}`;
}

export default function AccountErased({ text, t }) {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl">
      <div role="status" className="cs-card border border-amber-500/50 bg-amber-500/10">
        <p className="text-cs-text mb-4">{text}</p>
        <a href="/" className="cs-btn-secondary">{t("privacy.goHome")}</a>
      </div>
    </div>
  );
}
