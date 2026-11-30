# Stage 1: Build stage - Install dependencies
FROM python:3.12-slim AS builder

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements first for better caching
COPY requirements/base.txt requirements.txt

# Install Python dependencies into a neutral prefix (not /root/.local) so the
# non-root runtime user can read them — /root is mode 700 and unreachable.
RUN pip install --no-cache-dir --prefix=/opt/pydeps -r requirements.txt

# Stage 2: Runtime stage - Copy app only
FROM python:3.12-slim AS runtime

WORKDIR /app

# Install only runtime dependencies
RUN apt-get update && apt-get install -y \
    curl \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Copy Python packages from builder
COPY --from=builder /opt/pydeps /opt/pydeps

# Make sure scripts in the prefix are usable
ENV PATH=/opt/pydeps/bin:$PATH
ENV PYTHONPATH=/opt/pydeps/lib/python3.12/site-packages

# Create non-root user and hand over app files (F-07)
RUN useradd --create-home --uid 10001 appuser && chown -R appuser:appuser /app

# Copy application code
COPY --chown=appuser:appuser . .

USER appuser

# Expose port
EXPOSE 8000

# Run application with uvicorn (single worker for Render compatibility)
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]