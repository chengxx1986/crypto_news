# Crypto News Dashboard – Context

## Problem
I want a lightweight web dashboard that aggregates crypto-related news headlines from multiple sources into one place, with quick filtering and a clean, readable UI.

## Target users
- A single user (Xiaoxiao) checking crypto headlines a few times a day.

## Non-goals (for MVP)
- User accounts / login
- Comments/likes
- Full-text extraction for paywalled sites
- Trading signals

## Constraints
- Must run locally on macOS (Mac mini) with Node.js
- Simple setup: `npm install` then `npm run dev`
- Avoid client-side CORS issues by fetching feeds server-side

## Acceptance criteria (MVP)
- Aggregates headlines from at least 3 sources (RSS/Atom)
- Shows: title, source, published time, link
- Supports basic filters: source, keyword search
- Has a manual refresh button and auto-refresh (or “last updated” indicator)
