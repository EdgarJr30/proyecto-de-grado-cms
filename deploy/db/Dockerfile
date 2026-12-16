# PostgreSQL 17 con pg_cron (trabajos programados de MLM). Contexto: raíz del repo.
FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-17-cron && rm -rf /var/lib/apt/lists/*
COPY sql/modules /mlm/modules
COPY deploy/db/sql /mlm/propio
COPY deploy/db/init.sh /docker-entrypoint-initdb.d/10_mlm.sh
CMD ["postgres","-c","shared_preload_libraries=pg_cron","-c","cron.database_name=mlm","-c","timezone=UTC"]
