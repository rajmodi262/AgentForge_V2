"""Phantom Hunter — FastAPI Main Application

Production hardened:
- Request ID middleware for end-to-end tracing
- Rate limiting with proper error handling
- Trusted host protection
- Health endpoint with full system diagnostics

Note: Background tasks (hunts) handle their own DB errors internally.
App-level exception handlers are intentionally limited to request-scoped errors
to avoid conflicts with BackgroundTask lifecycle.
"""

import asyncio
import logging
import os
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from sqlalchemy import text
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.config import get_settings
from app.database import init_db, SessionLocal
from app.api.router import api_router
from app.rate_limiter import limiter
from app.middleware.request_id import RequestIDMiddleware
from app.middleware.audit import AuditMiddleware
from app.services.claude_service import get_claude_service
from app.phantom.llm import NoAIProvider

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(name)s | %(levelname)s | %(message)s",
)

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup/shutdown events."""
    init_db()
    if settings.phantom_auto_seed:
        from app.phantom.seed import auto_seed
        auto_seed()  # a fresh clone shows the real Phantom Hunter data, not an empty dashboard
    from app.phantom.store import close_interrupted_runs
    if n := close_interrupted_runs():
        logger.warning(f"Marked {n} interrupted hunt(s) as failed")
    logger.info(f"Phantom Hunter started (mock_mode={settings.mock_mode})")
    pilot = None
    if settings.phantom_autopilot_hours > 0:
        from app.phantom.autopilot import scheduler
        pilot = asyncio.create_task(scheduler(settings.phantom_autopilot_hours))
    yield
    if pilot:
        pilot.cancel()
    logger.info("Phantom Hunter shutting down")


app = FastAPI(
    title="Phantom Hunter",
    description="Agentic data-centre pipeline intelligence: verified evidence, power forensics, reality scores",
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# ─── Middleware stack (order matters: last added = first executed) ───

# Request ID tracing — runs first on every request
app.add_middleware(RequestIDMiddleware)

# Audit trail — logs all mutating API calls
app.add_middleware(AuditMiddleware)

# Rate limiting
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


@app.exception_handler(NoAIProvider)
async def no_ai_provider(request, exc):
    return JSONResponse(status_code=503, content={"detail": "This needs an AI model, and none is set up on this server. Browsing the tracker still works."})

# Trusted hosts — prevent host header attacks
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[h.strip() for h in settings.allowed_hosts.split(",") if h.strip()],
)

# CORS — specific origins, not wildcard
ALLOWED_ORIGINS = [
    settings.frontend_url,
    "http://localhost:5180",   # dev server port
    "http://127.0.0.1:5180",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],  # Allow frontend to read request ID
)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


# Include API routes
app.include_router(api_router, prefix="/api/v1")


# One-container deploy (Dockerfile at the repo root): the built frontend is served from the same address as
# the API, so the httpOnly sign-in cookie stays first-party. Unset in development, where Vite serves the pages.
DIST = Path(os.environ["FRONTEND_DIST"]).resolve() if os.environ.get("FRONTEND_DIST") else None


@app.get("/", include_in_schema=False)
async def root():
    if DIST and (DIST / "index.html").is_file():
        return FileResponse(DIST / "index.html")
    return {
        "service": "Phantom Hunter",
        "version": "1.0.0",
        "status": "running",
        "mock_mode": get_claude_service().mock_mode,
        "docs": "/docs",
    }


@app.get("/health")
async def health():
    """Detailed health check for monitoring and demo presentations."""
    # Check DB connection
    db_status = "connected"
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
    except Exception:
        logger.exception("Health check: database unreachable")  # details go to the log, never to the caller
        db_status = "error"

    # Check AI provider
    ai_svc = get_claude_service()

    return {
        "status": "healthy",
        "version": "1.0.0",
        "database": db_status,
        # Effective runtime mode (reflects silent fallback to mock when no key/client),
        # not just the configured flag — this is what actually runs.
        "mock_mode": ai_svc.mock_mode if hasattr(ai_svc, 'mock_mode') else settings.mock_mode,
        "configured_mock_mode": settings.mock_mode,
        "ai_provider": ai_svc.provider if hasattr(ai_svc, 'provider') else "unknown",
        "orchestration_engine": "LangGraph",
        "docs": "/docs",
    }


if DIST and DIST.is_dir():
    # Registered last, so every API, docs and health route wins. Unknown paths get the app, which shows its own 404.
    @app.get("/{path:path}", include_in_schema=False)
    async def frontend(path: str):
        if path.startswith(("api/", "ws/")):
            raise HTTPException(status_code=404, detail="Not found")
        f = os.path.realpath(os.path.join(DIST, path))
        if f.startswith(str(DIST) + os.sep) and os.path.isfile(f):   # never serve a file outside the build folder
            return FileResponse(f)
        if Path(path).suffix:
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(DIST / "index.html")
