# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev     # Start dev server on localhost:3000 (Turbopack)
npm run build   # Production build
npm start       # Production server (requires build first)
npm run lint    # ESLint with Next.js + TypeScript rules
```

No test framework is configured — there are no automated tests.

## Architecture

This is a **Next.js full-stack app** (single-user, local macOS) that aggregates Chinese crypto news RSS feeds.

### Data flow

```
page.tsx (client)
  → GET /api/news?source=...
    → lib/feeds.ts: fetchNews()
      → rss-parser fetches 3 RSS feeds concurrently (Promise.allSettled)
      → normalizes items to NormalizedItem type
      → enriches each item via lib/classify.ts: classifyTitle()
      → deduplicates by URL, sorts newest-first
    → returns { items, sources, fetchedAt }
  → renders 6-column Kanban board (one lane per topic)
```

### Key files

- [src/app/page.tsx](src/app/page.tsx) — the entire UI: source dropdown, search, Kanban board with 6 topic lanes (BTC, ETH, 宏观, 监管, 安全事件, 交易所). Client component (`"use client"`). Uses `useMemo` for filtered items and lane assignment.
- [src/app/api/news/route.ts](src/app/api/news/route.ts) — GET handler; accepts `?source=` param; 60-second Next.js revalidate cache.
- [src/lib/feeds.ts](src/lib/feeds.ts) — all RSS feed definitions (`SOURCES`) and `fetchNews()`. **Add/edit feed sources here.** Current sources: 吴说区块链 (Substack), CoinTelegraph 中文, CoinTelegraph EN. Note: 金色财经 and PANews no longer expose public RSS.
- [src/lib/classify.ts](src/lib/classify.ts) — LLM-based batch classifier (`classifyBatch`) using `gpt-4o-mini` with rule-based fallback (`classifyTitle`). Requires `OPENAI_API_KEY` in `.env.local`. **Edit topics/sentiment rules here.**

### Data model

```typescript
// Core normalized item
type NormalizedItem = {
  id: string;          // SHA256 hash (first 16 chars) of source::url::publishedAt::title
  title: string;
  url: string;
  source: string;      // Display name
  publishedAt: string; // ISO 8601
  topics?: Topic[];    // "BTC" | "ETH" | "宏观" | "监管" | "ETF" | "交易所" | "安全事件" | "项目/融资" | "其他"
  sentiment?: Sentiment; // "利好" | "利空" | "中性"
}
```

### Design notes

- **Server-side fetch only** — RSS fetching is in the API route to avoid browser CORS restrictions.
- **No database** — all data comes from live RSS feeds; backend caches 60s via Next.js `revalidate`.
- **Frontend fetch uses `cache: "no-store"`** — so manual refresh always hits the API route (which may serve cached data up to 60s old).
- **Resilience** — `Promise.allSettled()` means one failed feed source doesn't break the page.
- **Classification is rule-based** (MVP) — no LLM. Future intent is to replace with AI-based classification.
- Path alias `@/*` maps to `./src/*`.
