# Security Guidance

- Never commit real credentials or .env files to version control.
- Use Fly.io secrets for production: `fly secrets set KEY=VALUE`
- Rotate IBKR credentials regularly.
- Restrict network access to IBKR endpoints.
- Monitor logs for suspicious activity.
