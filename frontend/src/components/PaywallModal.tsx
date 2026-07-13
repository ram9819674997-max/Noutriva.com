import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Modal, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  onUpgrade: () => void;
  loading?: boolean;
  reason?: string; // e.g. "Free tier limit reached"
};

const FEATURES = [
  { i: "restaurant" as const, t: "Unlimited AI meal plans", s: "Custom 7-day plans on demand" },
  { i: "sparkles" as const, t: "Unlimited recipes", s: "Personalized recipes for every mood" },
  { i: "camera" as const, t: "Unlimited photo scans", s: "Snap every meal, no cap" },
  { i: "chatbubble-ellipses" as const, t: "Priority AI coach", s: "Faster responses, deeper answers" },
  { i: "people" as const, t: "Family sharing", s: "Share Pro with up to 5 family members" },
];

export function PaywallModal({ visible, onClose, onUpgrade, loading, reason }: Props) {
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.bg}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
            <View style={styles.header}>
              <View style={styles.badge}>
                <Ionicons name="star" size={24} color={colors.accent} />
              </View>
              <Text style={styles.title}>Nutriva Pro</Text>
              <Text style={styles.subtitle}>
                Unlock unlimited AI-powered nutrition tools and share with your family.
              </Text>
              {reason ? <Text style={styles.reason} testID="paywall-reason">{reason}</Text> : null}
            </View>

            <View style={styles.priceCard}>
              <Text style={styles.priceBig}>$9.99</Text>
              <Text style={styles.priceLabel}>for 30 days · cancel anytime</Text>
            </View>

            <View style={{ gap: 12, marginTop: 20 }}>
              {FEATURES.map((f) => (
                <View key={f.t} style={styles.featureRow}>
                  <View style={styles.featureIcon}>
                    <Ionicons name={f.i} size={18} color={colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.featureTitle}>{f.t}</Text>
                    <Text style={styles.featureSub}>{f.s}</Text>
                  </View>
                  <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
                </View>
              ))}
            </View>

            <TouchableOpacity style={styles.cta} onPress={onUpgrade} disabled={loading} testID="paywall-upgrade-btn">
              <Text style={styles.ctaText}>{loading ? "Opening checkout…" : "Upgrade to Pro"}</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={onClose} testID="paywall-close-btn" style={{ alignItems: "center", marginTop: 14 }}>
              <Text style={{ color: colors.textSecondary, fontWeight: "700" }}>Maybe later</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, maxHeight: "90%" },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 999, backgroundColor: colors.border, marginBottom: 10 },
  header: { alignItems: "center", marginTop: 12 },
  badge: { width: 64, height: 64, borderRadius: 999, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 26, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 6, textAlign: "center", paddingHorizontal: 20 },
  reason: { marginTop: 12, backgroundColor: colors.accentSoft, color: colors.accent, fontWeight: "800", fontSize: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  priceCard: { marginTop: 20, alignItems: "center", padding: 20, borderRadius: 20, backgroundColor: colors.black },
  priceBig: { fontSize: 46, fontWeight: "900", color: colors.accent, letterSpacing: -1 },
  priceLabel: { fontSize: 13, color: "rgba(255,255,255,0.7)", fontWeight: "700", marginTop: 4 },
  featureRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  featureIcon: { width: 36, height: 36, borderRadius: 999, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  featureTitle: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  featureSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  cta: { marginTop: 22, backgroundColor: colors.accent, height: 58, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  ctaText: { color: colors.white, fontWeight: "900", fontSize: 17 },
});
