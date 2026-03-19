# Health & Metrics

- Add a simple HTTP server (e.g., Express) on port 8080 for `/healthz` endpoint.
- Return 200 OK if config is valid and IBKR is connected.
- Optionally expose metrics (e.g., trades, errors, uptime).
- Use this endpoint for Fly.io health checks.
