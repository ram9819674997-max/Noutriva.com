import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import api from "@/src/lib/api";
import { colors } from "@/src/theme";
import { PaywallModal } from "@/src/components/PaywallModal";
import { billing } from "@/src/lib/billing";

type PlannedMeal = { slot: string; name: string; calories: number; protein_g: number; carbs_g: number; fat_g: number; ingredients?: string[] };
type DayPlan = { day: number; total_calories: number; total_protein_g: number; total_carbs_g: number; total_fat_g: number; meals: PlannedMeal[] };
type MealPlan = { plan_id: string; generated_at: string; focus?: string; days: DayPlan[] };
type Recipe = { recipe_id: string; title: string; description: string; calories_per_serving: number; prep_minutes: number; cook_minutes: number; tags?: string[] };

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function PlanScreen() {
  const router = useRouter();
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedDay, setSelectedDay] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [genRecipe, setGenRecipe] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [paywall, setPaywall] = useState<{ visible: boolean; reason?: string }>({ visible: false });
  const [checkout, setCheckout] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, rs] = await Promise.all([api.get("/meal-plans/current"), api.get("/recipes/list", { params: { limit: 10 } })]);
      setPlan(p.data?.plan || null);
      setRecipes(rs.data?.recipes || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generatePlan = async () => {
    setGenerating(true);
    try {
      const r = await api.post("/meal-plans/generate", { days: 7, focus: prompt || undefined });
      setPlan(r.data);
      setSelectedDay(1);
    } catch (e: any) {
      if (e?.response?.status === 402) {
        setPaywall({ visible: true, reason: e?.response?.data?.detail || "Upgrade to Pro" });
      } else {
        Alert.alert("Plan generation failed", e?.response?.data?.detail || "Try again");
      }
    } finally {
      setGenerating(false);
    }
  };

  const generateRecipe = async () => {
    if (!prompt.trim()) {
      Alert.alert("Describe the recipe you want", "e.g. 'quick high-protein dinner with chicken'");
      return;
    }
    setGenRecipe(true);
    try {
      const r = await api.post("/recipes/generate", { prompt, meal_type: "dinner", servings: 2 });
      setRecipes((prev) => [r.data, ...prev]);
      router.push(`/plan/recipe/${r.data.recipe_id}`);
    } catch (e: any) {
      if (e?.response?.status === 402) {
        setPaywall({ visible: true, reason: e?.response?.data?.detail || "Upgrade to Pro" });
      } else {
        Alert.alert("Recipe generation failed", e?.response?.data?.detail || "Try again");
      }
    } finally {
      setGenRecipe(false);
    }
  };

  const logPlanMeal = async (day: number, slot: string) => {
    if (!plan) return;
    try {
      await api.post(`/meal-plans/${plan.plan_id}/log`, null, { params: { day, slot } });
      Alert.alert("Logged", "Meal added to today's diary");
    } catch (e: any) {
      Alert.alert("Failed to log", e?.response?.data?.detail || "Try again");
    }
  };

  const upgrade = async () => {
    setCheckout(true);
    try {
      const result = await billing.upgrade({ returnPath: "/(tabs)/home" });
      if (result.ok) {
        Alert.alert(
          "Welcome to Nutriva Pro",
          result.via === "iap" ? "Purchase confirmed via App Store / Play Store." : "Your Pro plan is active for 30 days.",
        );
        setPaywall({ visible: false });
      } else if (result.reason !== "cancelled") {
        Alert.alert("Upgrade failed", result.reason);
      }
    } finally {
      setCheckout(false);
    }
  };

  const day = plan?.days.find((d) => d.day === selectedDay) || plan?.days[0];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Meal Plan</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Prompt & actions */}
        <View style={styles.promptCard}>
          <Text style={styles.promptLabel}>What are you in the mood for?</Text>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            placeholder="e.g. high-protein vegetarian meals this week"
            placeholderTextColor={colors.textTertiary}
            style={styles.promptInput}
            testID="plan-prompt-input"
          />
          <View style={styles.actionsRow}>
            <TouchableOpacity style={[styles.actionBtn, styles.actionPrimary]} onPress={generatePlan} disabled={generating} testID="plan-generate-btn">
              {generating ? <ActivityIndicator color={colors.white} /> : (
                <>
                  <Ionicons name="calendar" size={16} color={colors.white} />
                  <Text style={[styles.actionText, { color: colors.white }]}>Generate 7-day plan</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={generateRecipe} disabled={genRecipe} testID="plan-recipe-btn">
              {genRecipe ? <ActivityIndicator color={colors.black} /> : (
                <>
                  <Ionicons name="sparkles" size={16} color={colors.black} />
                  <Text style={styles.actionText}>Recipe</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Plan display */}
        {plan ? (
          <View style={{ marginTop: 20 }}>
            {plan.focus ? (
              <View style={styles.focusPill}>
                <Ionicons name="target" size={14} color={colors.accent} />
                <Text style={styles.focusText}>{plan.focus}</Text>
              </View>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.daysRow}>
              {plan.days.map((d) => (
                <TouchableOpacity
                  key={d.day}
                  onPress={() => setSelectedDay(d.day)}
                  style={[styles.dayChip, selectedDay === d.day && styles.dayChipActive]}
                  testID={`plan-day-${d.day}`}
                >
                  <Text style={[styles.dayChipLabel, selectedDay === d.day && { color: colors.white }]}>{DAY_NAMES[(d.day - 1) % 7]}</Text>
                  <Text style={[styles.dayChipDay, selectedDay === d.day && { color: colors.white }]}>{d.day}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {day ? (
              <View style={styles.dayCard}>
                <View style={styles.dayHeader}>
                  <Text style={styles.dayTitle}>Day {day.day}</Text>
                  <Text style={styles.dayCal}>{Math.round(day.total_calories)} cal</Text>
                </View>
                <View style={styles.dayMacros}>
                  <Text style={styles.dayMacro}>P {Math.round(day.total_protein_g)}g</Text>
                  <Text style={styles.dayMacro}>C {Math.round(day.total_carbs_g)}g</Text>
                  <Text style={styles.dayMacro}>F {Math.round(day.total_fat_g)}g</Text>
                </View>
                <View style={{ gap: 8 }}>
                  {day.meals.map((m, i) => (
                    <View key={`${m.slot}-${i}`} style={styles.mealRow}>
                      <View style={styles.slotBadge}>
                        <Text style={styles.slotText}>{m.slot.slice(0, 3).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.mealName}>{m.name}</Text>
                        <Text style={styles.mealMeta}>{Math.round(m.calories)} cal · P {Math.round(m.protein_g)}g · C {Math.round(m.carbs_g)}g · F {Math.round(m.fat_g)}g</Text>
                      </View>
                      <TouchableOpacity onPress={() => logPlanMeal(day.day, m.slot)} style={styles.logBtn} testID={`plan-log-${day.day}-${m.slot}`}>
                        <Ionicons name="add" size={18} color={colors.white} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Ionicons name="calendar-outline" size={36} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>No plan yet</Text>
            <Text style={styles.emptySub}>Tap {'\u201C'}Generate 7-day plan{'\u201D'} to build a personalized weekly meal plan.</Text>
          </View>
        )}

        {/* Recipes */}
        <View style={{ marginTop: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={styles.sectionTitle}>Your recipes</Text>
        </View>
        {recipes.length === 0 ? (
          <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 6 }}>
            AI-generated recipes will appear here.
          </Text>
        ) : (
          <View style={{ gap: 10, marginTop: 10 }}>
            {recipes.map((r) => (
              <TouchableOpacity key={r.recipe_id} style={styles.recipeCard} onPress={() => router.push(`/plan/recipe/${r.recipe_id}`)} testID={`recipe-card-${r.recipe_id}`}>
                <View style={styles.recipeIcon}>
                  <Ionicons name="restaurant" size={20} color={colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.recipeTitle}>{r.title}</Text>
                  <Text style={styles.recipeSub}>{Math.round(r.calories_per_serving)} cal · {r.prep_minutes + r.cook_minutes} min</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>

      <PaywallModal
        visible={paywall.visible}
        onClose={() => setPaywall({ visible: false })}
        onUpgrade={upgrade}
        loading={checkout}
        reason={paywall.reason}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  back: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.4 },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  promptCard: { padding: 16, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  promptLabel: { fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1, color: colors.textSecondary, marginBottom: 8 },
  promptInput: { backgroundColor: colors.white, borderRadius: 14, paddingHorizontal: 14, height: 48, fontSize: 14, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border },
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, height: 44, borderRadius: 999 },
  actionPrimary: { backgroundColor: colors.black, borderColor: colors.black },
  actionText: { fontWeight: "800", color: colors.textPrimary, fontSize: 13 },
  focusPill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.accentSoft, marginBottom: 10 },
  focusText: { color: colors.accent, fontWeight: "800", fontSize: 12 },
  daysRow: { gap: 8, paddingBottom: 12, paddingRight: 8 },
  dayChip: { width: 56, height: 64, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  dayChipActive: { backgroundColor: colors.black, borderColor: colors.black },
  dayChipLabel: { fontSize: 10, fontWeight: "800", color: colors.textSecondary, textTransform: "uppercase", letterSpacing: 1 },
  dayChipDay: { fontSize: 18, fontWeight: "900", color: colors.textPrimary, marginTop: 2 },
  dayCard: { padding: 16, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  dayHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  dayTitle: { fontSize: 18, fontWeight: "900", color: colors.textPrimary },
  dayCal: { fontSize: 16, fontWeight: "900", color: colors.accent },
  dayMacros: { flexDirection: "row", gap: 12, marginTop: 4, marginBottom: 12 },
  dayMacro: { fontSize: 12, color: colors.textSecondary, fontWeight: "700" },
  mealRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  slotBadge: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  slotText: { color: colors.white, fontWeight: "900", fontSize: 11, letterSpacing: 1 },
  mealName: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  mealMeta: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  logBtn: { width: 34, height: 34, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  emptyCard: { alignItems: "center", padding: 30, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginTop: 20 },
  emptyTitle: { fontSize: 16, fontWeight: "900", color: colors.textPrimary, marginTop: 10 },
  emptySub: { fontSize: 13, color: colors.textSecondary, marginTop: 4, textAlign: "center" },
  sectionTitle: { fontSize: 14, fontWeight: "900", color: colors.textPrimary, textTransform: "uppercase", letterSpacing: 1 },
  recipeCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  recipeIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  recipeTitle: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  recipeSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
});
