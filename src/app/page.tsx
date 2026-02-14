"use client";

import { useEffect, useMemo, useState } from "react";

type Source = { id: string; name: string; url: string };
type Item = {
  id: string;
  title: string;
  translatedTitle?: string;
  url: string;
  source: string;
  publishedAt: string;
  topics?: string[];
  sentiment?: string;
};

type ApiResponse = {
  sources: Source[];
  items: Item[];
  fetchedAt: string;
};

type TrendDirection = "看涨" | "看跌" | "震荡";
type TrendAnalysis = {
  direction: TrendDirection;
  confidence: "高" | "中" | "低";
  reasoning: string;
  keyFactors: string[];
};
type MarketOutlook = {
  market: TrendAnalysis;
  coins: { BTC: TrendAnalysis; ETH: TrendAnalysis };
  analyzedItemCount: number;
  generatedAt: string;
};

// Must mirror DEFAULT_SOURCES ids in src/lib/feeds.ts
const SOURCE_IDS = ["wublockchain", "cointelegraph-cn", "cointelegraph"];

const LANES: Array<{ key: string; label: string; match: (it: Item) => boolean }> = [
  { key: "BTC", label: "BTC", match: (it) => (it.topics ?? []).includes("BTC") },
  { key: "ETH", label: "ETH", match: (it) => (it.topics ?? []).includes("ETH") },
  { key: "宏观", label: "宏观", match: (it) => (it.topics ?? []).includes("宏观") },
  { key: "监管", label: "监管", match: (it) => (it.topics ?? []).includes("监管") },
  { key: "安全事件", label: "安全事件", match: (it) => (it.topics ?? []).includes("安全事件") },
  { key: "交易所", label: "交易所", match: (it) => (it.topics ?? []).includes("交易所") },
];

function fmt(ts: string) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("zh-CN", { hour12: false });
}

function badgeSentiment(s?: string) {
  if (s === "利好") return "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-400/10";
  if (s === "利空") return "bg-rose-600/10 text-rose-700 dark:text-rose-300 dark:bg-rose-400/10";
  return "bg-zinc-600/10 text-zinc-700 dark:text-zinc-300 dark:bg-zinc-400/10";
}

/** Merge two item arrays, deduplicate by URL, sort newest-first. */
function mergeItems(existing: Item[], incoming: Item[]): Item[] {
  const map = new Map<string, Item>();
  for (const it of existing) map.set(it.url, it);
  for (const it of incoming) map.set(it.url, it);
  return Array.from(map.values()).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );
}

function outlookIcon(o: TrendDirection) {
  if (o === "看涨") return "↑";
  if (o === "看跌") return "↓";
  return "→";
}

function outlookColor(o: TrendDirection) {
  if (o === "看涨") return "text-emerald-600 dark:text-emerald-400";
  if (o === "看跌") return "text-rose-600 dark:text-rose-400";
  return "text-amber-600 dark:text-amber-400";
}

function outlookBg(o: TrendDirection) {
  if (o === "看涨") return "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/60 dark:bg-emerald-950/30";
  if (o === "看跌") return "border-rose-200 bg-rose-50/60 dark:border-rose-800/60 dark:bg-rose-950/30";
  return "border-amber-200 bg-amber-50/60 dark:border-amber-800/60 dark:bg-amber-950/30";
}

export default function Home() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sourceId, setSourceId] = useState<string>("");
  const [q, setQ] = useState<string>("");

  const [marketOutlook, setMarketOutlook] = useState<MarketOutlook | null>(null);
  const [outlookLoading, setOutlookLoading] = useState(false);
  const [outlookError, setOutlookError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);

    if (sourceId) {
      // Single-source fetch (user filtered to one source)
      try {
        const url = `/api/news?source=${encodeURIComponent(sourceId)}`;
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as ApiResponse;
        setData(json);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    } else {
      // All sources — fetch each in parallel, render as they arrive
      setData(null);

      const results = await Promise.allSettled(
        SOURCE_IDS.map(async (id) => {
          const res = await fetch(`/api/news?source=${id}`, { cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status} (${id})`);
          const json = (await res.json()) as ApiResponse;
          // Merge this source's items into state immediately
          setData((prev) => ({
            items: mergeItems(prev?.items ?? [], json.items),
            sources: json.sources,
            fetchedAt: json.fetchedAt,
          }));
        })
      );

      const failures = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));

      if (failures.length === SOURCE_IDS.length) {
        setError(failures.join("; "));
      }
      setLoading(false);
    }
  }

  async function analyzeMarket() {
    const items = data?.items ?? [];
    if (items.length === 0) return;
    setOutlookLoading(true);
    setOutlookError(null);
    try {
      const res = await fetch("/api/btc-outlook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      const result = (await res.json()) as MarketOutlook;
      setMarketOutlook(result);
    } catch (e: unknown) {
      setOutlookError(e instanceof Error ? e.message : String(e));
    } finally {
      setOutlookLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId]);

  const sources = data?.sources ?? [];

  const filtered = useMemo(() => {
    const items = data?.items ?? [];
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items.filter((it) => {
      const hay =
        `${it.translatedTitle ?? ""} ${it.title} ${(it.topics ?? []).join(" ")} ${it.sentiment ?? ""} ${it.source}`.toLowerCase();
      return hay.includes(query);
    });
  }, [data, q]);

  const sentimentCounts = useMemo(() => {
    const counts = { 利好: 0, 利空: 0, 中性: 0 };
    for (const it of filtered) {
      const s = (it.sentiment ?? "中性") as keyof typeof counts;
      if (s in counts) counts[s]++;
    }
    return counts;
  }, [filtered]);

  const lanes = useMemo(() => {
    const map: Record<string, Item[]> = {};
    for (const lane of LANES) map[lane.key] = [];
    for (const it of filtered) {
      for (const lane of LANES) {
        if (lane.match(it)) map[lane.key].push(it);
      }
    }
    return map;
  }, [filtered]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-50 to-white text-zinc-900 dark:from-black dark:to-zinc-950 dark:text-zinc-100">
      <div className="mx-auto max-w-[1400px] px-4 py-10">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white/70 px-3 py-1 text-xs text-zinc-600 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300">
              虚拟货币新闻聚合看板 · MVP
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">加密新闻看板</h1>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              最近更新：{data ? fmt(data.fetchedAt) : "—"} · 标签/情绪为规则引擎（可升级大模型）
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-zinc-900/10 dark:border-zinc-800 dark:bg-zinc-950 dark:focus:ring-zinc-100/10"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              <option value="">全部来源</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <input
              className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-zinc-900/10 dark:border-zinc-800 dark:bg-zinc-950 dark:focus:ring-zinc-100/10 sm:w-72"
              placeholder="搜索：BTC / ETF / 监管 / 黑客…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />

            <button
              className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white shadow-sm hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              onClick={load}
              disabled={loading}
            >
              {loading ? "刷新中…" : "刷新"}
            </button>

            <button
              className="h-10 rounded-lg border border-amber-300 bg-amber-50 px-4 text-sm font-medium text-amber-800 shadow-sm hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/40"
              onClick={analyzeMarket}
              disabled={outlookLoading || !data || data.items.length === 0}
            >
              {outlookLoading ? "分析中…" : "分析市场趋势"}
            </button>
          </div>
        </header>

        {error ? (
          <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
            拉取失败：{error}
          </div>
        ) : null}

        {/* Sentiment summary bar */}
        {filtered.length > 0 && (
          <div className="mt-5 flex items-center gap-2 flex-wrap">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">共 {filtered.length} 条</span>
            <span className="text-xs text-zinc-400 dark:text-zinc-600">·</span>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-400/10">
              利好 {sentimentCounts["利好"]}
            </span>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium bg-rose-600/10 text-rose-700 dark:text-rose-300 dark:bg-rose-400/10">
              利空 {sentimentCounts["利空"]}
            </span>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium bg-zinc-600/10 text-zinc-700 dark:text-zinc-300 dark:bg-zinc-400/10">
              中性 {sentimentCounts["中性"]}
            </span>
          </div>
        )}

        {/* Market Trend Outlook */}
        {outlookError && (
          <div className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
            趋势分析失败：{outlookError}
          </div>
        )}

        {(outlookLoading || marketOutlook) && (
          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">市场趋势分析</span>
              <div className="flex items-center gap-3">
                {marketOutlook && !outlookLoading && (
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    基于 {marketOutlook.analyzedItemCount} 条新闻 · {fmt(marketOutlook.generatedAt)} · gpt-4o
                  </span>
                )}
                <button
                  className="text-xs text-zinc-500 hover:text-zinc-700 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-200"
                  onClick={analyzeMarket}
                  disabled={outlookLoading}
                >
                  {outlookLoading ? "分析中…" : "重新分析"}
                </button>
              </div>
            </div>

            {/* Skeleton while loading for the first time */}
            {outlookLoading && !marketOutlook && (
              <div className="grid gap-3 sm:grid-cols-3 animate-pulse">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800/60 dark:bg-amber-950/30">
                    <div className="h-4 w-20 rounded bg-amber-200/80 dark:bg-amber-800/60" />
                    <div className="mt-3 h-3 w-full rounded bg-amber-200/60 dark:bg-amber-800/40" />
                    <div className="mt-2 h-3 w-4/5 rounded bg-amber-200/60 dark:bg-amber-800/40" />
                    <div className="mt-3 flex gap-2">
                      <div className="h-5 w-16 rounded-full bg-amber-200/60 dark:bg-amber-800/40" />
                      <div className="h-5 w-20 rounded-full bg-amber-200/60 dark:bg-amber-800/40" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Result cards */}
            {marketOutlook && (
              <div className={`grid gap-3 sm:grid-cols-3 transition-opacity ${outlookLoading ? "opacity-50" : ""}`}>
                {(
                  [
                    { key: "market", label: "整体市场", analysis: marketOutlook.market },
                    { key: "BTC",    label: "BTC",      analysis: marketOutlook.coins.BTC },
                    { key: "ETH",    label: "ETH",      analysis: marketOutlook.coins.ETH },
                  ] as const
                ).map(({ key, label, analysis }) => (
                  <div
                    key={key}
                    className={`rounded-xl border p-4 ${outlookBg(analysis.direction)}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`text-lg font-bold leading-none ${outlookColor(analysis.direction)}`}>
                        {outlookIcon(analysis.direction)}
                      </span>
                      <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{label}</span>
                      <span className={`text-sm font-bold ${outlookColor(analysis.direction)}`}>
                        {analysis.direction}
                      </span>
                      <span className="ml-auto rounded-full border border-zinc-200/80 bg-white/60 px-2 py-0.5 text-[11px] text-zinc-500 dark:border-zinc-700/60 dark:bg-zinc-900/40 dark:text-zinc-400">
                        {analysis.confidence}
                      </span>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                      {analysis.reasoning}
                    </p>

                    {analysis.keyFactors.length > 0 && (
                      <ul className="mt-2.5 flex flex-wrap gap-1.5">
                        {analysis.keyFactors.map((f, i) => (
                          <li
                            key={i}
                            className="rounded-full border border-zinc-200/80 bg-white/70 px-2.5 py-0.5 text-[11px] text-zinc-600 dark:border-zinc-700/60 dark:bg-zinc-900/50 dark:text-zinc-300"
                          >
                            {f}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <main className="mt-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            {LANES.map((lane) => {
              const items = lanes[lane.key] ?? [];
              return (
                <section
                  key={lane.key}
                  className="rounded-xl border border-zinc-200 bg-white/70 p-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/40"
                >
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-sm font-semibold tracking-tight">{lane.label}</h2>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{items.length}</div>
                  </div>

                  <div className="mt-3 grid gap-2">
                    {items.length === 0 ? (
                      loading ? (
                        <div className="rounded-lg border border-zinc-200/70 bg-white p-3 text-xs text-zinc-400 dark:border-zinc-800/70 dark:bg-zinc-950 dark:text-zinc-600 animate-pulse">
                          加载中…
                        </div>
                      ) : (
                        <div className="rounded-lg border border-zinc-200/70 bg-white p-3 text-xs text-zinc-500 dark:border-zinc-800/70 dark:bg-zinc-950 dark:text-zinc-500">
                          暂无
                        </div>
                      )
                    ) : (
                      items.slice(0, 25).map((it) => (
                        <a
                          key={it.id}
                          href={it.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group block rounded-lg border border-zinc-200/70 bg-white p-3 shadow-sm transition hover:-translate-y-[1px] hover:border-zinc-300 hover:shadow-md dark:border-zinc-800/70 dark:bg-zinc-950 dark:hover:border-zinc-700"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {it.source} · {fmt(it.publishedAt)}
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${badgeSentiment(
                                it.sentiment
                              )}`}
                            >
                              {it.sentiment ?? "中性"}
                            </span>
                          </div>
                          <div className="mt-1 text-sm font-medium leading-snug text-zinc-900 group-hover:text-zinc-950 dark:text-zinc-100 dark:group-hover:text-white">
                            {it.translatedTitle ?? it.title}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {(it.topics ?? [])
                              .filter((t) => t !== lane.key)
                              .slice(0, 3)
                              .map((t) => (
                                <span
                                  key={t}
                                  className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                                >
                                  {t}
                                </span>
                              ))}
                          </div>
                        </a>
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </main>

        <footer className="mt-10 text-xs text-zinc-500 dark:text-zinc-500">
          下一步建议：接入大模型自动解读（主题/情绪/摘要），并支持更多中文来源与去重。
        </footer>
      </div>
    </div>
  );
}
