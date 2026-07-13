# Nutriva — Product Requirements Doc

## Overview
Nutriva is an enterprise-grade AI Nutrition, Health & Wellness mobile app built with Expo (React Native) + FastAPI + MongoDB. It positions itself as an AI Health Coach, not just a calorie tracker.

## Auth
- Email + Password (JWT, bcrypt hashed, 30-day sessions)
- Google Sign-In via Emergent-managed OAuth

## Core features
1. **Onboarding** — 25-step wizard, animated projections, computed personalized daily plan.
2. **AI Food Recognition** — Camera photo → Gemini 3 Pro vision → foods + portions + macros + confidence.
3. **In-app Camera** — CameraView modal with pinch-to-zoom, draggable zoom slider (1×–5× + 5 presets), torch toggle, flip camera, shutter, gallery fallback, haptic feedback throughout.
4. **AI Nutrition Coach** — Multi-turn Gemini chat + weekly AI insight card summarizing the last 7 days.
5. **Voice meal logging** — Whisper transcription → Gemini food parsing.
6. **Barcode scanner** — expo-camera + OpenFoodFacts (Nutri-Score, NOVA, allergens, additives, health score).
7. **Meal logging & management** — Manual, AI, voice, barcode, from plan. Full CRUD + detail screen with edit, duplicate ("log again"), favorite ("quick add"), delete.
8. **Favorites** — Star meals for quick re-log.
9. **Water + weight tracking** — Daily water intake + weight history.
10. **Meal plans** — 7-day AI-generated plans + one-tap log per meal.
11. **Recipes** — AI-generated on-demand with ingredients, steps, macros.
12. **Progress screen** — Calorie/protein/weight trend charts + logging streak + goals-hit stats (7/14/30-day range).
13. **Grocery list** — Auto-aggregated from current meal plan with tap-to-check pantry + progress bar.
14. **Achievements** — 11 unlockable badges (streaks, hydration, AI scan, plan generation, etc.).
15. **Feedback** — In-app form (bug/feature/praise/other) submitting to backend for support triage.
16. **Nutriva Pro** — Stripe web checkout + native iOS/Android IAP verification.
17. **Family accounts** — Owner + up to 5 members, share Pro subscription, code-based join.
18. **Not-found route** — Auto-redirects to Home after 5s.

## Tech stack
- **Frontend**: Expo SDK 54 (React Native 0.81), expo-router, TypeScript, expo-camera, expo-audio, expo-haptics, react-native-gesture-handler, react-native-svg, react-native-iap + nitro-modules, expo-linear-gradient.
- **Backend**: FastAPI, Motor (async MongoDB), Pydantic, emergentintegrations (Gemini 3 Pro, OpenAI Whisper-1, Stripe).
- **DB**: MongoDB — users, profiles, meals, favorites, water_logs, weight_logs, chat_messages, recipes, meal_plans, families, payment_sessions, grocery_lists, feedback.

## API surface
- `/api/auth/{register,login,google,me,logout}`
- `/api/profile/{onboarding,me}`
- `/api/meals/{recognize,voice,barcode,log,list,{id},{id}/duplicate}` + `PATCH /meals/{id}`
- `/api/meals/favorites/{,list,{fav_id}}`
- `/api/water/log`, `/api/weight/{log,history}`
- `/api/coach/{message,history,weekly-insight}`
- `/api/recipes/{generate,list,{id}}`, DELETE
- `/api/meal-plans/{generate,current,{id}/log}`
- `/api/progress/summary?days={7,14,30}`
- `/api/achievements/list`
- `/api/grocery/{current,toggle,reset}`
- `/api/subscription/{status,checkout,session/{id}}`, `/api/webhooks/stripe`
- `/api/family/{create,join,me,leave,members/{id}}`
- `/api/iap/verify`
- `/api/feedback/submit`

## Deployment
- Deploy via the Emergent "Publish" button (top right).
- Native features (voice recording, IAP, camera on device) require a real dev/prod build (not Expo Go).
- Push notifications intentionally out of scope until user requests + build is generated with `google-services.json`.
- Env vars: `MONGO_URL`, `DB_NAME`, `EMERGENT_LLM_KEY`, `JWT_SECRET`, `STRIPE_API_KEY`, `FRONTEND_BASE_URL` — all in `/app/backend/.env`; frontend uses `EXPO_PUBLIC_BACKEND_URL`.
