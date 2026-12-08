# Durable state

Tanit's durable persistence stays behind runtime-neutral contracts. SQLite is infrastructure: `bun:sqlite` is only imported in `packages/core/state/sqlite/sqlite-connection.adapter.ts`; the contracts and the domain do not depend on it.

## Database

The database uses `PRAGMA user_version` and reproducible forward-only migrations. The current version is `2`. The migrations run inside the adapter's transactional boundary and reject unknown future versions. A corrupt schema is not silently repaired.

The schema separates `projects`, `snapshots`, `services`, `operations`, `servers`, `auth_profiles`, `schemas`, `diagnostics`, `provenance` and `source_files`. Variable fields are stored as JSON only in `*_json` columns; secrets are not part of the connection model.

## Location and connection

By default, the user's global database lives in `~/.tanit/state.sqlite`. `TANIT_STATE_DB` lets you replace the path for tests, CI, Docker and portable mode. Every connection enables foreign keys, WAL and a 5 second `busy_timeout`.
