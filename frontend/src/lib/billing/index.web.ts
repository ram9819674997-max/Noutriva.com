// Web fallback: uses Stripe hosted checkout via our backend.
import api from "@/src/lib/api";
import type { BillingService, UpgradeResult } from "./types";

export const billing: BillingService = {
  supportsNativeIAP: false,
  async upgrade(opts): Promise<UpgradeResult> {
    try {
      const r = await api.post("/subscription/checkout", { return_path: opts?.returnPath || "/(tabs)/profile" });
      const url: string = r.data.url;
      if (typeof window !== "undefined") window.location.href = url;
      return { ok: true, via: "stripe" };
    } catch (e: any) {
      return { ok: false, reason: e?.response?.data?.detail || e?.message || "Checkout failed" };
    }
  },
};
