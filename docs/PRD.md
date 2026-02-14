# PRD – Crypto News Aggregation Dashboard (MVP)

## User stories
1. As a user, I want to see a single list of latest crypto headlines across sources so I can scan quickly.
2. As a user, I want to filter by source so I can focus on outlets I trust.
3. As a user, I want to search by keyword (e.g. BTC, ETH, ETF) so I can find relevant items.
4. As a user, I want to open an item in the original source quickly.

## Functional requirements
- Server fetches RSS/Atom feeds and normalizes items.
- UI shows items sorted by published time desc.
- Filters:
  - Source dropdown (All + per-source)
  - Search box (client-side filter)
- Refresh:
  - Manual refresh button
  - “Last updated” timestamp

## Data model (normalized)
- id (stable hash)
- title
- url
- source
- publishedAt (ISO string)

## Success metrics (informal)
- Page loads fast (<1s locally)
- Headlines list is readable and stable

## Open questions
- Preferred sources list (we’ll start with defaults; can be edited in code)
- Chinese sources needed? (e.g. 金色财经/巴比特)
