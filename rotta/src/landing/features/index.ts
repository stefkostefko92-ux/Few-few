import { cmr } from './cmr.js';
import { driverApp } from './driver-app.js';
import { gps } from './gps.js';
import { invoicing } from './invoicing.js';
import { planning } from './planning.js';
import { tacho } from './tacho.js';
import type { Features } from './types.js';

/** Текстовете на шестте функции, в реда на `FEATURE_IDS` (SPEC инв. 88). */
export const FEATURES: Features = {
  'driver-app': driverApp,
  gps,
  invoicing,
  tacho,
  cmr,
  planning,
};
