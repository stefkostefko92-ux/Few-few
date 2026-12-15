import { cmr } from './cmr.js';
import { driverApp } from './driver-app.js';
import { gps } from './gps.js';
import { invoicing } from './invoicing.js';
import { maintenance } from './maintenance.js';
import { payments } from './payments.js';
import { planning } from './planning.js';
import { presenze } from './presenze.js';
import { tacho } from './tacho.js';
import type { Features } from './types.js';

/** Текстовете на деветте функции, в реда на `FEATURE_IDS` (SPEC инв. 88). */
export const FEATURES: Features = {
  'driver-app': driverApp,
  gps,
  invoicing,
  tacho,
  cmr,
  planning,
  presenze,
  maintenance,
  payments,
};
