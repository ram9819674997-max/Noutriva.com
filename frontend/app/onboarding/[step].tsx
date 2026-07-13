import React, { useMemo, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { View, Text, StyleSheet, Image, ScrollView, Dimensions, TouchableOpacity, Pressable } from "react-native";
import Svg, { Path, Line, Circle } from "react-native-svg";
import * as Haptics from "expo-haptics";
import { OnboardingLayout } from "@/src/components/OnboardingLayout";
import { SelectionCard, ChipToggle } from "@/src/components/SelectionCard";
import { NumberRuler } from "@/src/components/NumberRuler";
import { useOnboarding, computePlan } from "@/src/context/OnboardingContext";
import { colors, spacing } from "@/src/theme";
import { Ring } from "@/src/components/Ring";
import { Ionicons } from "@expo/vector-icons";

const TOTAL_STEPS = 25;

const OBSTACLES = [
  "Lack of consistency",
  "Unhealthy eating habits",
  "Busy schedule",
  "Emotional eating",
  "Lack of inspiration",
  "Poor sleep",
];
const DIETS = [
  { key: "none", label: "Classic — whole-food focus", emoji: "🥗" },
  { key: "keto", label: "Keto", emoji: "🥑" },
  { key: "vegan", label: "Vegan", emoji: "🌱" },
  { key: "vegetarian", label: "Vegetarian", emoji: "🥦" },
  { key: "mediterranean", label: "Mediterranean", emoji: "🫒" },
];
const ACCOMPLISHMENTS = [
  "Eat and live healthier",
  "Boost my energy",
  "Feel better about my body",
  "Sleep better",
  "Build lasting habits",
];

export default function OnboardingStep() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const stepNum = Math.max(1, Math.min(TOTAL_STEPS, parseInt(step || "1", 10)));
  const router = useRouter();
  const { data, update, save } = useOnboarding();
  const [saving, setSaving] = useState(false);

  const goNext = async () => {
    Haptics.selectionAsync().catch(() => {});
    if (stepNum >= TOTAL_STEPS) {
      // End of onboarding — go to auth
      router.replace("/(auth)/signin");
      return;
    }
    router.push(`/onboarding/${stepNum + 1}`);
  };

  // Step dispatch
  switch (stepNum) {
    case 1:
      return (
        <OnboardingLayout step={1} total={TOTAL_STEPS} title="Choose your sex" subtitle="This helps us personalize your nutrition plan." onContinue={goNext} continueDisabled={!data.sex}>
          {["Male", "Female", "Other"].map((s) => (
            <SelectionCard key={s} title={s} emoji={s === "Male" ? "👨" : s === "Female" ? "👩" : "🧑"} active={data.sex === s} onPress={() => update({ sex: s })} testID={`sex-${s.toLowerCase()}`} />
          ))}
        </OnboardingLayout>
      );

    case 2:
      return (
        <OnboardingLayout step={2} total={TOTAL_STEPS} title="How many workouts do you do per week?" subtitle="This is used to calibrate your calorie needs." onContinue={goNext} continueDisabled={!data.workouts_per_week}>
          {[
            { k: "0-2", t: "0-2", s: "Workouts now and then" },
            { k: "3-5", t: "3-5", s: "A few workouts per week" },
            { k: "6+", t: "6+", s: "Dedicated athlete" },
          ].map((o) => (
            <SelectionCard key={o.k} title={o.t} subtitle={o.s} active={data.workouts_per_week === o.k} onPress={() => update({ workouts_per_week: o.k })} testID={`workouts-${o.k}`} />
          ))}
        </OnboardingLayout>
      );

    case 3:
      return (
        <OnboardingLayout step={3} total={TOTAL_STEPS} title="Designed to help you stay on track" subtitle="80% of Nutriva users maintain their weight loss even 6 months later." onContinue={goNext}>
          <TrustGraph />
        </OnboardingLayout>
      );

    case 4:
      return (
        <OnboardingLayout step={4} total={TOTAL_STEPS} title="What is your height?" onContinue={goNext} continueDisabled={!data.height_cm}>
          <NumberRuler min={120} max={220} step={1} value={data.height_cm ?? 170} unit="cm" onChange={(v) => update({ height_cm: v })} testID="height-ruler" />
        </OnboardingLayout>
      );

    case 5:
      return (
        <OnboardingLayout step={5} total={TOTAL_STEPS} title="What is your current weight?" onContinue={goNext} continueDisabled={!data.weight_kg}>
          <NumberRuler min={35} max={200} step={1} value={data.weight_kg ?? 70} unit="kg" onChange={(v) => update({ weight_kg: v })} testID="weight-ruler" />
        </OnboardingLayout>
      );

    case 6:
      return (
        <OnboardingLayout step={6} total={TOTAL_STEPS} title="When were you born?" subtitle="Age helps us tune your calorie targets accurately." onContinue={goNext} continueDisabled={!data.date_of_birth}>
          <DobPicker value={data.date_of_birth} onChange={(v) => update({ date_of_birth: v })} />
        </OnboardingLayout>
      );

    case 7:
      return (
        <OnboardingLayout step={7} total={TOTAL_STEPS} title="Do you work with a personal trainer or dietitian?" onContinue={goNext} continueDisabled={data.works_with_coach === undefined}>
          {[
            { v: true, t: "Yes", e: "✅" },
            { v: false, t: "No", e: "🙅" },
          ].map((o) => (
            <SelectionCard key={String(o.v)} title={o.t} emoji={o.e} active={data.works_with_coach === o.v} onPress={() => update({ works_with_coach: o.v })} testID={`coach-${String(o.v)}`} />
          ))}
        </OnboardingLayout>
      );

    case 8:
      return (
        <OnboardingLayout step={8} total={TOTAL_STEPS} title="What is your goal?" onContinue={goNext} continueDisabled={!data.goal}>
          {[
            { k: "lose", t: "Lose weight", e: "📉" },
            { k: "maintain", t: "Maintain weight", e: "⚖️" },
            { k: "gain", t: "Gain weight", e: "💪" },
          ].map((o) => (
            <SelectionCard key={o.k} title={o.t} emoji={o.e} active={data.goal === (o.k as any)} onPress={() => update({ goal: o.k as any })} testID={`goal-${o.k}`} />
          ))}
        </OnboardingLayout>
      );

    case 9: {
      const defaultDesired = (data.weight_kg ?? 70) - (data.goal === "gain" ? -5 : 5);
      return (
        <OnboardingLayout step={9} total={TOTAL_STEPS} title="What is your desired weight?" onContinue={goNext} continueDisabled={!data.desired_weight_kg}>
          <NumberRuler min={35} max={200} step={1} value={data.desired_weight_kg ?? Math.round(defaultDesired)} unit="kg" onChange={(v) => update({ desired_weight_kg: v })} testID="desired-weight-ruler" />
        </OnboardingLayout>
      );
    }

    case 10: {
      const diff = Math.abs((data.weight_kg ?? 70) - (data.desired_weight_kg ?? 65));
      return (
        <OnboardingLayout step={10} total={TOTAL_STEPS} title={`Losing ${diff.toFixed(0)} kg is a realistic target — it's not hard at all!`} subtitle="90% of Nutriva users say change is obvious in the first 2 weeks." onContinue={goNext}>
          <View style={{ alignItems: "center", marginTop: 20 }}>
            <View style={styles.badge}>
              <Ionicons name="checkmark-circle" size={64} color={colors.accent} />
            </View>
            <Text style={styles.bigStat}>+3× more likely</Text>
            <Text style={styles.smallStat}>to reach your goal with Nutriva than on your own</Text>
          </View>
        </OnboardingLayout>
      );
    }

    case 11:
      return (
        <OnboardingLayout step={11} total={TOTAL_STEPS} title="How fast do you want to reach your goal?" onContinue={goNext} continueDisabled={!data.target_speed}>
          {[
            { k: "slow", t: "Slow", s: "0.25 kg / week — Very sustainable" },
            { k: "recommended", t: "Recommended", s: "0.5 kg / week — Balanced" },
            { k: "fast", t: "Fast", s: "0.75 kg / week — Aggressive" },
          ].map((o) => (
            <SelectionCard key={o.k} title={o.t} subtitle={o.s} active={data.target_speed === o.k} onPress={() => update({ target_speed: o.k })} testID={`speed-${o.k}`} />
          ))}
        </OnboardingLayout>
      );

    case 12:
      return (
        <OnboardingLayout step={12} total={TOTAL_STEPS} title="Lose twice as much weight with Nutriva vs on your own" subtitle="Based on a 12-week self-reported user study." onContinue={goNext}>
          <ComparisonChart />
        </OnboardingLayout>
      );

    case 13: {
      const selected = new Set(data.obstacles ?? []);
      const toggle = (x: string) => {
        const s = new Set(selected);
        s.has(x) ? s.delete(x) : s.add(x);
        update({ obstacles: Array.from(s) });
      };
      return (
        <OnboardingLayout step={13} total={TOTAL_STEPS} title="What's stopping you from reaching your goals?" subtitle="Select all that apply." onContinue={goNext}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {OBSTACLES.map((o) => (
              <ChipToggle key={o} label={o} active={selected.has(o)} onPress={() => toggle(o)} testID={`obstacle-${o.toLowerCase().replace(/\s+/g, "-")}`} />
            ))}
          </View>
        </OnboardingLayout>
      );
    }

    case 14:
      return (
        <OnboardingLayout step={14} total={TOTAL_STEPS} title="Do you follow a specific diet?" onContinue={goNext} continueDisabled={!data.diet}>
          {DIETS.map((d) => (
            <SelectionCard key={d.key} title={d.label} emoji={d.emoji} active={data.diet === d.key} onPress={() => update({ diet: d.key })} testID={`diet-${d.key}`} />
          ))}
        </OnboardingLayout>
      );

    case 15: {
      const selected = new Set(data.accomplishments ?? []);
      const toggle = (x: string) => {
        const s = new Set(selected);
        s.has(x) ? s.delete(x) : s.add(x);
        update({ accomplishments: Array.from(s) });
      };
      return (
        <OnboardingLayout step={15} total={TOTAL_STEPS} title="What would you like to accomplish?" subtitle="Choose one or more." onContinue={goNext}>
          {ACCOMPLISHMENTS.map((a) => (
            <SelectionCard key={a} title={a} emoji="✨" active={selected.has(a)} onPress={() => toggle(a)} testID={`accomplish-${a.slice(0, 8).toLowerCase().replace(/\s+/g, "-")}`} />
          ))}
        </OnboardingLayout>
      );
    }

    case 16:
      return (
        <OnboardingLayout step={16} total={TOTAL_STEPS} title="You have great potential to crush your goal" subtitle="Your projected weight transition — you'll burn fat like crazy!" onContinue={goNext}>
          <WeightProjectionChart data={data} />
        </OnboardingLayout>
      );

    case 17:
      return (
        <OnboardingLayout step={17} total={TOTAL_STEPS} title="Thank you for trusting us" subtitle="Now let's personalize Nutriva for you." onContinue={goNext}>
          <View style={{ alignItems: "center", marginTop: 30 }}>
            <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="heart" size={56} color={colors.accent} />
            </View>
            <Text style={[styles.smallStat, { marginTop: 20, textAlign: "center" }]}>
              We just need a few more details to build your custom plan.
            </Text>
          </View>
        </OnboardingLayout>
      );

    case 18:
      return (
        <OnboardingLayout step={18} total={TOTAL_STEPS} title="Add calories burned back to your daily goal?" subtitle="If ON, workout-burned calories will be added back to your daily target." onContinue={goNext} continueDisabled={data.add_burned_back === undefined}>
          {[
            { v: true, t: "Yes", s: "Add burned calories back to my goal" },
            { v: false, t: "No", s: "Keep my daily goal fixed" },
          ].map((o) => (
            <SelectionCard key={String(o.v)} title={o.t} subtitle={o.s} active={data.add_burned_back === o.v} onPress={() => update({ add_burned_back: o.v })} testID={`burned-${String(o.v)}`} />
          ))}
        </OnboardingLayout>
      );

    case 19:
      return (
        <OnboardingLayout step={19} total={TOTAL_STEPS} title="Rollover extra calories to the next day?" subtitle="Extra calories carry over (up to 200) if you're under goal." onContinue={goNext} continueDisabled={data.rollover_calories === undefined}>
          {[
            { v: true, t: "Yes", s: "Rollover up to 200 calories" },
            { v: false, t: "No", s: "Reset every day" },
          ].map((o) => (
            <SelectionCard key={String(o.v)} title={o.t} subtitle={o.s} active={data.rollover_calories === o.v} onPress={() => update({ rollover_calories: o.v })} testID={`rollover-${String(o.v)}`} />
          ))}
        </OnboardingLayout>
      );

    case 20:
      return (
        <OnboardingLayout step={20} total={TOTAL_STEPS} title="Join over 10 million people like you" subtitle="300K+ five-star app ratings and counting." onContinue={goNext}>
          <View style={{ gap: 12 }}>
            {[
              { n: "Sara K.", t: "I finally understand what I eat. Nutriva's photo recognition is scary accurate." },
              { n: "Mike R.", t: "Down 12kg in 4 months. The AI coach kept me on track." },
              { n: "Priya S.", t: "Best nutrition app I've ever used. Simple and personalized." },
            ].map((r) => (
              <View key={r.n} style={styles.reviewCard}>
                <View style={{ flexDirection: "row", gap: 4, marginBottom: 6 }}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Ionicons key={s} name="star" size={14} color={colors.accent} />
                  ))}
                </View>
                <Text style={styles.reviewText}>{r.t}</Text>
                <Text style={styles.reviewName}>— {r.n}</Text>
              </View>
            ))}
          </View>
        </OnboardingLayout>
      );

    case 21:
      return <CommitmentScreen stepNum={21} data={data} onDone={goNext} />;

    case 22:
      return <GeneratingScreen data={data} onDone={(plan) => { update(plan); goNext(); }} />;

    case 23:
      return (
        <OnboardingLayout step={23} total={TOTAL_STEPS} title={data.goal === "lose" ? `Lose ${Math.abs((data.weight_kg ?? 70) - (data.desired_weight_kg ?? 65)).toFixed(0)} kg — you're all set!` : "Your custom plan is ready"} subtitle="Follow this daily plan to hit your goal." onContinue={goNext} continueLabel="See how Nutriva helps">
          <PlanSummary data={data} />
        </OnboardingLayout>
      );

    case 24:
      return (
        <OnboardingLayout step={24} total={TOTAL_STEPS} title="How Nutriva helps you reach your goals" onContinue={goNext} continueLabel="Continue">
          <ComparisonList />
          <Text style={[styles.smallStat, { marginTop: 24, textAlign: "center" }]}>As featured in</Text>
          <View style={styles.pressRow}>
            {["THE TIMES", "FORBES", "ENTREPRENEUR", "TECHCRUNCH"].map((n) => (
              <Text key={n} style={styles.pressName}>{n}</Text>
            ))}
          </View>
        </OnboardingLayout>
      );

    case 25:
      return (
        <OnboardingLayout
          step={25}
          total={TOTAL_STEPS}
          title="You're one tap away"
          subtitle="Create your account to save your plan and start tracking."
          onContinue={async () => {
            setSaving(true);
            router.replace("/(auth)/signup");
          }}
          continueLabel="Create account"
          loading={saving}
        >
          <PlanSummary data={data} />
        </OnboardingLayout>
      );

    default:
      return null;
  }
}

/* ---------------- Subcomponents ---------------- */

const { width: SCREEN_W } = Dimensions.get("window");

function TrustGraph() {
  const w = SCREEN_W - 60;
  const h = 220;
  return (
    <View style={{ alignItems: "center", marginTop: 20 }}>
      <Svg width={w} height={h}>
        <Line x1={20} y1={h - 30} x2={w - 10} y2={h - 30} stroke="#E5E5E5" strokeWidth={1} />
        <Path d={`M20,180 Q80,120 140,90 T${w - 20},50`} stroke={colors.accent} strokeWidth={3.5} fill="none" strokeLinecap="round" />
        <Path d={`M20,180 Q80,120 140,90 T${w - 20},50 L${w - 20},${h - 30} L20,${h - 30} Z`} fill="rgba(255,94,0,0.08)" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Circle key={i} cx={20 + i * ((w - 40) / 4)} cy={180 - i * 32} r={5} fill={colors.accent} />
        ))}
      </Svg>
      <View style={{ flexDirection: "row", justifyContent: "space-between", width: w, paddingHorizontal: 20, marginTop: 8 }}>
        <Text style={styles.smallStat}>Day 1</Text>
        <Text style={styles.smallStat}>6 months</Text>
      </View>
    </View>
  );
}

function ComparisonChart() {
  const w = SCREEN_W - 60;
  return (
    <View style={{ marginTop: 24 }}>
      <View style={{ flexDirection: "row", gap: 12, marginBottom: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={[styles.legendDot, { backgroundColor: colors.accent }]} />
          <Text style={styles.legendText}>With Nutriva</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={[styles.legendDot, { backgroundColor: colors.textTertiary }]} />
          <Text style={styles.legendText}>On your own</Text>
        </View>
      </View>
      <Svg width={w} height={200}>
        <Path d={`M10,160 Q60,120 120,80 T${w - 10},20`} stroke={colors.accent} strokeWidth={3.5} fill="none" />
        <Path d={`M10,170 Q60,150 120,140 T${w - 10},110`} stroke={colors.textTertiary} strokeWidth={2.5} fill="none" strokeDasharray="6,4" />
      </Svg>
    </View>
  );
}

function WeightProjectionChart({ data }: { data: any }) {
  const w = SCREEN_W - 60;
  const start = data.weight_kg ?? 70;
  const end = data.desired_weight_kg ?? 65;
  return (
    <View style={{ marginTop: 20 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
        <View>
          <Text style={styles.axisLabel}>Today</Text>
          <Text style={styles.bigStat}>{start} kg</Text>
        </View>
        <Ionicons name="arrow-forward" size={24} color={colors.textSecondary} style={{ alignSelf: "center" }} />
        <View style={{ alignItems: "flex-end" }}>
          <Text style={styles.axisLabel}>Goal</Text>
          <Text style={[styles.bigStat, { color: colors.accent }]}>{end} kg</Text>
        </View>
      </View>
      <Svg width={w} height={180} style={{ marginTop: 10 }}>
        <Path d={`M10,20 Q${w / 3},60 ${w / 2},90 T${w - 10},160`} stroke={colors.accent} strokeWidth={4} fill="none" strokeLinecap="round" />
        <Path d={`M10,20 Q${w / 3},60 ${w / 2},90 T${w - 10},160 L${w - 10},180 L10,180 Z`} fill="rgba(255,94,0,0.12)" />
        <Circle cx={10} cy={20} r={6} fill={colors.black} />
        <Circle cx={w - 10} cy={160} r={7} fill={colors.accent} />
      </Svg>
    </View>
  );
}

function DobPicker({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const initial = value ? new Date(value) : new Date(currentYear - 25, 0, 1);
  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth() + 1);
  const [day, setDay] = useState(initial.getDate());

  const set = (y: number, m: number, d: number) => {
    setYear(y);
    setMonth(m);
    setDay(d);
    const iso = new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
    onChange(iso);
  };

  return (
    <View style={{ marginTop: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Wheel label="Month" value={month} min={1} max={12} onChange={(v) => set(year, v, day)} />
        <Wheel label="Day" value={day} min={1} max={31} onChange={(v) => set(year, month, v)} />
        <Wheel label="Year" value={year} min={currentYear - 90} max={currentYear - 10} onChange={(v) => set(v, month, day)} />
      </View>
    </View>
  );
}

function Wheel({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <View style={styles.wheelCol}>
      <Text style={styles.wheelLabel}>{label}</Text>
      <View style={styles.wheelBox}>
        <TouchableOpacity onPress={() => onChange(Math.max(min, value - 1))} style={styles.wheelBtn}>
          <Ionicons name="chevron-up" size={20} color={colors.black} />
        </TouchableOpacity>
        <Text style={styles.wheelVal}>{value}</Text>
        <TouchableOpacity onPress={() => onChange(Math.min(max, value + 1))} style={styles.wheelBtn}>
          <Ionicons name="chevron-down" size={20} color={colors.black} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function CommitmentScreen({ stepNum, data, onDone }: { stepNum: number; data: any; onDone: () => void }) {
  const [pressing, setPressing] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = React.useRef<any>(null);

  const start = () => {
    setPressing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    let p = 0;
    timerRef.current = setInterval(() => {
      p += 0.05;
      setProgress(p);
      if (p >= 1) {
        clearInterval(timerRef.current);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onDone();
      }
    }, 100);
  };

  const stop = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setPressing(false);
    setProgress(0);
  };

  const diff = Math.abs((data.weight_kg ?? 70) - (data.desired_weight_kg ?? 65));
  return (
    <OnboardingLayout step={stepNum} total={TOTAL_STEPS} title="Commit to your goal" subtitle={`"I am committed to reaching ${data.desired_weight_kg ?? 65} kg by living healthier with Nutriva."`} hideContinue>
      <View style={{ alignItems: "center", marginTop: 40 }}>
        <View style={styles.commitCard}>
          <Text style={styles.commitBig}>{diff.toFixed(0)} kg</Text>
          <Text style={styles.commitSmall}>I commit to losing this within my plan window</Text>
        </View>
        <Pressable
          onPressIn={start}
          onPressOut={stop}
          style={[styles.commitBtn, pressing ? { transform: [{ scale: 0.97 }] } : null]}
          testID="commit-button"
        >
          <View style={[styles.commitFill, { width: `${progress * 100}%` }]} />
          <Text style={styles.commitBtnText}>{pressing ? "Hold to commit…" : "Tap and hold to commit"}</Text>
        </Pressable>
      </View>
    </OnboardingLayout>
  );
}

function GeneratingScreen({ data, onDone }: { data: any; onDone: (plan: any) => void }) {
  const [pct, setPct] = React.useState(0);
  React.useEffect(() => {
    let p = 0;
    const t = setInterval(() => {
      p += 4;
      setPct(p);
      if (p >= 100) {
        clearInterval(t);
        const plan = computePlan(data);
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 70);
        onDone({ ...plan, plan_deadline: deadline.toISOString().slice(0, 10) });
      }
    }, 80);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <OnboardingLayout step={22} total={TOTAL_STEPS} title="Time to generate your custom plan!" subtitle="We're crunching your numbers with AI…" hideContinue hideBack>
      <View style={{ alignItems: "center", marginTop: 32 }}>
        <Ring size={200} stroke={14} progress={pct / 100} color={colors.accent}>
          <Text style={styles.genPct}>{pct}%</Text>
          <Text style={styles.genLabel}>Generating…</Text>
        </Ring>
        <View style={{ marginTop: 30, gap: 8, width: "100%" }}>
          {[
            "Calorie target",
            "Macros (protein, carbs, fat)",
            "Weekly weight projection",
            "Meal plan blueprint",
          ].map((t, i) => (
            <View key={t} style={styles.genRow}>
              <Ionicons name={pct >= (i + 1) * 25 ? "checkmark-circle" : "ellipse-outline"} size={20} color={pct >= (i + 1) * 25 ? colors.accent : colors.textTertiary} />
              <Text style={{ color: colors.textPrimary, fontWeight: "600" }}>{t}</Text>
            </View>
          ))}
        </View>
      </View>
    </OnboardingLayout>
  );
}

function PlanSummary({ data }: { data: any }) {
  const cal = data.daily_calories ?? 2000;
  const p = data.daily_protein_g ?? 120;
  const c = data.daily_carbs_g ?? 220;
  const f = data.daily_fat_g ?? 65;
  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <View style={styles.planHero}>
        <Text style={styles.planLabel}>Daily calories</Text>
        <Text style={styles.planBig}>{cal}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <PlanCard title="Protein" value={`${p}g`} color={colors.accent} />
        <PlanCard title="Carbs" value={`${c}g`} color={colors.black} />
        <PlanCard title="Fat" value={`${f}g`} color={colors.textSecondary} />
      </View>
    </View>
  );
}

function PlanCard({ title, value, color }: { title: string; value: string; color: string }) {
  return (
    <View style={styles.planCard}>
      <View style={[styles.planDot, { backgroundColor: color }]} />
      <Text style={styles.planCardLabel}>{title}</Text>
      <Text style={styles.planCardVal}>{value}</Text>
    </View>
  );
}

function ComparisonList() {
  const rows = [
    { t: "Personalized macros", n: false, m: true },
    { t: "AI photo recognition", n: false, m: true },
    { t: "24/7 AI coach", n: false, m: true },
    { t: "Manual counting", n: true, m: true },
    { t: "Realistic pace planning", n: false, m: true },
  ];
  return (
    <View style={{ marginTop: 8 }}>
      <View style={styles.compareHeader}>
        <Text style={styles.compareCol}>Feature</Text>
        <Text style={[styles.compareCol, { color: colors.textSecondary }]}>Without</Text>
        <Text style={[styles.compareCol, { color: colors.accent }]}>Nutriva</Text>
      </View>
      {rows.map((r) => (
        <View key={r.t} style={styles.compareRow}>
          <Text style={styles.compareCell}>{r.t}</Text>
          <View style={styles.compareCellCenter}>
            <Ionicons name={r.n ? "checkmark" : "close"} size={20} color={r.n ? colors.textPrimary : colors.textTertiary} />
          </View>
          <View style={styles.compareCellCenter}>
            <Ionicons name={r.m ? "checkmark" : "close"} size={20} color={r.m ? colors.accent : colors.textTertiary} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: 100,
    height: 100,
    borderRadius: 999,
    backgroundColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  bigStat: { fontSize: 32, fontWeight: "900", color: colors.textPrimary, marginTop: 12, letterSpacing: -0.6 },
  smallStat: { fontSize: 14, color: colors.textSecondary, marginTop: 4, textAlign: "center", paddingHorizontal: 16 },
  reviewCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewText: { fontSize: 14, color: colors.textPrimary, fontWeight: "500", lineHeight: 20 },
  reviewName: { marginTop: 6, fontSize: 12, color: colors.textSecondary, fontWeight: "700" },
  legendDot: { width: 10, height: 10, borderRadius: 999 },
  legendText: { fontSize: 12, color: colors.textSecondary, fontWeight: "700" },
  axisLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: "700", textTransform: "uppercase" },
  wheelCol: { flex: 1, alignItems: "center" },
  wheelLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: "700", marginBottom: 8, textTransform: "uppercase", letterSpacing: 1 },
  wheelBox: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 10,
    alignItems: "center",
    width: "100%",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  wheelBtn: { padding: 6 },
  wheelVal: { fontSize: 26, fontWeight: "900", color: colors.textPrimary },
  commitCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    width: "100%",
    borderWidth: 1,
    borderColor: colors.border,
  },
  commitBig: { fontSize: 48, fontWeight: "900", color: colors.accent, letterSpacing: -1 },
  commitSmall: { fontSize: 13, color: colors.textSecondary, marginTop: 6, textAlign: "center" },
  commitBtn: {
    marginTop: 40,
    width: "100%",
    height: 64,
    borderRadius: 999,
    backgroundColor: colors.black,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  commitFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: colors.accent,
  },
  commitBtnText: { color: colors.white, fontWeight: "800", fontSize: 17 },
  genPct: { fontSize: 40, fontWeight: "900", color: colors.textPrimary },
  genLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
  genRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  planHero: {
    backgroundColor: colors.black,
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
  },
  planLabel: { color: "rgba(255,255,255,0.7)", fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
  planBig: { color: colors.accent, fontSize: 48, fontWeight: "900", letterSpacing: -1, marginTop: 6 },
  planCard: {
    flex: 1,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  planDot: { width: 8, height: 8, borderRadius: 999 },
  planCardLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: "700", marginTop: 8, textTransform: "uppercase", letterSpacing: 1 },
  planCardVal: { fontSize: 22, fontWeight: "900", color: colors.textPrimary, marginTop: 4 },
  compareHeader: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  compareCol: { flex: 1, fontSize: 12, fontWeight: "800", color: colors.textPrimary, textTransform: "uppercase", letterSpacing: 1, textAlign: "center" },
  compareRow: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  compareCell: { flex: 1, fontSize: 14, color: colors.textPrimary, fontWeight: "600" },
  compareCellCenter: { flex: 1, alignItems: "center" },
  pressRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, marginTop: 12 },
  pressName: { fontSize: 12, fontWeight: "900", letterSpacing: 2, color: colors.textSecondary },
});
