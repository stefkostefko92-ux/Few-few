// frontend/src/components/QuestionRules.jsx
// 3.19.0 (docs/AUDIT_319_SPEC.md, Д15) — двете Premium правила на въпрос: накъде води всеки отговор и как
// да изглежда писаният отговор. На Free се виждат заключени; записаните стойности не пречат на записа.
import { useEffect, useRef } from "react";
import { GitBranch, ShieldCheck } from "./icons";
import { PremiumBadge } from "./PremiumBadge";
import HelpTip from "./HelpTip";
import { useT } from "../contexts/I18nContext";
import { QUESTION_ERROR_KEYS, branchTargets, choiceOptions, setBranch } from "../utils/formEditor";
import { regexProblem } from "../utils/regexSafety";

function FieldError({ id, code }) {
  const { t } = useT();
  if (!code) return null;
  return <p id={id} role="alert" className="text-xs text-danger mt-1">{t(QUESTION_ERROR_KEYS[code])}</p>;
}

/** „Накъде води всеки отговор“ — само при един избор: при няколко няма един-единствен отговор. */
function BranchRules({ questions, index, onChange, isPremium, errorCode, fieldRef }) {
  const { t } = useT();
  const q = questions[index];
  const options = choiceOptions(q._choicesText);
  const targets = branchTargets(questions, index);
  const errorId = `q${index}-branch-error`;
  if (!options.length) return null;

  return (
    <fieldset className="rounded-lg border border-cs-line p-3 min-w-0">
      <legend className="cs-label text-xs !mb-0 px-1 flex flex-wrap items-center gap-1">
        <GitBranch className="w-3 h-3 text-cs-cyan" aria-hidden="true" /> {t("forms.branch.title")}<HelpTip k="help.forms.qBranch" />
        {!isPremium && <PremiumBadge small />}
      </legend>
      {targets.length === 0 ? (
        <p className="text-xs text-cs-muted">{t("forms.branch.noTargets")}</p>
      ) : (
        <ul className="space-y-2">
          {options.map((choice, k) => {
            // Цел, която вече не е по-долу, не се показва като избрана — при запис отпада.
            const ref = targets.some((x) => x.ref === q.branches?.[choice]) ? q.branches[choice] : "";
            return (
              <li key={choice} className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-3 sm:items-center">
                <span className="text-sm text-cs-text break-words min-w-0">{choice}</span>
                <select
                  ref={k === 0 ? fieldRef : undefined}
                  className="cs-input py-1.5 text-sm disabled:opacity-50"
                  aria-label={t("forms.branch.aria", { choice })}
                  aria-invalid={errorCode ? true : undefined}
                  aria-describedby={errorCode ? errorId : undefined}
                  disabled={!isPremium}
                  value={ref}
                  onChange={(e) => onChange(setBranch(q, choice, e.target.value))}
                >
                  <option value="">{t("forms.branch.next")}</option>
                  {targets.map((x) => (
                    <option key={x.ref} value={x.ref}>{x.number}. {x.label || t("forms.untitledQuestion")}</option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
      )}
      <FieldError id={errorId} code={errorCode} />
    </fieldset>
  );
}

/** Шаблон (регулярен израз) и съобщението, което човекът получава, когато отговорът не съвпада. */
function PatternRule({ question: q, index, onChange, isPremium, errorCode, fieldRef }) {
  const { t } = useT();
  const code = regexProblem(q.validationRegex) || errorCode;
  const errorId = `q${index}-pattern-error`;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block min-w-0">
        <span className="cs-label text-xs flex flex-wrap items-center gap-1">
          <ShieldCheck className="w-3 h-3 text-cs-cyan" aria-hidden="true" /> {t("forms.check.pattern")}<HelpTip k="help.forms.qPattern" />
          {!isPremium && <PremiumBadge small />}
        </span>
        <input
          ref={fieldRef}
          className="cs-input py-1.5 text-sm font-mono disabled:opacity-50"
          dir="ltr" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
          translate="no"
          maxLength={500}
          aria-invalid={code ? true : undefined}
          aria-describedby={code ? errorId : undefined}
          disabled={!isPremium}
          value={q.validationRegex}
          onChange={(e) => onChange({ ...q, validationRegex: e.target.value })}
          placeholder="^[0-9]{17,20}$"
        />
        <FieldError id={errorId} code={code} />
      </label>
      <label className="block min-w-0">
        <span className="cs-label text-xs">{t("forms.check.message")}<HelpTip k="help.forms.qPatternMessage" /></span>
        <input
          className="cs-input py-1.5 text-sm disabled:opacity-50"
          maxLength={500}
          disabled={!isPremium}
          value={q.validationMessage}
          onChange={(e) => onChange({ ...q, validationMessage: e.target.value })}
          placeholder={t("forms.check.messagePh")}
        />
      </label>
    </div>
  );
}

/**
 * @param {object[]} questions  всички въпроси на формата (целите са по-долните)
 * @param {number} index        кой въпрос се редактира
 * @param {(q: object) => void} onChange  новият въпрос
 * @param {string} [errorCode]  код от отказания запис — фокусът отива на полето му
 */
export default function QuestionRules({ questions, index, onChange, isPremium, errorCode }) {
  const fieldRef = useRef(null);
  useEffect(() => { if (errorCode) fieldRef.current?.focus(); }, [errorCode]);
  const q = questions[index];
  if (q.type === "MULTI_SELECT") return null;
  return q.type === "SELECT"
    ? <BranchRules questions={questions} index={index} onChange={onChange} isPremium={isPremium} errorCode={errorCode} fieldRef={fieldRef} />
    : <PatternRule question={q} index={index} onChange={onChange} isPremium={isPremium} errorCode={errorCode} fieldRef={fieldRef} />;
}
