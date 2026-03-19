# Persistence Guidance

- Use SQLite (with `better-sqlite3` or `sqlite3` package) for production persistence.
- Store positions, orders, and journal events in database tables.
- On startup, reload state from DB.
- For MVP, fallback to JSON file storage is acceptable.
- Add backup/restore scripts for DB.
