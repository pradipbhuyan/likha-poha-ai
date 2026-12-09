"""Isolated local Future Skills review server; never mount in the main app.

Synthetic identities, simulated publication, and volatile memory only.
Run with: python scripts/future_skills_fixture_server.py
"""
import asyncio
import os

# Never inherit real hosted credentials or load a local dotenv file.
os.environ["PYTHON_DOTENV_DISABLED"] = "1"
os.environ["SUPABASE_URL"] = "http://127.0.0.1:9999"
os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "fixture-only"

from types import SimpleNamespace  # noqa: E402

from fastapi import FastAPI, HTTPException, Request  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from app.future_skills.studio import MemoryStudioStore  # noqa: E402
from app.routes.future_skills import get_store, router as student_router  # noqa: E402
from app.routes.future_skills_admin import router as admin_router  # noqa: E402
from app.services.auth_service import require_admin, require_student  # noqa: E402

_frontend_port = os.environ.get("FUTURE_SKILLS_FRONTEND_PORT", "5185")
if not _frontend_port.isascii() or not _frontend_port.isdigit() or not 1 <= int(_frontend_port) <= 65535:
    raise ValueError("Invalid fixture frontend port")
_fixture_origins = [
    f"http://127.0.0.1:{_frontend_port}",
    f"http://localhost:{_frontend_port}",
]

app = FastAPI(title="Future Skills LOCAL FIXTURE ONLY")
# Opt-in, process-local test instrumentation; never mounted in the main app.
_barriers = {}
store = MemoryStudioStore()
store.simulated_publication = True
for challenge in store._challenges:
    challenge["status"] = "published"
if os.environ.get("FUTURE_SKILLS_OBJECTIVE_FIXTURE") == "true":
    store.enable_objective_fixture()


def fixture_role(role):
    async def identity(request: Request):
        token = request.headers.get("authorization", "")
        if role == "student":
            grades = {f"Bearer fixture-student-{grade}": grade for grade in range(5, 13)}
            grades["Bearer fixture-student"] = 8
            grade = grades.get(token)
            if grade is None:
                raise HTTPException(status_code=401, detail="Local fixture identity required")
            profile_id = f"fixture-student-{grade}"
        else:
            if token != "Bearer fixture-admin":
                raise HTTPException(status_code=401, detail="Local fixture identity required")
            grade = None
            profile_id = "fixture-admin"
        return {
            "auth_user": SimpleNamespace(id=profile_id),
            "profile": {"id": profile_id, "role": role, "grade": f"Grade {grade}" if grade else None},
        }
    return identity


app.dependency_overrides[require_student] = fixture_role("student")
app.dependency_overrides[require_admin] = fixture_role("admin")
app.dependency_overrides[get_store] = lambda: store


@app.middleware("http")
async def local_only(request: Request, call_next):
    from starlette.responses import JSONResponse

    origin = request.headers.get("origin")
    if request.client.host not in ("127.0.0.1", "::1", "testclient"):
        return JSONResponse({"detail": "Local fixture only"}, status_code=403)
    if origin and origin not in _fixture_origins:
        return JSONResponse({"detail": "Origin not allowed"}, status_code=403)
    barrier_id = request.headers.get("x-fixture-submit-barrier")
    if (os.environ.get("FUTURE_SKILLS_FIXTURE_BARRIER") == "true"
            and barrier_id and len(barrier_id) <= 128
            and request.url.path.startswith("/api/future-skills/submissions/")
            and ((request.method == "POST" and request.url.path.endswith("/submit"))
                 or (request.method == "PUT" and not request.url.path.endswith("/submit")))):
        barrier = _barriers.setdefault(barrier_id, {"arrivals": 0, "completed": 0, "event": asyncio.Event()})
        barrier["arrivals"] += 1
        if barrier["arrivals"] == 2:
            barrier["event"].set()
        try:
            await asyncio.wait_for(barrier["event"].wait(), timeout=10)
        except TimeoutError:
            _barriers.pop(barrier_id, None)
            return JSONResponse({"detail": "Fixture barrier timed out"}, status_code=503)
        try:
            response = await call_next(request)
            response.headers["X-Fixture-Barrier-Arrivals"] = str(barrier["arrivals"])
            return response
        finally:
            barrier["completed"] += 1
            if barrier["completed"] == 2:
                _barriers.pop(barrier_id, None)
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=_fixture_origins,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Authorization", "Content-Type", "X-Future-Skills-Student"],
)
app.include_router(student_router)
app.include_router(admin_router)


@app.get("/health")
def health():
    return {"status": "ok", "mode": "synthetic fixture; no persistence or Supabase"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8001)
