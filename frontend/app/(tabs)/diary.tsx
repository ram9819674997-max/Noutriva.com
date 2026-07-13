import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, Alert, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Meal = {
  meal_id: string;
  title: string;
  meal_type: "breakfast" | "lunch" | "dinner" | "snack";
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  image_base64?: string;
  logged_at: string;
};

const CATEGORIES: { key: string; label: string }[] = [
  { key: "all", label: "All" },
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snack" },
];

export default function Diary() {
  const router = useRouter();
  const [meals, setMeals] = useState<Meal[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<string>("all");

  const load = useCallback(async () => {
    try {
      const r = await api.get("/meals/list", { params: { limit: 100 } });
      setMeals(r.data.meals || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const filtered = filter === "all" ? meals : meals.filter((m) => m.meal_type === filter);

  const onDelete = (m: Meal) => {
    Alert.alert("Delete meal?", m.title, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive", onPress: async () => {
          try {
            await api.delete(`/meals/${m.meal_id}`);
            setMeals((prev) => prev.filter((x) => x.meal_id !== m.meal_id));
          } catch {}
        }
      }
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Diary</Text>
        <TouchableOpacity onPress={() => router.push("/(tabs)/scan")} style={styles.addBtn} testID="diary-add-btn">
          <Ionicons name="add" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <View style={styles.chipRowWrap}>
        <FlatList
          data={CATEGORIES}
          keyExtractor={(i) => i.key}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          renderItem={({ item }) => {
            const active = filter === item.key;
            return (
              <TouchableOpacity
                onPress={() => setFilter(item.key)}
                style={[styles.chip, active && styles.chipActive]}
                testID={`diary-chip-${item.key}`}
              >
                <Text style={[styles.chipLabel, active && { color: colors.white }]}>{item.label}</Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.meal_id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="book-outline" size={40} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>No meals logged</Text>
            <Text style={styles.emptySub}>Meals you log will appear here.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.row} activeOpacity={0.85} onPress={() => router.push(`/meal/${item.meal_id}`)} onLongPress={() => onDelete(item)} testID={`diary-row-${item.meal_id}`}>
            <View style={styles.thumb}>
              {item.image_base64 ? (
                <Image source={{ uri: item.image_base64.startsWith("data:") ? item.image_base64 : `data:image/jpeg;base64,${item.image_base64}` }} style={{ width: 52, height: 52, borderRadius: 14 }} />
              ) : (
                <Ionicons name="restaurant" size={22} color={colors.black} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowMeta}>{item.meal_type.toUpperCase()} · {new Date(item.logged_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
              <Text style={styles.rowMacros}>P {Math.round(item.protein_g)}g · C {Math.round(item.carbs_g)}g · F {Math.round(item.fat_g)}g</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={styles.rowCal}>{Math.round(item.calories)}</Text>
              <Text style={styles.rowCalUnit}>cal</Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 },
  title: { fontSize: 28, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5 },
  addBtn: { width: 40, height: 40, borderRadius: 999, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  chipRowWrap: { height: 56, marginTop: 4 },
  chipRow: { paddingHorizontal: 20, paddingVertical: 10, gap: 8, alignItems: "center" },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  chipActive: { backgroundColor: colors.black, borderColor: colors.black },
  chipLabel: { fontWeight: "700", fontSize: 13, color: colors.textPrimary },
  list: { paddingHorizontal: 20, paddingBottom: 120, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  thumb: { width: 52, height: 52, borderRadius: 14, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 15, fontWeight: "800", color: colors.textPrimary },
  rowMeta: { fontSize: 11, color: colors.textSecondary, fontWeight: "700", letterSpacing: 0.5, marginTop: 2 },
  rowMacros: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
  rowCal: { fontSize: 18, fontWeight: "900", color: colors.textPrimary },
  rowCalUnit: { fontSize: 10, color: colors.textSecondary, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
  empty: { alignItems: "center", padding: 40 },
  emptyTitle: { fontSize: 16, fontWeight: "900", color: colors.textPrimary, marginTop: 12 },
  emptySub: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
});
