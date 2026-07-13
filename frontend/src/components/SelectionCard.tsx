import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "@/src/theme";

type Props = {
  title: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  emoji?: string;
  active?: boolean;
  onPress: () => void;
  testID?: string;
};

export function SelectionCard({ title, subtitle, icon, emoji, active, onPress, testID }: Props) {
  return (
    <TouchableOpacity
      style={[styles.card, active ? styles.cardActive : null]}
      onPress={onPress}
      activeOpacity={0.9}
      testID={testID}
    >
      {emoji ? <Text style={styles.emoji}>{emoji}</Text> : icon ? (
        <View style={styles.iconWrap}>
          <Ionicons name={icon} size={22} color={colors.black} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.radio, active ? styles.radioActive : null]}>
        {active ? <View style={styles.radioDot} /> : null}
      </View>
    </TouchableOpacity>
  );
}

export function ChipToggle({
  label,
  active,
  onPress,
  testID,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[chipStyles.chip, active ? chipStyles.chipActive : null]}
      testID={testID}
    >
      <Text style={[chipStyles.label, active ? chipStyles.labelActive : null]}>{label}</Text>
    </TouchableOpacity>
  );
}

const chipStyles = StyleSheet.create({
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.black,
    borderColor: colors.black,
  },
  label: {
    color: colors.textPrimary,
    fontWeight: "700",
    fontSize: 14,
  },
  labelActive: { color: colors.white },
});

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: 18,
    paddingVertical: 18,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginBottom: 14,
  },
  cardActive: {
    borderColor: colors.black,
    backgroundColor: "#FAFAFA",
  },
  emoji: { fontSize: 26 },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 17, fontWeight: "800", color: colors.textPrimary },
  subtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { borderColor: colors.black, backgroundColor: colors.black },
  radioDot: { width: 8, height: 8, borderRadius: 999, backgroundColor: colors.white },
});
