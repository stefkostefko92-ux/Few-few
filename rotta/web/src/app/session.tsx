import { createContext, useContext, type ReactNode } from 'react';
import type { Me, Role } from '@/api/schemas';

/** Ролите като на сървъра (src/domain/roles.ts): сървърът решава, уебът само крие бутони, които ще бъдат отказани. */
const RANK: Record<Role, number> = {
  OWNER: 6,
  ADMIN: 5,
  MANAGER: 4,
  DISPATCHER: 3,
  DRIVER: 2,
  VIEWER: 1,
  /** Консултантът по заплатите (SPEC инв. 91): под всяка стълба — вижда само Presenze. */
  PAYROLL: 0,
};

/** Консултантът по заплатите: само Presenze, предпочитанията и паролата (сървърът — `payrollScope`). */
export const isPayroll = (me: Me): boolean => me.role === 'PAYROLL' && !me.support;

/** Presenze се вижда при включен модул от MANAGER нагоре и от консултанта (SPEC инв. 91). */
export const seesPresenze = (me: Me): boolean =>
  Boolean(me.company && me.payroll?.enabled) && (isPayroll(me) || can(me, 'MANAGER'));

export function can(me: Me, min: Role): boolean {
  if (!me.role || me.support) return false;
  return RANK[me.role] >= RANK[min];
}

const Ctx = createContext<Me | null>(null);

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <Ctx.Provider value={me}>{children}</Ctx.Provider>;
}

export function useSession(): Me {
  const me = useContext(Ctx);
  if (!me) throw new Error('SessionProvider missing');
  return me;
}
