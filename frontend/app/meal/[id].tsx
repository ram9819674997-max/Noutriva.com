import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Food = { name: string; portion: string; calories: number; protein_g: number; carbs_g: number; fat_g: number };
type Meal = {
  meal_id: string;
  title: string;
  meal_type: "breakfast" | "lunch" | "dinner" | "snack";
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  portion?: string | null;
  image_base64?: string | null;
  foods?: Food[];
  logged_at: string;
};

const MEAL_TYPES: Meal["meal_type"][] = ["breakfast", "lunch", "dinner", "snack"];

export default function MealDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [meal, setMeal] = useState<Meal | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [mealType, setMealType] = useState<Meal["meal_type"]>("snack");
  const [portion, setPortion] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<Meal>(`/meals/${id}`);
      setMeal(r.data);
      setTitle(r.data.title);
      setMealType(r.data.meal_type);
      setPortion(r.data.portion || "");
    } catch {
      Alert.alert("Meal not found");
      router.back();
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/meals/${id}`, {
        title: title.trim() || meal?.title,
        meal_type: mealType,
        portion: portion || null,
      });
      router.back();
    } catch (e: any) {
      Alert.alert("Save failed", e?.response?.data?.detail || "Try again");
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async () => {
    try {
      await api.post(`/meals/${id}/duplicate`);
      Alert.alert("Duplicated", "Meal re-logged for today.");
      router.back();
    } catch { Alert.alert("Could not duplicate"); }
  };

  const del = () =>
    Alert.alert("Delete meal?", meal?.title || "", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try { await api.delete(`/meals/${id}`); router.back(); } catch {}
        },
      },
    ]);

  const favorite = async () => {
    if (!meal) return;
    try {
      await api.post("/meals/favorites", {
        title: meal.title,
        calories: meal.calories,
        protein_g: meal.protein_g,
        carbs_g: meal.carbs_g,
        fat_g: meal.fat_g,
        portion: meal.portion || undefined,
        foods: meal.foods || undefined,
      });
      Alert.alert("Saved to favorites", "Quick-add from Home anytime.");
    } catch (e: any) {
      Alert.alert("Could not favorite", e?.response?.data?.detail || "Try again");
    }
  };

  if (loading || !meal) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <ActivityIndicator style={{ marginTop: 60 }} color={colors.black} />
      </SafeAreaView>
    );
  }

  const img = meal.image_base64
    ? (meal.image_base64.startsWith("data:") ? meal.image_base64 : `data:image/jpeg;base64,${meal.image_base64}`)
    : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} testID="meal-back">
          <Ionicons name="chevron-back" size={22} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Meal</Text>
        <TouchableOpacity onPress={del} style={styles.iconBtn} testID="meal-delete">
          <Ionicons name="trash-outline" size={20} color={colors.danger} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {img ? (
          <Image source={{ uri: img }} style={styles.hero} />
        ) : (
          <View style={[styles.hero, styles.heroPlaceholder]}>
            <Ionicons name="restaurant" size={40} color={colors.textTertiary} />
          </View>
        )}

        <Text style={styles.label}>Title</Text>
        <TextInput value={title} onChangeText={setTitle} style={styles.input} testID="meal-title-input" />

        <Text style={styles.label}>Meal type</Text>
        <View style={styles.chipRow}>
          {MEAL_TYPES.map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => setMealType(t)}
              style={[styles.chip, mealType === t && styles.chipActive]}
              testID={`meal-type-${t}`}
            >
              <Text style={[styles.chipText, mealType === t && { color: colors.white }]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Portion note</Text>
        <TextInput value={portion} onChangeText={setPortion} style={styles.input} placeholder="e.g. 1 bowl, 250g" placeholderTextColor={colors.textTertiary} testID="meal-portion-input" />

        <View style={styles.totalsCard}>
          <TotalRow l="Calories" v={`${Math.round(meal.calories)} cal`} />
          <TotalRow l="Protein" v={`${Math.round(meal.protein_g)} g`} />
          <TotalRow l="Carbs" v={`${Math.round(meal.carbs_g)} g`} />
          <TotalRow l="Fat" v={`${Math.round(meal.fat_g)} g`} last />
        </View>

        {meal.foods && meal.foods.length > 0 && (
          <>
            <Text style={styles.label}>Foods in this meal</Text>
            <View style={{ gap: 8 }}>
              {meal.foods.map((f, i) => (
                <View key={i} style={styles.foodRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.foodName}>{f.name}</Text>
                    <Text style={styles.foodPortion}>{f.portion}</Text>
                  </View>
                  <Text style={styles.foodCal}>{Math.round(f.calories)} cal</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <View style={styles.actionsRow}>
          <TouchableOpacity onPress={favorite} style={styles.altBtn} testID="meal-fav-btn">
            <Ionicons name="star-outline" size={18} color={colors.textPrimary} />
            <Text style={styles.altBtnText}>Favorite</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={duplicate} style={styles.altBtn} testID="meal-dup-btn">
            <Ionicons name="copy-outline" size={18} color={colors.textPrimary} />
            <Text style={styles.altBtnText}>Log again</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={save} disabled={saving} style={styles.saveBtn} testID="meal-save-btn">
          {saving ? <ActivityIndicator color={colors.white} /> : (
            <>
              <Ionicons name="checkmark" size={20} color={colors.white} />
              <Text style={styles.saveBtnText}>Save changes</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function TotalRow({ l, v, last }: { l: string; v: string; last?: boolean }) {
  return (
    <View style={[styles.totalRow, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.totalLabel}>{l}</Text>
      <Text style={styles.totalVal}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8 },
  iconBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 15, fontWeight: "800", color: colors.textPrimary },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  hero: { width: "100%", height: 200, borderRadius: 20, backgroundColor: colors.surface },
  heroPlaceholder: { alignItems: "center", justifyContent: "center" },
  label: { fontSize: 12, fontWeight: "800", color: colors.textSecondary, textTransform: "uppercase", letterSpacing: 1, marginTop: 18, marginBottom: 6 },
  input: { borderWidth: 1.5, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 16, height: 52, fontSize: 15, color: colors.textPrimary, fontWeight: "600" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.black, borderColor: colors.black },
  chipText: { fontWeight: "700", color: colors.textPrimary, fontSize: 13, textTransform: "capitalize" },
  totalsCard: { marginTop: 18, backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  totalLabel: { fontSize: 14, fontWeight: "700", color: colors.textSecondary },
  totalVal: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  foodRow: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  foodName: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  foodPortion: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  foodCal: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  actionsRow: { flexDirection: "row", gap: 10, marginTop: 20 },
  altBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: 48, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  altBtnText: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  saveBtn: { marginTop: 14, backgroundColor: colors.accent, height: 58, borderRadius: 999, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: colors.white, fontWeight: "900", fontSize: 16 },
});
