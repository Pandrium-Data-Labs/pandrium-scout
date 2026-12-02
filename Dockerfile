# syntax=docker/dockerfile:1
# Pandrium Scout image: multi-stage build.
#   Stage 1 (node)   builds the React frontend.
#   Stage 2 (python) runs FastAPI + the LangGraph agent and serves the built frontend.
# Node never reaches the final image, and no secrets are baked in (keys arrive at runtime).

# ---------- Stage 1: build the frontend ----------
FROM node:24-slim AS frontend
WORKDIR /build
# Copy only the dependency files first: this layer is cached until they change,
# so editing a .tsx file doesn't re-download every npm package.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- Stage 2: runtime ----------
FROM python:3.12-slim AS runtime

# uv (same tool we use locally) copied in from its official image
COPY --from=ghcr.io/astral-sh/uv:0.11.12 /uv /usr/local/bin/uv

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app

# Dependencies first (cached layer), exactly as pinned in uv.lock
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project

# Application code + the frontend built in stage 1
COPY app/ ./app/
COPY --from=frontend /build/dist ./frontend/dist

# Run as an unprivileged user. /data holds the SQLite DB (mounted as a volume).
RUN useradd --create-home --uid 10001 scout \
 && mkdir -p /data && chown scout:scout /data
USER scout

ENV DB_PATH=/data/scout.db \
    FRONTEND_DIST=/app/frontend/dist

EXPOSE 8000

# Docker marks the container healthy/unhealthy using our /healthz endpoint.
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2).status == 200 else 1)"]

# --proxy-headers: trust X-Forwarded-For from Caddy so the rate limit sees each visitor's real IP.
# Trusting "*" is safe ONLY because port 8000 is never published: Caddy is the only way in.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", \
     "--proxy-headers", "--forwarded-allow-ips", "*"]
