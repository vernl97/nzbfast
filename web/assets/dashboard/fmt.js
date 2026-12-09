// Dashboard leaf: byte/size formatters.
//
// The arithmetic lives in web/assets/shared/format.js, bound to the
// dashboard's translation-aware number/unit functions by i18n.js. This file
// stays a compatibility surface for callers that historically imported
// fmt* from charts.js/modals.js.
import { fmtBytes, fmtGB, fmtMB, fmtSize } from './i18n.js';

export { fmtBytes, fmtGB, fmtMB, fmtSize };
