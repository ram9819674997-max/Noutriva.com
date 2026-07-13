/**
 * Unified billing service. Metro picks .native.ts on iOS/Android and
 * .web.ts on web — this file is the shared TYPE contract only.
 *
 * Two flows:
 *   - Native (iOS/Android production/dev build): react-native-iap → server-side
 *     receipt validation at /api/iap/verify.
 *   - Web (and Expo Go): Stripe Checkout via /api/subscription/checkout.
 *
 * IMPORTANT: On Expo Go you CANNOT test native IAP. The billing service
 * detects Expo Go and falls back to Stripe web checkout so the flow still
 * works in the preview environment. Real native IAP requires a dev/prod
 * build with the config plugin applied.
 */

export type UpgradeResult =
  | { ok: true; via: "iap" | "stripe"; message?: string }
  | { ok: false; reason: string };

export type BillingService = {
  /** Kick off the platform-appropriate upgrade flow. */
  upgrade: (opts?: { returnPath?: string }) => Promise<UpgradeResult>;
  /** True if native IAP is available (StoreKit / Play Billing). */
  supportsNativeIAP: boolean;
};
