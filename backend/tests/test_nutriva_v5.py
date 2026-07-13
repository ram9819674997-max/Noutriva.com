"""Nutriva backend tests - iteration 5.

Focus:
- New endpoints: /api/progress/summary, /api/achievements/list, /api/grocery/*
- Regression: auth, profile, meals, water, weight, coach, barcode
"""
import os
import uuid
import time
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path("/app/frontend/.env"))

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not set"

TEST_EMAIL = f"test-{uuid.uuid4().hex[:8]}@nutriva.example.com"
TEST_PASS = "TestPass123!"


@pytest.fixture(scope="session")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def auth(session):
    """Register + return {token, user_id, headers}."""
    r = session.post(
        f"{BASE_URL}/api/auth/register",
        json={"email": TEST_EMAIL, "password": TEST_PASS, "name": "Tester"},
        timeout=30,
    )
    assert r.status_code == 200, f"register: {r.status_code} {r.text}"
    d = r.json()
    assert "token" in d and "user" in d
    return {
        "token": d["token"],
        "user_id": d["user"]["user_id"],
        "headers": {"Authorization": f"Bearer {d['token']}", "Content-Type": "application/json"},
    }


# ---------------- Auth ----------------
class TestAuth:
    def test_login(self, session, auth):
        r = session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": TEST_EMAIL, "password": TEST_PASS},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert "token" in r.json()

    def test_me(self, session, auth):
        r = session.get(f"{BASE_URL}/api/auth/me", headers=auth["headers"], timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["email"] == TEST_EMAIL

    def test_protected_without_token_401(self, session):
        r = session.get(f"{BASE_URL}/api/auth/me", timeout=15)
        assert r.status_code == 401

    def test_meals_list_without_token_401(self, session):
        r = session.get(f"{BASE_URL}/api/meals/list", timeout=15)
        assert r.status_code == 401


# ---------------- Profile ----------------
class TestProfile:
    def test_onboarding_save_and_read(self, session, auth):
        payload = {
            "sex": "male",
            "workouts_per_week": "3-5",
            "height_cm": 180,
            "weight_kg": 80,
            "goal": "lose",
            "desired_weight_kg": 75,
            "daily_calories": 2100,
            "daily_protein_g": 140,
            "daily_carbs_g": 220,
            "daily_fat_g": 70,
        }
        r = session.post(f"{BASE_URL}/api/profile/onboarding", json=payload, headers=auth["headers"], timeout=15)
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

        r2 = session.get(f"{BASE_URL}/api/profile/me", headers=auth["headers"], timeout=15)
        assert r2.status_code == 200
        prof = r2.json().get("profile", {})
        assert prof.get("daily_calories") == 2100
        assert prof.get("goal") == "lose"


# ---------------- Meals + water + weight ----------------
@pytest.fixture(scope="session")
def logged_meal(session, auth):
    payload = {
        "title": "TEST_Chicken bowl",
        "meal_type": "lunch",
        "calories": 500,
        "protein_g": 40,
        "carbs_g": 50,
        "fat_g": 12,
        "portion": "1 bowl",
    }
    r = session.post(f"{BASE_URL}/api/meals/log", json=payload, headers=auth["headers"], timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["meal"]


class TestMeals:
    def test_log_meal(self, logged_meal):
        assert logged_meal["title"] == "TEST_Chicken bowl"
        assert logged_meal.get("meal_id", "").startswith("meal_")

    def test_list_meals(self, session, auth, logged_meal):
        r = session.get(f"{BASE_URL}/api/meals/list", headers=auth["headers"], timeout=15)
        assert r.status_code == 200
        meals = r.json()["meals"]
        assert any(m["meal_id"] == logged_meal["meal_id"] for m in meals)

    def test_nutrition_today(self, session, auth, logged_meal):
        r = session.get(f"{BASE_URL}/api/nutrition/today", headers=auth["headers"], timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["totals"]["calories"] >= 500
        assert d["goals"]["calories"] == 2100  # from onboarding

    def test_delete_meal_later(self, session, auth, logged_meal):
        # Log a throwaway meal, delete it, verify gone
        r = session.post(
            f"{BASE_URL}/api/meals/log",
            json={"title": "TEST_delme", "meal_type": "snack", "calories": 1, "protein_g": 0, "carbs_g": 0, "fat_g": 0},
            headers=auth["headers"], timeout=15,
        )
        assert r.status_code == 200
        mid = r.json()["meal"]["meal_id"]
        d = session.delete(f"{BASE_URL}/api/meals/{mid}", headers=auth["headers"], timeout=15)
        assert d.status_code == 200 and d.json().get("ok") is True


class TestWaterWeight:
    def test_water_log(self, session, auth):
        r = session.post(f"{BASE_URL}/api/water/log", json={"ml": 500}, headers=auth["headers"], timeout=15)
        assert r.status_code == 200
        assert r.json()["total_ml"] >= 500

    def test_weight_log_and_history(self, session, auth):
        r = session.post(f"{BASE_URL}/api/weight/log", json={"weight_kg": 79.5}, headers=auth["headers"], timeout=15)
        assert r.status_code == 200
        h = session.get(f"{BASE_URL}/api/weight/history", headers=auth["headers"], timeout=15)
        assert h.status_code == 200
        logs = h.json()["logs"]
        assert any(abs(w["weight_kg"] - 79.5) < 1e-6 for w in logs)


# ---------------- Barcode ----------------
class TestBarcode:
    def test_lookup_real_ean(self, session, auth):
        r = session.post(
            f"{BASE_URL}/api/meals/barcode",
            json={"barcode": "3017624010701"},  # Nutella
            headers=auth["headers"], timeout=30,
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["barcode"] == "3017624010701"
        assert d["name"]
        assert d["calories"] > 0


# ---------------- Coach ----------------
class TestCoach:
    def test_coach_message(self, session, auth):
        last = None
        for attempt in range(2):
            r = session.post(
                f"{BASE_URL}/api/coach/message",
                json={"message": "Give me one short healthy breakfast idea in under 20 words."},
                headers=auth["headers"], timeout=90,
            )
            last = r
            if r.status_code == 200:
                break
            time.sleep(3)
        assert last.status_code == 200, f"coach failed: {last.status_code} {last.text[:300]}"
        d = last.json()
        assert d.get("reply") and isinstance(d["reply"], str)
        assert d.get("session_id")


# ---------------- Progress (NEW) ----------------
class TestProgress:
    def test_progress_summary_7(self, session, auth):
        r = session.get(f"{BASE_URL}/api/progress/summary?days=7", headers=auth["headers"], timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["range_days"] == 7
        assert isinstance(d["daily"], list) and len(d["daily"]) == 7
        assert "streaks" in d and "logging_streak_days" in d["streaks"]
        assert "averages" in d and "calories" in d["averages"]
        assert isinstance(d["weights"], list)
        # Today's meal (500 kcal) should show up
        today_entry = d["daily"][-1]
        assert today_entry["calories"] >= 500

    def test_progress_summary_30(self, session, auth):
        r = session.get(f"{BASE_URL}/api/progress/summary?days=30", headers=auth["headers"], timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d["range_days"] == 30
        assert len(d["daily"]) == 30


# ---------------- Achievements (NEW) ----------------
class TestAchievements:
    def test_list(self, session, auth):
        r = session.get(f"{BASE_URL}/api/achievements/list", headers=auth["headers"], timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["total"] == 11
        assert len(d["achievements"]) == 11
        by_id = {a["id"]: a for a in d["achievements"]}
        assert "first_meal" in by_id
        # We logged a meal earlier; first_meal + weight_first + coach_chat expected unlocked
        assert by_id["first_meal"]["unlocked"] is True
        assert by_id["weight_first"]["unlocked"] is True
        assert by_id["coach_chat"]["unlocked"] is True
        assert isinstance(d["unlocked"], int) and d["unlocked"] >= 3


# ---------------- Grocery (NEW) ----------------
class TestGrocery:
    def test_current_empty_when_no_plan(self, session, auth):
        # This user has no meal plan yet
        r = session.get(f"{BASE_URL}/api/grocery/current", headers=auth["headers"], timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["plan_id"] is None
        assert d["items"] == []

    def test_toggle_without_plan_404(self, session, auth):
        r = session.post(
            f"{BASE_URL}/api/grocery/toggle",
            json={"name": "chicken", "checked": True},
            headers=auth["headers"], timeout=15,
        )
        assert r.status_code == 404

    def test_toggle_and_persist_with_seeded_plan(self, session, auth):
        """Seed a meal plan directly in Mongo, then exercise grocery flow."""
        from pymongo import MongoClient
        mc = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
        dbn = os.environ.get("DB_NAME", "test_database")
        # Load DB name from backend .env if needed
        try:
            load_dotenv("/app/backend/.env", override=False)
            dbn = os.environ.get("DB_NAME", dbn)
        except Exception:
            pass
        col = mc[dbn]["meal_plans"]
        plan_doc = {
            "plan_id": "mp_test_" + uuid.uuid4().hex[:6],
            "user_id": auth["user_id"],
            "generated_at": "2026-01-01T00:00:00+00:00",
            "focus": "test",
            "days": [
                {
                    "day": 1,
                    "total_calories": 1500,
                    "total_protein_g": 100,
                    "total_carbs_g": 150,
                    "total_fat_g": 40,
                    "meals": [
                        {"slot": "breakfast", "name": "Oats", "calories": 400, "protein_g": 15, "carbs_g": 60, "fat_g": 8,
                         "ingredients": ["oats", "milk", "berries"]},
                        {"slot": "lunch", "name": "Chicken bowl", "calories": 600, "protein_g": 45, "carbs_g": 55, "fat_g": 15,
                         "ingredients": ["chicken breast", "rice", "broccoli"]},
                        {"slot": "dinner", "name": "Fish", "calories": 500, "protein_g": 40, "carbs_g": 35, "fat_g": 17,
                         "ingredients": ["salmon", "rice", "broccoli"]},
                    ],
                }
            ],
            "created_at": __import__("datetime").datetime.utcnow(),
        }
        col.insert_one(plan_doc)

        try:
            # GET current
            r = session.get(f"{BASE_URL}/api/grocery/current", headers=auth["headers"], timeout=15)
            assert r.status_code == 200
            d = r.json()
            assert d["plan_id"] == plan_doc["plan_id"]
            names = [i["name"] for i in d["items"]]
            assert "rice" in names  # appears in 2 meals
            assert "broccoli" in names
            # None checked initially
            assert all(i["checked"] is False for i in d["items"])

            # Toggle rice = True
            t = session.post(
                f"{BASE_URL}/api/grocery/toggle",
                json={"name": "rice", "checked": True},
                headers=auth["headers"], timeout=15,
            )
            assert t.status_code == 200 and t.json().get("checked") is True

            # Verify persistence
            r2 = session.get(f"{BASE_URL}/api/grocery/current", headers=auth["headers"], timeout=15)
            d2 = r2.json()
            rice = next(i for i in d2["items"] if i["name"] == "rice")
            assert rice["checked"] is True
            assert d2["checked_count"] == 1

            # Reset clears
            rs = session.post(f"{BASE_URL}/api/grocery/reset", headers=auth["headers"], timeout=15)
            assert rs.status_code == 200
            r3 = session.get(f"{BASE_URL}/api/grocery/current", headers=auth["headers"], timeout=15)
            d3 = r3.json()
            assert d3["checked_count"] == 0
            assert all(i["checked"] is False for i in d3["items"])
        finally:
            col.delete_one({"plan_id": plan_doc["plan_id"]})
            mc[dbn]["grocery_lists"].delete_many({"user_id": auth["user_id"]})
            mc.close()
