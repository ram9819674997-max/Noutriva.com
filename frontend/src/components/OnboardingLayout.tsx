import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "@/src/theme";

type Props = {
  step: number;
  total: number;
  title: string;
  subtitle?: string;
  onContinue?: () => void | Promise<void>;
  continueLabel?: string;
  continueDisabled?: boolean;
  loading?: boolean;
  children: React.ReactNode;
  hideBack?: boolean;
  hideContinue?: boolean;
  testID?: string;
};

export function OnboardingLayout({
  step,
  total,
  title,
  subtitle,
  onContinue,
  continueLabel = "Continue",
  continueDisabled,
  loading,
  children,
  hideBack,
  hideContinue,
  testID,
}: Props) {
  const router = useRouter();
  const pct = Math.min(1, Math.max(0.02, step / total));
  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]} testID={testID}>
      <View style={styles.headerRow}>
        {!hideBack ? (
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            testID="onboarding-back-btn"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="chevron-back" size={24} color={colors.black} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backBtn} />
        )}
        <View style={styles.progressWrap} testID="onboarding-progress">
          <View style={[styles.progressFill, { width: `${pct * 100}%` }]} />
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title} testID="onboarding-title">
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} testID="onboarding-subtitle">
            {subtitle}
          </Text>
        ) : null}
        <View style={{ marginTop: spacing.xl }}>{children}</View>
      </ScrollView>

      {!hideContinue ? (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[
              styles.cta,
              continueDisabled ? { backgroundColor: "#D0D0D0" } : null,
            ]}
            onPress={onContinue}
            disabled={continueDisabled || loading}
            activeOpacity={0.85}
            testID="onboarding-continue-button"
          >
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.ctaText}>{continueLabel}</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: 12,
  },
  backBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  progressWrap: {
    flex: 1,
    height: 6,
    backgroundColor: "#EFEFEF",
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.black,
    borderRadius: 999,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: 32,
  },
  title: {
    fontSize: 30,
    fontWeight: "900",
    color: colors.textPrimary,
    letterSpacing: -0.6,
    lineHeight: 36,
  },
  subtitle: {
    marginTop: 10,
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: Platform.OS === "ios" ? 8 : 16,
    paddingTop: spacing.sm,
    backgroundColor: colors.bg,
  },
  cta: {
    backgroundColor: colors.black,
    height: 58,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: {
    color: colors.white,
    fontWeight: "800",
    fontSize: 17,
    letterSpacing: 0.2,
  },
});
