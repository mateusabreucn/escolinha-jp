import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * The public site's content (M9-D13): texts, photos, races, partners and the images behind them.
 * Management and admin only; coaches, athletes and guardians have no "Site" entry.
 */
export const sitePolicy = definePolicy('site', {
  manage: isStaff,
});
