-- Run ONCE using psql against the same database as production.
-- Requires a DB administrator. Intentionally fail on pre-existing names.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE bld_staging LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 12;
CREATE SCHEMA bld_staging AUTHORIZATION bld_staging;
REVOKE ALL ON SCHEMA bld_staging FROM PUBLIC;
SELECT current_database() AS dbname \gset
GRANT CONNECT ON DATABASE :"dbname" TO bld_staging;
ALTER ROLE bld_staging IN DATABASE :"dbname" SET search_path TO bld_staging;
\password bld_staging
COMMIT;
