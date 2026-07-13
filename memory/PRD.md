# Nutriva — Product Requirements Doc

## Overview
Nutriva is an enterprise-grade AI Nutrition, Health & Wellness mobile app built with Expo (React Native) + FastAPI + MongoDB. It positions itself as an AI Health Coach, not just a calorie tracker.

## Auth
- Email + Password (JWT, bcrypt hashed)
- Google Sign-In via Emergent-managed OAuth
- 30-day JWT sessions with `Authorization: Bearer <token>`

## Core features (all implemented)
1. **Onboarding** — 25-step personalization wizard (sex, height, weight, age, goal, diet, obstacles, accomplishments) with animated projections + generated custom plan (calories/macros).
2. **AI Food Recognition** — Camera or gallery photo → Gemini 3 Pro vision returns foods, portions, macros, confidence.
3. **AI Nutrition Coach** — Multi-turn chat backed by Gemini 3 Pro; personalizes to user profile & goals.
4. **Voice meal logging** — Record → OpenAI Whisper transcription → Gemini structured food parsing.
5. **Barcode scanner** — expo-camera scanner + OpenFoodFacts lookup with Nutri-Score, NOVA, allergens/additives, health score.
6. **Meal logging** — Manual, AI, voice, barcode, or from plan. Full CRUD + filter by meal type.
7. **Water + weight tracking** — Daily water intake, weight history.
8. **Meal plans** — 7-day AI-generated plans (Gemini) + one-tap log per meal.
9. **Recipes** — AI-generated on-demand recipes with ingredients, steps, macros.
10. **Progress screen** — Trend charts (calories/protein/weight) + logging streak + goals-hit stats (7/14/30 day range).
11. **Grocery list** — Auto-aggregated from current meal plan with pantry check-off + progress bar.
12. **Achievements** — 11 unlockable badges (streaks, hydration, AI scan, plan generation, etc.).
13. **Nutriva Pro** — Stripe checkout + native iOS/Android IAP verification. Unlocks unlimited AI recipes & plans.
14. **Family accounts** — Owner + up to 5 members, share Pro subscription, code-based join.

## Tech stack
- **Frontend**: Expo SDK 54, expo-router, TypeScript, expo-camera, expo-audio, react-native-svg, expo-linear-gradient.
- **Backend**: FastAPI, Motor (async MongoDB), Pydantic, emergentintegrations (Gemini 3 Pro, OpenAI Whisper, Stripe).
- **DB**: MongoDB — users, profiles, meals, water_logs, weight_logs, chat_messages, recipes, meal_plans, families, payment_sessions, grocery_lists.
- **AI**: Gemini 3 Pro (vision + chat) via Emergent Universal LLM key, OpenAI Whisper-1 for STT.

## API surface (partial)
- `/api/auth/{register,login,google,me,logout}`
- `/api/profile/{onboarding,me}`
- `/api/meals/{recognize,voice,barcode,log,list,{id}}`
- `/api/water/log`, `/api/weight/{log,history}`
- `/api/coach/{message,history}`
- `/api/recipes/{generate,list,{id}}`, DELETE
- `/api/meal-plans/{generate,current,{id}/log}`
- `/api/progress/summary?days=7|14|30`
- `/api/achievements/list`
- `/api/grocery/{current,toggle,reset}`
- `/api/subscription/{status,checkout,session/{id}}`, `/api/webhooks/stripe`
- `/api/family/{create,join,me,leave,members/{id}}`
- `/api/iap/{verify}` (iOS App Store + Google Play)

## Not built (intentionally out of scope)
- Push notifications (requires user request + deployed build).
- Sleep/activity tracking UI (backend not required by user).
- GraphQL layer / read replicas / partitioning (REST + Mongo indexes are sufficient at this stage).

## Deployment
- Deploy via the Emergent "Publish" button (top right).
- Push notifications, IAP, Google Play/App Store connect require credentials only supplied at build time.
