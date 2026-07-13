import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Image, TextInput, Alert, Modal, Platform, PanResponder } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import { AudioModule, useAudioRecorder, RecordingPresets } from "expo-audio";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { colors } from "@/src/theme";
import api, { BASE_URL, getToken } from "@/src/lib/api";

const ZOOM_PRESETS = [0, 0.25, 0.5, 0.75, 1] as const;
const PRESET_SNAP_THRESHOLD = 0.03;

type RecognizedFood = { name: string; portion: string; calories: number; protein_g: number; carbs_g: number; fat_g: number };
type Recognized = {
  title: string;
  confidence: number;
  foods: RecognizedFood[];
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  transcript?: string;
};

type BarcodeProduct = {
  barcode: string;
  name: string;
  brand?: string | null;
  image_url?: string | null;
  serving_g: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number | null;
  sugar_g?: number | null;
  sodium_mg?: number | null;
  ingredients?: string | null;
  allergens: string[];
  additives: string[];
  nova_group?: number | null;
  nutrition_grade?: string | null;
  health_score?: number | null;
};

const MEAL_TYPES: ("breakfast" | "lunch" | "dinner" | "snack")[] = ["breakfast", "lunch", "dinner", "snack"];

function currentMealType(): "breakfast" | "lunch" | "dinner" | "snack" {
  const h = new Date().getHours();
  if (h < 10) return "breakfast";
  if (h < 15) return "lunch";
  if (h < 21) return "dinner";
  return "snack";
}

type Mode = "photo" | "voice" | "barcode";

export default function Scan() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("photo");

  // Common result / meal
  const [image, setImage] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<Recognized | null>(null);
  const [barcodeResult, setBarcodeResult] = useState<BarcodeProduct | null>(null);
  const [title, setTitle] = useState("");
  const [mealType, setMealType] = useState<"breakfast" | "lunch" | "dinner" | "snack">(currentMealType());
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setImage(null);
    setResult(null);
    setBarcodeResult(null);
    setTitle("");
    setAnalyzing(false);
  };

  // -------- Photo mode --------
  const [photoCamOpen, setPhotoCamOpen] = useState(false);
  const [photoCamFacing, setPhotoCamFacing] = useState<CameraType>("back");
  const [capturing, setCapturing] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState(0); // 0..1
  const [sliderWidth, setSliderWidth] = useState(0);
  const photoCamRef = useRef<CameraView | null>(null);
  const zoomRef = useRef(0);
  const lastPresetRef = useRef<number>(-1);
  const pinchBaseZoomRef = useRef(0);

  // Fire a subtle haptic tick when zoom crosses (or lands on) a preset
  const applyZoom = (next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    // Detect closest preset within threshold
    let hitPreset = -1;
    for (let i = 0; i < ZOOM_PRESETS.length; i++) {
      if (Math.abs(clamped - ZOOM_PRESETS[i]) < PRESET_SNAP_THRESHOLD) {
        hitPreset = i;
        break;
      }
    }
    if (hitPreset !== -1 && hitPreset !== lastPresetRef.current) {
      lastPresetRef.current = hitPreset;
      Haptics.selectionAsync().catch(() => {});
    } else if (hitPreset === -1) {
      lastPresetRef.current = -1;
    }
    zoomRef.current = clamped;
    setZoom(clamped);
  };

  // Reset transient camera state whenever the modal opens/closes
  useEffect(() => {
    if (!photoCamOpen) {
      setTorchOn(false);
      setZoom(0);
      zoomRef.current = 0;
      lastPresetRef.current = -1;
      pinchBaseZoomRef.current = 0;
    }
  }, [photoCamOpen]);

  const zoomPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          if (!sliderWidth) return;
          const x = e.nativeEvent.locationX;
          applyZoom(x / sliderWidth);
        },
        onPanResponderMove: (_e, g) => {
          if (!sliderWidth) return;
          applyZoom(zoomRef.current + g.dx / sliderWidth);
        },
        onPanResponderRelease: (_e, g) => {
          if (!sliderWidth) return;
          applyZoom(zoomRef.current + g.dx / sliderWidth);
        },
      }),
    [sliderWidth]
  );

  // Pinch-to-zoom gesture on top of the CameraView. Maps scale 1..3 → zoom 0..1.
  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onBegin(() => {
          pinchBaseZoomRef.current = zoomRef.current;
        })
        .onUpdate((e) => {
          // scale > 1 → zoom in, scale < 1 → zoom out.
          const delta = (e.scale - 1) * 0.5; // sensitivity
          applyZoom(pinchBaseZoomRef.current + delta);
        })
        .runOnJS(true),
    []
  );

  const pick = async (from: "camera" | "gallery") => {
    reset();
    if (from === "camera") {
      // Use in-app CameraView instead of launching the system camera app
      if (!barcodePerm?.granted) {
        const p = await requestBarcodePerm();
        if (!p.granted) { Alert.alert("Camera permission needed", "Please allow camera access to snap meals in the app."); return; }
      }
      setPhotoCamOpen(true);
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert("Photos permission needed"); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.5, mediaTypes: ImagePicker.MediaTypeOptions.Images });
    if (res.canceled) return;
    const a = res.assets?.[0];
    if (!a?.base64) return;
    const dataUrl = `data:image/jpeg;base64,${a.base64}`;
    setImage(dataUrl);
    analyzePhoto(dataUrl);
  };

  const capturePhoto = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const pic = await photoCamRef.current?.takePictureAsync({ quality: 0.5, base64: true, skipProcessing: true });
      if (!pic?.base64) throw new Error("No image captured");
      const dataUrl = `data:image/jpeg;base64,${pic.base64}`;
      setPhotoCamOpen(false);
      setImage(dataUrl);
      analyzePhoto(dataUrl);
    } catch (e: any) {
      Alert.alert("Capture failed", e?.message || "Try again");
    } finally {
      setCapturing(false);
    }
  };

  const analyzePhoto = async (b64: string) => {
    setAnalyzing(true);
    try {
      const r = await api.post<Recognized>("/meals/recognize", { image_base64: b64 });
      setResult(r.data);
      setTitle(r.data.title || "Meal");
    } catch (e: any) {
      Alert.alert("Recognition failed", e?.response?.data?.detail || "Try another photo.");
    } finally {
      setAnalyzing(false);
    }
  };

  // -------- Voice mode --------
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const timerRef = useRef<any>(null);

  useEffect(() => {
    (async () => {
      try {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted && mode === "voice") {
          // silent — will re-check when user taps
        }
      } catch {}
    })();
  }, [mode]);

  const startVoice = async () => {
    reset();
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Microphone permission needed", "Please allow microphone access.");
        return;
      }
      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      setVoiceElapsed(0);
      timerRef.current = setInterval(() => setVoiceElapsed((s) => s + 1), 1000);
    } catch (e: any) {
      Alert.alert("Recording failed", e?.message || String(e));
    }
  };

  const stopVoice = async () => {
    try {
      if (timerRef.current) clearInterval(timerRef.current);
      setRecording(false);
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) { Alert.alert("No recording"); return; }
      await uploadVoice(uri);
    } catch (e: any) {
      Alert.alert("Voice error", e?.message || String(e));
    }
  };

  const uploadVoice = async (uri: string) => {
    setAnalyzing(true);
    try {
      const fd = new FormData();
      const name = uri.split("/").pop() || "audio.m4a";
      const ext = (name.split(".").pop() || "m4a").toLowerCase();
      const type = ext === "webm" ? "audio/webm" : ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : "audio/m4a";
      if (Platform.OS === "web") {
        const resp = await fetch(uri);
        const blob = await resp.blob();
        fd.append("file", blob, name.endsWith(".webm") ? name : name.replace(/\.[^.]+$/, ".webm"));
      } else {
        // React Native FormData accepts { uri, name, type }
        // @ts-expect-error RN FormData file object
        fd.append("file", { uri, name, type });
      }
      const token = await getToken();
      const r = await fetch(`${BASE_URL}/api/meals/voice`, {
        method: "POST",
        body: fd as any,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.detail || "Voice failed");
      setResult(data);
      setTitle(data.title || "Voice meal");
    } catch (e: any) {
      Alert.alert("Voice log failed", e?.message || "Try again.");
    } finally {
      setAnalyzing(false);
    }
  };

  // -------- Barcode mode --------
  const [barcodePerm, requestBarcodePerm] = useCameraPermissions();
  const [scannerOpen, setScannerOpen] = useState(false);
  const scanLockRef = useRef(false);
  const [manualBarcode, setManualBarcode] = useState("");
  const [barcodeLoading, setBarcodeLoading] = useState(false);

  const openScanner = async () => {
    reset();
    if (!barcodePerm?.granted) {
      const p = await requestBarcodePerm();
      if (!p.granted) { Alert.alert("Camera permission needed"); return; }
    }
    scanLockRef.current = false;
    setScannerOpen(true);
  };

  const lookupBarcode = async (code: string) => {
    setBarcodeLoading(true);
    try {
      const r = await api.post<BarcodeProduct>("/meals/barcode", { barcode: code });
      setBarcodeResult(r.data);
      setTitle(r.data.name);
    } catch (e: any) {
      Alert.alert("Product not found", e?.response?.data?.detail || "Try a different barcode or use photo mode.");
    } finally {
      setBarcodeLoading(false);
    }
  };

  const onScanned = ({ data }: { data: string }) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    setScannerOpen(false);
    lookupBarcode(data);
  };

  const onManualBarcode = () => {
    if (!manualBarcode.trim()) return;
    lookupBarcode(manualBarcode.trim());
  };

  // -------- Save (unified for photo/voice/barcode) --------
  const save = async () => {
    setSaving(true);
    try {
      let payload: any = {
        title: title || "Meal",
        meal_type: mealType,
      };
      if (result) {
        payload = { ...payload, calories: result.total_calories, protein_g: result.total_protein_g, carbs_g: result.total_carbs_g, fat_g: result.total_fat_g, foods: result.foods, image_base64: image || undefined };
      } else if (barcodeResult) {
        payload = {
          ...payload,
          calories: barcodeResult.calories,
          protein_g: barcodeResult.protein_g,
          carbs_g: barcodeResult.carbs_g,
          fat_g: barcodeResult.fat_g,
          portion: `${barcodeResult.serving_g}g`,
          foods: [{ name: barcodeResult.name, portion: `${barcodeResult.serving_g}g`, calories: barcodeResult.calories, protein_g: barcodeResult.protein_g, carbs_g: barcodeResult.carbs_g, fat_g: barcodeResult.fat_g }],
        };
      } else {
        setSaving(false);
        return;
      }
      await api.post("/meals/log", payload);
      router.replace("/(tabs)/home");
    } catch (e: any) {
      Alert.alert("Save failed", e?.response?.data?.detail || "Try again.");
    } finally {
      setSaving(false);
    }
  };

  const formatSecs = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Log a meal</Text>

        {/* Mode segmented */}
        <View style={styles.modeRow} testID="scan-mode-row">
          {(
            [
              { k: "photo", i: "camera", l: "Photo" },
              { k: "voice", i: "mic", l: "Voice" },
              { k: "barcode", i: "barcode", l: "Barcode" },
            ] as { k: Mode; i: keyof typeof Ionicons.glyphMap; l: string }[]
          ).map((m) => (
            <TouchableOpacity
              key={m.k}
              onPress={() => { reset(); setMode(m.k); }}
              style={[styles.modeChip, mode === m.k && styles.modeChipActive]}
              testID={`scan-mode-${m.k}`}
            >
              <Ionicons name={m.i} size={16} color={mode === m.k ? colors.white : colors.textPrimary} />
              <Text style={[styles.modeChipText, mode === m.k && { color: colors.white }]}>{m.l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Mode-specific top panel */}
        {mode === "photo" && !image && (
          <View style={styles.pickerRow}>
            <TouchableOpacity style={styles.pickBtn} onPress={() => pick("camera")} testID="scan-camera-btn">
              <Ionicons name="camera" size={28} color={colors.white} />
              <Text style={styles.pickBtnText}>Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.pickBtn, { backgroundColor: colors.white, borderColor: colors.black, borderWidth: 1.5 }]} onPress={() => pick("gallery")} testID="scan-gallery-btn">
              <Ionicons name="images" size={28} color={colors.black} />
              <Text style={[styles.pickBtnText, { color: colors.black }]}>Gallery</Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === "photo" && image && (
          <View style={styles.previewWrap}>
            <Image source={{ uri: image }} style={styles.preview} />
            {analyzing && (
              <View style={styles.analyzingOverlay}>
                <ActivityIndicator color={colors.white} size="large" />
                <Text style={styles.analyzingText}>Gemini 3 Pro analyzing…</Text>
              </View>
            )}
          </View>
        )}

        {mode === "voice" && (
          <View style={styles.voiceWrap}>
            <View style={[styles.voiceCircle, recording && styles.voiceCircleActive]}>
              <Ionicons name={recording ? "square" : "mic"} size={40} color={colors.white} />
            </View>
            <Text style={styles.voiceTimer}>{formatSecs(voiceElapsed)}</Text>
            <Text style={styles.voiceHint}>{recording ? "Recording… tap stop when done" : analyzing ? "Transcribing & parsing…" : "Tap the mic and describe what you ate"}</Text>
            {!recording && !analyzing && (
              <TouchableOpacity style={styles.voiceBtn} onPress={startVoice} testID="scan-voice-start-btn">
                <Ionicons name="mic" size={20} color={colors.white} />
                <Text style={styles.voiceBtnText}>Start recording</Text>
              </TouchableOpacity>
            )}
            {recording && (
              <TouchableOpacity style={[styles.voiceBtn, { backgroundColor: colors.danger }]} onPress={stopVoice} testID="scan-voice-stop-btn">
                <Ionicons name="stop" size={20} color={colors.white} />
                <Text style={styles.voiceBtnText}>Stop</Text>
              </TouchableOpacity>
            )}
            {analyzing && <ActivityIndicator color={colors.black} style={{ marginTop: 16 }} />}
          </View>
        )}

        {mode === "barcode" && !barcodeResult && (
          <View style={{ gap: 12 }}>
            <TouchableOpacity style={styles.pickBtn} onPress={openScanner} testID="scan-barcode-open-btn">
              <Ionicons name="barcode" size={28} color={colors.white} />
              <Text style={styles.pickBtnText}>Scan barcode</Text>
            </TouchableOpacity>
            <Text style={{ textAlign: "center", color: colors.textSecondary, fontSize: 12 }}>or enter manually</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={manualBarcode}
                onChangeText={setManualBarcode}
                placeholder="e.g. 3017624010701"
                placeholderTextColor={colors.textTertiary}
                keyboardType="number-pad"
                style={[styles.input, { flex: 1 }]}
                testID="scan-barcode-manual-input"
              />
              <TouchableOpacity onPress={onManualBarcode} disabled={!manualBarcode || barcodeLoading} style={styles.manualBtn} testID="scan-barcode-manual-btn">
                {barcodeLoading ? <ActivityIndicator color={colors.white} /> : <Ionicons name="search" size={20} color={colors.white} />}
              </TouchableOpacity>
            </View>
            {barcodeLoading && <ActivityIndicator color={colors.black} />}
          </View>
        )}

        {/* Confirm panels */}
        {result && (
          <View style={{ marginTop: 20 }} testID="scan-result-panel">
            <View style={styles.confidencePill}>
              <Ionicons name="sparkles" size={14} color={colors.accent} />
              <Text style={styles.confidenceText}>{Math.round((result.confidence || 0) * 100)}% confidence</Text>
            </View>
            <MealForm title={title} setTitle={setTitle} mealType={mealType} setMealType={setMealType} />
            <TotalsCard totalCal={result.total_calories} p={result.total_protein_g} c={result.total_carbs_g} f={result.total_fat_g} />
            <Text style={styles.label}>Detected foods</Text>
            <View style={{ gap: 8 }}>
              {result.foods.map((f, i) => (
                <View key={i} style={styles.foodRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.foodName}>{f.name}</Text>
                    <Text style={styles.foodPortion}>{f.portion}</Text>
                  </View>
                  <Text style={styles.foodCal}>{Math.round(f.calories)} cal</Text>
                </View>
              ))}
            </View>
            <SaveBar saving={saving} onSave={save} onReset={reset} />
          </View>
        )}

        {barcodeResult && (
          <View style={{ marginTop: 20 }} testID="scan-barcode-result-panel">
            <View style={styles.productHeader}>
              {barcodeResult.image_url ? (
                <Image source={{ uri: barcodeResult.image_url }} style={styles.productImage} />
              ) : (
                <View style={[styles.productImage, { alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }]}>
                  <Ionicons name="cube" size={28} color={colors.textSecondary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.productName}>{barcodeResult.name}</Text>
                {barcodeResult.brand ? <Text style={styles.productBrand}>{barcodeResult.brand}</Text> : null}
                <View style={{ flexDirection: "row", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  {barcodeResult.nutrition_grade ? <Tag label={`Nutri-Score ${barcodeResult.nutrition_grade.toUpperCase()}`} color={gradeColor(barcodeResult.nutrition_grade)} /> : null}
                  {barcodeResult.nova_group ? <Tag label={`NOVA ${barcodeResult.nova_group}${barcodeResult.nova_group === 4 ? " (ultra-processed)" : ""}`} color={barcodeResult.nova_group >= 4 ? colors.danger : colors.textPrimary} /> : null}
                  {typeof barcodeResult.health_score === "number" ? <Tag label={`Health ${barcodeResult.health_score}/100`} color={barcodeResult.health_score >= 60 ? "#00A86B" : colors.danger} /> : null}
                </View>
              </View>
            </View>
            <MealForm title={title} setTitle={setTitle} mealType={mealType} setMealType={setMealType} />
            <Text style={styles.label}>Per serving ({barcodeResult.serving_g}g)</Text>
            <TotalsCard totalCal={barcodeResult.calories} p={barcodeResult.protein_g} c={barcodeResult.carbs_g} f={barcodeResult.fat_g} extras={{ fiber_g: barcodeResult.fiber_g, sugar_g: barcodeResult.sugar_g, sodium_mg: barcodeResult.sodium_mg }} />
            {barcodeResult.allergens.length > 0 && (
              <>
                <Text style={styles.label}>Allergens</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {barcodeResult.allergens.map((a) => <Tag key={a} label={a} color={colors.danger} />)}
                </View>
              </>
            )}
            {barcodeResult.additives.length > 0 && (
              <>
                <Text style={styles.label}>Additives ({barcodeResult.additives.length})</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {barcodeResult.additives.slice(0, 8).map((a) => <Tag key={a} label={a} color={colors.textSecondary} />)}
                </View>
              </>
            )}
            <SaveBar saving={saving} onSave={save} onReset={reset} />
          </View>
        )}
      </ScrollView>

      {/* In-app photo camera modal */}
      <Modal visible={photoCamOpen} animationType="slide" onRequestClose={() => setPhotoCamOpen(false)}>
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.black }}>
          <GestureDetector gesture={pinchGesture}>
            <View style={{ flex: 1 }} collapsable={false}>
              <CameraView
                ref={photoCamRef}
                style={{ flex: 1 }}
                facing={photoCamFacing}
                enableTorch={torchOn}
                zoom={zoom}
              />
            </View>
          </GestureDetector>

          <View style={styles.photoCamGuideWrap} pointerEvents="none">
            <View style={styles.photoCamGuideFrame} />
            <Text style={styles.photoCamGuideText}>Center your plate · pinch to zoom</Text>
          </View>

          <SafeAreaView edges={["top"]} style={styles.photoCamTopBar}>
            <TouchableOpacity onPress={() => setPhotoCamOpen(false)} style={styles.scannerClose} testID="scan-photo-close">
              <Ionicons name="close" size={26} color={colors.white} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setTorchOn((v) => !v);
              }}
              style={[styles.scannerClose, torchOn && styles.torchOn]}
              testID="scan-photo-torch"
              accessibilityLabel="Toggle torch"
            >
              <Ionicons name={torchOn ? "flashlight" : "flashlight-outline"} size={22} color={torchOn ? colors.black : colors.white} />
            </TouchableOpacity>
          </SafeAreaView>

          {/* Zoom slider (drag) */}
          <View style={styles.zoomWrap} pointerEvents="box-none">
            <View style={styles.zoomLabelPill} testID="scan-photo-zoom-label">
              <Text style={styles.zoomLabelText}>{(1 + zoom * 4).toFixed(1)}x</Text>
            </View>
            <View
              style={styles.zoomTrack}
              onLayout={(e) => setSliderWidth(e.nativeEvent.layout.width)}
              {...zoomPanResponder.panHandlers}
              testID="scan-photo-zoom-slider"
            >
              <View style={[styles.zoomFill, { width: `${zoom * 100}%` }]} />
              <View style={[styles.zoomThumb, { left: `${zoom * 100}%` }]} />
            </View>
            <View style={styles.zoomTicksRow}>
              {ZOOM_PRESETS.map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    zoomRef.current = t;
                    lastPresetRef.current = ZOOM_PRESETS.indexOf(t);
                    setZoom(t);
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  testID={`scan-photo-zoom-${t}`}
                >
                  <Text style={[styles.zoomTickText, Math.abs(zoom - t) < PRESET_SNAP_THRESHOLD && styles.zoomTickActive]}>
                    {(1 + t * 4).toFixed(t === 0 ? 0 : 1)}x
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <SafeAreaView edges={["bottom"]} style={styles.photoCamBottomBar}>
            <TouchableOpacity
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setPhotoCamFacing((f) => (f === "back" ? "front" : "back"));
              }}
              style={styles.photoCamSideBtn}
              testID="scan-photo-flip"
            >
              <Ionicons name="camera-reverse" size={26} color={colors.white} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                capturePhoto();
              }}
              disabled={capturing}
              style={styles.photoCamShutter}
              testID="scan-photo-capture"
              activeOpacity={0.7}
            >
              {capturing ? (
                <ActivityIndicator color={colors.black} />
              ) : (
                <View style={styles.photoCamShutterInner} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => { setPhotoCamOpen(false); pick("gallery"); }}
              style={styles.photoCamSideBtn}
              testID="scan-photo-gallery"
            >
              <Ionicons name="images" size={24} color={colors.white} />
            </TouchableOpacity>
          </SafeAreaView>
        </GestureHandlerRootView>
      </Modal>

      {/* Barcode scanner modal */}
      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: colors.black }}>
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39"] }}
            onBarcodeScanned={onScanned}
          />
          <View style={styles.scannerOverlay}>
            <View style={styles.scannerFrame} />
            <Text style={styles.scannerHint}>Align barcode inside the frame</Text>
          </View>
          <SafeAreaView edges={["top"]} style={styles.scannerTopBar}>
            <TouchableOpacity onPress={() => setScannerOpen(false)} style={styles.scannerClose} testID="scan-barcode-close">
              <Ionicons name="close" size={26} color={colors.white} />
            </TouchableOpacity>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function gradeColor(g: string) {
  const m: any = { a: "#00A86B", b: "#7BC043", c: "#F1C40F", d: "#E67E22", e: "#E53935" };
  return m[g.toLowerCase()] || colors.textPrimary;
}

function Tag({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: color }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color, textTransform: "capitalize" }}>{label}</Text>
    </View>
  );
}

function MealForm({ title, setTitle, mealType, setMealType }: { title: string; setTitle: (s: string) => void; mealType: any; setMealType: (t: any) => void }) {
  return (
    <>
      <Text style={styles.label}>Meal name</Text>
      <TextInput value={title} onChangeText={setTitle} style={styles.input} placeholder="Meal name" placeholderTextColor={colors.textTertiary} testID="scan-title-input" />
      <Text style={styles.label}>Meal type</Text>
      <View style={styles.typeRow}>
        {MEAL_TYPES.map((t) => (
          <TouchableOpacity key={t} onPress={() => setMealType(t)} style={[styles.typeChip, mealType === t && styles.typeChipActive]} testID={`scan-type-${t}`}>
            <Text style={[styles.typeChipText, mealType === t && { color: colors.white }]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </>
  );
}

function TotalsCard({ totalCal, p, c, f, extras }: { totalCal: number; p: number; c: number; f: number; extras?: { fiber_g?: number | null; sugar_g?: number | null; sodium_mg?: number | null } }) {
  const rows = [
    { l: "Calories", v: `${Math.round(totalCal)} cal` },
    { l: "Protein", v: `${Math.round(p)} g` },
    { l: "Carbs", v: `${Math.round(c)} g` },
    { l: "Fat", v: `${Math.round(f)} g` },
  ];
  if (extras) {
    if (extras.fiber_g != null) rows.push({ l: "Fiber", v: `${extras.fiber_g} g` });
    if (extras.sugar_g != null) rows.push({ l: "Sugar", v: `${extras.sugar_g} g` });
    if (extras.sodium_mg != null) rows.push({ l: "Sodium", v: `${extras.sodium_mg} mg` });
  }
  return (
    <View style={styles.totalsCard}>
      {rows.map((r, i) => (
        <View key={r.l} style={[styles.totalRow, i === rows.length - 1 && { borderBottomWidth: 0 }]}>
          <Text style={styles.totalLabel}>{r.l}</Text>
          <Text style={styles.totalVal}>{r.v}</Text>
        </View>
      ))}
    </View>
  );
}

function SaveBar({ saving, onSave, onReset }: { saving: boolean; onSave: () => void; onReset: () => void }) {
  return (
    <>
      <TouchableOpacity style={styles.saveBtn} onPress={onSave} disabled={saving} testID="scan-save-btn">
        {saving ? <ActivityIndicator color={colors.white} /> : (
          <>
            <Ionicons name="checkmark" size={20} color={colors.white} />
            <Text style={styles.saveBtnText}>Log meal</Text>
          </>
        )}
      </TouchableOpacity>
      <TouchableOpacity onPress={onReset} testID="scan-retake-btn" style={{ marginTop: 12, alignItems: "center" }}>
        <Text style={styles.retakeText}>Try again</Text>
      </TouchableOpacity>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 140 },
  title: { fontSize: 28, fontWeight: "900", color: colors.textPrimary, letterSpacing: -0.5 },
  modeRow: { flexDirection: "row", gap: 8, marginTop: 14, marginBottom: 20 },
  modeChip: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  modeChipActive: { backgroundColor: colors.black, borderColor: colors.black },
  modeChipText: { fontWeight: "800", fontSize: 13, color: colors.textPrimary },
  pickerRow: { flexDirection: "row", gap: 12 },
  pickBtn: { flex: 1, backgroundColor: colors.black, borderRadius: 20, paddingVertical: 26, alignItems: "center", gap: 10 },
  pickBtnText: { color: colors.white, fontWeight: "800", fontSize: 15 },
  previewWrap: { borderRadius: 24, overflow: "hidden", position: "relative", backgroundColor: colors.surface },
  preview: { width: "100%", aspectRatio: 1, resizeMode: "cover" },
  analyzingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", gap: 12 },
  analyzingText: { color: colors.white, fontWeight: "800", fontSize: 14 },
  voiceWrap: { alignItems: "center", paddingVertical: 20 },
  voiceCircle: { width: 120, height: 120, borderRadius: 999, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  voiceCircleActive: { backgroundColor: colors.danger },
  voiceTimer: { fontSize: 34, fontWeight: "900", color: colors.textPrimary, marginTop: 16, letterSpacing: -0.5 },
  voiceHint: { fontSize: 13, color: colors.textSecondary, marginTop: 6, textAlign: "center", paddingHorizontal: 20 },
  voiceBtn: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.black, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 999 },
  voiceBtnText: { color: colors.white, fontWeight: "800", fontSize: 15 },
  confidencePill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.accentSoft, marginBottom: 8 },
  confidenceText: { color: colors.accent, fontWeight: "800", fontSize: 12 },
  label: { fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1, color: colors.textSecondary, marginBottom: 6, marginTop: 16 },
  input: { borderWidth: 1.5, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 16, height: 52, fontSize: 15, color: colors.textPrimary, fontWeight: "600" },
  typeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  typeChip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  typeChipActive: { backgroundColor: colors.black, borderColor: colors.black },
  typeChipText: { fontWeight: "700", color: colors.textPrimary, fontSize: 13, textTransform: "capitalize" },
  totalsCard: { marginTop: 16, backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  totalLabel: { fontSize: 14, fontWeight: "700", color: colors.textSecondary },
  totalVal: { fontSize: 15, fontWeight: "900", color: colors.textPrimary },
  foodRow: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  foodName: { fontSize: 14, fontWeight: "800", color: colors.textPrimary },
  foodPortion: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  foodCal: { fontSize: 14, fontWeight: "900", color: colors.textPrimary },
  saveBtn: { marginTop: 22, backgroundColor: colors.accent, height: 58, borderRadius: 999, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: colors.white, fontWeight: "900", fontSize: 16 },
  retakeText: { color: colors.textSecondary, fontWeight: "700", fontSize: 13, textDecorationLine: "underline" },
  manualBtn: { width: 52, height: 52, borderRadius: 999, backgroundColor: colors.black, alignItems: "center", justifyContent: "center" },
  productHeader: { flexDirection: "row", gap: 14, padding: 14, backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: "center" },
  productImage: { width: 72, height: 72, borderRadius: 14 },
  productName: { fontSize: 16, fontWeight: "900", color: colors.textPrimary },
  productBrand: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  scannerOverlay: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", pointerEvents: "none" },
  scannerFrame: { width: 260, height: 160, borderWidth: 3, borderColor: colors.accent, borderRadius: 20 },
  scannerHint: { color: colors.white, marginTop: 16, fontWeight: "800", fontSize: 13 },
  scannerTopBar: { position: "absolute", top: 0, left: 0, right: 0, alignItems: "flex-end", padding: 12 },
  scannerClose: { width: 40, height: 40, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  photoCamGuideWrap: { position: "absolute", left: 0, right: 0, top: 0, bottom: 200, alignItems: "center", justifyContent: "center" },
  photoCamGuideFrame: { width: 280, height: 280, borderWidth: 3, borderColor: "rgba(255,255,255,0.85)", borderRadius: 28 },
  photoCamGuideText: { color: colors.white, marginTop: 16, fontWeight: "800", fontSize: 13, textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 4 },
  photoCamTopBar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8 },
  torchOn: { backgroundColor: "#FFD54F" },
  zoomWrap: { position: "absolute", left: 24, right: 24, bottom: 140, alignItems: "center" },
  zoomLabelPill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.6)", marginBottom: 8 },
  zoomLabelText: { color: colors.white, fontWeight: "900", fontSize: 12, letterSpacing: 0.5 },
  zoomTrack: { width: "100%", height: 28, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)", justifyContent: "center", paddingHorizontal: 2 },
  zoomFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(255,94,0,0.55)", borderRadius: 999 },
  zoomThumb: { position: "absolute", width: 22, height: 22, borderRadius: 999, backgroundColor: colors.white, top: 3, marginLeft: -11, borderWidth: 2, borderColor: colors.accent },
  zoomTicksRow: { flexDirection: "row", justifyContent: "space-between", alignSelf: "stretch", marginTop: 6, paddingHorizontal: 2 },
  zoomTickText: { color: "rgba(255,255,255,0.75)", fontWeight: "800", fontSize: 11 },
  zoomTickActive: { color: colors.accent },
  photoCamBottomBar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingHorizontal: 30, paddingVertical: 20, backgroundColor: "rgba(0,0,0,0.55)" },
  photoCamSideBtn: { width: 52, height: 52, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  photoCamShutter: { width: 78, height: 78, borderRadius: 999, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", borderWidth: 4, borderColor: "rgba(255,255,255,0.4)" },
  photoCamShutterInner: { width: 60, height: 60, borderRadius: 999, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.black },
  transcriptCard: { marginTop: 20, width: "100%", padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  transcriptLabel: { fontSize: 11, fontWeight: "800", color: colors.textSecondary, textTransform: "uppercase", letterSpacing: 1 },
  transcriptText: { fontSize: 14, color: colors.textPrimary, marginTop: 6, fontStyle: "italic", lineHeight: 20 },
});
