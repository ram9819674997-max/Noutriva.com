"""Nutriva backend — AI Nutrition & Wellness API.

Features:
- Email/password JWT auth + Emergent-managed Google Sign-In
- Onboarding profile persistence
- AI food recognition via Gemini 3 Pro vision (emergentintegrations)
- AI Nutrition coach chat (Gemini 3 Pro, multi-turn)
- Meal, water, weight logging
- Daily nutrition summary
"""

import os
import uuid
import base64
import logging
import json
import asyncio
from datetime import datetime, timezone, timedelta, date
from pathlib import Path
from typing import List, Optional, Literal

import bcrypt
import jwt
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Header, Depends, UploadFile, File, Request
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr, Field

from emergentintegrations.llm.chat import (
    LlmChat,
    UserMessage,
    ImageContent,
)
from emergentintegrations.llm.openai.speech_to_text import OpenAISpeechToText
from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout,
    CheckoutSessionRequest,
)

# ---------------------------------------------------------------------------
# Environment
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
JWT_SECRET = os.environ.get("JWT_SECRET", "dev-secret")
JWT_ALGO = "HS256"
JWT_EXPIRE_DAYS = 30

STRIPE_API_KEY = os.environ.get("STRIPE_API_KEY", "")
NUTRIVA_PRO_PRICE_USD = 9.99
NUTRIVA_PRO_DAYS = 30
FRONTEND_BASE = os.environ.get("FRONTEND_BASE_URL", "")

# --- Native IAP config ---
IOS_BUNDLE_ID = os.environ.get("IOS_BUNDLE_ID", "com.emergent.ainutritioncoach.zur927")
IOS_APPSTORE_ISSUER_ID = os.environ.get("IOS_APPSTORE_ISSUER_ID", "")
IOS_APPSTORE_KEY_ID = os.environ.get("IOS_APPSTORE_KEY_ID", "")
IOS_APPSTORE_PRIVATE_KEY = os.environ.get("IOS_APPSTORE_PRIVATE_KEY", "").replace("\\n", "\n")
IOS_APPSTORE_USE_SANDBOX = os.environ.get("IOS_APPSTORE_USE_SANDBOX", "true").lower() == "true"
ANDROID_PACKAGE_NAME = os.environ.get("ANDROID_PACKAGE_NAME", "com.emergent.ainutritioncoach.zur927")
GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "")
IAP_PRO_MONTHLY_PRODUCT_ID = os.environ.get("IAP_PRO_MONTHLY_PRODUCT_ID", "com.emergent.ainutritioncoach.zur927.pro_monthly")

GEMINI_MODEL = "gemini-3.1-pro-preview"
GEMINI_PROVIDER = "gemini"

# ---------------------------------------------------------------------------
# Mongo
# ---------------------------------------------------------------------------
client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("nutriva")


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class RegisterInput(BaseModel):
    email: EmailStr
    password: str
    name: Optional[str] = None


class LoginInput(BaseModel):
    email: EmailStr
    password: str


class GoogleAuthInput(BaseModel):
    session_id: str  # temporary session id from Emergent redirect


class AuthResponse(BaseModel):
    token: str
    user: dict


class OnboardingInput(BaseModel):
    sex: Optional[str] = None
    workouts_per_week: Optional[str] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    date_of_birth: Optional[str] = None
    works_with_coach: Optional[bool] = None
    goal: Optional[Literal["lose", "maintain", "gain"]] = None
    desired_weight_kg: Optional[float] = None
    target_speed: Optional[str] = None  # slow / recommended / fast
    obstacles: Optional[List[str]] = None
    diet: Optional[str] = None
    accomplishments: Optional[List[str]] = None
    add_burned_back: Optional[bool] = None
    rollover_calories: Optional[bool] = None
    committed: Optional[bool] = None
    # computed plan
    daily_calories: Optional[int] = None
    daily_protein_g: Optional[int] = None
    daily_carbs_g: Optional[int] = None
    daily_fat_g: Optional[int] = None
    plan_deadline: Optional[str] = None


class MealRecognizeInput(BaseModel):
    image_base64: str  # data:image/...;base64,... OR raw base64


class RecognizedFood(BaseModel):
    name: str
    portion: str
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float


class MealRecognizeResponse(BaseModel):
    foods: List[RecognizedFood]
    total_calories: float
    total_protein_g: float
    total_carbs_g: float
    total_fat_g: float
    confidence: float
    title: str
    transcript: Optional[str] = None


class MealLogInput(BaseModel):
    title: str
    meal_type: Literal["breakfast", "lunch", "dinner", "snack"] = "snack"
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    portion: Optional[str] = None
    image_base64: Optional[str] = None  # optional thumbnail
    foods: Optional[List[dict]] = None
    logged_at: Optional[str] = None


class WaterLogInput(BaseModel):
    ml: int


class WeightLogInput(BaseModel):
    weight_kg: float


class CoachMessageInput(BaseModel):
    message: str
    session_id: Optional[str] = None


class BarcodeLookupInput(BaseModel):
    barcode: str
    serving_g: Optional[float] = None  # override serving size in grams


class BarcodeProduct(BaseModel):
    barcode: str
    name: str
    brand: Optional[str] = None
    image_url: Optional[str] = None
    serving_g: float
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    fiber_g: Optional[float] = None
    sugar_g: Optional[float] = None
    sodium_mg: Optional[float] = None
    ingredients: Optional[str] = None
    allergens: List[str] = []
    additives: List[str] = []
    nova_group: Optional[int] = None  # processing level 1-4
    nutrition_grade: Optional[str] = None  # a-e
    health_score: Optional[int] = None  # 0-100
    source: str = "openfoodfacts"


# ---- Recipes ----
class RecipeGenerateInput(BaseModel):
    prompt: Optional[str] = None  # user desire e.g. "high-protein vegetarian dinner"
    meal_type: Optional[str] = "dinner"
    servings: int = 2
    max_calories: Optional[int] = None
    dietary: Optional[List[str]] = None  # extra constraints e.g. ["gluten-free"]


class RecipeIngredient(BaseModel):
    name: str
    quantity: str


class Recipe(BaseModel):
    recipe_id: str
    title: str
    description: str
    servings: int
    prep_minutes: int
    cook_minutes: int
    ingredients: List[RecipeIngredient]
    steps: List[str]
    calories_per_serving: float
    protein_g_per_serving: float
    carbs_g_per_serving: float
    fat_g_per_serving: float
    tags: List[str] = []


# ---- Meal plans ----
class MealPlanGenerateInput(BaseModel):
    days: int = 7
    focus: Optional[str] = None  # e.g. "high protein"


class PlannedMeal(BaseModel):
    slot: Literal["breakfast", "lunch", "dinner", "snack"]
    name: str
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    ingredients: List[str] = []


class DayPlan(BaseModel):
    day: int  # 1..7
    total_calories: float
    total_protein_g: float
    total_carbs_g: float
    total_fat_g: float
    meals: List[PlannedMeal]


class MealPlan(BaseModel):
    plan_id: str
    generated_at: str
    days: List[DayPlan]
    focus: Optional[str] = None


# ---- Subscription ----
class CheckoutInput(BaseModel):
    return_path: Optional[str] = "/(tabs)/profile"


# ---- Family ----
class FamilyJoinInput(BaseModel):
    code: str


# ---- Native IAP ----
class IAPVerifyInput(BaseModel):
    platform: Literal["ios", "android"]
    product_id: str
    transaction_id: Optional[str] = None       # iOS: originalTransactionId or transactionId
    purchase_token: Optional[str] = None       # Android: purchaseToken


# ---------------------------------------------------------------------------
# Auth helpers
# ---------------------------------------------------------------------------
def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


def make_jwt(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRE_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def decode_jwt(token: str) -> Optional[str]:
    try:
        data = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
        return data.get("sub")
    except Exception:
        return None


async def current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    user_id = decode_jwt(token)
    if not user_id:
        # Fallback: treat as session_token (Google flow) — look up user_sessions
        session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
        if session:
            expires_at = session.get("expires_at")
            if isinstance(expires_at, datetime):
                if expires_at.tzinfo is None:
                    expires_at = expires_at.replace(tzinfo=timezone.utc)
                if expires_at < datetime.now(timezone.utc):
                    raise HTTPException(status_code=401, detail="Session expired")
            user_id = session.get("user_id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def new_user_id() -> str:
    return "user_" + uuid.uuid4().hex[:12]


def public_user(u: dict) -> dict:
    return {
        "user_id": u.get("user_id"),
        "email": u.get("email"),
        "name": u.get("name"),
        "picture": u.get("picture"),
        "onboarded": u.get("onboarded", False),
    }


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
app = FastAPI(title="Nutriva API")
api = APIRouter(prefix="/api")


@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.user_sessions.create_index("session_token", unique=True)
    await db.user_sessions.create_index("user_id")
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.meals.create_index([("user_id", 1), ("logged_at", -1)])
    await db.water_logs.create_index([("user_id", 1), ("day", 1)])
    await db.weight_logs.create_index([("user_id", 1), ("logged_at", -1)])
    await db.chat_messages.create_index([("user_id", 1), ("session_id", 1), ("created_at", 1)])
    await db.recipes.create_index([("user_id", 1), ("created_at", -1)])
    await db.meal_plans.create_index([("user_id", 1), ("created_at", -1)])
    await db.families.create_index("code", unique=True)
    await db.families.create_index("family_id", unique=True)
    await db.payment_sessions.create_index("session_id", unique=True)
    await db.favorites.create_index([("user_id", 1), ("created_at", -1)])
    await db.feedback.create_index([("user_id", 1), ("created_at", -1)])
    logger.info("Nutriva startup complete")


@app.on_event("shutdown")
async def shutdown():
    client.close()


# ---------------------------------------------------------------------------
# Auth endpoints
# ---------------------------------------------------------------------------
@api.post("/auth/register", response_model=AuthResponse)
async def register(inp: RegisterInput):
    existing = await db.users.find_one({"email": inp.email.lower()}, {"_id": 0})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user_id = new_user_id()
    doc = {
        "user_id": user_id,
        "email": inp.email.lower(),
        "password_hash": hash_password(inp.password),
        "name": inp.name or inp.email.split("@")[0],
        "picture": None,
        "provider": "email",
        "onboarded": False,
        "created_at": datetime.now(timezone.utc),
    }
    await db.users.insert_one(doc)
    return AuthResponse(token=make_jwt(user_id), user=public_user(doc))


@api.post("/auth/login", response_model=AuthResponse)
async def login(inp: LoginInput):
    user = await db.users.find_one({"email": inp.email.lower()}, {"_id": 0})
    if not user or not user.get("password_hash") or not verify_password(inp.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return AuthResponse(token=make_jwt(user["user_id"]), user=public_user(user))


@api.post("/auth/google", response_model=AuthResponse)
async def google_auth(inp: GoogleAuthInput):
    # Verify session_id with Emergent
    async with httpx.AsyncClient(timeout=15) as hx:
        r = await hx.get(
            "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
            headers={"X-Session-ID": inp.session_id},
        )
    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="Google session invalid")
    data = r.json()
    email = (data.get("email") or "").lower()
    if not email:
        raise HTTPException(status_code=401, detail="Google session missing email")
    session_token = data.get("session_token")
    picture = data.get("picture")
    name = data.get("name")

    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user:
        user_id = new_user_id()
        user = {
            "user_id": user_id,
            "email": email,
            "password_hash": None,
            "name": name,
            "picture": picture,
            "provider": "google",
            "onboarded": False,
            "created_at": datetime.now(timezone.utc),
        }
        await db.users.insert_one(user)
    else:
        # Merge new info
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"picture": picture or user.get("picture"), "name": name or user.get("name")}},
        )
        user["picture"] = picture or user.get("picture")
        user["name"] = name or user.get("name")

    # Store user_sessions for session_token as fallback auth
    if session_token:
        await db.user_sessions.update_one(
            {"session_token": session_token},
            {
                "$set": {
                    "session_token": session_token,
                    "user_id": user["user_id"],
                    "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
                    "created_at": datetime.now(timezone.utc),
                }
            },
            upsert=True,
        )

    return AuthResponse(token=make_jwt(user["user_id"]), user=public_user(user))


@api.get("/auth/me")
async def me(user: dict = Depends(current_user)):
    return public_user(user)


@api.post("/auth/logout")
async def logout(user: dict = Depends(current_user)):
    await db.user_sessions.delete_many({"user_id": user["user_id"]})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Onboarding profile
# ---------------------------------------------------------------------------
@api.post("/profile/onboarding")
async def save_onboarding(inp: OnboardingInput, user: dict = Depends(current_user)):
    doc = inp.dict(exclude_none=True)
    doc["updated_at"] = datetime.now(timezone.utc)
    await db.profiles.update_one(
        {"user_id": user["user_id"]}, {"$set": {**doc, "user_id": user["user_id"]}}, upsert=True
    )
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"onboarded": True}})
    return {"ok": True}


@api.get("/profile/me")
async def get_profile(user: dict = Depends(current_user)):
    prof = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"user": public_user(user), "profile": prof or {}}


# ---------------------------------------------------------------------------
# AI Food recognition (Gemini 3 Pro vision)
# ---------------------------------------------------------------------------
FOOD_VISION_SYSTEM = """You are Nutriva's expert food recognition AI. When given a food photo, identify every visible food item, estimate realistic portion sizes, and provide accurate nutrition estimates.

You MUST reply ONLY with a compact JSON object matching this schema (no markdown fences, no commentary):
{
  "title": "short meal title (e.g. Grilled Chicken Bowl)",
  "confidence": 0.0-1.0,
  "foods": [
    { "name": "food name", "portion": "e.g. 150g / 1 bowl", "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number }
  ]
}

Be realistic. If you cannot identify a food, still make your best estimate and lower the confidence."""


def _strip_data_url(b64: str) -> str:
    if "," in b64 and b64.strip().startswith("data:"):
        return b64.split(",", 1)[1]
    return b64


@api.post("/meals/recognize", response_model=MealRecognizeResponse)
async def recognize_meal(inp: MealRecognizeInput, user: dict = Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")
    b64 = _strip_data_url(inp.image_base64)
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"vision-{user['user_id']}-{uuid.uuid4().hex[:8]}",
            system_message=FOOD_VISION_SYSTEM,
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)
        img = ImageContent(image_base64=b64)
        msg = UserMessage(
            text="Identify the foods in this photo and return ONLY the JSON schema described.",
            file_contents=[img],
        )
        raw = await chat.send_message(msg)
        text = raw if isinstance(raw, str) else str(raw)
    except Exception as e:
        logger.exception("Gemini vision error")
        raise HTTPException(status_code=502, detail=f"AI recognition failed: {e}")

    # Extract JSON block
    try:
        cleaned = text.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.strip("`")
            # remove leading json label
            if cleaned.lower().startswith("json"):
                cleaned = cleaned[4:].lstrip()
        # Find first { .. last }
        s = cleaned.find("{")
        e = cleaned.rfind("}")
        if s >= 0 and e > s:
            cleaned = cleaned[s : e + 1]
        data = json.loads(cleaned)
    except Exception:
        logger.error("Failed to parse Gemini JSON output: %s", text[:500])
        raise HTTPException(status_code=502, detail="AI response could not be parsed")

    foods_raw = data.get("foods") or []
    foods: List[RecognizedFood] = []
    for f in foods_raw:
        try:
            foods.append(
                RecognizedFood(
                    name=str(f.get("name", "Unknown")),
                    portion=str(f.get("portion", "1 serving")),
                    calories=float(f.get("calories", 0) or 0),
                    protein_g=float(f.get("protein_g", 0) or 0),
                    carbs_g=float(f.get("carbs_g", 0) or 0),
                    fat_g=float(f.get("fat_g", 0) or 0),
                )
            )
        except Exception:
            continue
    if not foods:
        foods = [RecognizedFood(name="Unrecognized food", portion="1 serving", calories=0, protein_g=0, carbs_g=0, fat_g=0)]

    return MealRecognizeResponse(
        foods=foods,
        total_calories=round(sum(f.calories for f in foods), 1),
        total_protein_g=round(sum(f.protein_g for f in foods), 1),
        total_carbs_g=round(sum(f.carbs_g for f in foods), 1),
        total_fat_g=round(sum(f.fat_g for f in foods), 1),
        confidence=float(data.get("confidence", 0.75) or 0.75),
        title=str(data.get("title", "Meal")),
    )


# ---------------------------------------------------------------------------
# Meals CRUD
# ---------------------------------------------------------------------------
def _day_key(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d")


@api.post("/meals/log")
async def log_meal(inp: MealLogInput, user: dict = Depends(current_user)):
    meal_id = "meal_" + uuid.uuid4().hex[:12]
    logged_at = datetime.now(timezone.utc)
    if inp.logged_at:
        try:
            logged_at = datetime.fromisoformat(inp.logged_at.replace("Z", "+00:00"))
        except Exception:
            pass
    doc = {
        "meal_id": meal_id,
        "user_id": user["user_id"],
        "title": inp.title,
        "meal_type": inp.meal_type,
        "calories": inp.calories,
        "protein_g": inp.protein_g,
        "carbs_g": inp.carbs_g,
        "fat_g": inp.fat_g,
        "portion": inp.portion,
        "image_base64": inp.image_base64,
        "foods": inp.foods or [],
        "logged_at": logged_at,
        "day": _day_key(logged_at),
    }
    await db.meals.insert_one(doc)
    doc.pop("_id", None)
    doc["logged_at"] = doc["logged_at"].isoformat()
    return {"ok": True, "meal": doc}


@api.get("/meals/list")
async def list_meals(day: Optional[str] = None, limit: int = 100, user: dict = Depends(current_user)):
    q: dict = {"user_id": user["user_id"]}
    if day:
        q["day"] = day
    cur = db.meals.find(q, {"_id": 0}).sort("logged_at", -1).limit(limit)
    items = []
    async for m in cur:
        if isinstance(m.get("logged_at"), datetime):
            m["logged_at"] = m["logged_at"].isoformat()
        items.append(m)
    return {"meals": items}


@api.delete("/meals/{meal_id}")
async def delete_meal(meal_id: str, user: dict = Depends(current_user)):
    r = await db.meals.delete_one({"meal_id": meal_id, "user_id": user["user_id"]})
    return {"ok": r.deleted_count > 0}


class MealUpdateInput(BaseModel):
    title: Optional[str] = None
    meal_type: Optional[Literal["breakfast", "lunch", "dinner", "snack"]] = None
    calories: Optional[float] = None
    protein_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fat_g: Optional[float] = None
    portion: Optional[str] = None


@api.patch("/meals/{meal_id}")
async def update_meal(meal_id: str, inp: MealUpdateInput, user: dict = Depends(current_user)):
    update = inp.dict(exclude_none=True)
    if not update:
        return {"ok": True}
    update["updated_at"] = datetime.now(timezone.utc)
    r = await db.meals.update_one({"meal_id": meal_id, "user_id": user["user_id"]}, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Meal not found")
    return {"ok": True}


@api.get("/meals/{meal_id}")
async def get_meal(meal_id: str, user: dict = Depends(current_user)):
    m = await db.meals.find_one({"meal_id": meal_id, "user_id": user["user_id"]}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Meal not found")
    if isinstance(m.get("logged_at"), datetime):
        m["logged_at"] = m["logged_at"].isoformat()
    return m


@api.post("/meals/{meal_id}/duplicate")
async def duplicate_meal(meal_id: str, user: dict = Depends(current_user)):
    src = await db.meals.find_one({"meal_id": meal_id, "user_id": user["user_id"]}, {"_id": 0})
    if not src:
        raise HTTPException(status_code=404, detail="Meal not found")
    now = datetime.now(timezone.utc)
    new_id = "meal_" + uuid.uuid4().hex[:12]
    doc = {**src, "meal_id": new_id, "logged_at": now, "day": _day_key(now)}
    doc.pop("updated_at", None)
    await db.meals.insert_one(doc)
    doc.pop("_id", None)
    doc["logged_at"] = now.isoformat()
    return {"ok": True, "meal": doc}


# ---- Favourite meals ----
class FavoriteInput(BaseModel):
    title: str
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    portion: Optional[str] = None
    foods: Optional[List[dict]] = None


@api.post("/meals/favorites")
async def add_favorite(inp: FavoriteInput, user: dict = Depends(current_user)):
    fav_id = "fav_" + uuid.uuid4().hex[:10]
    doc = {
        "fav_id": fav_id,
        "user_id": user["user_id"],
        "title": inp.title,
        "calories": inp.calories,
        "protein_g": inp.protein_g,
        "carbs_g": inp.carbs_g,
        "fat_g": inp.fat_g,
        "portion": inp.portion,
        "foods": inp.foods or [],
        "created_at": datetime.now(timezone.utc),
    }
    await db.favorites.insert_one(doc)
    doc.pop("_id", None)
    doc["created_at"] = doc["created_at"].isoformat()
    return {"ok": True, "favorite": doc}


@api.get("/meals/favorites/list")
async def list_favorites(user: dict = Depends(current_user)):
    cur = db.favorites.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1)
    items = []
    async for f in cur:
        if isinstance(f.get("created_at"), datetime):
            f["created_at"] = f["created_at"].isoformat()
        items.append(f)
    return {"favorites": items}


@api.delete("/meals/favorites/{fav_id}")
async def delete_favorite(fav_id: str, user: dict = Depends(current_user)):
    r = await db.favorites.delete_one({"fav_id": fav_id, "user_id": user["user_id"]})
    return {"ok": r.deleted_count > 0}


# ---------------------------------------------------------------------------
# Nutrition summary
# ---------------------------------------------------------------------------
@api.get("/nutrition/today")
async def nutrition_today(user: dict = Depends(current_user)):
    day = _day_key(datetime.now(timezone.utc))
    cur = db.meals.find({"user_id": user["user_id"], "day": day}, {"_id": 0}).limit(100)
    totals = {"calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0}
    async for m in cur:
        totals["calories"] += m.get("calories", 0) or 0
        totals["protein_g"] += m.get("protein_g", 0) or 0
        totals["carbs_g"] += m.get("carbs_g", 0) or 0
        totals["fat_g"] += m.get("fat_g", 0) or 0
    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    goals = {
        "calories": profile.get("daily_calories", 2000),
        "protein_g": profile.get("daily_protein_g", 120),
        "carbs_g": profile.get("daily_carbs_g", 220),
        "fat_g": profile.get("daily_fat_g", 65),
    }
    # Water today
    water_doc = await db.water_logs.find_one({"user_id": user["user_id"], "day": day}, {"_id": 0}) or {}
    water_ml = water_doc.get("total_ml", 0)
    return {
        "day": day,
        "totals": {k: round(v, 1) for k, v in totals.items()},
        "goals": goals,
        "water_ml": water_ml,
        "water_goal_ml": 2500,
    }


# ---------------------------------------------------------------------------
# Water + weight
# ---------------------------------------------------------------------------
@api.post("/water/log")
async def water_log(inp: WaterLogInput, user: dict = Depends(current_user)):
    day = _day_key(datetime.now(timezone.utc))
    await db.water_logs.update_one(
        {"user_id": user["user_id"], "day": day},
        {"$inc": {"total_ml": inp.ml}, "$set": {"updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    doc = await db.water_logs.find_one({"user_id": user["user_id"], "day": day}, {"_id": 0})
    return {"ok": True, "total_ml": doc.get("total_ml", 0) if doc else 0}


@api.post("/weight/log")
async def weight_log(inp: WeightLogInput, user: dict = Depends(current_user)):
    doc = {
        "log_id": "wl_" + uuid.uuid4().hex[:10],
        "user_id": user["user_id"],
        "weight_kg": inp.weight_kg,
        "logged_at": datetime.now(timezone.utc),
    }
    await db.weight_logs.insert_one(doc)
    doc.pop("_id", None)
    doc["logged_at"] = doc["logged_at"].isoformat()
    return {"ok": True, "log": doc}


@api.get("/weight/history")
async def weight_history(user: dict = Depends(current_user)):
    cur = db.weight_logs.find({"user_id": user["user_id"]}, {"_id": 0}).sort("logged_at", 1).limit(365)
    items = []
    async for w in cur:
        if isinstance(w.get("logged_at"), datetime):
            w["logged_at"] = w["logged_at"].isoformat()
        items.append(w)
    return {"logs": items}


# ---------------------------------------------------------------------------
# AI Nutrition Coach (Gemini 3 Pro chat with history)
# ---------------------------------------------------------------------------
COACH_SYSTEM_TEMPLATE = """You are Nutriva Coach — a friendly, expert AI nutrition and wellness coach.

You provide personalized, science-based advice on nutrition, meals, macros, hydration, sleep, and healthy habits. You reference the user's goals, recent meals, and progress when helpful. Be concise, warm, and motivational — keep replies under ~150 words unless the user asks for detail. Never give medical diagnoses; suggest consulting a professional for medical issues.

USER PROFILE:
{profile}
"""


async def _load_history(user_id: str, session_id: str, limit: int = 20) -> List[dict]:
    cur = db.chat_messages.find(
        {"user_id": user_id, "session_id": session_id}, {"_id": 0}
    ).sort("created_at", 1).limit(limit)
    msgs = []
    async for m in cur:
        msgs.append(m)
    return msgs


@api.post("/coach/message")
async def coach_message(inp: CoachMessageInput, user: dict = Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")

    session_id = inp.session_id or f"coach-{user['user_id']}"
    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    profile_str = json.dumps({k: v for k, v in profile.items() if k != "user_id"}, default=str)[:600]

    # Load recent turns and replay them
    history = await _load_history(user["user_id"], session_id)

    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=session_id,
            system_message=COACH_SYSTEM_TEMPLATE.format(profile=profile_str),
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)

        # Replay history so the model has context (send_message returns str)
        for m in history:
            role = m.get("role")
            text = m.get("content", "")
            if role == "user":
                await chat.send_message(UserMessage(text=text))
            # assistant history is implicitly built by the library's send_message loop only for user turns;
            # so this is a simplified replay: user messages only re-added.

        reply = await chat.send_message(UserMessage(text=inp.message))
        reply_text = reply if isinstance(reply, str) else str(reply)
    except Exception as e:
        logger.exception("Coach LLM error")
        raise HTTPException(status_code=502, detail=f"Coach failed: {e}")

    now = datetime.now(timezone.utc)
    await db.chat_messages.insert_many(
        [
            {
                "user_id": user["user_id"],
                "session_id": session_id,
                "role": "user",
                "content": inp.message,
                "created_at": now,
            },
            {
                "user_id": user["user_id"],
                "session_id": session_id,
                "role": "assistant",
                "content": reply_text,
                "created_at": datetime.now(timezone.utc),
            },
        ]
    )

    return {"reply": reply_text, "session_id": session_id}


@api.get("/coach/history")
async def coach_history(session_id: Optional[str] = None, user: dict = Depends(current_user)):
    sid = session_id or f"coach-{user['user_id']}"
    cur = db.chat_messages.find({"user_id": user["user_id"], "session_id": sid}, {"_id": 0}).sort("created_at", 1).limit(500)
    items = []
    async for m in cur:
        if isinstance(m.get("created_at"), datetime):
            m["created_at"] = m["created_at"].isoformat()
        items.append(m)
    return {"messages": items, "session_id": sid}


# ---------------------------------------------------------------------------
# Barcode lookup (OpenFoodFacts)
# ---------------------------------------------------------------------------
OFF_URL = "https://world.openfoodfacts.org/api/v2/product/{barcode}.json"


def _nutrition_grade_to_score(grade: Optional[str]) -> Optional[int]:
    if not grade:
        return None
    mapping = {"a": 90, "b": 75, "c": 55, "d": 35, "e": 15}
    return mapping.get(grade.lower())


@api.post("/meals/barcode", response_model=BarcodeProduct)
async def lookup_barcode(inp: BarcodeLookupInput, user: dict = Depends(current_user)):
    code = inp.barcode.strip()
    if not code or not code.isdigit() or len(code) < 6:
        raise HTTPException(status_code=400, detail="Invalid barcode")
    try:
        async with httpx.AsyncClient(timeout=15) as hx:
            r = await hx.get(
                OFF_URL.format(barcode=code),
                params={"fields": "product_name,brands,image_front_small_url,serving_size,nutriments,ingredients_text,allergens_tags,additives_tags,nova_group,nutrition_grades,generic_name"},
            )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Barcode service error: {e}")
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="Barcode service failed")
    data = r.json()
    if data.get("status") != 1 or not data.get("product"):
        raise HTTPException(status_code=404, detail="Product not found in database")
    p = data["product"]
    nutr = p.get("nutriments", {}) or {}

    # Prefer per-serving values; else use per-100g scaled by serving size
    serving_size_str = (p.get("serving_size") or "").strip()  # e.g. "30 g"
    serving_g = inp.serving_g
    if serving_g is None:
        try:
            token = serving_size_str.split(" ")[0].replace(",", ".")
            serving_g = float(token)
        except Exception:
            serving_g = 100.0
    if serving_g <= 0 or serving_g > 1000:
        serving_g = 100.0

    def per100(key: str) -> float:
        v = nutr.get(f"{key}_100g")
        try:
            return float(v) if v is not None else 0.0
        except Exception:
            return 0.0

    scale = serving_g / 100.0
    cal_kcal = per100("energy-kcal")
    if not cal_kcal:
        # Some products only have energy in kJ
        cal_kcal = per100("energy") / 4.184 if per100("energy") else 0.0

    product = BarcodeProduct(
        barcode=code,
        name=(p.get("product_name") or p.get("generic_name") or "Unknown product").strip() or "Unknown product",
        brand=(p.get("brands") or None),
        image_url=p.get("image_front_small_url"),
        serving_g=round(serving_g, 1),
        calories=round(cal_kcal * scale, 1),
        protein_g=round(per100("proteins") * scale, 1),
        carbs_g=round(per100("carbohydrates") * scale, 1),
        fat_g=round(per100("fat") * scale, 1),
        fiber_g=round(per100("fiber") * scale, 1) if per100("fiber") else None,
        sugar_g=round(per100("sugars") * scale, 1) if per100("sugars") else None,
        sodium_mg=round(per100("sodium") * scale * 1000, 1) if per100("sodium") else None,
        ingredients=p.get("ingredients_text") or None,
        allergens=[t.split(":")[-1].replace("-", " ") for t in (p.get("allergens_tags") or [])][:8],
        additives=[t.split(":")[-1] for t in (p.get("additives_tags") or [])][:12],
        nova_group=int(p["nova_group"]) if p.get("nova_group") else None,
        nutrition_grade=(p.get("nutrition_grades") or None),
        health_score=_nutrition_grade_to_score(p.get("nutrition_grades")),
    )
    return product


# ---------------------------------------------------------------------------
# Voice meal logging (Whisper -> Gemini parsing)
# ---------------------------------------------------------------------------
VOICE_PARSE_SYSTEM = """You are Nutriva's voice-meal parser. Given a short natural-language description of a meal (e.g. "I had two eggs, toast with butter, and a coffee with milk"), return ONLY compact JSON with realistic nutrition estimates:
{
  "title": "short meal title",
  "confidence": 0.0-1.0,
  "foods": [
    { "name": "food name", "portion": "e.g. 2 whole / 150g / 1 cup", "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number }
  ]
}
No markdown, no commentary. If the text is not about food, return an empty foods array with confidence 0."""


@api.post("/meals/voice", response_model=MealRecognizeResponse)
async def voice_meal(
    file: UploadFile = File(...),
    user: dict = Depends(current_user),
):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")

    # Save to a temp file preserving extension
    filename = file.filename or "audio.m4a"
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "m4a"
    if ext not in {"m4a", "mp3", "mp4", "mpeg", "mpga", "wav", "webm"}:
        ext = "m4a"
    tmp_path = f"/tmp/nutriva_voice_{uuid.uuid4().hex[:10]}.{ext}"
    try:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Empty audio file")
        with open(tmp_path, "wb") as f:
            f.write(content)

        # 1) Transcribe via Whisper
        stt = OpenAISpeechToText(api_key=EMERGENT_LLM_KEY)
        with open(tmp_path, "rb") as audio_fh:
            transcript_resp = await stt.transcribe(file=audio_fh, model="whisper-1", response_format="json")
        # litellm returns an object; text is either .text or dict-like
        transcript = getattr(transcript_resp, "text", None)
        if transcript is None and isinstance(transcript_resp, dict):
            transcript = transcript_resp.get("text")
        transcript = (transcript or "").strip()
        if not transcript:
            raise HTTPException(status_code=502, detail="Could not transcribe audio")
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Whisper transcription error")
        raise HTTPException(status_code=502, detail=f"Voice transcription failed: {e}")
    finally:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass

    # 2) Parse transcript into structured foods via Gemini
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"voice-{user['user_id']}-{uuid.uuid4().hex[:8]}",
            system_message=VOICE_PARSE_SYSTEM,
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)
        raw = await chat.send_message(UserMessage(text=f"Meal description: {transcript}\nReturn JSON only."))
        text = raw if isinstance(raw, str) else str(raw)
    except Exception as e:
        logger.exception("Voice parse LLM error")
        raise HTTPException(status_code=502, detail=f"AI parse failed: {e}")

    try:
        cleaned = text.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.strip("`")
            if cleaned.lower().startswith("json"):
                cleaned = cleaned[4:].lstrip()
        s = cleaned.find("{")
        e = cleaned.rfind("}")
        if s >= 0 and e > s:
            cleaned = cleaned[s : e + 1]
        parsed = json.loads(cleaned)
    except Exception:
        logger.error("Failed to parse voice JSON output: %s", text[:500])
        raise HTTPException(status_code=502, detail="AI response could not be parsed")

    foods_raw = parsed.get("foods") or []
    foods: List[RecognizedFood] = []
    for f in foods_raw:
        try:
            foods.append(
                RecognizedFood(
                    name=str(f.get("name", "Unknown")),
                    portion=str(f.get("portion", "1 serving")),
                    calories=float(f.get("calories", 0) or 0),
                    protein_g=float(f.get("protein_g", 0) or 0),
                    carbs_g=float(f.get("carbs_g", 0) or 0),
                    fat_g=float(f.get("fat_g", 0) or 0),
                )
            )
        except Exception:
            continue

    return MealRecognizeResponse(
        foods=foods,
        total_calories=round(sum(x.calories for x in foods), 1),
        total_protein_g=round(sum(x.protein_g for x in foods), 1),
        total_carbs_g=round(sum(x.carbs_g for x in foods), 1),
        total_fat_g=round(sum(x.fat_g for x in foods), 1),
        confidence=float(parsed.get("confidence", 0.7) or 0.7),
        title=str(parsed.get("title", transcript[:60] or "Voice meal")),
        transcript=transcript,
    )


# ---------------------------------------------------------------------------
# Pro / Subscription helpers
# ---------------------------------------------------------------------------
async def _pro_owner_id(user: dict) -> Optional[str]:
    """Return the user_id whose Pro entitlement covers `user` (self or family owner)."""
    fam_id = user.get("family_id")
    if fam_id:
        fam = await db.families.find_one({"family_id": fam_id}, {"_id": 0})
        if fam:
            owner = await db.users.find_one({"user_id": fam.get("owner_id")}, {"_id": 0})
            if owner:
                pro_until = owner.get("pro_until")
                if pro_until:
                    if isinstance(pro_until, datetime):
                        if pro_until.tzinfo is None:
                            pro_until = pro_until.replace(tzinfo=timezone.utc)
                        if pro_until >= datetime.now(timezone.utc):
                            return owner.get("user_id")
    pro_until = user.get("pro_until")
    if pro_until:
        if isinstance(pro_until, datetime):
            if pro_until.tzinfo is None:
                pro_until = pro_until.replace(tzinfo=timezone.utc)
            if pro_until >= datetime.now(timezone.utc):
                return user.get("user_id")
    return None


async def is_pro(user: dict) -> bool:
    return (await _pro_owner_id(user)) is not None


def _parse_json_object(text: str) -> dict:
    """Extract the first JSON object from an LLM response."""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].lstrip()
    s = cleaned.find("{")
    e = cleaned.rfind("}")
    if s >= 0 and e > s:
        cleaned = cleaned[s : e + 1]
    return json.loads(cleaned)


# ---------------------------------------------------------------------------
# Recipes (AI-generated)
# ---------------------------------------------------------------------------
RECIPE_SYSTEM = """You are Nutriva's expert chef and nutritionist. Generate a delicious, healthy, realistic recipe based on the user's request and their profile.

Reply ONLY with a compact JSON object (no markdown fences, no commentary):
{
  "title": "Recipe name",
  "description": "1-2 sentence description",
  "servings": number,
  "prep_minutes": number,
  "cook_minutes": number,
  "ingredients": [{"name": "chicken breast", "quantity": "300g"}],
  "steps": ["Step 1 text", "Step 2 text"],
  "calories_per_serving": number,
  "protein_g_per_serving": number,
  "carbs_g_per_serving": number,
  "fat_g_per_serving": number,
  "tags": ["dinner", "high-protein"]
}
Use realistic nutrition estimates. Steps should be clear and concise. Keep prep + cook under 60 minutes unless the user asks for a special meal.
"""


@api.post("/recipes/generate", response_model=Recipe)
async def generate_recipe(inp: RecipeGenerateInput, user: dict = Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")
    # Free tier: 3 recipes per week; Pro: unlimited
    if not await is_pro(user):
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        count = await db.recipes.count_documents({"user_id": user["user_id"], "created_at": {"$gte": cutoff}})
        if count >= 3:
            raise HTTPException(status_code=402, detail="Free tier limit: 3 recipes/week. Upgrade to Pro for unlimited.")

    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    prof_str = json.dumps({k: profile.get(k) for k in ("goal", "diet", "daily_calories", "daily_protein_g", "obstacles", "accomplishments") if profile.get(k) is not None})[:400]

    parts = [
        f"User profile: {prof_str or 'no profile'}.",
        f"Meal type: {inp.meal_type or 'any'}. Servings: {inp.servings}.",
    ]
    if inp.max_calories:
        parts.append(f"Max calories/serving: {inp.max_calories}.")
    if inp.dietary:
        parts.append(f"Additional constraints: {', '.join(inp.dietary)}.")
    if inp.prompt:
        parts.append(f"User asks: {inp.prompt}")

    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"recipe-{user['user_id']}-{uuid.uuid4().hex[:8]}",
            system_message=RECIPE_SYSTEM,
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)
        raw = await chat.send_message(UserMessage(text=" ".join(parts) + " Return JSON only."))
        text = raw if isinstance(raw, str) else str(raw)
        data = _parse_json_object(text)
    except json.JSONDecodeError:
        raise HTTPException(status_code=502, detail="Recipe AI response could not be parsed")
    except Exception as e:
        logger.exception("Recipe generation error")
        raise HTTPException(status_code=502, detail=f"Recipe generation failed: {e}")

    ing = [RecipeIngredient(name=str(i.get("name", "")), quantity=str(i.get("quantity", ""))) for i in (data.get("ingredients") or [])]
    recipe = Recipe(
        recipe_id="rec_" + uuid.uuid4().hex[:12],
        title=str(data.get("title", "Recipe"))[:120],
        description=str(data.get("description", ""))[:400],
        servings=int(data.get("servings", inp.servings) or inp.servings),
        prep_minutes=int(data.get("prep_minutes", 10) or 10),
        cook_minutes=int(data.get("cook_minutes", 15) or 15),
        ingredients=ing,
        steps=[str(s) for s in (data.get("steps") or [])],
        calories_per_serving=float(data.get("calories_per_serving", 0) or 0),
        protein_g_per_serving=float(data.get("protein_g_per_serving", 0) or 0),
        carbs_g_per_serving=float(data.get("carbs_g_per_serving", 0) or 0),
        fat_g_per_serving=float(data.get("fat_g_per_serving", 0) or 0),
        tags=[str(t) for t in (data.get("tags") or [])],
    )

    doc = recipe.dict()
    doc.update({"user_id": user["user_id"], "created_at": datetime.now(timezone.utc)})
    await db.recipes.insert_one(doc)
    return recipe


@api.get("/recipes/list")
async def list_recipes(limit: int = 50, user: dict = Depends(current_user)):
    cur = db.recipes.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).limit(limit)
    items = []
    async for r in cur:
        if isinstance(r.get("created_at"), datetime):
            r["created_at"] = r["created_at"].isoformat()
        items.append(r)
    return {"recipes": items}


@api.get("/recipes/{recipe_id}")
async def get_recipe(recipe_id: str, user: dict = Depends(current_user)):
    r = await db.recipes.find_one({"recipe_id": recipe_id, "user_id": user["user_id"]}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Recipe not found")
    if isinstance(r.get("created_at"), datetime):
        r["created_at"] = r["created_at"].isoformat()
    return r


@api.delete("/recipes/{recipe_id}")
async def delete_recipe(recipe_id: str, user: dict = Depends(current_user)):
    r = await db.recipes.delete_one({"recipe_id": recipe_id, "user_id": user["user_id"]})
    return {"ok": r.deleted_count > 0}


# ---------------------------------------------------------------------------
# Meal Plans (AI-generated 7-day)
# ---------------------------------------------------------------------------
PLAN_SYSTEM = """You are Nutriva's expert meal planner. Generate a realistic {days}-day meal plan matching the user's daily calorie & macro goals and diet.

Reply ONLY with a compact JSON object (no markdown, no commentary):
{{
  "focus": "short summary",
  "days": [
    {{
      "day": 1,
      "meals": [
        {{"slot":"breakfast","name":"Oats with berries","calories":420,"protein_g":18,"carbs_g":60,"fat_g":12,"ingredients":["oats","milk","berries"]}},
        {{"slot":"lunch", ...}},
        {{"slot":"dinner", ...}},
        {{"slot":"snack", ...}}
      ]
    }}
  ]
}}

Make meals realistic, varied across the days, and respect the user's diet + goals. Keep each meal under 800 calories unless the user's target is high.
"""


@api.post("/meal-plans/generate", response_model=MealPlan)
async def generate_meal_plan(inp: MealPlanGenerateInput, user: dict = Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")
    # Free tier: 1 plan/week; Pro: unlimited
    if not await is_pro(user):
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        count = await db.meal_plans.count_documents({"user_id": user["user_id"], "created_at": {"$gte": cutoff}})
        if count >= 1:
            raise HTTPException(status_code=402, detail="Free tier limit: 1 meal plan/week. Upgrade to Pro for unlimited.")

    days = max(1, min(14, inp.days))
    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    prof_str = json.dumps({k: profile.get(k) for k in ("goal", "diet", "daily_calories", "daily_protein_g", "daily_carbs_g", "daily_fat_g") if profile.get(k) is not None}, default=str)[:400]

    prompt_lines = [
        f"User profile: {prof_str or 'no profile'}.",
        f"Generate {days} days.",
    ]
    if inp.focus:
        prompt_lines.append(f"Focus: {inp.focus}")

    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"plan-{user['user_id']}-{uuid.uuid4().hex[:8]}",
            system_message=PLAN_SYSTEM.format(days=days),
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)
        raw = await chat.send_message(UserMessage(text=" ".join(prompt_lines) + " Return JSON only."))
        text = raw if isinstance(raw, str) else str(raw)
        data = _parse_json_object(text)
    except json.JSONDecodeError:
        raise HTTPException(status_code=502, detail="Plan AI response could not be parsed")
    except Exception as e:
        logger.exception("Plan generation error")
        raise HTTPException(status_code=502, detail=f"Meal plan generation failed: {e}")

    day_plans: List[DayPlan] = []
    for d in (data.get("days") or [])[:days]:
        raw_meals = d.get("meals") or []
        meals: List[PlannedMeal] = []
        for m in raw_meals:
            slot = str(m.get("slot", "snack")).lower()
            if slot not in ("breakfast", "lunch", "dinner", "snack"):
                slot = "snack"
            meals.append(
                PlannedMeal(
                    slot=slot,  # type: ignore
                    name=str(m.get("name", "Meal"))[:120],
                    calories=float(m.get("calories", 0) or 0),
                    protein_g=float(m.get("protein_g", 0) or 0),
                    carbs_g=float(m.get("carbs_g", 0) or 0),
                    fat_g=float(m.get("fat_g", 0) or 0),
                    ingredients=[str(i) for i in (m.get("ingredients") or [])][:12],
                )
            )
        day_plans.append(
            DayPlan(
                day=int(d.get("day", len(day_plans) + 1)),
                total_calories=round(sum(m.calories for m in meals), 1),
                total_protein_g=round(sum(m.protein_g for m in meals), 1),
                total_carbs_g=round(sum(m.carbs_g for m in meals), 1),
                total_fat_g=round(sum(m.fat_g for m in meals), 1),
                meals=meals,
            )
        )

    plan = MealPlan(
        plan_id="mp_" + uuid.uuid4().hex[:12],
        generated_at=datetime.now(timezone.utc).isoformat(),
        days=day_plans,
        focus=str(data.get("focus")) if data.get("focus") else inp.focus,
    )

    doc = plan.dict()
    doc.update({"user_id": user["user_id"], "created_at": datetime.now(timezone.utc)})
    await db.meal_plans.insert_one(doc)
    return plan


@api.get("/meal-plans/current")
async def get_current_meal_plan(user: dict = Depends(current_user)):
    doc = await db.meal_plans.find_one({"user_id": user["user_id"]}, {"_id": 0}, sort=[("created_at", -1)])
    if not doc:
        return {"plan": None}
    if isinstance(doc.get("created_at"), datetime):
        doc["created_at"] = doc["created_at"].isoformat()
    return {"plan": doc}


@api.post("/meal-plans/{plan_id}/log")
async def log_plan_meal(plan_id: str, day: int, slot: str, user: dict = Depends(current_user)):
    plan = await db.meal_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]}, {"_id": 0})
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    day_data = next((d for d in plan.get("days", []) if d.get("day") == day), None)
    if not day_data:
        raise HTTPException(status_code=404, detail="Day not found")
    meal = next((m for m in day_data.get("meals", []) if str(m.get("slot")).lower() == slot.lower()), None)
    if not meal:
        raise HTTPException(status_code=404, detail="Meal slot not found in plan")

    now = datetime.now(timezone.utc)
    meal_id = "meal_" + uuid.uuid4().hex[:12]
    meal_type = slot.lower() if slot.lower() in ("breakfast", "lunch", "dinner", "snack") else "snack"
    doc = {
        "meal_id": meal_id,
        "user_id": user["user_id"],
        "title": meal.get("name", "Planned meal"),
        "meal_type": meal_type,
        "calories": float(meal.get("calories", 0) or 0),
        "protein_g": float(meal.get("protein_g", 0) or 0),
        "carbs_g": float(meal.get("carbs_g", 0) or 0),
        "fat_g": float(meal.get("fat_g", 0) or 0),
        "portion": None,
        "image_base64": None,
        "foods": [
            {
                "name": meal.get("name"),
                "portion": "1 serving",
                "calories": float(meal.get("calories", 0) or 0),
                "protein_g": float(meal.get("protein_g", 0) or 0),
                "carbs_g": float(meal.get("carbs_g", 0) or 0),
                "fat_g": float(meal.get("fat_g", 0) or 0),
            }
        ],
        "logged_at": now,
        "day": _day_key(now),
        "from_plan": {"plan_id": plan_id, "day": day, "slot": slot},
    }
    await db.meals.insert_one(doc)
    doc.pop("_id", None)
    doc["logged_at"] = now.isoformat()
    return {"ok": True, "meal": doc}


# ---------------------------------------------------------------------------
# Subscription (Nutriva Pro)
# ---------------------------------------------------------------------------
def _stripe() -> StripeCheckout:
    if not STRIPE_API_KEY:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    base = FRONTEND_BASE.rstrip("/") if FRONTEND_BASE else ""
    return StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=f"{base}/api/webhooks/stripe" if base else None)


@api.get("/subscription/status")
async def subscription_status(user: dict = Depends(current_user)):
    pro_owner = await _pro_owner_id(user)
    pro_until = user.get("pro_until")
    pro_source = "family" if (pro_owner and pro_owner != user["user_id"]) else ("self" if pro_owner else None)
    # If Pro via family, expose the owner's pro_until (so members see when it ends)
    if pro_source == "family":
        owner = await db.users.find_one({"user_id": pro_owner}, {"_id": 0, "pro_until": 1})
        if owner and owner.get("pro_until"):
            pro_until = owner["pro_until"]
    if isinstance(pro_until, datetime):
        pro_until = pro_until.astimezone(timezone.utc).isoformat()
    return {
        "is_pro": pro_owner is not None,
        "pro_source": pro_source,
        "pro_until": pro_until,
        "price_usd": NUTRIVA_PRO_PRICE_USD,
        "days_per_purchase": NUTRIVA_PRO_DAYS,
    }


@api.post("/subscription/checkout")
async def subscription_checkout(inp: CheckoutInput, user: dict = Depends(current_user)):
    stripe_client = _stripe()
    base = FRONTEND_BASE.rstrip("/") if FRONTEND_BASE else ""
    return_path = inp.return_path or "/(tabs)/profile"
    session_id_placeholder = "{CHECKOUT_SESSION_ID}"
    success_url = f"{base}{return_path}?upgrade=success&session_id={session_id_placeholder}"
    cancel_url = f"{base}{return_path}?upgrade=cancel"
    req = CheckoutSessionRequest(
        amount=NUTRIVA_PRO_PRICE_USD,
        currency="usd",
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={
            "user_id": user["user_id"],
            "product": "nutriva_pro_30d",
        },
    )
    try:
        resp = await stripe_client.create_checkout_session(req)
    except Exception as e:
        logger.exception("Stripe checkout error")
        raise HTTPException(status_code=502, detail=f"Checkout failed: {e}")

    await db.payment_sessions.insert_one({
        "session_id": resp.session_id,
        "user_id": user["user_id"],
        "amount": NUTRIVA_PRO_PRICE_USD,
        "status": "pending",
        "created_at": datetime.now(timezone.utc),
    })
    return {"url": resp.url, "session_id": resp.session_id}


async def _fulfill_pro(user_id: str, session_id: Optional[str] = None) -> bool:
    """Extend user's pro_until by NUTRIVA_PRO_DAYS. Idempotent per session_id."""
    if session_id:
        existing = await db.payment_sessions.find_one({"session_id": session_id}, {"_id": 0})
        if existing and existing.get("status") == "fulfilled":
            return False
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        return False
    now = datetime.now(timezone.utc)
    pu = user.get("pro_until")
    if isinstance(pu, datetime):
        if pu.tzinfo is None:
            pu = pu.replace(tzinfo=timezone.utc)
        base = pu if pu > now else now
    else:
        base = now
    new_until = base + timedelta(days=NUTRIVA_PRO_DAYS)
    await db.users.update_one({"user_id": user_id}, {"$set": {"pro_until": new_until}})
    if session_id:
        await db.payment_sessions.update_one(
            {"session_id": session_id},
            {"$set": {"status": "fulfilled", "fulfilled_at": now}},
        )
    return True


@api.get("/subscription/session/{session_id}")
async def subscription_session_status(session_id: str, user: dict = Depends(current_user)):
    """Polling endpoint the frontend uses after returning from Stripe checkout."""
    stripe_client = _stripe()
    try:
        status = await stripe_client.get_checkout_status(session_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Checkout status failed: {e}")

    session = await db.payment_sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not session or session.get("user_id") != user["user_id"]:
        raise HTTPException(status_code=404, detail="Session not found")

    if status.payment_status == "paid":
        await _fulfill_pro(user["user_id"], session_id=session_id)

    return {
        "session_id": session_id,
        "status": status.status,
        "payment_status": status.payment_status,
    }


@app.post("/api/webhooks/stripe")
async def stripe_webhook(request: Request):
    payload = await request.body()
    signature = request.headers.get("stripe-signature")
    stripe_client = _stripe()
    try:
        evt = await stripe_client.handle_webhook(payload=payload, signature=signature)
    except Exception as e:
        logger.exception("Webhook parse error")
        raise HTTPException(status_code=400, detail=f"Invalid webhook: {e}")

    if evt.event_type == "checkout.session.completed" and evt.payment_status == "paid":
        user_id = (evt.metadata or {}).get("user_id")
        if user_id:
            await _fulfill_pro(user_id, session_id=evt.session_id)
    return {"received": True}


# ---------------------------------------------------------------------------
# Family accounts
# ---------------------------------------------------------------------------
def _new_family_code() -> str:
    import random
    import string
    return "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


@api.post("/family/create")
async def create_family(user: dict = Depends(current_user)):
    existing = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if existing and existing.get("family_id"):
        raise HTTPException(status_code=400, detail="Already in a family. Leave first.")
    family_id = "fam_" + uuid.uuid4().hex[:10]
    code = _new_family_code()
    # ensure unique code
    for _ in range(5):
        if not await db.families.find_one({"code": code}):
            break
        code = _new_family_code()
    doc = {
        "family_id": family_id,
        "code": code,
        "owner_id": user["user_id"],
        "member_ids": [user["user_id"]],
        "created_at": datetime.now(timezone.utc),
    }
    await db.families.insert_one(doc)
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"family_id": family_id}})
    return {"family_id": family_id, "code": code, "owner_id": user["user_id"]}


@api.post("/family/join")
async def join_family(inp: FamilyJoinInput, user: dict = Depends(current_user)):
    existing = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if existing and existing.get("family_id"):
        raise HTTPException(status_code=400, detail="Already in a family. Leave first.")
    fam = await db.families.find_one({"code": inp.code.strip().upper()}, {"_id": 0})
    if not fam:
        raise HTTPException(status_code=404, detail="Family code not found")
    if len(fam.get("member_ids", [])) >= 6:
        raise HTTPException(status_code=400, detail="Family is full (max 6 members)")
    await db.families.update_one(
        {"family_id": fam["family_id"]},
        {"$addToSet": {"member_ids": user["user_id"]}},
    )
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"family_id": fam["family_id"]}})
    return {"family_id": fam["family_id"], "code": fam["code"]}


@api.get("/family/me")
async def get_my_family(user: dict = Depends(current_user)):
    fam_id = user.get("family_id")
    if not fam_id:
        return {"family": None}
    fam = await db.families.find_one({"family_id": fam_id}, {"_id": 0})
    if not fam:
        return {"family": None}
    member_ids = fam.get("member_ids", [])
    members_cur = db.users.find({"user_id": {"$in": member_ids}}, {"_id": 0, "password_hash": 0})
    members = []
    async for u in members_cur:
        pu = u.get("pro_until")
        if isinstance(pu, datetime):
            u["pro_until"] = pu.astimezone(timezone.utc).isoformat()
        members.append({
            "user_id": u.get("user_id"),
            "email": u.get("email"),
            "name": u.get("name"),
            "picture": u.get("picture"),
            "is_owner": u.get("user_id") == fam.get("owner_id"),
            "pro_until": u.get("pro_until"),
        })
    return {
        "family": {
            "family_id": fam["family_id"],
            "code": fam["code"],
            "owner_id": fam["owner_id"],
            "members": members,
        }
    }


@api.post("/family/leave")
async def leave_family(user: dict = Depends(current_user)):
    fam_id = user.get("family_id")
    if not fam_id:
        raise HTTPException(status_code=400, detail="Not in a family")
    fam = await db.families.find_one({"family_id": fam_id}, {"_id": 0})
    if not fam:
        await db.users.update_one({"user_id": user["user_id"]}, {"$unset": {"family_id": ""}})
        return {"ok": True}
    # If owner leaves and there are others, transfer ownership to the next member
    remaining = [m for m in fam.get("member_ids", []) if m != user["user_id"]]
    if fam.get("owner_id") == user["user_id"]:
        if remaining:
            await db.families.update_one(
                {"family_id": fam_id},
                {"$set": {"owner_id": remaining[0], "member_ids": remaining}},
            )
        else:
            await db.families.delete_one({"family_id": fam_id})
    else:
        await db.families.update_one({"family_id": fam_id}, {"$pull": {"member_ids": user["user_id"]}})
    await db.users.update_one({"user_id": user["user_id"]}, {"$unset": {"family_id": ""}})
    return {"ok": True}


@api.delete("/family/members/{member_id}")
async def remove_family_member(member_id: str, user: dict = Depends(current_user)):
    fam_id = user.get("family_id")
    if not fam_id:
        raise HTTPException(status_code=400, detail="Not in a family")
    fam = await db.families.find_one({"family_id": fam_id}, {"_id": 0})
    if not fam or fam.get("owner_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only the family owner can remove members")
    if member_id == user["user_id"]:
        raise HTTPException(status_code=400, detail="Use /family/leave to leave your own family")
    await db.families.update_one({"family_id": fam_id}, {"$pull": {"member_ids": member_id}})
    await db.users.update_one({"user_id": member_id}, {"$unset": {"family_id": ""}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Native IAP (iOS App Store + Google Play) receipt validation
# ---------------------------------------------------------------------------
def _generate_apple_jwt() -> str:
    if not (IOS_APPSTORE_ISSUER_ID and IOS_APPSTORE_KEY_ID and IOS_APPSTORE_PRIVATE_KEY):
        raise HTTPException(status_code=500, detail="iOS App Store credentials not configured")
    now = int(datetime.now(timezone.utc).timestamp())
    payload = {
        "iss": IOS_APPSTORE_ISSUER_ID,
        "iat": now,
        "exp": now + 1200,
        "aud": "appstoreconnect-v1",
        "bid": IOS_BUNDLE_ID,
    }
    headers = {"kid": IOS_APPSTORE_KEY_ID, "typ": "JWT"}
    return jwt.encode(payload, IOS_APPSTORE_PRIVATE_KEY, algorithm="ES256", headers=headers)


async def _verify_ios_receipt(transaction_id: str) -> dict:
    """Verify an iOS transaction with the App Store Server API. Returns parsed subscription info."""
    token = _generate_apple_jwt()
    host = "api.storekit-sandbox.itunes.apple.com" if IOS_APPSTORE_USE_SANDBOX else "api.storekit.itunes.apple.com"
    url = f"https://{host}/inApps/v1/transactions/{transaction_id}"
    async with httpx.AsyncClient(timeout=15) as hx:
        r = await hx.get(url, headers={"Authorization": f"Bearer {token}"})
    if r.status_code != 200:
        # Fallback: try the other environment (Apple recommends handling both)
        alt_host = "api.storekit.itunes.apple.com" if IOS_APPSTORE_USE_SANDBOX else "api.storekit-sandbox.itunes.apple.com"
        alt_url = f"https://{alt_host}/inApps/v1/transactions/{transaction_id}"
        async with httpx.AsyncClient(timeout=15) as hx:
            r = await hx.get(alt_url, headers={"Authorization": f"Bearer {token}"})
    if r.status_code != 200:
        raise HTTPException(status_code=400, detail=f"Apple verify failed: {r.status_code} {r.text[:200]}")
    data = r.json()
    signed = data.get("signedTransactionInfo")
    if not signed:
        raise HTTPException(status_code=400, detail="No signed transaction info from Apple")
    # signedTransactionInfo is a JWS: header.payload.signature (base64url)
    try:
        parts = signed.split(".")
        payload_json = jwt.utils.base64url_decode(parts[1] + "==").decode("utf-8")
        return json.loads(payload_json)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cannot decode Apple transaction: {e}")


def _verify_android_purchase_sync(product_id: str, purchase_token: str) -> dict:
    """Blocking call — runs in a thread from asyncio.to_thread."""
    if not GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:
        raise HTTPException(status_code=500, detail="Google Play service account not configured")
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"google-api-python-client not installed: {e}")
    try:
        sa_info = json.loads(GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)
    except Exception:
        raise HTTPException(status_code=500, detail="Invalid GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (must be raw JSON)")

    creds = service_account.Credentials.from_service_account_info(
        sa_info, scopes=["https://www.googleapis.com/auth/androidpublisher"]
    )
    svc = build("androidpublisher", "v3", credentials=creds, cache_discovery=False)
    try:
        return (
            svc.purchases()
            .subscriptionsv2()
            .get(packageName=ANDROID_PACKAGE_NAME, token=purchase_token)
            .execute()
        )
    except Exception:
        # Fallback to v1 subscriptions.get
        try:
            return (
                svc.purchases()
                .subscriptions()
                .get(packageName=ANDROID_PACKAGE_NAME, subscriptionId=product_id, token=purchase_token)
                .execute()
            )
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Google Play verify failed: {e}")


@api.post("/iap/products")
async def iap_products(user: dict = Depends(current_user)):
    """Return the list of native product IDs the client should query from StoreKit / Play Billing."""
    return {
        "products": [
            {
                "product_id": IAP_PRO_MONTHLY_PRODUCT_ID,
                "tier": "pro_monthly",
                "days": NUTRIVA_PRO_DAYS,
            }
        ]
    }


@api.post("/iap/verify")
async def iap_verify(inp: IAPVerifyInput, user: dict = Depends(current_user)):
    """Server-side receipt validation for iOS App Store & Google Play. Grants 30 days of Pro on success."""
    if inp.product_id != IAP_PRO_MONTHLY_PRODUCT_ID:
        raise HTTPException(status_code=400, detail="Unknown product_id")

    # Idempotency: skip if we already fulfilled this specific transaction
    key = inp.transaction_id or inp.purchase_token or ""
    if key:
        existing = await db.iap_receipts.find_one({"key": key}, {"_id": 0})
        if existing and existing.get("status") == "fulfilled":
            return {"ok": True, "already_fulfilled": True}

    expires_at: Optional[datetime] = None

    if inp.platform == "ios":
        if not inp.transaction_id:
            raise HTTPException(status_code=400, detail="Missing transaction_id for iOS")
        info = await _verify_ios_receipt(inp.transaction_id)
        # Validate bundle + product
        if info.get("bundleId") and info["bundleId"] != IOS_BUNDLE_ID:
            raise HTTPException(status_code=400, detail="Bundle ID mismatch")
        if info.get("productId") != IAP_PRO_MONTHLY_PRODUCT_ID:
            raise HTTPException(status_code=400, detail="Product ID mismatch")
        # expiresDate is in ms epoch for auto-renewables
        expires_ms = info.get("expiresDate")
        if expires_ms:
            expires_at = datetime.fromtimestamp(int(expires_ms) / 1000, tz=timezone.utc)

    else:  # android
        if not inp.purchase_token:
            raise HTTPException(status_code=400, detail="Missing purchase_token for Android")
        info = await asyncio.to_thread(_verify_android_purchase_sync, inp.product_id, inp.purchase_token)
        # v2: lineItems[].expiryTime (RFC3339). v1: expiryTimeMillis
        line = (info.get("lineItems") or [{}])[0]
        exp_str = line.get("expiryTime") or info.get("expiryTimeMillis")
        if exp_str:
            try:
                if str(exp_str).isdigit():
                    expires_at = datetime.fromtimestamp(int(exp_str) / 1000, tz=timezone.utc)
                else:
                    expires_at = datetime.fromisoformat(str(exp_str).replace("Z", "+00:00"))
            except Exception:
                expires_at = None

    # Fallback to +30d if we couldn't parse expiry
    if not expires_at:
        expires_at = datetime.now(timezone.utc) + timedelta(days=NUTRIVA_PRO_DAYS)

    now = datetime.now(timezone.utc)
    current_until = user.get("pro_until")
    if isinstance(current_until, datetime):
        if current_until.tzinfo is None:
            current_until = current_until.replace(tzinfo=timezone.utc)
        # take the later of the two so we never SHRINK entitlement
        if current_until > expires_at:
            expires_at = current_until

    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"pro_until": expires_at}})
    await db.iap_receipts.update_one(
        {"key": key or f"{user['user_id']}-{uuid.uuid4().hex[:8]}"},
        {
            "$set": {
                "key": key,
                "user_id": user["user_id"],
                "platform": inp.platform,
                "product_id": inp.product_id,
                "status": "fulfilled",
                "expires_at": expires_at,
                "fulfilled_at": now,
            }
        },
        upsert=True,
    )
    return {"ok": True, "pro_until": expires_at.astimezone(timezone.utc).isoformat()}


# ---------------------------------------------------------------------------
# Progress / Analytics (weekly + monthly aggregates, streaks)
# ---------------------------------------------------------------------------
def _iso_day(d: date) -> str:
    return d.strftime("%Y-%m-%d")


@api.get("/progress/summary")
async def progress_summary(days: int = 7, user: dict = Depends(current_user)):
    """Return per-day totals for the last `days` days + streaks + weight trend."""
    days = max(1, min(60, days))
    today = datetime.now(timezone.utc).date()
    start_dt = datetime.combine(today - timedelta(days=days - 1), datetime.min.time(), tzinfo=timezone.utc)

    # Fetch meals in range
    cur = db.meals.find(
        {"user_id": user["user_id"], "logged_at": {"$gte": start_dt}},
        {"_id": 0, "day": 1, "calories": 1, "protein_g": 1, "carbs_g": 1, "fat_g": 1},
    )
    per_day: dict = {}
    async for m in cur:
        d = m.get("day") or _iso_day(today)
        agg = per_day.setdefault(d, {"calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0})
        agg["calories"] += m.get("calories", 0) or 0
        agg["protein_g"] += m.get("protein_g", 0) or 0
        agg["carbs_g"] += m.get("carbs_g", 0) or 0
        agg["fat_g"] += m.get("fat_g", 0) or 0

    # Water in range
    water_cur = db.water_logs.find(
        {"user_id": user["user_id"], "day": {"$gte": _iso_day(today - timedelta(days=days - 1))}},
        {"_id": 0, "day": 1, "total_ml": 1},
    )
    water_by_day: dict = {}
    async for w in water_cur:
        water_by_day[w["day"]] = w.get("total_ml", 0) or 0

    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    cal_goal = profile.get("daily_calories", 2000) or 2000
    protein_goal = profile.get("daily_protein_g", 120) or 120

    daily = []
    for i in range(days):
        d = today - timedelta(days=days - 1 - i)
        key = _iso_day(d)
        agg = per_day.get(key, {"calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0})
        daily.append({
            "day": key,
            "calories": round(agg["calories"], 1),
            "protein_g": round(agg["protein_g"], 1),
            "carbs_g": round(agg["carbs_g"], 1),
            "fat_g": round(agg["fat_g"], 1),
            "water_ml": water_by_day.get(key, 0),
            "hit_calorie_goal": agg["calories"] > 0 and abs(agg["calories"] - cal_goal) <= cal_goal * 0.1,
            "hit_protein_goal": agg["protein_g"] >= protein_goal * 0.9,
        })

    # Streaks: consecutive days where any meal was logged, counting back from today
    today_key = _iso_day(today)
    logging_streak = 0
    for offset in range(0, 60):
        k = _iso_day(today - timedelta(days=offset))
        if per_day.get(k, {}).get("calories", 0) > 0:
            logging_streak += 1
        elif offset == 0:
            # today may not have logged yet; check yesterday-based streak
            if per_day.get(_iso_day(today - timedelta(days=1)), {}).get("calories", 0) > 0:
                continue
            break
        else:
            break

    # Weight history (last N days)
    weight_cur = db.weight_logs.find(
        {"user_id": user["user_id"], "logged_at": {"$gte": start_dt}},
        {"_id": 0, "weight_kg": 1, "logged_at": 1},
    ).sort("logged_at", 1)
    weights = []
    async for w in weight_cur:
        la = w.get("logged_at")
        if isinstance(la, datetime):
            la = la.isoformat()
        weights.append({"weight_kg": w.get("weight_kg"), "logged_at": la})

    # Averages
    n = max(1, len(daily))
    avg_cal = round(sum(d["calories"] for d in daily) / n, 1)
    avg_prot = round(sum(d["protein_g"] for d in daily) / n, 1)
    days_hit_cal = sum(1 for d in daily if d["hit_calorie_goal"])
    days_hit_prot = sum(1 for d in daily if d["hit_protein_goal"])
    days_logged = sum(1 for d in daily if d["calories"] > 0)

    return {
        "range_days": days,
        "daily": daily,
        "weights": weights,
        "averages": {"calories": avg_cal, "protein_g": avg_prot},
        "streaks": {"logging_streak_days": logging_streak},
        "goals_hit": {
            "calorie_days": days_hit_cal,
            "protein_days": days_hit_prot,
            "logged_days": days_logged,
            "of_days": days,
        },
        "cal_goal": cal_goal,
        "protein_goal": protein_goal,
    }


# ---------------------------------------------------------------------------
# Achievements
# ---------------------------------------------------------------------------
ACHIEVEMENT_DEFS = [
    {"id": "first_meal", "title": "First bite", "desc": "Log your very first meal", "icon": "restaurant"},
    {"id": "streak_3", "title": "3-day streak", "desc": "Log meals 3 days in a row", "icon": "flame"},
    {"id": "streak_7", "title": "Week warrior", "desc": "Log meals 7 days in a row", "icon": "trophy"},
    {"id": "streak_30", "title": "Consistency king", "desc": "Log meals 30 days in a row", "icon": "medal"},
    {"id": "water_hero", "title": "Hydration hero", "desc": "Hit 2.5L water in one day", "icon": "water"},
    {"id": "weight_first", "title": "Weight watcher", "desc": "Log your first weight", "icon": "scale"},
    {"id": "coach_chat", "title": "Curious mind", "desc": "Chat with the AI Coach", "icon": "chatbubble-ellipses"},
    {"id": "ai_scan", "title": "Camera chef", "desc": "Use AI photo recognition", "icon": "camera"},
    {"id": "barcode_scan", "title": "Barcode buster", "desc": "Scan a product barcode", "icon": "barcode"},
    {"id": "recipe_generated", "title": "AI chef", "desc": "Generate an AI recipe", "icon": "sparkles"},
    {"id": "plan_generated", "title": "Planner", "desc": "Generate a weekly meal plan", "icon": "calendar"},
]


@api.get("/achievements/list")
async def achievements_list(user: dict = Depends(current_user)):
    uid = user["user_id"]
    # Compute state
    meal_count = await db.meals.count_documents({"user_id": uid})
    weight_count = await db.weight_logs.count_documents({"user_id": uid})
    coach_msg = await db.chat_messages.count_documents({"user_id": uid, "role": "user"})
    recipe_count = await db.recipes.count_documents({"user_id": uid})
    plan_count = await db.meal_plans.count_documents({"user_id": uid})
    max_water = 0
    async for w in db.water_logs.find({"user_id": uid}, {"_id": 0, "total_ml": 1}):
        if (w.get("total_ml") or 0) > max_water:
            max_water = w["total_ml"]

    # Compute logging streak (same logic as progress)
    today = datetime.now(timezone.utc).date()
    days_span = 60
    logged_days: set = set()
    start_dt = datetime.combine(today - timedelta(days=days_span - 1), datetime.min.time(), tzinfo=timezone.utc)
    async for m in db.meals.find(
        {"user_id": uid, "logged_at": {"$gte": start_dt}},
        {"_id": 0, "day": 1},
    ):
        if m.get("day"):
            logged_days.add(m["day"])
    streak = 0
    for offset in range(0, days_span):
        k = (today - timedelta(days=offset)).strftime("%Y-%m-%d")
        if k in logged_days:
            streak += 1
        elif offset == 0:
            continue  # allow today-not-yet
        else:
            break

    # Detect meal-source flags
    barcode_meal = await db.meals.find_one(
        {"user_id": uid, "portion": {"$regex": r"^\d+g$"}}, {"_id": 0, "meal_id": 1}
    )
    ai_scan_meal = await db.meals.find_one(
        {"user_id": uid, "image_base64": {"$ne": None}}, {"_id": 0, "meal_id": 1}
    )

    unlocks = {
        "first_meal": meal_count >= 1,
        "streak_3": streak >= 3,
        "streak_7": streak >= 7,
        "streak_30": streak >= 30,
        "water_hero": max_water >= 2500,
        "weight_first": weight_count >= 1,
        "coach_chat": coach_msg >= 1,
        "ai_scan": ai_scan_meal is not None,
        "barcode_scan": barcode_meal is not None,
        "recipe_generated": recipe_count >= 1,
        "plan_generated": plan_count >= 1,
    }

    items = []
    for a in ACHIEVEMENT_DEFS:
        items.append({**a, "unlocked": bool(unlocks.get(a["id"], False))})
    unlocked_count = sum(1 for x in items if x["unlocked"])
    return {"total": len(items), "unlocked": unlocked_count, "achievements": items}


# ---------------------------------------------------------------------------
# Grocery list (from meal plan or recipes)
# ---------------------------------------------------------------------------
def _canonical_ingredient(name: str) -> str:
    n = (name or "").lower().strip()
    for stopword in [" fresh", " frozen", " chopped", " sliced", " diced", " raw", " cooked", " boneless", " skinless", " large", " small", " medium", " ripe"]:
        n = n.replace(stopword, "")
    n = " ".join(n.split())
    return n or "item"


@api.get("/grocery/current")
async def grocery_current(user: dict = Depends(current_user)):
    """Return grocery list for the user's most recent meal plan.

    Merges checked/pantry state stored per user under `grocery_lists`.
    """
    plan = await db.meal_plans.find_one({"user_id": user["user_id"]}, {"_id": 0}, sort=[("created_at", -1)])
    if not plan:
        return {"plan_id": None, "items": []}

    plan_id = plan["plan_id"]

    # Aggregate ingredient counts across the plan
    counter: dict = {}
    for day in plan.get("days", []):
        for meal in day.get("meals", []):
            for ing in (meal.get("ingredients") or []):
                key = _canonical_ingredient(str(ing))
                counter[key] = counter.get(key, 0) + 1

    state = await db.grocery_lists.find_one({"user_id": user["user_id"], "plan_id": plan_id}, {"_id": 0}) or {}
    checked = set(state.get("checked", []))

    items = [
        {"name": name, "used_in_meals": count, "checked": name in checked}
        for name, count in sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))
    ]
    return {"plan_id": plan_id, "items": items, "total": len(items), "checked_count": len(checked)}


class GroceryToggleInput(BaseModel):
    name: str
    checked: bool


@api.post("/grocery/toggle")
async def grocery_toggle(inp: GroceryToggleInput, user: dict = Depends(current_user)):
    plan = await db.meal_plans.find_one({"user_id": user["user_id"]}, {"_id": 0}, sort=[("created_at", -1)])
    if not plan:
        raise HTTPException(status_code=404, detail="No meal plan found")
    plan_id = plan["plan_id"]
    name = _canonical_ingredient(inp.name)
    op = "$addToSet" if inp.checked else "$pull"
    await db.grocery_lists.update_one(
        {"user_id": user["user_id"], "plan_id": plan_id},
        {op: {"checked": name}, "$set": {"updated_at": datetime.now(timezone.utc), "user_id": user["user_id"], "plan_id": plan_id}},
        upsert=True,
    )
    return {"ok": True, "name": name, "checked": inp.checked}


@api.post("/grocery/reset")
async def grocery_reset(user: dict = Depends(current_user)):
    plan = await db.meal_plans.find_one({"user_id": user["user_id"]}, {"_id": 0}, sort=[("created_at", -1)])
    if not plan:
        return {"ok": True}
    await db.grocery_lists.update_one(
        {"user_id": user["user_id"], "plan_id": plan["plan_id"]},
        {"$set": {"checked": [], "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"ok": True}


# ---------------------------------------------------------------------------
# Weekly AI insight (Gemini summary of last 7 days for the Coach tab)
# ---------------------------------------------------------------------------
INSIGHT_SYSTEM = """You are Nutriva's AI insights writer. Given a user's last-7-day nutrition summary + their profile, write ONE friendly, actionable insight in <=45 words. Highlight one positive win + one specific, small improvement. Avoid medical claims."""


@api.get("/coach/weekly-insight")
async def weekly_insight(user: dict = Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")
    # Reuse progress summary logic
    today = datetime.now(timezone.utc).date()
    start_dt = datetime.combine(today - timedelta(days=6), datetime.min.time(), tzinfo=timezone.utc)
    cur = db.meals.find(
        {"user_id": user["user_id"], "logged_at": {"$gte": start_dt}},
        {"_id": 0, "day": 1, "calories": 1, "protein_g": 1, "carbs_g": 1, "fat_g": 1},
    )
    per_day: dict = {}
    async for m in cur:
        d = m.get("day") or _day_key(datetime.now(timezone.utc))
        agg = per_day.setdefault(d, {"calories": 0.0, "protein_g": 0.0})
        agg["calories"] += m.get("calories", 0) or 0
        agg["protein_g"] += m.get("protein_g", 0) or 0

    total_days = 7
    logged_days = sum(1 for v in per_day.values() if v["calories"] > 0)
    avg_cal = round(sum(v["calories"] for v in per_day.values()) / max(1, total_days), 0)
    avg_prot = round(sum(v["protein_g"] for v in per_day.values()) / max(1, total_days), 0)

    profile = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    cal_goal = profile.get("daily_calories", 2000) or 2000
    protein_goal = profile.get("daily_protein_g", 120) or 120
    goal = profile.get("goal", "maintain")
    diet = profile.get("diet", "none")

    if logged_days == 0:
        return {"insight": "You haven't logged any meals this week yet. Snap or voice-log your next meal to get personalized guidance!", "logged_days": 0}

    prompt = (
        f"User goal: {goal}, diet: {diet}. "
        f"Last 7 days: logged {logged_days}/7 days, avg {avg_cal} cal/day (goal {cal_goal}), "
        f"avg protein {avg_prot}g/day (goal {protein_goal}g). "
        f"Write a warm 1-2 sentence insight with one win + one small next step."
    )
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"insight-{user['user_id']}-{uuid.uuid4().hex[:6]}",
            system_message=INSIGHT_SYSTEM,
        ).with_model(GEMINI_PROVIDER, GEMINI_MODEL)
        raw = await chat.send_message(UserMessage(text=prompt))
        insight = raw if isinstance(raw, str) else str(raw)
        insight = insight.strip().strip('"').strip()
        if len(insight) > 400:
            insight = insight[:400].rsplit(" ", 1)[0] + "…"
    except Exception as e:
        logger.exception("Weekly insight LLM error")
        insight = f"You logged {logged_days}/7 days this week — great consistency! Try adding one high-protein snack to hit your macros."
    return {"insight": insight, "logged_days": logged_days, "avg_calories": avg_cal, "avg_protein_g": avg_prot}


# ---------------------------------------------------------------------------
# Feedback / Support
# ---------------------------------------------------------------------------
class FeedbackInput(BaseModel):
    category: Literal["bug", "feature", "praise", "other"] = "other"
    message: str
    rating: Optional[int] = None  # 1-5


@api.post("/feedback/submit")
async def submit_feedback(inp: FeedbackInput, user: dict = Depends(current_user)):
    if not inp.message or len(inp.message.strip()) < 3:
        raise HTTPException(status_code=400, detail="Message too short")
    doc = {
        "ticket_id": "fb_" + uuid.uuid4().hex[:12],
        "user_id": user["user_id"],
        "user_email": user.get("email"),
        "category": inp.category,
        "message": inp.message.strip()[:2000],
        "rating": max(1, min(5, inp.rating)) if inp.rating else None,
        "created_at": datetime.now(timezone.utc),
        "status": "open",
    }
    await db.feedback.insert_one(doc)
    return {"ok": True, "ticket_id": doc["ticket_id"]}


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------
@api.get("/")
async def root():
    return {"service": "Nutriva API", "status": "ok"}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
