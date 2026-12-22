// backend/src/lib/formDelete.js
// Изтриване на форма с всичко нейно — ЕДНО определение за таблото на сървъра
// (routes/forms.js) и за админ конзолата (routes/adminManage.js, v51). Редът е
// важен: кандидатурите, броячите за охлаждане и въпросите падат преди формата.
import { deleteApplications } from "./applicationDetach.js";

/**
 * @param {{ onlyEmpty?: boolean }} [opts] onlyEmpty — отказ, ако има кандидатура. Броенето е вътре в
 *   транзакцията, след заключен ред на формата: подадена между проверката и изтриването не пада мълчаливо.
 * @returns {Promise<{ deleted: boolean, applications: number }>}
 */
export async function deleteFormCascade(formId, { onlyEmpty = false } = {}) {
  const { count, deleted = true, applications = count } = await deleteApplications({ formId }, {
    async refuse(tx) {
      await tx.$queryRaw`SELECT 1 AS ok FROM "forms" WHERE "id" = ${formId} FOR UPDATE`;
      const waiting = onlyEmpty ? await tx.application.count({ where: { formId } }) : 0;
      return waiting ? { deleted: false, applications: waiting } : null;
    },
    async after(tx) {
      await tx.formCooldown.deleteMany({ where: { formId } });
      await tx.formQuestion.deleteMany({ where: { formId } });
      await tx.form.delete({ where: { id: formId } });
    },
  });
  return { deleted, applications };
}
