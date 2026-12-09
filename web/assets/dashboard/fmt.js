// Dashboard leaf: byte/size formatters.
//
// The arithmetic lives in web/assets/shared/format.js (createFormatters), the
// one implementation the wall, tray and tests all agree on. This leaf only
// binds the dashboard's translation-aware unit table and number formatting to
// it, so charts/modals no longer carry private copies that can drift on the
// 1024-vs-1000 label bug.
import { createFormatters } from '../shared/format.js';
import { num, unit } from './core.js';

const fmt = createFormatters({ unit, num, getUnitBits: () => false });

export const fmtBytes = fmt.fmtBytes;
export const fmtSize = fmt.fmtSize;
export const fmtMB = fmt.fmtMB;
export const fmtGB = fmt.fmtGB;
