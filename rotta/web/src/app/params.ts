import { useParams } from 'react-router';

/** Id, безопасно за сегмент от адреса на заявка: букви, цифри, „-“ и „_“ (id-тата на сървъра са UUID). */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface IdParam {
  /** Id-то от пътя или null, ако го няма или не е безопасно. */
  readonly id: string | null;
  /** В пътя има id, но не е безопасно — страницата показва „не е намерено“, без заявка. */
  readonly invalid: boolean;
}

/**
 * Id от пътя на страницата, преди да влезе в адреса на заявка. React Router декодира `%2F`, `%3F` и `%23` в
 * параметрите, затова линк като `/viaggi/..%2Fmembers` би пратил сесията на колегата към друг маршрут
 * (client-side path traversal). Невалидното id не стига до API-то.
 */
export function useIdParam(name: string): IdParam {
  const raw = useParams()[name];
  if (raw === undefined || raw === '') return { id: null, invalid: false };
  return SAFE_ID.test(raw) ? { id: raw, invalid: false } : { id: null, invalid: true };
}
