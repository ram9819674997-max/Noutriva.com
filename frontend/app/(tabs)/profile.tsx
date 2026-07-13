import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Alert, TextInput, Modal, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { colors } from "@/src/theme";
import { useAuth } from "@/src/context/AuthContext";
import api from "@/src/lib/api";
import { PaywallModal } from "@/src/components/PaywallModal";
import { billing } from "@/src/lib/billing";

type Profile = any;
type SubStatus = { is_pro: boolean; pro_source: string | null; pro_until: string | null; price_usd: number; days_per_purchase: number };
type FamilyMember = { user_id: string; email: string; name?: string | null; picture?: string | null; is_owner: boolean; pro_until: string | null };
type Family = { family_id: string; code: string; owner_id: string; members: FamilyMember[] };

export default function ProfileScreen() {
  const { user, signOut, refresh } = useAuth();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile>({});
  const [sub, setSub] = useState<SubStatus | null>(null);
  const [family, setFamily] = useState<Family | null>(null);
  const [weightModal, setWeightModal] = useState(false);
  const [newWeight, setNewWeight] = useState("");
  const [paywall, setPaywall] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [famModal, setFamModal] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackCategory, setFeedbackCategory] = useState<"bug" | "feature" | "praise" | "other">("other");
  const [feedbackSending, setFeedbackSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const [prof, subR, famR] = await Promise.all([
        api.get("/profile/me"),
        api.get("/subscription/status"),
        api.get("/family/me"),
      ]);
      setProfile(prof.data.profile || {});
      setSub(subR.data);
      setFamily(famR.data.family || null);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onSignOut = () => {
    Alert.alert("Sign out?", "You can sign back in anytime.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: async () => { await signOut(); router.replace("/"); } },
    ]);
  };

  const logWeight = async () => {
    const w = parseFloat(newWeight);
    if (!w || w < 20 || w > 400) { Alert.alert("Invalid weight"); return; }
    try {
      await api.post("/weight/log", { weight_kg: w });
      setWeightModal(false); setNewWeight("");
      Alert.alert("Logged", `New weight ${w} kg saved.`);
    } catch { Alert.alert("Failed to save weight"); }
  };

  const upgrade = async () => {
    setCheckout(true);
    try {
      const result = await billing.upgrade({ returnPath: "/(tabs)/profile" });
      if (result.ok) {
        Alert.alert(
          "Welcome to Nutriva Pro",
          result.via === "iap" ? "Purchase confirmed via App Store / Play Store." : "Your Pro plan is active for 30 days.",
        );
        setPaywall(false);
        await load();
        await refresh();
      } else if (result.reason !== "cancelled") {
        Alert.alert("Upgrade failed", result.reason);
      }
    } finally {
      setCheckout(false);
    }
  };

  // ------- Family actions -------
  const createFamily = async () => {
    setBusy(true);
    try {
      await api.post("/family/create");
      await refresh();
      await load();
      setFamModal(false);
    } catch (e: any) {
      Alert.alert("Failed", e?.response?.data?.detail || "Try again");
    } finally { setBusy(false); }
  };

  const joinFamily = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      await api.post("/family/join", { code });
      await refresh();
      await load();
      setFamModal(false); setJoinCode("");
    } catch (e: any) {
      Alert.alert("Join failed", e?.response?.data?.detail || "Check the code and try again");
    } finally { setBusy(false); }
  };

  const leaveFamily = async () => {
    Alert.alert("Leave family?", "You can rejoin later using the code.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: async () => {
        try {
          await api.post("/family/leave");
          await refresh();
          await load();
        } catch (e: any) {
          Alert.alert("Failed", e?.response?.data?.detail || "Try again");
        }
      } }
    ]);
  };

  const removeMember = (m: FamilyMember) => {
    Alert.alert(`Remove ${m.name || m.email}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        try {
          await api.delete(`/family/members/${m.user_id}`);
          await load();
        } catch (e: any) { Alert.alert("Failed", e?.response?.data?.detail || "Try again"); }
      } }
    ]);
  };

  const copyCode = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      Alert.alert("Copied", `Family code ${code} copied to clipboard.`);
    } catch {}
  };

  const isOwner = family && family.owner_id === user?.user_id;
  const proUntilLabel = sub?.pro_until ? new Date(sub.pro_until).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Profile</Text>

        <View style={styles.userCard}>
          <View style={styles.avatarBig}>
            {user?.picture ? (
              <Image source={{ uri: user.picture }} style={{ width: 72, height: 72, borderRadius: 999 }} />
            ) : (
              <Text style={styles.avatarBigText}>{(user?.name || user?.email || "U").slice(0, 1).toUpperCase()}</Text>
            )}
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={styles.userName}>{user?.name || user?.email}</Text>
              {sub?.is_pro ? <View style={styles.proBadge}><Ionicons name="star" size={11} color={colors.white} /><Text style={styles.proBadgeText}>PRO</Text></View> : null}
            </View>
            <Text style={styles.userMeta}>{user?.email}</Text>
          </View>
        </View>

        {/* Plan card */}
        <View style={styles.planCard}>
          <Text style={styles.planLabel}>Daily calorie goal</Text>
          <Text style={styles.planVal}>{profile.daily_calories ?? 2000} cal</Text>
          <View style={styles.planMacroRow}>
            <PlanBox label="Protein" v={`${profile.daily_protein_g ?? 120}g`} />
            <PlanBox label="Carbs" v={`${profile.daily_carbs_g ?? 220}g`} />
            <PlanBox label="Fat" v={`${profile.daily_fat_g ?? 65}g`} />
          </View>
        </View>

        {/* Subscription */}
        <Section title="Nutriva Pro">
          {sub?.is_pro ? (
            <View style={styles.proStatus}>
              <View style={styles.proStatusIcon}><Ionicons name="star" size={20} color={colors.accent} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.proStatusTitle}>{sub.pro_source === "family" ? "Pro via family" : "Nutriva Pro active"}</Text>
                {proUntilLabel ? <Text style={styles.proStatusSub}>{sub.pro_source === "family" ? "Shared by your family owner" : `Renews ${proUntilLabel}`}</Text> : null}
              </View>
              {sub.pro_source !== "family" ? (
                <TouchableOpacity style={styles.smallBtn} onPress={() => setPaywall(true)} testID="profile-extend-pro">
                  <Text style={styles.smallBtnText}>Extend 30d</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <TouchableOpacity style={styles.upgradeCard} onPress={() => setPaywall(true)} testID="profile-upgrade-btn">
              <View style={styles.upgradeIcon}><Ionicons name="rocket" size={20} color={colors.white} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.upgradeTitle}>Upgrade to Pro — ${sub?.price_usd ?? 9.99}</Text>
                <Text style={styles.upgradeSub}>Unlimited AI meal plans, recipes, scans & family sharing</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.white} />
            </TouchableOpacity>
          )}
        </Section>

        {/* Family */}
        <Section title="Family">
          {family ? (
            <View>
              <View style={styles.familyHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.familyTitle}>Family · {family.members.length} members</Text>
                  <TouchableOpacity onPress={() => copyCode(family.code)} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }} testID="family-code-copy">
                    <Text style={styles.familyCode}>{family.code}</Text>
                    <Ionicons name="copy-outline" size={13} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={leaveFamily} style={styles.leaveBtn} testID="family-leave-btn">
                  <Text style={styles.leaveText}>Leave</Text>
                </TouchableOpacity>
              </View>
              <View style={{ gap: 6, marginTop: 10 }}>
                {family.members.map((m) => (
                  <View key={m.user_id} style={styles.memberRow}>
                    <View style={styles.memberAvatar}>
                      {m.picture ? (
                        <Image source={{ uri: m.picture }} style={{ width: 36, height: 36, borderRadius: 999 }} />
                      ) : (
                        <Text style={styles.memberInitial}>{(m.name || m.email).slice(0, 1).toUpperCase()}</Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.memberName}>{m.name || m.email}{m.is_owner ? "  · owner" : ""}</Text>
                      <Text style={styles.memberEmail}>{m.email}</Text>
                    </View>
                    {isOwner && !m.is_owner ? (
                      <TouchableOpacity onPress={() => removeMember(m)} testID={`family-remove-${m.user_id}`}>
                        <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <TouchableOpacity style={styles.familyEmpty} onPress={() => setFamModal(true)} testID="family-create-open">
              <View style={styles.familyEmptyIcon}><Ionicons name="people" size={20} color={colors.accent} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.familyEmptyTitle}>Create or join a family</Text>
                <Text style={styles.familyEmptySub}>Share Pro benefits with up to 5 family members</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </Section>

        <Section title="Health">
          <Row icon="scale-outline" label="Log weight" testID="profile-log-weight" onPress={() => setWeightModal(true)} />
          <Row icon="pulse-outline" label="Goal weight" value={profile.desired_weight_kg ? `${profile.desired_weight_kg} kg` : "—"} />
          <Row icon="fitness-outline" label="Weekly workouts" value={profile.workouts_per_week || "—"} />
        </Section>

        <Section title="Preferences">
          <Row icon="leaf-outline" label="Diet" value={profile.diet || "None"} />
          <Row icon="flame-outline" label="Goal" value={profile.goal || "—"} />
        </Section>

        <Section title="Account">
          <Row icon="chatbox-outline" label="Send feedback" testID="profile-feedback" onPress={() => setFeedbackModal(true)} />
          <Row icon="log-out-outline" label="Sign out" onPress={onSignOut} testID="profile-signout" danger />
        </Section>

        <Text style={styles.brandFooter}>Nutriva · Powered by Gemini 3 Pro</Text>
      </ScrollView>

      {/* Weight modal */}
      <Modal transparent visible={weightModal} animationType="fade" onRequestClose={() => setWeightModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Log today{'\u2019'}s weight</Text>
            <TextInput value={newWeight} onChangeText={setNewWeight} placeholder="kg" placeholderTextColor={colors.textTertiary} keyboardType="decimal-pad" style={styles.modalInput} testID="profile-weight-input" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setWeightModal(false)}>
                <Text style={{ fontWeight: "800", color: colors.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSave} onPress={logWeight} testID="profile-weight-save">
                <Text style={{ fontWeight: "800", color: colors.white }}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Family modal (create/join) */}
      <Modal transparent visible={famModal} animationType="fade" onRequestClose={() => setFamModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Family</Text>
            <Text style={{ color: colors.textSecondary, marginBottom: 12, fontSize: 13 }}>
              Create a new family (you become the owner) or join an existing one using a 6-character code.
            </Text>
            <TouchableOpacity style={styles.modalSave} onPress={createFamily} disabled={busy} testID="family-create-btn">
              {busy ? <ActivityIndicator color={colors.white} /> : <Text style={{ fontWeight: "800", color: colors.white }}>Create new family</Text>}
            </TouchableOpacity>
            <View style={styles.divider}><View style={styles.divLine} /><Text style={styles.divText}>or join</Text><View style={styles.divLine} /></View>
            <TextInput
              value={joinCode}
              onChangeText={setJoinCode}
              placeholder="ABC123"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="characters"
              maxLength={6}
              style={[styles.modalInput, { letterSpacing: 6, textAlign: "center", fontWeight: "900" }]}
              testID="family-join-code-input"
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setFamModal(false)}>
                <Text style={{ fontWeight: "800", color: colors.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSave} onPress={joinFamily} disabled={busy || !joinCode.trim()} testID="family-join-btn">
                {busy ? <ActivityIndicator color={colors.white} /> : <Text style={{ fontWeight: "800", color: colors.white }}>Join</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <PaywallModal visible={paywall} onClose={() => setPaywall(false)} onUpgrade={upgrade} loading={checkout} />

      {/* Feedback modal */}
      <Modal transparent visible={feedbackModal} animationType="fade" onRequestClose={() => setFeedbackModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Send feedback</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 12 }}>
              Tell us what{"\u2019"}s working, what{"\u2019"}s not, or what you want next.
            </Text>
            <View style={{ flexDirection: "row", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
              {(["bug", "feature", "praise", "other"] as const).map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setFeedbackCategory(c)}
                  style={[
                    { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
                    feedbackCategory === c && { backgroundColor: colors.black, borderColor: colors.black },
                  ]}
                  testID={`feedback-cat-${c}`}
                >
                  <Text style={{ fontWeight: "800", fontSize: 12, textTransform: "capitalize", color: feedbackCategory === c ? colors.white : colors.textPrimary }}>{c}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={feedbackText}
              onChangeText={setFeedbackText}
              placeholder="Type your feedback…"
              placeholderTextColor={colors.textTertiary}
              multiline
              style={[styles.modalInput, { height: 120, textAlignVertical: "top", fontSize: 14, fontWeight: "500", paddingTop: 14 }]}
              testID="feedback-input"
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setFeedbackModal(false)}>
                <Text style={{ fontWeight: "800", color: colors.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSave}
                disabled={feedbackSending || feedbackText.trim().length < 3}
                onPress={async () => {
                  setFeedbackSending(true);
                  try {
                    await api.post("/feedback/submit", { category: feedbackCategory, message: feedbackText });
                    setFeedbackModal(false);
                    setFeedbackText("");
                    Alert.alert("Thanks!", "Your feedback helps us improve Nutriva.");
                  } catch (e: any) {
                    Alert.alert("Could not send", e?.response?.data?.detail || "Try again");
                  } finally {
                    setFeedbackSending(false);
                  }
                }}
                testID="feedback-submit-btn"
              >
                {feedbackSending ? <ActivityIndicator color={colors.white} /> : <Text style={{ fontWeight: "800", color: colors.white }}>Send</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 22 }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Row({ icon, label, value, onPress, testID, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; onPress?: () => void; testID?: string; danger?: boolean }) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} disabled={!onPress} testID={testID}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.black} />
      </View>
      <Text style={[styles.rowLabel, danger && { color: colors.danger }]}>{label}</Text>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} /> : null}
    </TouchableOpacity>
  );
}

function PlanBox({ label, v }: { label: string; v: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", paddingVertical: 10 }}>
      <Text style={{ color: "rgba(255,255,255,0.6)", fontSize: 11, textTransform: "uppercase", fontWeight: "800", letterSpacing: 1 }}>{label}</Text>
      <Text style={{ color: colors.white, fontSize: 18, fontWeight: "900", marginTop: 4 }}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 120, paddingTop: 8 },
  title: { fontSize: 28, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5, marginBottom: 12 },
  userCard: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border },
  avatarBig: { width: 72, height: 72, borderRadius: 999, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarBigText: { fontSize: 28, fontWeight: "900", color: colors.textPrimary },
  userName: { fontSize: 18, fontWeight: "900", color: colors.textPrimary },
  userMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  proBadge: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.accent, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  proBadgeText: { fontSize: 9, color: colors.white, fontWeight: "900", letterSpacing: 1 },
  planCard: { marginTop: 14, backgroundColor: colors.black, borderRadius: 24, padding: 20 },
  planLabel: { color: "rgba(255,255,255,0.7)", fontSize: 12, textTransform: "uppercase", fontWeight: "800", letterSpacing: 1 },
  planVal: { color: colors.accent, fontSize: 36, fontWeight: "900", letterSpacing: -0.5, marginTop: 4 },
  planMacroRow: { flexDirection: "row", marginTop: 10, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)" },
  sectionTitle: { fontSize: 12, fontWeight: "900", color: colors.textSecondary, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8, paddingHorizontal: 4 },
  sectionBody: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, overflow: "hidden", padding: 10 },
  proStatus: { flexDirection: "row", alignItems: "center", gap: 12, padding: 8 },
  proStatusIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  proStatusTitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  proStatusSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.black },
  smallBtnText: { color: colors.white, fontWeight: "800", fontSize: 12 },
  upgradeCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.black },
  upgradeIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  upgradeTitle: { color: colors.white, fontWeight: "900", fontSize: 14 },
  upgradeSub: { color: "rgba(255,255,255,0.7)", fontSize: 12, marginTop: 2 },
  familyEmpty: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  familyEmptyIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  familyEmptyTitle: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  familyEmptySub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  familyHeader: { flexDirection: "row", alignItems: "center", padding: 4 },
  familyTitle: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  familyCode: { fontSize: 13, color: colors.textSecondary, fontWeight: "800", letterSpacing: 3 },
  leaveBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  leaveText: { fontSize: 12, fontWeight: "800", color: colors.textPrimary },
  memberRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 12, backgroundColor: colors.surface },
  memberAvatar: { width: 36, height: 36, borderRadius: 999, backgroundColor: colors.border, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  memberInitial: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  memberName: { fontSize: 13, fontWeight: "800", color: colors.textPrimary },
  memberEmail: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.textPrimary },
  rowValue: { fontSize: 14, color: colors.textSecondary, fontWeight: "700", marginRight: 6 },
  brandFooter: { textAlign: "center", marginTop: 30, color: colors.textTertiary, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  modalCard: { width: "100%", maxWidth: 420, backgroundColor: colors.white, borderRadius: 24, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: "900", color: colors.textPrimary, marginBottom: 12 },
  modalInput: { borderWidth: 1.5, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, height: 52, fontSize: 22, fontWeight: "900", color: colors.textPrimary, marginBottom: 14 },
  modalCancel: { flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", height: 48, borderRadius: 999 },
  modalSave: { flex: 1, backgroundColor: colors.black, alignItems: "center", justifyContent: "center", height: 48, borderRadius: 999 },
  divider: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 14 },
  divLine: { flex: 1, height: 1, backgroundColor: colors.border },
  divText: { color: colors.textSecondary, fontWeight: "700", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 },
});
