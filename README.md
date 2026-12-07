# DuoZen

Private, real-time, two-person interactive entertainment platform built with React 19, Vite, Tailwind CSS v4, Framer Motion, Express 5, Socket.IO + Redis, Prisma + PostgreSQL (Supabase RLS), Firebase Auth/FCM, Cloudflare R2, and PostHog.

## Architecture

- `packages/shared` — Shared TypeScript domain contracts, Zod schemas, canonical HMAC payload builder, Base58 validator, and EN/HI translations.
- `apps/api` — Node.js 22 + Express 5 + Socket.IO (Redis adapter) + Prisma ORM + HKDF/AES-256-GCM per-session encryption + HMAC-SHA256 verification + HS512 JWT rotation + R2 signed URLs + 00:00 UTC Daily Drop cron + 2FA TOTP admin APIs.
- `apps/web` — React 19 + Vite + Tailwind CSS v4 + Framer Motion + tsParticles + TensorFlow.js cosine similarity + Canvas share cards + PWA Service Worker.
- `apps/admin` — React + TanStack Router + ShadCN UI primitives + mandatory 2FA TOTP Admin Console.
- `infra/` — Supabase RLS SQL migration (`infra/supabase/migrations/001_schema_and_rls.sql`), Locust 1000-user load test (`infra/locust/locustfile.py`), Docker Compose, Fly.io (`fly.toml`), and Vercel (`vercel.json`).

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and populate Firebase, PostgreSQL, Redis, R2, and PostHog credentials.
2. Start PostgreSQL & Redis (or `docker compose up -d postgres redis`).
3. Apply database schema, RLS policies, and seed questions:
   ```bash
   npm install
   npm run db:generate
   npx --workspace=@duozen/api prisma db push
   npm run db:seed
   ```
4. Apply `infra/supabase/migrations/001_schema_and_rls.sql` in Supabase SQL Editor.
5. Run API, Web, and Admin concurrently:
   ```bash
   npm run dev:api
   npm run dev:web
   npm run dev:admin
   ```

## Free Cloud Deployment (Android, iOS & Web)

### Option A: 100% Free All-in-One on Render (`render.yaml` Blueprint)
Serves the mobile-first PWA (`apps/web`), Express 5 API, Socket.IO WebSockets, and PostgreSQL from a single HTTPS origin (works natively on iOS Safari, Android Chrome, and Desktop browsers with zero third-party cookie issues):
1. Push this repository to GitHub.
2. In [Render](https://render.com), click **New → Blueprint**, select your repo (reads `render.yaml`), and deploy.
3. Open the live `https://duozen-xxxx.onrender.com` URL on any iPhone, Android phone, or desktop browser—and tap **Add to Home Screen** for full-screen PWA mode.

### Option B: Split Hosting (Vercel Frontend + Fly.io/Render Backend + Supabase)
- **Frontend (`apps/web`)**: `npx vercel --prod` (set `VITE_API_URL=https://your-api-url` in Vercel Project Settings).
- **Backend (`apps/api`)**: Deploy via `fly deploy` (`fly.toml`) or Render Web Service (`COOKIE_SAMESITE=none`, `CORS_ORIGINS=https://your-vercel-domain.vercel.app`).
- **Database**: Supabase Free PostgreSQL with Row-Level Security enabled via `infra/supabase/migrations/001_schema_and_rls.sql`.
- **Redis**: Upstash Free Redis for clustered Socket.IO pub/sub and IP rate limiting.
