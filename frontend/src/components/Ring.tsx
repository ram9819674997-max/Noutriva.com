import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { colors } from "@/src/theme";

type RingProps = {
  size: number;
  stroke: number;
  progress: number; // 0 - 1
  color?: string;
  trackColor?: string;
  children?: React.ReactNode;
  testID?: string;
};

export function Ring({
  size,
  stroke,
  progress,
  color = colors.accent,
  trackColor = "#F0F0F0",
  children,
  testID,
}: RingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  const dash = c * p;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }} testID={testID}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={trackColor}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${dash} ${c - dash}`}
          strokeDashoffset={c * 0.25}
          strokeLinecap="round"
        />
      </Svg>
      <View style={{ alignItems: "center", justifyContent: "center" }}>{children}</View>
    </View>
  );
}

type MacroRingProps = {
  label: string;
  value: number;
  goal: number;
  color?: string;
  unit?: string;
};

export function MacroRing({ label, value, goal, color = colors.accent, unit = "g" }: MacroRingProps) {
  const progress = goal > 0 ? value / goal : 0;
  const left = Math.max(0, goal - value);
  return (
    <View style={macroStyles.card}>
      <Ring size={64} stroke={7} progress={progress} color={color}>
        <Text style={macroStyles.left}>{Math.round(left)}</Text>
      </Ring>
      <View style={{ marginTop: 8, alignItems: "center" }}>
        <Text style={macroStyles.value}>
          {Math.round(value)}
          {unit} / {Math.round(goal)}
          {unit}
        </Text>
        <Text style={macroStyles.label}>{label}</Text>
      </View>
    </View>
  );
}

const macroStyles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: 12,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  left: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  value: { fontSize: 12, fontWeight: "700", color: colors.textPrimary },
  label: { fontSize: 11, color: colors.textSecondary, marginTop: 2, textTransform: "uppercase", letterSpacing: 1 },
});
