import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Dimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Line, Path, Rect, Circle } from "react-native-svg";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Daily = { day: string; calories: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number; hit_calorie_goal: boolean; hit_protein_goal: boolean };
type Weight = { weight_kg: number; logged_at: string };
type Summary = {
  range_days: number;
  daily: Daily[];
  weights: Weight[];
  averages: { calories: number; protein_g: number };
  streaks: { logging_streak_days: number };
  goals_hit: { calorie_days: number; protein_days: number; logged_days: number; of_days: number };
  cal_goal: number;
  protein_goal: number;
};

const RANGES = [
  { k: 7, l: "7d" },
  { k: 14, l: "14d" },
  { k: 30, l: "30d" },
];

const { width: SCREEN_W } = Dimensions.get("window");
const CHART_W = SCREEN_W - 40; // matches paddingHorizontal 20

export default function ProgressScreen() {
  const router = useRouter();
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (n: number) => {
    setLoading(true);
    try {
      const r = await api.get<Summary>("/progress/summary", { params: { days: n } });
      setData(r.data);
    } catch {}
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(days); }, [days, load]));

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.back} testID="progress-back">
          <Ionicons name="chevron-back" size={22} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Progress</Text>
        <TouchableOpacity onPress={() => router.push("/achievements")} style={styles.back} testID="progress-achievements">
          <Ionicons name="trophy-outline" size={20} color={colors.black} />
        </TouchableOpacity>
      </View>

      <View style={styles.chipRowWrap}>
        <View style={styles.chipRow}>
          {RANGES.map((r) => {
            const active = days === r.k;
            return (
              <TouchableOpacity
                key={r.k}
                onPress={() => setDays(r.k)}
                style={[styles.chip, active && styles.chipActive]}
                testID={`progress-chip-${r.k}`}
              >
                <Text style={[styles.chipLabel, active && { color: colors.white }]}>{r.l}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {loading || !data ? (
          <ActivityIndicator color={colors.black} style={{ marginTop: 40 }} />
        ) : (
          <>
            <View style={styles.statsRow}>
              <StatBox
                icon="flame"
                label="Streak"
                value={`${data.streaks.logging_streak_days} d`}
                testID="stat-streak"
              />
              <StatBox
                icon="restaurant"
                label="Logged"
                value={`${data.goals_hit.logged_days}/${data.goals_hit.of_days}`}
                testID="stat-logged"
              />
              <StatBox
                icon="checkmark-circle"
                label="On target"
                value={`${data.goals_hit.calorie_days}`}
                testID="stat-target"
              />
            </View>

            {/* Calorie trend chart */}
            <View style={styles.card} testID="progress-calorie-chart">
              <Text style={styles.cardTitle}>Calories · last {data.range_days} days</Text>
              <Text style={styles.cardSubtitle}>Avg {data.averages.calories} cal · Goal {data.cal_goal}</Text>
              <CalorieChart daily={data.daily} goal={data.cal_goal} />
            </View>

            {/* Protein bars */}
            <View style={styles.card} testID="progress-protein-chart">
              <Text style={styles.cardTitle}>Protein · last {data.range_days} days</Text>
              <Text style={styles.cardSubtitle}>Avg {data.averages.protein_g}g · Goal {data.protein_goal}g</Text>
              <ProteinBars daily={data.daily} goal={data.protein_goal} />
            </View>

            {/* Weight trend */}
            <View style={styles.card} testID="progress-weight-chart">
              <Text style={styles.cardTitle}>Weight trend</Text>
              {data.weights.length >= 2 ? (
                <>
                  <Text style={styles.cardSubtitle}>
                    {data.weights[0].weight_kg} kg → {data.weights[data.weights.length - 1].weight_kg} kg
                    {"  "}
                    ({(data.weights[data.weights.length - 1].weight_kg - data.weights[0].weight_kg).toFixed(1)} kg)
                  </Text>
                  <WeightLine weights={data.weights} />
                </>
              ) : (
                <Text style={styles.emptyText}>
                  Log your weight regularly (Profile → Log weight) to see your trend line here.
                </Text>
              )}
            </View>

            <View style={{ height: 40 }} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatBox({ icon, label, value, testID }: { icon: any; label: string; value: string; testID?: string }) {
  return (
    <View style={styles.statBox} testID={testID}>
      <View style={styles.statIcon}>
        <Ionicons name={icon} size={18} color={colors.accent} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function CalorieChart({ daily, goal }: { daily: Daily[]; goal: number }) {
  const w = CHART_W - 32;
  const h = 140;
  const maxVal = Math.max(goal, ...daily.map((d) => d.calories)) * 1.15 || 2500;
  const stepX = w / Math.max(1, daily.length - 1);
  const points = daily.map((d, i) => ({
    x: i * stepX,
    y: h - (d.calories / maxVal) * h,
    hit: d.hit_calorie_goal,
    cal: d.calories,
  }));
  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const goalY = h - (goal / maxVal) * h;
  return (
    <View style={{ marginTop: 8 }}>
      <Svg width={w} height={h + 24}>
        {/* goal line */}
        <Line x1={0} y1={goalY} x2={w} y2={goalY} stroke={colors.accent} strokeDasharray="4,4" strokeWidth={1.5} />
        {/* area */}
        <Path d={`${path} L${w},${h} L0,${h} Z`} fill="rgba(255,94,0,0.10)" />
        {/* line */}
        <Path d={path} stroke={colors.accent} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        {points.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={4} fill={p.hit ? colors.accent : colors.textTertiary} />
        ))}
      </Svg>
      <View style={styles.chartXAxis}>
        {daily.map((d, i) => (
          <Text key={d.day} style={styles.chartXLabel}>
            {i === 0 || i === daily.length - 1 || i === Math.floor(daily.length / 2) ? d.day.slice(5) : ""}
          </Text>
        ))}
      </View>
    </View>
  );
}

function ProteinBars({ daily, goal }: { daily: Daily[]; goal: number }) {
  const w = CHART_W - 32;
  const h = 120;
  const maxVal = Math.max(goal, ...daily.map((d) => d.protein_g)) * 1.1 || 200;
  const barW = Math.max(4, w / daily.length - 4);
  return (
    <View style={{ marginTop: 8 }}>
      <Svg width={w} height={h + 20}>
        <Line x1={0} y1={h - (goal / maxVal) * h} x2={w} y2={h - (goal / maxVal) * h} stroke={colors.black} strokeDasharray="3,4" strokeWidth={1} />
        {daily.map((d, i) => {
          const bh = (d.protein_g / maxVal) * h;
          const x = i * (w / daily.length) + 2;
          return (
            <Rect
              key={d.day}
              x={x}
              y={h - bh}
              width={barW}
              height={Math.max(2, bh)}
              rx={3}
              fill={d.hit_protein_goal ? colors.accent : colors.surfaceAlt}
            />
          );
        })}
      </Svg>
    </View>
  );
}

function WeightLine({ weights }: { weights: Weight[] }) {
  const w = CHART_W - 32;
  const h = 140;
  const vals = weights.map((x) => x.weight_kg);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = Math.max(1, max - min);
  const stepX = w / Math.max(1, weights.length - 1);
  const points = weights.map((v, i) => ({
    x: i * stepX,
    y: h - ((v.weight_kg - min) / range) * (h - 20) - 10,
  }));
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <View style={{ marginTop: 8 }}>
      <Svg width={w} height={h}>
        <Path d={path} stroke={colors.black} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        {points.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={4} fill={i === points.length - 1 ? colors.accent : colors.black} />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  back: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.4 },
  chipRowWrap: { height: 56 },
  chipRow: { flexDirection: "row", paddingHorizontal: 20, paddingTop: 4, gap: 8 },
  chip: { paddingHorizontal: 18, height: 36, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  chipActive: { backgroundColor: colors.black, borderColor: colors.black },
  chipLabel: { fontWeight: "800", fontSize: 13, color: colors.textPrimary },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  statsRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  statBox: { flex: 1, backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 14, alignItems: "flex-start" },
  statIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  statValue: { fontSize: 22, fontWeight: "900", color: colors.textPrimary, marginTop: 10, letterSpacing: -0.4 },
  statLabel: { fontSize: 11, fontWeight: "800", color: colors.textSecondary, marginTop: 2, textTransform: "uppercase", letterSpacing: 1 },
  card: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, marginTop: 14 },
  cardTitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  cardSubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2, marginBottom: 8, fontWeight: "700" },
  emptyText: { fontSize: 13, color: colors.textSecondary, marginTop: 8, lineHeight: 20 },
  chartXAxis: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  chartXLabel: { fontSize: 10, color: colors.textTertiary, fontWeight: "700" },
});
