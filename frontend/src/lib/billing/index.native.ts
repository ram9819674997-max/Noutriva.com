// Native billing service (iOS + Android).
// - On Expo Go: react-native-iap is not available — falls back to Stripe web checkout.
// - On a dev/prod build with react-native-iap linked: uses StoreKit / Play Billing +
//   validates the receipt server-side at /api/iap/verify.

import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import api from "@/src/lib/api";
import type { BillingService, UpgradeResult } from "./types";

const IS_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

async function stripeFallback(returnPath?: string): Promise<UpgradeResult> {
  try {
    const r = await api.post("/subscription/checkout", { return_path: returnPath || "/(tabs)/profile" });
    const url: string = r.data.url;
    const session_id: string = r.data.session_id;
    const redirect = Linking.createURL("upgrade-return");
    const result = await WebBrowser.openAuthSessionAsync(url, redirect);
    if (result.type !== "success") return { ok: false, reason: "cancelled" };
    for (let i = 0; i < 6; i++) {
      try {
        const st = await api.get(`/subscription/session/${session_id}`);
        if (st.data.payment_status === "paid") return { ok: true, via: "stripe" };
      } catch {}
      await new Promise((res) => setTimeout(res, 1500));
    }
    return { ok: false, reason: "Payment pending — please refresh." };
  } catch (e: any) {
    return { ok: false, reason: e?.response?.data?.detail || e?.message || "Checkout failed" };
  }
}

async function nativeIapFlow(): Promise<UpgradeResult> {
  // Dynamic import so Metro never touches the native module in Expo Go.
  let RNIap: any;
  try {
    RNIap = require("react-native-iap");
  } catch (e) {
    return { ok: false, reason: "IAP module not linked. Falls back to web." };
  }

  // Fetch product ids from server
  let productId: string;
  try {
    const r = await api.post("/iap/products");
    productId = r.data.products?.[0]?.product_id;
    if (!productId) return { ok: false, reason: "No IAP products configured" };
  } catch (e: any) {
    return { ok: false, reason: e?.message || "Failed to load products" };
  }

  try {
    await RNIap.initConnection();

    // Fetch subscription details from StoreKit / Play Billing
    const subs = await RNIap.getSubscriptions({ skus: [productId] });
    if (!subs || subs.length === 0) {
      return { ok: false, reason: "Product not available on this store" };
    }

    let purchase: any;
    if (Platform.OS === "android") {
      const offer = subs[0]?.subscriptionOfferDetails?.[0];
      purchase = await RNIap.requestSubscription({
        sku: productId,
        subscriptionOffers: offer ? [{ sku: productId, offerToken: offer.offerToken }] : undefined,
      });
    } else {
      purchase = await RNIap.requestSubscription({ sku: productId });
    }

    if (!purchase) return { ok: false, reason: "Purchase not returned" };

    // Server-side receipt validation
    await api.post("/iap/verify", {
      platform: Platform.OS === "ios" ? "ios" : "android",
      product_id: productId,
      transaction_id: purchase.transactionId || purchase.originalTransactionIdentifierIOS,
      purchase_token: purchase.purchaseToken || purchase.purchaseTokenAndroid,
    });

    // Finalize with the store
    try {
      await RNIap.finishTransaction({ purchase, isConsumable: false });
    } catch {}

    return { ok: true, via: "iap" };
  } catch (e: any) {
    const code = e?.code || "";
    if (String(code).includes("USER_CANCELLED") || String(e?.message || "").toLowerCase().includes("cancel")) {
      return { ok: false, reason: "cancelled" };
    }
    return { ok: false, reason: e?.message || "Purchase failed" };
  } finally {
    try {
      const RNIapEnd = require("react-native-iap");
      await RNIapEnd.endConnection();
    } catch {}
  }
}

export const billing: BillingService = {
  supportsNativeIAP: !IS_EXPO_GO,
  async upgrade(opts): Promise<UpgradeResult> {
    if (IS_EXPO_GO) {
      // Native IAP is unavailable in Expo Go — fall back to Stripe web checkout.
      return stripeFallback(opts?.returnPath);
    }
    return nativeIapFlow();
  },
};
