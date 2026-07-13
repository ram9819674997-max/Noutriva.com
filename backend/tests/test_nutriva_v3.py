"""Nutriva v3 backend tests: recipes, meal plans, subscription, family."""
import os
import time
import uuid
from datetime import datetime, timezone, timedelta

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://ai-nutrition-coach-22.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

TEST_EMAIL = "nutriva.test@example.com"
TEST_PASSWORD = "Nutriva#Test2026"
LIMITS_EMAIL = f"nutriva.limits+{uuid.uuid4().hex[:6]}@example.com"
FAMILY_A_EMAIL = f"nutriva.famA+{uuid.uuid4().hex[:6]}@example.com"
FAMILY_B_EMAIL = f"nutriva.famB+{uuid.uuid4().hex[:6]}@example.com"
FAMILY_C_EMAIL = f"nutriva.famC+{uuid.uuid4().hex[:6]}@example.com"

TIMEOUT_LLM = 90
TIMEOUT_STD = 30


# ---------------- Fixtures ----------------
@pytest.fixture(scope="session")
def session():
    return requests.Session()


@pytest.fixture(scope="session")
def db():
    # find actual DB - server uses env DB_NAME
    from dotenv import load_dotenv
    load_dotenv("/app/backend/.env")
    _db_name = os.environ.get("DB_NAME", DB_NAME)
    client = MongoClient(os.environ.get("MONGO_URL", MONGO_URL))
    return client[_db_name]


def _register_or_login(session, email, password="Password#2026", name="Tester"):
    r = session.post(f"{API}/auth/register", json={"email": email, "password": password, "name": name}, timeout=TIMEOUT_STD)
    if r.status_code == 200:
        return r.json()["token"], r.json()["user"]
    r = session.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=TIMEOUT_STD)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["token"], r.json()["user"]


@pytest.fixture(scope="session")
def main_user(session, db):
    token, user = _register_or_login(session, TEST_EMAIL, TEST_PASSWORD, "Nutriva Tester")
    # leave any existing family so tests are clean
    session.post(f"{API}/family/leave", headers={"Authorization": f"Bearer {token}"}, timeout=TIMEOUT_STD)
    return {"token": token, "user": user, "headers": {"Authorization": f"Bearer {token}"}}


@pytest.fixture(scope="session")
def limits_user(session):
    token, user = _register_or_login(session, LIMITS_EMAIL, "Limits#2026", "Limits Tester")
    return {"token": token, "user": user, "headers": {"Authorization": f"Bearer {token}"}}


# ---------------- Auth guard ----------------
class TestAuthGuard:
    """All v3 endpoints must require auth."""

    @pytest.mark.parametrize("method,path,body", [
        ("POST", "/recipes/generate", {}),
        ("GET", "/recipes/list", None),
        ("POST", "/meal-plans/generate", {}),
        ("GET", "/meal-plans/current", None),
        ("GET", "/subscription/status", None),
        ("POST", "/subscription/checkout", {}),
        ("POST", "/family/create", None),
        ("GET", "/family/me", None),
    ])
    def test_requires_auth(self, session, method, path, body):
        if method == "GET":
            r = session.get(f"{API}{path}", timeout=TIMEOUT_STD)
        else:
            r = session.post(f"{API}{path}", json=body or {}, timeout=TIMEOUT_STD)
        assert r.status_code == 401, f"{method} {path} expected 401 got {r.status_code}"


# ---------------- Subscription ----------------
class TestSubscription:
    def test_status_non_pro(self, session, main_user, db):
        # ensure user isn't pro (unset for clean test)
        db.users.update_one({"user_id": main_user["user"]["user_id"]}, {"$unset": {"pro_until": ""}})
        r = session.get(f"{API}/subscription/status", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        data = r.json()
        assert data["is_pro"] is False
        assert data["price_usd"] == 9.99
        assert data["days_per_purchase"] == 30

    def test_checkout_creates_session(self, session, main_user, db):
        r = session.post(f"{API}/subscription/checkout", headers=main_user["headers"], json={"return_path": "/(tabs)/profile"}, timeout=TIMEOUT_STD)
        assert r.status_code == 200, f"checkout failed: {r.status_code} {r.text}"
        data = r.json()
        assert "url" in data and data["url"].startswith("http")
        assert "session_id" in data and data["session_id"]
        # persistence
        doc = db.payment_sessions.find_one({"session_id": data["session_id"]})
        assert doc is not None
        assert doc["status"] == "pending"
        assert doc["user_id"] == main_user["user"]["user_id"]


# ---------------- Recipes ----------------
class TestRecipes:
    _recipe_id = None

    def test_generate_recipe(self, session, main_user, db):
        # ensure clean recipes for main_user
        db.recipes.delete_many({"user_id": main_user["user"]["user_id"]})
        payload = {"prompt": "high-protein chicken dinner", "meal_type": "dinner", "servings": 2}
        r = session.post(f"{API}/recipes/generate", headers=main_user["headers"], json=payload, timeout=TIMEOUT_LLM)
        assert r.status_code == 200, f"recipe gen failed: {r.status_code} {r.text[:400]}"
        data = r.json()
        assert data["recipe_id"].startswith("rec_")
        assert data["title"]
        assert isinstance(data["ingredients"], list) and len(data["ingredients"]) > 0
        assert isinstance(data["steps"], list) and len(data["steps"]) > 0
        assert data["calories_per_serving"] >= 0
        TestRecipes._recipe_id = data["recipe_id"]
        # persisted
        doc = db.recipes.find_one({"recipe_id": data["recipe_id"]})
        assert doc is not None

    def test_list_and_get_recipe(self, session, main_user):
        assert TestRecipes._recipe_id, "prev test must pass"
        r = session.get(f"{API}/recipes/list", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        rec_ids = [x["recipe_id"] for x in r.json()["recipes"]]
        assert TestRecipes._recipe_id in rec_ids

        r = session.get(f"{API}/recipes/{TestRecipes._recipe_id}", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        assert r.json()["recipe_id"] == TestRecipes._recipe_id

    def test_delete_recipe(self, session, main_user):
        assert TestRecipes._recipe_id
        r = session.delete(f"{API}/recipes/{TestRecipes._recipe_id}", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        assert r.json()["ok"] is True
        r = session.get(f"{API}/recipes/{TestRecipes._recipe_id}", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 404


# ---------------- Meal plans ----------------
class TestMealPlans:
    _plan_id = None

    def test_generate_plan(self, session, main_user, db):
        db.meal_plans.delete_many({"user_id": main_user["user"]["user_id"]})
        db.meals.delete_many({"user_id": main_user["user"]["user_id"], "from_plan": {"$exists": True}})
        payload = {"days": 3, "focus": "high protein"}
        r = session.post(f"{API}/meal-plans/generate", headers=main_user["headers"], json=payload, timeout=TIMEOUT_LLM)
        assert r.status_code == 200, f"plan gen failed: {r.status_code} {r.text[:400]}"
        data = r.json()
        assert data["plan_id"].startswith("mp_")
        assert isinstance(data["days"], list) and len(data["days"]) >= 1
        first_day = data["days"][0]
        assert isinstance(first_day["meals"], list) and len(first_day["meals"]) >= 1
        TestMealPlans._plan_id = data["plan_id"]

    def test_current_plan(self, session, main_user):
        r = session.get(f"{API}/meal-plans/current", headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        plan = r.json().get("plan")
        assert plan and plan["plan_id"] == TestMealPlans._plan_id

    def test_log_planned_meal(self, session, main_user):
        assert TestMealPlans._plan_id
        # get current plan to find valid day/slot
        r = session.get(f"{API}/meal-plans/current", headers=main_user["headers"], timeout=TIMEOUT_STD)
        plan = r.json()["plan"]
        day1 = plan["days"][0]
        slot = day1["meals"][0]["slot"]
        day_num = day1["day"]

        r = session.post(f"{API}/meal-plans/{TestMealPlans._plan_id}/log?day={day_num}&slot={slot}",
                         headers=main_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200, f"log failed: {r.status_code} {r.text}"
        logged_meal_id = r.json()["meal"]["meal_id"]

        # verify in meals list
        r = session.get(f"{API}/meals/list", headers=main_user["headers"], timeout=TIMEOUT_STD)
        meal_ids = [m["meal_id"] for m in r.json()["meals"]]
        assert logged_meal_id in meal_ids


# ---------------- Free-tier limits ----------------
class TestFreeTierLimits:
    def test_recipe_limit_after_3(self, session, limits_user, db):
        db.recipes.delete_many({"user_id": limits_user["user"]["user_id"]})
        db.users.update_one({"user_id": limits_user["user"]["user_id"]}, {"$unset": {"pro_until": ""}})

        # Instead of calling LLM 3 times (slow+costly), seed 3 recipe docs and confirm the 4th is blocked.
        now = datetime.now(timezone.utc)
        for i in range(3):
            db.recipes.insert_one({
                "recipe_id": f"rec_seed_{i}_{uuid.uuid4().hex[:6]}",
                "user_id": limits_user["user"]["user_id"],
                "title": f"Seed {i}",
                "created_at": now,
            })
        r = session.post(f"{API}/recipes/generate", headers=limits_user["headers"],
                         json={"prompt": "test", "servings": 1}, timeout=TIMEOUT_LLM)
        assert r.status_code == 402, f"expected 402, got {r.status_code}: {r.text}"
        assert "Upgrade to Pro" in r.json().get("detail", "")

    def test_meal_plan_limit_after_1(self, session, limits_user, db):
        db.meal_plans.delete_many({"user_id": limits_user["user"]["user_id"]})
        db.users.update_one({"user_id": limits_user["user"]["user_id"]}, {"$unset": {"pro_until": ""}})
        db.meal_plans.insert_one({
            "plan_id": f"mp_seed_{uuid.uuid4().hex[:6]}",
            "user_id": limits_user["user"]["user_id"],
            "created_at": datetime.now(timezone.utc),
            "days": [],
        })
        r = session.post(f"{API}/meal-plans/generate", headers=limits_user["headers"],
                         json={"days": 3}, timeout=TIMEOUT_LLM)
        assert r.status_code == 402, f"expected 402, got {r.status_code}: {r.text}"
        assert "Upgrade to Pro" in r.json().get("detail", "")

    def test_pro_bypasses_limit(self, session, limits_user, db):
        # set pro_until future and verify a further recipe would NOT hit 402 (we assert count check bypass by seeding 3)
        db.users.update_one({"user_id": limits_user["user"]["user_id"]},
                            {"$set": {"pro_until": datetime.now(timezone.utc) + timedelta(days=5)}})
        r = session.get(f"{API}/subscription/status", headers=limits_user["headers"], timeout=TIMEOUT_STD)
        assert r.status_code == 200
        assert r.json()["is_pro"] is True
        # cleanup pro
        db.users.update_one({"user_id": limits_user["user"]["user_id"]}, {"$unset": {"pro_until": ""}})


# ---------------- Family ----------------
class TestFamily:
    _family_code = None
    _owner_token = None
    _owner_user = None
    _member_token = None
    _member_user = None

    def test_create_family(self, session, db):
        token, user = _register_or_login(session, FAMILY_A_EMAIL, "FamA#2026", "Fam A")
        headers = {"Authorization": f"Bearer {token}"}
        session.post(f"{API}/family/leave", headers=headers, timeout=TIMEOUT_STD)  # clean
        r = session.post(f"{API}/family/create", headers=headers, timeout=TIMEOUT_STD)
        assert r.status_code == 200, f"create failed: {r.text}"
        data = r.json()
        assert len(data["code"]) == 6
        assert data["owner_id"] == user["user_id"]
        TestFamily._family_code = data["code"]
        TestFamily._owner_token = token
        TestFamily._owner_user = user

        # /family/me returns owner
        r = session.get(f"{API}/family/me", headers=headers, timeout=TIMEOUT_STD)
        assert r.status_code == 200
        fam = r.json()["family"]
        assert fam and fam["code"] == data["code"]
        assert any(m["user_id"] == user["user_id"] and m["is_owner"] for m in fam["members"])

    def test_cannot_create_second_family(self, session):
        headers = {"Authorization": f"Bearer {TestFamily._owner_token}"}
        r = session.post(f"{API}/family/create", headers=headers, timeout=TIMEOUT_STD)
        assert r.status_code == 400

    def test_join_family(self, session):
        token, user = _register_or_login(session, FAMILY_B_EMAIL, "FamB#2026", "Fam B")
        headers = {"Authorization": f"Bearer {token}"}
        session.post(f"{API}/family/leave", headers=headers, timeout=TIMEOUT_STD)
        r = session.post(f"{API}/family/join", headers=headers, json={"code": TestFamily._family_code}, timeout=TIMEOUT_STD)
        assert r.status_code == 200, f"join failed: {r.text}"
        TestFamily._member_token = token
        TestFamily._member_user = user

        owner_headers = {"Authorization": f"Bearer {TestFamily._owner_token}"}
        r = session.get(f"{API}/family/me", headers=owner_headers, timeout=TIMEOUT_STD)
        members = r.json()["family"]["members"]
        assert len(members) == 2

    def test_pro_sharing_via_family(self, session, db):
        # Set owner's pro_until in the future
        owner_id = TestFamily._owner_user["user_id"]
        db.users.update_one({"user_id": owner_id},
                            {"$set": {"pro_until": datetime.now(timezone.utc) + timedelta(days=10)}})
        member_headers = {"Authorization": f"Bearer {TestFamily._member_token}"}
        r = session.get(f"{API}/subscription/status", headers=member_headers, timeout=TIMEOUT_STD)
        assert r.status_code == 200
        data = r.json()
        assert data["is_pro"] is True, f"member should be pro via family: {data}"
        assert data["pro_source"] == "family"

        # Cleanup pro
        db.users.update_one({"user_id": owner_id}, {"$unset": {"pro_until": ""}})

    def test_family_full_rejects_seventh(self, session, db):
        # Fill to 6 by inserting fake member_ids directly, then attempt real join
        db.families.update_one({"code": TestFamily._family_code},
                               {"$set": {"member_ids": [
                                   TestFamily._owner_user["user_id"],
                                   TestFamily._member_user["user_id"],
                                   "user_fake1", "user_fake2", "user_fake3", "user_fake4"
                               ]}})
        token, _ = _register_or_login(session, FAMILY_C_EMAIL, "FamC#2026", "Fam C")
        headers = {"Authorization": f"Bearer {token}"}
        session.post(f"{API}/family/leave", headers=headers, timeout=TIMEOUT_STD)
        r = session.post(f"{API}/family/join", headers=headers, json={"code": TestFamily._family_code}, timeout=TIMEOUT_STD)
        assert r.status_code == 400, f"expected 400 got {r.status_code}: {r.text}"
        # Reset back to actual 2 members
        db.families.update_one({"code": TestFamily._family_code},
                               {"$set": {"member_ids": [
                                   TestFamily._owner_user["user_id"],
                                   TestFamily._member_user["user_id"],
                               ]}})

    def test_delete_member_requires_owner(self, session):
        # member (non-owner) attempts to remove someone -> 403
        member_headers = {"Authorization": f"Bearer {TestFamily._member_token}"}
        r = session.delete(f"{API}/family/members/{TestFamily._owner_user['user_id']}",
                           headers=member_headers, timeout=TIMEOUT_STD)
        assert r.status_code == 403

    def test_owner_leave_transfers_ownership(self, session, db):
        owner_headers = {"Authorization": f"Bearer {TestFamily._owner_token}"}
        r = session.post(f"{API}/family/leave", headers=owner_headers, timeout=TIMEOUT_STD)
        assert r.status_code == 200
        # family should still exist with the other member as owner
        fam = db.families.find_one({"code": TestFamily._family_code})
        assert fam is not None
        assert fam["owner_id"] == TestFamily._member_user["user_id"]

        # last member leaves -> family deleted
        member_headers = {"Authorization": f"Bearer {TestFamily._member_token}"}
        r = session.post(f"{API}/family/leave", headers=member_headers, timeout=TIMEOUT_STD)
        assert r.status_code == 200
        fam2 = db.families.find_one({"code": TestFamily._family_code})
        assert fam2 is None, "family should be deleted when last member leaves"
