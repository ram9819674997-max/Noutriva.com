import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import api, { saveToken, clearToken, getToken } from "@/src/lib/api";

export type NutrivaUser = {
  user_id: string;
  email: string;
  name?: string | null;
  picture?: string | null;
  onboarded?: boolean;
};

type AuthState = {
  user: NutrivaUser | null;
  loading: boolean;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, name?: string) => Promise<void>;
  signInGoogle: (sessionId: string) => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthCtx = createContext<AuthState | null>(null);

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<NutrivaUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const t = await getToken();
    if (!t) {
      setUser(null);
      return;
    }
    try {
      const r = await api.get("/auth/me");
      setUser(r.data);
    } catch {
      await clearToken();
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  const signInEmail = async (email: string, password: string) => {
    const r = await api.post("/auth/login", { email, password });
    await saveToken(r.data.token);
    setUser(r.data.user);
  };

  const signUpEmail = async (email: string, password: string, name?: string) => {
    const r = await api.post("/auth/register", { email, password, name });
    await saveToken(r.data.token);
    setUser(r.data.user);
  };

  const signInGoogle = async (sessionId: string) => {
    const r = await api.post("/auth/google", { session_id: sessionId });
    await saveToken(r.data.token);
    setUser(r.data.user);
  };

  const signOut = async () => {
    try {
      await api.post("/auth/logout");
    } catch {}
    await clearToken();
    setUser(null);
  };

  return (
    <AuthCtx.Provider value={{ user, loading, signInEmail, signUpEmail, signInGoogle, refresh, signOut }}>
      {children}
    </AuthCtx.Provider>
  );
}
