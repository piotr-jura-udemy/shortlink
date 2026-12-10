# shortlink

A Dub-inspired URL shortener with email/password accounts. Each signup gets a default organization; links and click stats stay private to that workspace. Public short-link redirects stay public.

## Stack

- Next.js 16 (App Router)
- Better Auth (email/password + organization plugin)
- Tailwind CSS + shadcn/ui
- Drizzle ORM + SQLite (`@libsql/client`)
- Zod

## Setup

```bash
npm install
cp .env.example .env.local   # set BETTER_AUTH_SECRET and BETTER_AUTH_URL
npm run db:migrate
npm run db:seed
npm run dev
```

In production, run behind a reverse proxy and set `BETTER_AUTH_IP_HEADERS` or `BETTER_AUTH_TRUSTED_PROXIES` (see `.env.example`) so auth rate limits use the real client IP. Without either, production trusts no client-supplied IP header and all visitors share one sign-in/sign-up rate-limit bucket.

Open [http://localhost:3000](http://localhost:3000).

`npm run db:seed` creates two demo users (see script output for passwords), default orgs, and sample links split across them. Pass `--force` to replace existing rows.

### Cursor worktrees

When Cursor creates a git worktree, [`.cursor/worktrees.json`](.cursor/worktrees.json) runs [`.cursor/setup-worktree-unix.sh`](.cursor/setup-worktree-unix.sh): `npm ci`, a worktree-local SQLite file (`sqlite.worktree.db` via `.env.local`), auth env vars, migrations, and seed data. Playwright reuses the Chromium already installed for this user, and installs it only when that copy is missing. Each agent checkout stays isolated from the primary `sqlite.db`.

### Cursor Cloud agents

[`.cursor/environment.json`](.cursor/environment.json) runs [`.cursor/setup-cloud.sh`](.cursor/setup-cloud.sh) on each Build (`npm ci`, `.env.local`, migrate, seed, Playwright Chromium). On agent start, a shared terminal migrates/seeds again and starts `npm run dev` on port 3000 so you can forward that port into Cursor's browser.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server |
| `npm run db:generate` | Generate Drizzle migrations |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Insert sample users, orgs, and links (use `-- --force` to replace) |
| `npm run db:studio` | Open Drizzle Studio |
