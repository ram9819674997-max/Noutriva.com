import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/context/AuthContext";
import { useOnboarding } from "@/src/context/OnboardingContext";
import { colors } from "@/src/theme";
import api from "@/src/lib/api";

export default function SignIn() {
  const router = useRouter();
  const { user, signInEmail, signInGoogle, refresh } = useAuth();
  const { data: onbData, save: saveOnboarding } = useOnboarding();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "email" | "google">(null);

  // After sign-in, save any pending onboarding data then route
  const finishAuth = useCallback(async () => {
    try {
      if (onbData && Object.keys(onbData).length > 0) {
        await saveOnboarding();
      }
    } catch {}
    await refresh();
    router.replace("/(tabs)/home");
  }, [onbData, saveOnboarding, refresh, router]);

  useEffect(() => {
    if (user) {
      finishAuth();
    }
  }, [user, finishAuth]);

  const onSubmit = async () => {
    setError(null);
    setBusy("email");
    try {
      await signInEmail(email.trim().toLowerCase(), password);
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Sign-in failed");
    } finally {
      setBusy(null);
    }
  };

  const onGoogle = async () => {
    setError(null);
    setBusy("google");
    try {
      const redirect =
        Platform.OS === "web"
          ? (typeof window !== "undefined" ? window.location.origin + "/" : "")
          : Linking.createURL("auth");
      const authUrl = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirect)}`;

      let session_id: string | null = null;

      if (Platform.OS === "web") {
        if (typeof window !== "undefined") window.location.href = authUrl;
        return;
      } else {
        const result = await WebBrowser.openAuthSessionAsync(authUrl, redirect);
        if (result.type === "success" && result.url) {
          const url = result.url;
          const hashMatch = url.match(/[#?&]session_id=([^&#]+)/);
          if (hashMatch) session_id = decodeURIComponent(hashMatch[1]);
        }
      }

      if (!session_id) {
        setError("Google sign-in cancelled");
        setBusy(null);
        return;
      }
      await signInGoogle(session_id);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || "Google sign-in failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <TouchableOpacity onPress={() => router.back()} style={styles.back}>
            <Ionicons name="chevron-back" size={24} color={colors.black} />
          </TouchableOpacity>

          <Text style={styles.title} testID="signin-title">Welcome back</Text>
          <Text style={styles.subtitle}>Sign in to continue your Nutriva journey.</Text>

          <TouchableOpacity style={styles.googleBtn} onPress={onGoogle} disabled={busy !== null} testID="signin-google-btn">
            {busy === "google" ? <ActivityIndicator color={colors.black} /> : (
              <>
                <Ionicons name="logo-google" size={20} color={colors.black} />
                <Text style={styles.googleText}>Continue with Google</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.divider}>
            <View style={styles.divLine} />
            <Text style={styles.divText}>or</Text>
            <View style={styles.divLine} />
          </View>

          <Text style={styles.label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            keyboardType="email-address"
            style={styles.input}
            testID="signin-email-input"
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            placeholderTextColor={colors.textTertiary}
            secureTextEntry
            style={styles.input}
            testID="signin-password-input"
          />

          {error ? <Text style={styles.err} testID="signin-error">{error}</Text> : null}

          <TouchableOpacity style={styles.cta} onPress={onSubmit} disabled={busy !== null || !email || !password} testID="signin-submit-btn">
            {busy === "email" ? <ActivityIndicator color={colors.white} /> : <Text style={styles.ctaText}>Sign in</Text>}
          </TouchableOpacity>

          <TouchableOpacity onPress={() => router.replace("/(auth)/signup")} testID="signin-to-signup">
            <Text style={styles.altText}>
              New here? <Text style={{ fontWeight: "800", color: colors.black }}>Create an account</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 28, paddingBottom: 24, paddingTop: 12 },
  back: { width: 32, height: 32, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  title: { fontSize: 32, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { marginTop: 6, fontSize: 14, color: colors.textSecondary, marginBottom: 28 },
  googleBtn: {
    height: 56,
    borderRadius: 999,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 10,
  },
  googleText: { color: colors.textPrimary, fontWeight: "800", fontSize: 15 },
  divider: { flexDirection: "row", alignItems: "center", marginVertical: 22, gap: 12 },
  divLine: { flex: 1, height: 1, backgroundColor: colors.border },
  divText: { color: colors.textSecondary, fontWeight: "700", fontSize: 12, textTransform: "uppercase", letterSpacing: 1 },
  label: { fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1, color: colors.textSecondary, marginBottom: 6, marginTop: 10 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 54,
    fontSize: 16,
    color: colors.textPrimary,
    backgroundColor: colors.white,
  },
  err: { color: colors.danger, marginTop: 12, fontSize: 13, fontWeight: "600" },
  cta: {
    marginTop: 24,
    height: 58,
    borderRadius: 999,
    backgroundColor: colors.black,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { color: colors.white, fontWeight: "800", fontSize: 17 },
  altText: { textAlign: "center", marginTop: 20, color: colors.textSecondary, fontSize: 14 },
});
