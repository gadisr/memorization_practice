FROM python:3.12-slim
WORKDIR /app
COPY backend/pyproject.toml backend/poetry.lock ./
RUN pip install --no-cache-dir 'poetry>=2,<3' && poetry config virtualenvs.create false && poetry install --only main --no-root --no-interaction
COPY backend/src/ src/
COPY backend/alembic/ alembic/
COPY backend/alembic.ini ops/staging/staging.py ops/staging/site_gate.py ./
