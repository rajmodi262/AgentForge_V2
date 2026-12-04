# Phantom Hunter in one container (Railway, Render, any Docker host).
# The React app is built first, then served by the FastAPI backend at the same address,
# so the httpOnly sign-in cookie is first-party. The data loads from backend/seed on every start.

FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# relative: the API is on the same host as the pages
ENV VITE_API_URL=/api/v1
RUN npm run build

FROM python:3.10-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=web /web/dist /app/static
RUN mkdir -p /app/data

# Set on the host instead: JWT_SECRET_KEY (any long random string) and GROQ_API_KEY (free at console.groq.com).
# DATABASE_URL may point at a hosted Postgres; by default SQLite, refilled from the seed after a restart.
ENV FRONTEND_DIST=/app/static \
    ENVIRONMENT=production \
    DATABASE_URL=sqlite:////app/data/phantom.db \
    ALLOWED_HOSTS=*.up.railway.app,healthcheck.railway.app,*.onrender.com,localhost,127.0.0.1 \
    FIRECRAWL_API_KEY= \
    PYTHONUNBUFFERED=1

# the host sets PORT; proxy headers give the rate limiter each visitor's own address
CMD uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips="*"
