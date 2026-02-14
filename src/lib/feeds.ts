import crypto from "node:crypto";
import Parser from "rss-parser";
import { classifyBatch } from "@/lib/classify";

export type FeedSource = {
  id: string;
  name: string;
  url: string;
};

export type NormalizedItem = {
  id: string;
  title: string;
  translatedTitle?: string; // Chinese translation when original is English
  url: string;
  source: string;
  publishedAt: string; // ISO
  topics?: string[];
  sentiment?: string;
};

// NOTE: If any feed URL changes, update here.
// 金色财经 and PANews no longer expose public RSS feeds.
const DEFAULT_SOURCES: FeedSource[] = [
  {
    id: "wublockchain",
    name: "吴说区块链",
    url: "https://wublock.substack.com/feed",
  },
  {
    id: "cointelegraph-cn",
    name: "CoinTelegraph 中文",
    url: "https://cn.cointelegraph.com/rss",
  },
  {
    id: "cointelegraph",
    name: "CoinTelegraph",
    url: "https://cointelegraph.com/rss",
  },
];

export function getSources(): FeedSource[] {
  return DEFAULT_SOURCES;
}

function stableId(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 16);
}

function toIsoDate(d?: string): string {
  const date = d ? new Date(d) : new Date(0);
  if (Number.isNaN(date.getTime())) return new Date(0).toISOString();
  return date.toISOString();
}

export async function fetchNews(options?: {
  sources?: FeedSource[];
  timeoutMs?: number;
}): Promise<{ items: NormalizedItem[]; fetchedAt: string }> {
  const sources = options?.sources ?? DEFAULT_SOURCES;
  const timeoutMs = options?.timeoutMs ?? 12_000;

  const parser = new Parser({
    timeout: timeoutMs,
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) NewsDash/0.1",
      accept: "application/rss+xml, application/xml;q=0.9, */*;q=0.8",
    },
  });

  // Step 1: Fetch & normalize all feeds (no classification yet)
  const results = await Promise.allSettled(
    sources.map(async (s) => {
      const feed = await parser.parseURL(s.url);
      const items: Omit<NormalizedItem, "topics" | "sentiment">[] = (feed.items ?? [])
        .filter((it) => {
          const guid = (it as unknown as { guid?: unknown }).guid;
          return Boolean(it.title && (it.link || guid));
        })
        .map((it) => {
          const guid = (it as unknown as { guid?: unknown }).guid;
          const url = (it.link ?? "").trim() || String(guid ?? "");
          const isoDate = (it as unknown as { isoDate?: unknown }).isoDate;
          const pubDate = (it as unknown as { pubDate?: unknown }).pubDate;
          const publishedAt = toIsoDate(
            (typeof isoDate === "string" ? isoDate : undefined) ??
              (typeof pubDate === "string" ? pubDate : undefined)
          );
          const title = String(it.title ?? "").trim();
          return {
            id: stableId(`${s.id}::${url}::${publishedAt}::${title}`),
            title,
            url,
            source: s.name,
            publishedAt,
          };
        });
      return items;
    })
  );

  // Step 2: Collect all raw items, sort, deduplicate
  const all: Omit<NormalizedItem, "topics" | "sentiment">[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") all.push(...r.value);
  }

  all.sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1));

  const seen = new Set<string>();
  const deduped: Omit<NormalizedItem, "topics" | "sentiment">[] = [];
  for (const it of all) {
    if (!it.url) continue;
    if (seen.has(it.url)) continue;
    seen.add(it.url);
    deduped.push(it);
  }

  // Step 3: Batch classify all titles in one LLM call
  const titles = deduped.map((it) => it.title);
  const classifications = await classifyBatch(titles);

  // Step 4: Merge classifications back
  const enriched: NormalizedItem[] = deduped.map((it, i) => ({
    ...it,
    topics: classifications[i].topics,
    sentiment: classifications[i].sentiment,
    translatedTitle: classifications[i].translatedTitle,
  }));

  return { items: enriched, fetchedAt: new Date().toISOString() };
}
