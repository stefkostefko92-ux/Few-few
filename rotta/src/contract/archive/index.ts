import type { Block } from '../document.js';
import * as v2026_12 from './v2026-12.js';
import * as v2026_12_2 from './v2026-12-2.js';
import * as v2026_12_3 from './v2026-12-3.js';
import * as v2026_12_4 from './v2026-12-4.js';
import * as v2026_12_5 from './v2026-12-5.js';

/**
 * Приетите по-стари версии на условията и на договора по чл. 28 (SPEC инв. 67): остават достъпни на същия адрес
 * (чл. 10, ал. 3 Дир. 2000/31; т. 1.3 от условията). Текущата версия идва от кода, не от тук.
 */
export const ARCHIVED_CONTRACTS: Readonly<Record<string, { conditions: Block[]; dpa: Block[] }>> = {
  '2026-12': { conditions: v2026_12.CONDITIONS, dpa: v2026_12.DPA },
  '2026-12.2': { conditions: v2026_12_2.CONDITIONS, dpa: v2026_12_2.DPA },
  '2026-12.3': { conditions: v2026_12_3.CONDITIONS, dpa: v2026_12_3.DPA },
  '2026-12.4': { conditions: v2026_12_4.CONDITIONS, dpa: v2026_12_4.DPA },
  '2026-12.5': { conditions: v2026_12_5.CONDITIONS, dpa: v2026_12_5.DPA },
};
