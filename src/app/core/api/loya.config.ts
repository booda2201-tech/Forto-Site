/**
 * Loya API (the subscriptions / loyalty backend behind Forto Pass).
 *
 * The browser calls `loyaApiBaseUrl`. By default that is `/loya`, on the site's own origin, which
 * proxy.conf.json (ng serve) and vercel.json (production) forward to the Loya server
 * (https://alhendalcompany-001-site8.jtempurl.com, the same server the Loya dashboard uses).
 * An absolute URL here works too, as long as the Loya server allows cross-origin requests.
 *
 * While `fortoMerchantId` is null the Forto Pass page makes no Loya calls at all: the plan section
 * says the membership can't be loaded, and sign-in / sign-up stay unavailable.
 */
export const LOYA_CONFIG = {
  loyaApiBaseUrl: '/loya',
  /** Forto's merchant id in Loya (FORTO_MERCHANT_ID): "Forto / فورتو" in GET /api/Merchants. */
  fortoMerchantId: 2 as number | null,
  /**
   * Forto Pass plan. The request form always posts
   * POST /api/user-subscriptions/subscribe/{fortoPlanId} — fixed, not the id of whatever plan loaded.
   */
  fortoPlanId: 2,
  /** Role sent with POST /api/Auth/register for a new customer. */
  customerRole: 'User',
  /** Where the member's JWT is kept in the browser. */
  tokenStorageKey: 'forto.pass.token',
  /** Per request. */
  timeoutMs: 12_000,
} as const;

export function loyaEnabled(): boolean {
  return !!LOYA_CONFIG.loyaApiBaseUrl && LOYA_CONFIG.fortoMerchantId != null;
}

/** `/api/...` on the Loya server. */
export function loyaUrl(path: string): string {
  return `${LOYA_CONFIG.loyaApiBaseUrl}/api/${path.replace(/^\//, '')}`;
}
