import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Item = { name: string; used_in_meals: number; checked: boolean };
type Grocery = { plan_id: string | null; items: Item[]; total?: number; checked_count?: number };

export default function GroceryScreen() {
  const router = useRouter();
  const [data, setData] = useState<Grocery | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<Grocery>("/grocery/current");
      setData(r.data);
    } catch {}
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggle = async (item: Item) => {
    if (!data) return;
    const next = !item.checked;
    // Optimistic update
    setData({
      ...data,
      items: data.items.map((i) => (i.name === item.name ? { ...i, checked: next } : i)),
      checked_count: (data.checked_count || 0) + (next ? 1 : -1),
    });
    try {
      await api.post("/grocery/toggle", { name: item.name, checked: next });
    } catch {
      // Revert
      setData({
        ...data,
        items: data.items.map((i) => (i.name === item.name ? { ...i, checked: !next } : i)),
      });
    }
  };

  const reset = () => {
    Alert.alert("Reset list?", "Uncheck all items", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Reset",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await api.post("/grocery/reset");
            await load();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const totalItems = data?.items.length || 0;
  const doneItems = data?.items.filter((i) => i.checked).length || 0;
  const progress = totalItems > 0 ? doneItems / totalItems : 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.back} testID="grocery-back">
          <Ionicons name="chevron-back" size={22} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Grocery list</Text>
        <TouchableOpacity onPress={reset} disabled={busy} style={styles.back} testID="grocery-reset">
          {busy ? <ActivityIndicator size="small" /> : <Ionicons name="refresh" size={20} color={colors.black} />}
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.black} />
      ) : !data?.plan_id ? (
        <View style={styles.emptyWrap}>
          <View style={styles.emptyIcon}>
            <Ionicons name="cart-outline" size={40} color={colors.textTertiary} />
          </View>
          <Text style={styles.emptyTitle}>No plan yet</Text>
          <Text style={styles.emptySub}>Generate a weekly meal plan and we{"\u2019"}ll build your grocery list automatically.</Text>
          <TouchableOpacity onPress={() => router.push("/plan")} style={styles.emptyBtn} testID="grocery-plan-cta">
            <Ionicons name="calendar" size={18} color={colors.white} />
            <Text style={styles.emptyBtnText}>Create meal plan</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.summary}>
            <Text style={styles.summaryLabel}>{doneItems} / {totalItems} items</Text>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
            </View>
          </View>

          <View style={{ gap: 8, marginTop: 12 }}>
            {data.items.map((it) => (
              <TouchableOpacity
                key={it.name}
                onPress={() => toggle(it)}
                style={[styles.itemRow, it.checked && styles.itemRowChecked]}
                testID={`grocery-item-${it.name.replace(/\s+/g, "-")}`}
                activeOpacity={0.7}
              >
                <View style={[styles.checkbox, it.checked && styles.checkboxChecked]}>
                  {it.checked ? <Ionicons name="checkmark" size={16} color={colors.white} /> : null}
                </View>
                <Text style={[styles.itemName, it.checked && styles.itemNameChecked]}>
                  {it.name.charAt(0).toUpperCase() + it.name.slice(1)}
                </Text>
                <View style={styles.usedPill}>
                  <Text style={styles.usedText}>×{it.used_in_meals}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ height: 40 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  back: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.4 },
  scroll: { paddingHorizontal: 20, paddingBottom: 40, paddingTop: 4 },
  summary: { backgroundColor: colors.white, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border },
  summaryLabel: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  bar: { height: 8, borderRadius: 999, backgroundColor: colors.surfaceAlt, marginTop: 10, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.accent, borderRadius: 999 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  itemRowChecked: { backgroundColor: colors.surface, borderColor: colors.border },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  checkboxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
  itemName: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.textPrimary, textTransform: "capitalize" },
  itemNameChecked: { color: colors.textTertiary, textDecorationLine: "line-through" },
  usedPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  usedText: { fontSize: 11, fontWeight: "800", color: colors.textSecondary },
  emptyWrap: { alignItems: "center", paddingHorizontal: 30, paddingTop: 60 },
  emptyIcon: { width: 80, height: 80, borderRadius: 999, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 18, fontWeight: "900", color: colors.textPrimary, marginTop: 16 },
  emptySub: { fontSize: 13, color: colors.textSecondary, marginTop: 6, textAlign: "center", lineHeight: 20 },
  emptyBtn: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.black, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 999 },
  emptyBtnText: { color: colors.white, fontWeight: "800", fontSize: 15 },
});
