import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Achievement = { id: string; title: string; desc: string; icon: string; unlocked: boolean };
type Data = { total: number; unlocked: number; achievements: Achievement[] };

export default function AchievementsScreen() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<Data>("/achievements/list");
      setData(r.data);
    } catch {}
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pct = data && data.total > 0 ? data.unlocked / data.total : 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.back} testID="achievements-back">
          <Ionicons name="chevron-back" size={22} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Achievements</Text>
        <View style={styles.back} />
      </View>

      {loading || !data ? (
        <ActivityIndicator color={colors.black} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <View style={styles.heroBadge}>
              <Ionicons name="trophy" size={32} color={colors.accent} />
            </View>
            <Text style={styles.heroValue}>{data.unlocked} / {data.total}</Text>
            <Text style={styles.heroLabel}>UNLOCKED</Text>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${pct * 100}%` }]} />
            </View>
          </View>

          <View style={{ gap: 10, marginTop: 18 }}>
            {data.achievements.map((a) => (
              <View
                key={a.id}
                style={[styles.row, !a.unlocked && styles.rowLocked]}
                testID={`achievement-${a.id}`}
              >
                <View style={[styles.icon, a.unlocked ? styles.iconUnlocked : styles.iconLocked]}>
                  <Ionicons name={a.icon as any} size={22} color={a.unlocked ? colors.white : colors.textTertiary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, !a.unlocked && { color: colors.textSecondary }]}>{a.title}</Text>
                  <Text style={styles.rowDesc}>{a.desc}</Text>
                </View>
                {a.unlocked ? (
                  <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
                ) : (
                  <Ionicons name="lock-closed" size={16} color={colors.textTertiary} />
                )}
              </View>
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
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  hero: { alignItems: "center", padding: 20, backgroundColor: colors.black, borderRadius: 24 },
  heroBadge: { width: 72, height: 72, borderRadius: 999, backgroundColor: "rgba(255,94,0,0.2)", alignItems: "center", justifyContent: "center" },
  heroValue: { fontSize: 40, fontWeight: "900", color: colors.white, letterSpacing: -1, marginTop: 12 },
  heroLabel: { fontSize: 11, fontWeight: "900", color: "rgba(255,255,255,0.7)", letterSpacing: 2, marginTop: 2 },
  bar: { width: "100%", height: 8, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.15)", marginTop: 14, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.accent, borderRadius: 999 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  rowLocked: { backgroundColor: colors.surface },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  iconUnlocked: { backgroundColor: colors.accent },
  iconLocked: { backgroundColor: colors.surfaceAlt },
  rowTitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  rowDesc: { fontSize: 12, color: colors.textSecondary, marginTop: 2, fontWeight: "600" },
});
