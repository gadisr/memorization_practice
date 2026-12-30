# Growth fixes migration

Revision `018` adds three nullable journey columns to `measurement_events`. It is the single Alembic head and revises `017`. Published revisions `001` through `017` stay unchanged.

This note is operator evidence for Section 5 of the growth-fixes campaign. It does not authorize deployment, production access, or use of a shared application database.

## Schema contract

| Column | Type | Null | Purpose |
| --- | --- | --- | --- |
| `entry_source` | `VARCHAR(16)` | yes | Coarse visit or drill origin. Missing historic values stay null. |
| `attempt_id` | `VARCHAR(128)` | yes | Opaque attempt key for a start, answer, cancel or grade. |
| `variant` | `VARCHAR(32)` | yes | Home exposure arm (`control` or `treatment`). |

The ORM in `backend/src/models/measurement_event.py` matches those lengths and nullability. Existing v1 rows remain readable. The upgrade does not backfill values, invent exposures, or rewrite identity columns.

## Upgrade from 017

From `backend/`, against the database you intend to change:

```sh
poetry run alembic upgrade 018
poetry run alembic current
```

After `017`, `measurement_events` has the original event columns only. Upgrading to `018` adds the three fields above. Row identity, timestamps, learner keys and other existing values stay in place. Legacy rows keep `entry_source`, `attempt_id` and `variant` as null until a later write supplies them.

`backend/tests/test_fix_migration.py` checks the linear chain, the schema contract, row preservation, 017 → 018 → 017 → 018, and the loss of the three fields after downgrade. That file uses a disposable SQLite fixture. SQLite is not proof of PostgreSQL compatibility.

The campaign PostgreSQL probe, `workflows/growth-fixes/postgres.py`, is the only tool that provisions the isolated PostgreSQL 15 database used for the real round trip. It ignores inherited `DATABASE_URL` values, uses a unique temporary database on loopback, and removes its own container.

## Downgrade and data loss

```sh
poetry run alembic downgrade 017
```

Downgrading `018` drops `variant`, `attempt_id` and `entry_source`. Values stored in those columns are destroyed. Remaining `measurement_events` columns and rows stay. Re-upgrading to `018` recreates the three columns as empty nulls. The previous journey values do not return.

## Backup and restore

Take a database backup before downgrading `018` if any stored `entry_source`, `attempt_id` or `variant` values must be kept.

1. Record `alembic current`.
2. Dump the database, including `measurement_events`.
3. Downgrade only after the dump is verified.
4. To recover the dropped fields, restore that dump. Re-running `upgrade 018` is not a restore.

A restore must match the revision that produced the dump. Restoring an `018` dump onto a database currently at `017` requires applying `018` only when the restored schema is still at `017`. Do not stamp revisions by hand to hide a mismatch.

## What this stage does not claim

A passing SQLite chain is a local contract check. PostgreSQL 15 compatibility and real rollback are proven only when the isolated `postgres.py` probe completes `fresh → 017 → 018 → 017 → 018` and prints that the downgrade loses the three 018 fields.
