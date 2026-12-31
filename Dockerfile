FROM node:22-slim AS screens
WORKDIR /build/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY web ./
RUN pnpm build

FROM python:3.13-slim-trixie

RUN apt-get update \
 && apt-get install -y --no-install-recommends pandoc libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY --from=screens /build/src/maqueta_tu_libro/web ./src/maqueta_tu_libro/web
RUN pip install --no-cache-dir . && useradd --no-create-home --shell /usr/sbin/nologin libro

# The program can be read, not changed. Run it with a read-only disk and a /tmp that lives in memory:
#   docker run --read-only --tmpfs /tmp -p 8080:8080 maqueta-tu-libro
USER libro
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 XDG_CACHE_HOME=/tmp
EXPOSE 8080
CMD ["python", "-m", "maqueta_tu_libro.server"]
