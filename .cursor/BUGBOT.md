# Bugbot review rules

## Database, atomicity & concurrency

Apply the same checks as our concurrency hardening auditor on every PR review.

Single source of truth: [Engineering Practices](../docs/practices/engineering.md) — do not invent parallel rules; follow that document.

When the diff touches database queries, transactions, Drizzle schemas, SQLite migrations, or related `lib/` / `drizzle/` / `scripts/` code, audit against:

- **Section 1 — Atomicity & Concurrency**
- **Section 2 — SQLite & Drizzle Hygiene**
- **Section 4 — Error Handling & Query Discipline**

Stay within that scope (leave UI, styling, and unrelated Next.js/auth boundary concerns alone unless they create a concurrency or data-integrity bug). Prefer high-confidence production failure modes over style nits. For concurrency findings, state whether the fix needs a single atomic query or a transaction.
