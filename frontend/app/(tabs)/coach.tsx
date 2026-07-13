import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

type Msg = { role: "user" | "assistant"; content: string; created_at?: string; _local?: boolean };

const QUICK: string[] = [
  "Suggest a high-protein dinner",
  "Am I eating enough protein?",
  "Give me a low-carb snack idea",
  "How can I hit my macros today?",
];

export default function Coach() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [insight, setInsight] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);

  const loadHistory = useCallback(async () => {
    try {
      const r = await api.get("/coach/history");
      setMessages(r.data.messages || []);
    } catch {}
    setLoading(false);
  }, []);

  const loadInsight = useCallback(async () => {
    try {
      const r = await api.get("/coach/weekly-insight");
      setInsight(r.data?.insight || null);
    } catch {}
  }, []);

  useEffect(() => {
    loadHistory();
    loadInsight();
  }, [loadHistory, loadInsight]);

  useEffect(() => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60);
  }, [messages]);

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || sending) return;
    setInput("");
    setMessages((p) => [...p, { role: "user", content: msg, _local: true }]);
    setSending(true);
    try {
      const r = await api.post("/coach/message", { message: msg });
      setMessages((p) => [...p, { role: "assistant", content: r.data.reply }]);
    } catch (e: any) {
      setMessages((p) => [...p, { role: "assistant", content: "Sorry, I hit an error. Please try again." }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Coach</Text>
          <Text style={styles.subtitle}>Your 24/7 AI nutritionist · Gemini 3 Pro</Text>
        </View>
        <View style={styles.coachDot}>
          <Ionicons name="sparkles" size={20} color={colors.white} />
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
        {loading ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color={colors.black} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                {insight ? (
                  <View style={styles.insightCard} testID="coach-weekly-insight">
                    <View style={styles.insightHeader}>
                      <Ionicons name="sparkles" size={14} color={colors.accent} />
                      <Text style={styles.insightLabel}>THIS WEEK</Text>
                    </View>
                    <Text style={styles.insightText}>{insight}</Text>
                  </View>
                ) : null}
                <View style={styles.emptyBadge}>
                  <Ionicons name="chatbubble-ellipses" size={28} color={colors.accent} />
                </View>
                <Text style={styles.emptyTitle}>Ask me anything</Text>
                <Text style={styles.emptySub}>I know your goals and can help with meals, macros, and habits.</Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={[styles.bubbleWrap, { alignItems: item.role === "user" ? "flex-end" : "flex-start" }]} testID={`coach-msg-${item.role}`}>
                <View style={[styles.bubble, item.role === "user" ? styles.bubbleUser : styles.bubbleAI]}>
                  <Text style={[styles.bubbleText, item.role === "user" && { color: colors.white }]}>{item.content}</Text>
                </View>
              </View>
            )}
          />
        )}

        <View style={styles.quickRowWrap}>
          <FlatList
            data={QUICK}
            keyExtractor={(x) => x}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickRow}
            renderItem={({ item }) => (
              <TouchableOpacity onPress={() => send(item)} style={styles.quickChip} testID={`coach-quick-${item.slice(0, 8)}`}>
                <Text style={styles.quickChipText}>{item}</Text>
              </TouchableOpacity>
            )}
          />
        </View>

        <View style={styles.inputRow}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask Nutriva Coach…"
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            multiline
            testID="coach-input"
          />
          <TouchableOpacity onPress={() => send()} style={[styles.sendBtn, (!input || sending) && { opacity: 0.5 }]} disabled={!input || sending} testID="coach-send-btn">
            {sending ? <ActivityIndicator color={colors.white} /> : <Ionicons name="arrow-up" size={22} color={colors.white} />}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8 },
  title: { fontSize: 28, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  coachDot: { width: 40, height: 40, borderRadius: 999, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 10, paddingBottom: 20 },
  emptyWrap: { alignItems: "center", padding: 30, marginTop: 20 },
  emptyBadge: { width: 68, height: 68, borderRadius: 999, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: "900", color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, marginTop: 4, textAlign: "center" },
  bubbleWrap: { width: "100%" },
  bubble: { maxWidth: "82%", paddingHorizontal: 16, paddingVertical: 12, borderRadius: 20 },
  bubbleUser: { backgroundColor: colors.black, borderBottomRightRadius: 4 },
  bubbleAI: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  bubbleText: { color: colors.textPrimary, fontSize: 15, lineHeight: 22 },
  quickRowWrap: { height: 52 },
  quickRow: { paddingHorizontal: 16, gap: 8, alignItems: "center" },
  quickChip: { paddingHorizontal: 14, height: 36, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  quickChipText: { fontSize: 12, fontWeight: "700", color: colors.textPrimary },
  inputRow: { flexDirection: "row", gap: 8, alignItems: "flex-end", paddingHorizontal: 16, paddingBottom: 10, paddingTop: 6 },
  input: { flex: 1, minHeight: 46, maxHeight: 140, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, fontSize: 15, color: colors.textPrimary },
  sendBtn: { width: 46, height: 46, borderRadius: 999, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  insightCard: { width: "100%", padding: 16, borderRadius: 20, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accent, marginBottom: 20 },
  insightHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  insightLabel: { fontSize: 10, fontWeight: "900", color: colors.accent, letterSpacing: 1.5 },
  insightText: { fontSize: 14, color: colors.textPrimary, fontWeight: "600", lineHeight: 20 },
});
