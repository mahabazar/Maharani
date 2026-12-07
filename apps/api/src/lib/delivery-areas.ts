/**
 * Delivery area policy: Gaya, Bihar only.
 *
 * The `pincodes` table decides which pincodes may order. This module is the
 * second line of defence so an admin typo (or a misguided import) can never
 * silently open delivery outside Gaya: a pincode is only accepted when it
 * *also* passes the Gaya checks below.
 *
 * Gaya district pincodes begin with 823 (Bodh Gaya, Delha, Manpur, Tekari,
 * Sherghati, Wazirganj …). Anything else is rejected unless it is explicitly
 * allow-listed here with a written reason.
 */
export const DELIVERY_STATE = 'Bihar';
export const DELIVERY_DISTRICT = 'Gaya';

/** Prefixes that belong to Gaya district. */
const GAYA_PREFIXES = ['823'];

/**
 * Explicit exceptions, only if Gaya ever gains a pincode outside 823xxx.
 * Keep this list empty unless there is a real, verified case — an empty list is
 * the safest default and matches "never expand beyond Gaya".
 */
const ALLOWED_EXCEPTIONS: readonly string[] = [];

export interface AreaCheck {
  ok: boolean;
  reason?: string;
}

export function isGayaPincode(pincode: string): AreaCheck {
  if (!/^[1-9][0-9]{5}$/u.test(pincode)) {
    return { ok: false, reason: 'Enter a valid 6-digit pincode.' };
  }
  if (ALLOWED_EXCEPTIONS.includes(pincode)) return { ok: true };
  if (GAYA_PREFIXES.some((prefix) => pincode.startsWith(prefix))) return { ok: true };
  return {
    ok: false,
    reason: 'Delivery is limited to Gaya, Bihar. This pincode is outside the Gaya area.',
  };
}

/** Human-readable hint used by the admin delivery form. */
export const DELIVERY_AREA_HINT = `Only Gaya district pincodes (823xxx) — delivery never extends beyond Gaya, ${DELIVERY_STATE}.`;
