import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useFocusEffect } from "expo-router";
import { Ring, MacroRing } from "@/src/components/Ring";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";

type Totals = { calories: number; protein_g: number; carbs_g: number; fat_g: number };
type Goals = Totals;
type Summary = { day: string; totals: Totals; goals: Goals; water_ml: number; water_goal_ml: number };
type Meal = {
  meal_id: string;
  title: string;
  meal_type: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  image_base64?: string;
  logged_at: string;
};

export default function Home() {
  const { user } = useAuth();
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sum, ml] = await Promise.all([api.get("/nutrition/today"), api.get("/meals/list", { params: { limit: 8 } })]);
      setSummary(sum.data);
      setMeals(ml.data.meals || []);
    } catch (e) {
      console.log("home load err", e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const s = summary;
  const calLeft = s ? Math.max(0, Math.round(s.goals.calories - s.totals.calories)) : 0;
  const calProgress = s && s.goals.calories > 0 ? s.totals.calories / s.goals.calories : 0;
  const waterProgress = s && s.water_goal_ml > 0 ? s.water_ml / s.water_goal_ml : 0;

  const addWater = async (ml: number) => {
    try {
      const r = await api.post("/water/log", { ml });
      if (s) setSummary({ ...s, water_ml: r.data.total_ml });
    } catch {}
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.black} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.hello}>Hi{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</Text>
            <Text style={styles.today}>Today · {new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</Text>
          </View>
          <TouchableOpacity onPress={() => router.push("/(tabs)/profile")} style={styles.avatar} testID="home-avatar-btn">
            {user?.picture ? (
              <Image source={{ uri: user.picture }} style={{ width: 40, height: 40, borderRadius: 999 }} />
            ) : (
              <Text style={styles.avatarText}>{(user?.name || user?.email || "U").slice(0, 1).toUpperCase()}</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Calorie hero */}
        <View style={styles.hero} testID="home-calorie-card">
          <Ring size={200} stroke={16} progress={calProgress} color={colors.accent} trackColor="#F0F0F0">
            <Text style={styles.calLeft}>{calLeft}</Text>
            <Text style={styles.calLabel}>Calories left</Text>
          </Ring>
          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Ionicons name="flame" size={16} color={colors.accent} />
              <Text style={styles.heroStatText}>Eaten {Math.round(s?.totals.calories || 0)}</Text>
            </View>
            <View style={styles.heroStat}>
              <Ionicons name="flag" size={16} color={colors.black} />
              <Text style={styles.heroStatText}>Goal {Math.round(s?.goals.calories || 0)}</Text>
            </View>
          </View>
        </View>

        {/* Macros */}
        <View style={styles.macrosRow}>
          <MacroRing label="Protein" value={s?.totals.protein_g || 0} goal={s?.goals.protein_g || 1} color={colors.accent} />
          <View style={{ width: 10 }} />
          <MacroRing label="Carbs" value={s?.totals.carbs_g || 0} goal={s?.goals.carbs_g || 1} color={colors.black} />
          <View style={{ width: 10 }} />
          <MacroRing label="Fat" value={s?.totals.fat_g || 0} goal={s?.goals.fat_g || 1} color={colors.textSecondary} />
        </View>

        {/* Water card */}
        <View style={styles.card} testID="home-water-card">
          <View style={styles.cardHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="water" size={20} color="#1E90FF" />
              <Text style={styles.cardTitle}>Water</Text>
            </View>
            <Text style={styles.cardValue}>{s?.water_ml || 0} / {s?.water_goal_ml || 2500} ml</Text>
          </View>
          <View style={styles.waterBar}>
            <View style={[styles.waterFill, { width: `${Math.min(100, waterProgress * 100)}%` }]} />
          </View>
          <View style={styles.waterBtnRow}>
            {[
              { l: "+250", v: 250 },
              { l: "+500", v: 500 },
              { l: "+750", v: 750 },
            ].map((b) => (
              <TouchableOpacity key={b.v} style={styles.waterBtn} onPress={() => addWater(b.v)} testID={`water-${b.v}`}>
                <Text style={styles.waterBtnText}>{b.l} ml</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Recent meals */}
        <TouchableOpacity style={styles.planCTA} onPress={() => router.push("/plan")} activeOpacity={0.9} testID="home-plan-cta">
          <View style={styles.planCTAIcon}>
            <Ionicons name="calendar" size={22} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.planCTATitle}>Meal Plan & Recipes</Text>
            <Text style={styles.planCTASub}>AI-built weekly plans + on-demand recipes</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
        </TouchableOpacity>

        {/* Quick actions row */}
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickCard} onPress={() => router.push("/progress")} testID="home-progress-cta">
            <View style={[styles.quickIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="stats-chart" size={20} color={colors.accent} />
            </View>
            <Text style={styles.quickTitle}>Progress</Text>
            <Text style={styles.quickSub}>Trends & streaks</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickCard} onPress={() => router.push("/grocery")} testID="home-grocery-cta">
            <View style={[styles.quickIcon, { backgroundColor: "#E6F4EA" }]}>
              <Ionicons name="cart" size={20} color={colors.green} />
            </View>
            <Text style={styles.quickTitle}>Grocery</Text>
            <Text style={styles.quickSub}>From your plan</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickCard} onPress={() => router.push("/achievements")} testID="home-achievements-cta">
            <View style={[styles.quickIcon, { backgroundColor: "#FFF7E0" }]}>
              <Ionicons name="trophy" size={20} color="#D48A00" />
            </View>
            <Text style={styles.quickTitle}>Awards</Text>
            <Text style={styles.quickSub}>Unlock badges</Text>
          </TouchableOpacity>
        </View>

        <View style={{ marginTop: 20, marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={styles.sectionTitle}>Recent meals</Text>
          <TouchableOpacity onPress={() => router.push("/(tabs)/diary")} testID="home-see-all-meals">
            <Text style={styles.linkText}>See all</Text>
          </TouchableOpacity>
        </View>
        {meals.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No meals yet</Text>
            <Text style={styles.emptySub}>Tap the scan button to snap your first meal.</Text>
            <TouchableOpacity onPress={() => router.push("/(tabs)/scan")} style={styles.emptyBtn} testID="home-scan-cta">
              <Ionicons name="scan" size={18} color={colors.white} />
              <Text style={styles.emptyBtnText}>Scan a meal</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {meals.slice(0, 6).map((m) => (
              <TouchableOpacity key={m.meal_id} onPress={() => router.push(`/meal/${m.meal_id}`)} activeOpacity={0.85}>
                <MealRow meal={m} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function MealRow({ meal }: { meal: Meal }) {
  return (
    <View style={styles.mealRow} testID={`meal-row-${meal.meal_id}`}>
      <View style={styles.mealThumb}>
        {meal.image_base64 ? (
          <Image source={{ uri: meal.image_base64.startsWith("data:") ? meal.image_base64 : `data:image/jpeg;base64,${meal.image_base64}` }} style={{ width: 48, height: 48, borderRadius: 12 }} />
        ) : (
          <Ionicons name="restaurant" size={22} color={colors.black} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.mealTitle}>{meal.title}</Text>
        <Text style={styles.mealSub}>P {Math.round(meal.protein_g)}g · C {Math.round(meal.carbs_g)}g · F {Math.round(meal.fat_g)}g</Text>
      </View>
      <Text style={styles.mealCal}>{Math.round(meal.calories)} cal</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 100 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  hello: { fontSize: 22, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.4 },
  today: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  avatar: { width: 40, height: 40, borderRadius: 999, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarText: { fontWeight: "900", color: colors.textPrimary },
  hero: { backgroundColor: colors.white, borderRadius: 24, padding: 20, borderWidth: 1, borderColor: colors.border, alignItems: "center", marginBottom: 14 },
  calLeft: { fontSize: 44, fontWeight: "900", color: colors.textPrimary, letterSpacing: -1 },
  calLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1, marginTop: 2 },
  heroStats: { flexDirection: "row", gap: 16, marginTop: 16 },
  heroStat: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  heroStatText: { fontSize: 13, fontWeight: "700", color: colors.textPrimary },
  macrosRow: { flexDirection: "row", marginBottom: 14 },
  card: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.textPrimary },
  cardValue: { fontSize: 13, fontWeight: "700", color: colors.textSecondary },
  waterBar: { height: 10, borderRadius: 999, backgroundColor: colors.surfaceAlt, marginTop: 12, overflow: "hidden" },
  waterFill: { height: "100%", backgroundColor: "#1E90FF", borderRadius: 999 },
  waterBtnRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  waterBtn: { flex: 1, backgroundColor: colors.surface, borderRadius: 999, paddingVertical: 10, alignItems: "center", borderWidth: 1, borderColor: colors.border },
  waterBtnText: { fontWeight: "800", color: colors.textPrimary, fontSize: 13 },
  sectionTitle: { fontSize: 16, fontWeight: "900", color: colors.textPrimary },
  linkText: { color: colors.textSecondary, fontWeight: "700", fontSize: 13 },
  empty: { alignItems: "center", padding: 24, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, marginTop: 4, textAlign: "center" },
  emptyBtn: { marginTop: 14, flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: colors.black, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 999 },
  emptyBtnText: { color: colors.white, fontWeight: "800" },
  mealRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.white, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.border },
  mealThumb: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  mealTitle: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  mealSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  mealCal: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  planCTA: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  planCTAIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  planCTATitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  planCTASub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  quickRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  quickCard: { flex: 1, backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 12, alignItems: "flex-start" },
  quickIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  quickTitle: { marginTop: 10, fontSize: 13, fontWeight: "900", color: colors.textPrimary },
  quickSub: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontWeight: "600" },
});
