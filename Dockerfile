# syntax=docker/dockerfile:1.7

# ---- Builder stage: install Python deps + collectstatic ----
FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Build deps for psycopg2 (from source in slim image) + libxml2 for extract-msg
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    libxml2-dev \
    libxslt1-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# Install dependencies to a separate prefix for clean copy. Both requirement
# files are resolved together so production-only pins (django-redis, etc.)
# can't silently drag in a Django version incompatible with the one pinned
# in requirements.txt (a prior separate `pip install` here pulled in an
# unconstrained Django and broke DRF's `django.utils.cache` import).
COPY requirements.txt requirements-production.txt .
RUN pip install --prefix=/install -r requirements.txt -r requirements-production.txt

# ---- Runtime stage: minimal image, non-root user ----
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_SETTINGS_MODULE=config.settings_production

# Runtime libs: libpq for psycopg2, libxml2 for extract-msg, curl for healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    libxml2 \
    libxslt1.1 \
    curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 --shell /bin/bash appuser

# Copy installed Python packages from builder
COPY --from=builder /install /usr/local

# Copy application code
WORKDIR /app
COPY --chown=appuser:appuser . /app

# Make entrypoint script executable
RUN chmod +x /app/docker/entrypoint.sh

# Bake a build timestamp so cache keys auto-invalidate on rebuild without
# requiring a manual CACHE_VERSION bump in .env (read by entrypoint.sh).
RUN date +%s > /app/.build_id

# Create directories for static + media + logs owned by appuser
RUN mkdir -p /app/staticfiles /app/media /app/logs /app/exports /app/snapshots \
    && chown -R appuser:appuser /app

USER appuser

# Collect static files (fails fast if settings misconfigured).
# P1-8: removed `|| true` — a silent collectstatic failure means the
# production image ships without admin CSS/JS, breaking the admin UI.
# The build must fail if collectstatic fails.
RUN DJANGO_SETTINGS_MODULE=config.settings_production \
    SECRET_KEY=docker-build-collectstatic-key-long-enough-for-deploy-check \
    MFA_ENCRYPTION_KEYS=eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg= \
    BACKUP_ENCRYPTION_KEYS=eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg= \
    ALLOWED_HOSTS=localhost \
    DB_NAME=db DB_USER=db DB_PASSWORD=db DB_HOST=db \
    REDIS_URL=redis://redis:6379/0 \
    USE_REDIS=true \
    FRONTEND_URL=http://localhost \
\
    python manage.py collectstatic --noinput

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8000/api/health/ready/ || exit 1

ENTRYPOINT ["/app/docker/entrypoint.sh"]
# P3-10: --max-requests recycles workers periodically to release memory
# leaked by long-running prod workloads (pandas, Excel parsing, pypdf
# merging of Gotenberg-rendered PDFs may not fully release memory). Jitter avoids all workers recycling
# simultaneously.
#
# DEP-13: the worker count is env-driven (GUNICORN_WORKERS, default 3), so the
# CMD runs through `sh -c` (exec form does not expand variables) and `exec`s
# gunicorn to keep it PID 1's direct child for signal handling. Sync workers
# each load pandas and the compose CPU limit is 1.0, so more workers add memory
# and DB connections (one per worker, see DB_CONN_MAX_AGE) without throughput.
# --worker-tmp-dir /dev/shm keeps the heartbeat file off the (overlay) disk,
# which can block a worker; --graceful-timeout bounds a restart/stop drain.
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-3} --timeout 120 --graceful-timeout 30 --worker-tmp-dir /dev/shm --max-requests 1000 --max-requests-jitter 100 --access-logfile - --error-logfile - config.wsgi:application"]
