import React, { createContext, useContext, useState, useCallback } from "react";
import api from "@/src/lib/api";

export type OnboardingData = {
  sex?: string;
  workouts_per_week?: string;
  height_cm?: number;
  weight_kg?: number;
  date_of_birth?: string;
  works_with_coach?: boolean;
  goal?: "lose" | "maintain" | "gain";
  desired_weight_kg?: number;
  target_speed?: string;
  obstacles?: string[];
  diet?: string;
  accomplishments?: string[];
  add_burned_back?: boolean;
  rollover_calories?: boolean;
  committed?: boolean;
  daily_calories?: number;
  daily_protein_g?: number;
  daily_carbs_g?: number;
  daily_fat_g?: number;
  plan_deadline?: string;
};

type Ctx = {
  data: OnboardingData;
  update: (patch: Partial<OnboardingData>) => void;
  reset: () => void;
  save: () => Promise<void>;
};

const OnboardingCtx = createContext<Ctx | null>(null);

export function useOnboarding() {
  const c = useContext(OnboardingCtx);
  if (!c) throw new Error("useOnboarding outside provider");
  return c;
}

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<OnboardingData>({});
  const update = useCallback((patch: Partial<OnboardingData>) => {
    setData((p) => ({ ...p, ...patch }));
  }, []);
  const reset = useCallback(() => setData({}), []);
  const save = useCallback(async () => {
    await api.post("/profile/onboarding", data);
  }, [data]);
  return (
    <OnboardingCtx.Provider value={{ data, update, reset, save }}>{children}</OnboardingCtx.Provider>
  );
}

// Compute macros from onboarding data (Mifflin-St Jeor + goal adjustment)
export function computePlan(d: OnboardingData): {
  daily_calories: number;
  daily_protein_g: number;
  daily_carbs_g: number;
  daily_fat_g: number;
} {
  const weight = d.weight_kg || 70;
  const height = d.height_cm || 170;
  const dob = d.date_of_birth ? new Date(d.date_of_birth) : new Date("1995-01-01");
  const age = Math.max(15, Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 3600 * 1000)));
  const isMale = (d.sex || "").toLowerCase().startsWith("m");
  // Mifflin-St Jeor
  const bmr = 10 * weight + 6.25 * height - 5 * age + (isMale ? 5 : -161);
  // Activity multiplier
  const w = d.workouts_per_week || "0-2";
  const act = w.startsWith("6") ? 1.725 : w.startsWith("3") ? 1.55 : 1.375;
  let tdee = bmr * act;
  // Goal adjustment
  const speed = d.target_speed || "recommended";
  const delta = speed === "fast" ? 500 : speed === "slow" ? 200 : 350;
  if (d.goal === "lose") tdee -= delta;
  if (d.goal === "gain") tdee += delta;
  const cal = Math.max(1200, Math.round(tdee));
  const protein = Math.round(weight * 1.8);
  const fat = Math.round((cal * 0.28) / 9);
  const carbs = Math.max(60, Math.round((cal - protein * 4 - fat * 9) / 4));
  return { daily_calories: cal, daily_protein_g: protein, daily_carbs_g: carbs, daily_fat_g: fat };
}
