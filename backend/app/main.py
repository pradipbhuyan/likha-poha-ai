import os
import sys
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.services.logger_service import get_logger, PlatformError  # noqa: F401 — PlatformError re-exported
from app.middleware.tracing import TracingMiddleware
from app.middleware.error_handling import UnhandledExceptionMiddleware

_log = get_logger("main")

# Fix macOS SSL certificate verification before any HTTPS connections are made.
# Uses the system trust store (truststore package) which handles local and
# corporate-network certs. Silent no-op when truststore is unavailable.
from app.services.ssl_service import enable_system_truststore as _enable_ssl
_enable_ssl()
_log.info("SSL trust store initialised.")

from app.services.observability_service import init_sentry as _init_sentry
if _init_sentry():
    _log.info("Sentry error tracking initialised.", environment=settings.ENVIRONMENT)
else:
    _log.info("Sentry disabled (SENTRY_DSN not set).")

# ── Production secret checks ─────────────────────────────────────────────────
# RAZORPAY_WEBHOOK_SECRET signs the one unauthenticated endpoint that can
# activate a paid plan (POST /api/payments/webhook). The handler already fails
# closed without it, but in production a missing secret silently disables the
# payment-recovery safety net that catches captured payments whose /verify call
# never landed — so refuse to boot rather than run degraded and unnoticed.
# Development and test environments are unaffected.
if settings.is_production() and not settings.RAZORPAY_WEBHOOK_SECRET:
    raise RuntimeError(
        "RAZORPAY_WEBHOOK_SECRET is required when ENVIRONMENT=production. "
        "Set it from the Razorpay dashboard (Settings → Webhooks) so webhook "
        "signatures can be verified."
    )

# rate_limit_service and metrics_service share state via Redis when REDIS_URL
# is configured (see app/services/redis_client.py); otherwise they hold state
# in-process, which is safe for a single Uvicorn/Gunicorn worker and silently
# wrong across multiple. WEB_CONCURRENCY is the standard env var Gunicorn/
# Uvicorn read for worker count — if it's set above 1 AND Redis isn't
# configured, warn loudly, since we can only warn here, not fix it. This
# check has no visibility into horizontal replica scaling done outside this
# process (e.g. a Render/Railway dashboard setting), only same-process worker
# count — Redis is what actually covers that case too, this warning can't.
from app.services.redis_client import is_redis_available as _is_redis_available
if _is_redis_available():
    _log.info("Redis connected — rate limiting and metrics state is shared across processes.")
else:
    _web_concurrency = os.getenv("WEB_CONCURRENCY", "1")
    try:
        if int(_web_concurrency) > 1:
            _log.warning(
                "Multiple workers configured with no Redis — rate_limit_service and "
                "metrics_service state is per-process and will NOT be shared across "
                "workers, silently multiplying effective rate limits and fragmenting "
                "metrics. Set REDIS_URL to fix this.",
                web_concurrency=_web_concurrency,
            )
    except ValueError:
        pass

from app.routes.auth import router as auth_router
from app.routes.syllabus import router as syllabus_router
from app.routes.lesson import router as lesson_router
from app.routes.mock_test import router as mock_test_router
from app.routes.board_papers import router as board_papers_router
from app.routes.analytics import router as analytics_router
from app.routes.progress import router as progress_router
from app.routes.doubt import router as doubt_router
from app.routes.likha import router as likha_router
from app.routes.resources import router as resources_router
from app.routes.rag import router as rag_router
from app.routes.rag_bulk_book_upload import router as rag_bulk_book_upload_router
from app.routes import usage
from app.routes import recommendations
from app.routes import profile
from app.routes.evaluation import router as evaluation_router
from app.routes.parent_dashboard import router as parent_dashboard_router, router_parent as parent_dashboard_extended_router
from app.routes.student_dashboard import router as student_dashboard_router
from app.routes.exam_schedule import router as exam_schedule_router
from app.routes.formula_sheets import router as formula_sheets_router
from app.routes.formula_import import router as formula_import_router
from app.routes.admin_qa import router as admin_qa_router
from app.routes.admin_control import router as admin_control_router
from app.routes.admin_subscription_settings import router as admin_subscription_settings_router
from app.routes.admin_onboarding import router as admin_onboarding_router
from app.routes.admin_offer_codes import router as admin_offer_codes_router
from app.routes.admin_associations import router as admin_associations_router
from app.routes.admin_ai_settings import router as admin_ai_settings_router
from app.routes.admin_payment_logs import router as admin_payment_logs_router
from app.routes.admin_blog_collaborators import router as admin_blog_collaborators_router
from app.routes.admin_platform_settings import router as admin_platform_settings_router
from app.routes.offer import router as offer_router
from app.routes.teacher_dashboard import router as teacher_dashboard_router
from app.routes.principal_dashboard import router as principal_dashboard_router
from app.routes.admin_schools import router as admin_schools_router
from app.routes.admin_school_outreach import router as admin_school_outreach_router
from app.routes.weak_area_alerts import router as weak_area_alerts_router
from app.routes.payments import router as payments_router
from app.routes.sales import router as sales_router
from app.routes.performance_tests import router as performance_tests_router
from app.routes.onboarding_guide import router as onboarding_guide_router
from app.routes.cache_management import router as cache_management_router
from app.routes.product_catalogue import router as product_catalogue_router
from app.routes.teacher import router as teacher_router
from app.routes.teacher_classroom import router as teacher_classroom_router
from app.routes.mobile_ota import router as mobile_ota_router
from app.routes.subscription import router as subscription_router
from app.routes.issues import router as issues_router
from app.routes.feedback import router as feedback_router
from app.routes.tech_debt import router as tech_debt_router
from app.routes.platform_chat import router as platform_chat_router
from app.routes.learning_simulation import router as learning_simulation_router
from app.routes.admin_operations import router as admin_operations_router
from app.routes.admin_bulk import router as admin_bulk_router
from app.routes.admin_views import router as admin_views_router
from app.routes.admin_analytics import router as admin_analytics_router
from app.routes.admin_support import router as admin_support_router
from app.routes.lesson_repair import router as lesson_repair_router
from app.routes.ai_studio import router as ai_studio_router
from app.routes.exam_prep import router as exam_prep_router, admin_router as exam_prep_admin_router
from app.routes.study_planner import router as study_planner_router
from app.routes.lesson_lab import router as lesson_lab_router
from app.routes.lesson_experience import router as lesson_experience_router
from app.routes.school_os_account_link import (
  internal_router as school_os_account_link_internal_router,
  proof_router as school_os_account_link_proof_router,
)
from app.routes.school_os_sso import router as school_os_sso_router


frontend_url = os.getenv(
    "FRONTEND_URL",
    "http://localhost:5173",
)

allowed_origins = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
    "http://localhost:3000",
    "http://127.0.0.1:3000",

    "https://cbse-tutor-platform.vercel.app",

    "https://likhapoha.in",
    "https://www.likhapoha.in",

    # Instagram bio-link questionnaire (interest/index.html), served via
    # GitHub Pages from the likha-poha-promo-assets repo.
    "https://pradipbhuyan.github.io",

    # Capacitor WebView origins (Android/iOS native app shell wrapping frontend/)
    "https://localhost",
    "capacitor://localhost",

    frontend_url,
]

# Interactive API docs — published in development, withheld in production.
# See Settings.docs_urls() for why.
_docs_url, _redoc_url, _openapi_url = settings.docs_urls()

app = FastAPI(
    title="CBSE Tutor API",
    version="1.0.0",
    docs_url=_docs_url,
    redoc_url=_redoc_url,
    openapi_url=_openapi_url,
)

if _docs_url is None:
    _log.info("API docs disabled (production).")

# ── Middleware stack ──────────────────────────────────────────────────────────
# app.add_middleware() prepends, so the LAST middleware registered here ends up
# OUTERMOST and the FIRST registered ends up closest to the router. Registration
# order (outer → inner on the request path, i.e. reverse of this list on the
# response path): TracingMiddleware, CORSMiddleware, UnhandledExceptionMiddleware.
#
# UnhandledExceptionMiddleware must be registered BEFORE CORSMiddleware so it
# sits INSIDE it (closer to the router). Starlette's own ServerErrorMiddleware
# — which builds the fallback 500 for any exception that isn't an HTTPException
# — is unconditionally the outermost layer, outside every app.add_middleware()
# call including CORSMiddleware. Left unhandled, an exception raised in a route
# skips CORSMiddleware entirely and its 500 response carries no CORS headers,
# which the browser reports as "blocked by CORS policy" / "Failed to fetch"
# even though the real cause is unrelated to CORS. Catching it one layer in
# (here) turns it into a normal JSONResponse that still passes back out
# through CORSMiddleware, so it gets the headers it needs.
app.add_middleware(UnhandledExceptionMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(set(allowed_origins)),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(TracingMiddleware)

origins = allowed_origins


app.include_router(
    auth_router,
    prefix="/api/auth",
    tags=["Authentication"]
)

app.include_router(
    syllabus_router,
    prefix="/api/syllabus",
    tags=["Syllabus"]
)

app.include_router(
    lesson_router,
    prefix="/api/lesson",
    tags=["Lesson"]
)

app.include_router(
    mock_test_router,
    prefix="/api/mock-test",
    tags=["Mock Test"]
)

app.include_router(
    board_papers_router,
    prefix="/api/board-papers",
    tags=["Board Sample Papers"]
)

app.include_router(
    analytics_router,
    prefix="/api/analytics",
    tags=["Analytics"]
)

app.include_router(
    progress_router,
    prefix="/api/progress",
    tags=["Progress"]
)

app.include_router(
    doubt_router,
    prefix="/api/doubt",
    tags=["Doubt"]
)

app.include_router(
    likha_router,
    prefix="/api/likha",
    tags=["Likha Voice Tutor"],
)

app.include_router(
    resources_router,
    prefix="/api/resources",
    tags=["Resources"]
)

app.include_router(
    rag_router,
    prefix="/api/rag",
    tags=["RAG"]
)

app.include_router(
    rag_bulk_book_upload_router,
    prefix="/api/rag",
    tags=["RAG Bulk Book Upload"]
)

app.include_router(
    admin_control_router,
    prefix="/api/admin-control",
    tags=["Admin Control"],
)

app.include_router(
    admin_subscription_settings_router,
    prefix="/api/admin-control",
    tags=["Admin Subscription Settings"],
)

app.include_router(
    admin_onboarding_router,
    prefix="/api/admin-control",
    tags=["Admin Onboarding"],
)

app.include_router(
    admin_offer_codes_router,
    prefix="/api/admin-control",
    tags=["Admin Offer Codes"],
)

app.include_router(
    admin_associations_router,
    prefix="/api/admin-control",
    tags=["Admin Associations"],
)

app.include_router(
    admin_ai_settings_router,
    prefix="/api/admin-control",
    tags=["Admin AI Settings"],
)

app.include_router(
    admin_payment_logs_router,
    prefix="/api/admin-control",
    tags=["Admin Payment Logs"],
)

app.include_router(
    admin_blog_collaborators_router,
    prefix="/api/admin-control",
    tags=["Admin Blog Collaborators"],
)

app.include_router(
    admin_platform_settings_router,
    prefix="/api/admin-control",
    tags=["Admin Platform Settings"],
)

app.include_router(
    offer_router,
    prefix="/api/offer",
    tags=["Offer Codes"],
)

app.include_router(usage.router, prefix="/api/usage", tags=["Usage"])

app.include_router(
    recommendations.router,
    prefix="/api/recommendations",
    tags=["Recommendations"],
)

app.include_router(
    profile.router,
    prefix="/api/profile",
    tags=["Profile"],
)

app.include_router(
    evaluation_router,
    prefix="/api/evaluation",
    tags=["Evaluation"],
)

app.include_router(
    parent_dashboard_router,
    prefix="/api/parent-dashboard",
    tags=["Parent Dashboard"]
)

app.include_router(
    student_dashboard_router,
    prefix="/api/student",
    tags=["Student Dashboard"],
)

app.include_router(
    exam_schedule_router,
    prefix="/api/student",
    tags=["Exam Schedule - Student"],
)

app.include_router(
    formula_sheets_router,
    prefix="/api/student",
    tags=["Formula Sheets"],
)

app.include_router(
    formula_import_router,
    prefix="/api/admin",
    tags=["Admin Formula Import"],
)

app.include_router(
    admin_qa_router,
    prefix="/api/admin/qa",
    tags=["Admin QA Center"],
)

app.include_router(
    learning_simulation_router,
    tags=["Learning Simulation"],
)

app.include_router(
    lesson_repair_router,
    prefix="/api/admin/qa",
    tags=["Admin Lesson Repair"],
)

app.include_router(
    ai_studio_router,
    prefix="/api/admin/ai-studio",
    tags=["Admin AI Studio"],
)

app.include_router(
    lesson_lab_router,
    prefix="/api/admin/lesson-lab",
    tags=["admin"],
)
app.include_router(
    lesson_experience_router,
    prefix="/api/admin/lesson-experience",
    tags=["Admin Lesson Lab"],
)

app.include_router(
    exam_schedule_router,
    prefix="/api/parent",
    tags=["Exam Schedule - Parent"],
)

app.include_router(
    parent_dashboard_extended_router,
    prefix="/api/parent",
    tags=["Parent Dashboard Extended"],
)

app.include_router(
    teacher_dashboard_router,
    prefix="/api/teacher-dashboard",
    tags=["Teacher Dashboard"],
)

app.include_router(
    principal_dashboard_router,
    prefix="/api/principal",
    tags=["Principal Dashboard"],
)

app.include_router(
    admin_schools_router,
    prefix="/api/admin",
    tags=["Admin Schools"],
)

app.include_router(
    admin_school_outreach_router,
    prefix="/api/admin/outreach",
    tags=["Admin School Outreach"],
)

app.include_router(
    weak_area_alerts_router,
    prefix="/api/weak-area-alerts",
    tags=["Weak Area Alerts"],
)

app.include_router(
    payments_router,
    prefix="/api/payments",
    tags=["Payments"],
)

app.include_router(
    sales_router,
    prefix="/api/sales",
    tags=["Sales"],
)

app.include_router(
    performance_tests_router,
    prefix="/api/performance-tests",
    tags=["Performance Tests"],
)

app.include_router(
    onboarding_guide_router,
    prefix="/api/onboarding-guide",
    tags=["Onboarding Guide"],
)

app.include_router(
    cache_management_router,
    prefix="/api/cache-management",
    tags=["Cache Management"],
)

app.include_router(
    admin_operations_router,
    prefix="/api/admin/operations",
    tags=["Admin Operations"],
)

app.include_router(
    admin_bulk_router,
    prefix="/api/admin/bulk",
    tags=["Admin Bulk Operations"],
)

app.include_router(
    admin_views_router,
    prefix="/api/admin",
    tags=["Admin Saved Views"],
)

app.include_router(
    admin_analytics_router,
    prefix="/api/admin",
    tags=["Admin Analytics"],
)

app.include_router(
    admin_support_router,
    prefix="/api/admin",
    tags=["Admin Support Tools"],
)

app.include_router(
    product_catalogue_router,
    prefix="/api/product-catalogue",
    tags=["Product Catalogue"],
)

# Public chatbot widget — no auth required
from app.routes.chatbot import router as chatbot_router  # noqa: E402
app.include_router(chatbot_router, prefix="/api/chatbot", tags=["Chatbot"])

# Unanswered questions review (admin intelligence management)
from app.routes.unanswered_review import router as unanswered_router  # noqa: E402
app.include_router(unanswered_router, prefix="/api/unanswered-review", tags=["Unanswered Review"])

# Public Instagram bio-link lead capture — no auth required
from app.routes.leads import router as leads_router  # noqa: E402
app.include_router(leads_router, prefix="/api/leads", tags=["Leads"])

app.include_router(
    teacher_classroom_router,
    prefix="/api/teacher",
    tags=["Teacher Classroom"],
)

app.include_router(
    teacher_router,
    prefix="/api/teacher",
    tags=["Teacher"],
)

app.include_router(
    mobile_ota_router,
    prefix="/api/mobile/ota",
    tags=["Mobile OTA"],
)

app.include_router(
    subscription_router,
    prefix="/api/subscription",
    tags=["Subscription"],
)

app.include_router(
    issues_router,
    tags=["Issues"],
)

app.include_router(
    feedback_router,
    tags=["Feedback"],
)

app.include_router(
    tech_debt_router,
    tags=["Tech Debt"],
)

app.include_router(
    platform_chat_router,
    tags=["Platform Chat"],
)

app.include_router(exam_prep_router)
app.include_router(exam_prep_admin_router)
app.include_router(study_planner_router)

app.include_router(
    school_os_account_link_proof_router,
    prefix="/api/account-link",
    tags=["School OS Account Link"],
)
app.include_router(
    school_os_sso_router,
    prefix="/api/sso",
    tags=["School OS SSO"],
)
app.include_router(
    school_os_account_link_internal_router,
    prefix="/api/internal",
    tags=["School OS Internal"],
)

@app.get("/api/platform-settings/lesson-card")
def get_lesson_card_settings_public():
    """Return the active lesson card style and theme — public, no auth required."""
    from app.routes.admin_platform_settings import _load_lesson_card_settings  # noqa: PLC0415
    return {"success": True, **_load_lesson_card_settings()}


@app.get("/api/health")
def health_check():
    """Return a detailed health response for frontend/API uptime checks."""
    return {
        "status": "ok",
        "message": "Backend is healthy"
    }

@app.get("/")
def health_check():
    """Return a root-level health response for browsers and platform probes."""
    return {
        "status": "ok",
        "message": "CBSE Tutor API is running"
    }

@app.get("/api/health/dependencies")
def dependency_health():
    """Report optional runtime dependencies used by advanced upload flows."""
    pymupdf = {
        "available": False,
        "version": None,
        "error": None,
    }

    try:
        import fitz

        pymupdf["available"] = True
        pymupdf["version"] = getattr(fitz, "version", None)
    except Exception as exc:
        pymupdf["error"] = f"{type(exc).__name__}: {exc}"

    return {
        "success": True,
        "python_executable": sys.executable,
        "pymupdf": pymupdf,
    }
