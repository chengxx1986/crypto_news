import OpenAI from "openai";
import type { NormalizedItem } from "@/lib/feeds";

export type TrendDirection = "看涨" | "看跌" | "震荡";

export type TrendAnalysis = {
  direction: TrendDirection;
  confidence: "高" | "中" | "低";
  reasoning: string;    // ≤150 字中文分析
  keyFactors: string[]; // 3-5 条关键因素
};

export type MarketOutlook = {
  market: TrendAnalysis;          // 整体加密市场
  coins: {
    BTC: TrendAnalysis;
    ETH: TrendAnalysis;
  };
  analyzedItemCount: number;
  generatedAt: string; // ISO 8601
};

// ── Config ────────────────────────────────────────────────────────────────────

// More capable model than gpt-4o-mini used for classification
const ANALYSIS_MODEL = "gpt-4o";
const ANALYSIS_TIMEOUT_MS = 40_000;
const MAX_ITEMS = 60;

const RELEVANT_TOPICS = new Set(["BTC", "ETH", "宏观", "监管", "ETF"]);

// ── OpenAI client (same pattern as classify.ts) ───────────────────────────────

let _client: OpenAI | null = null;

function getClient(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  if (!_client) _client = new OpenAI({ apiKey: key });
  return _client;
}

// ── Parsing helpers ───────────────────────────────────────────────────────────

const VALID_DIRECTIONS = new Set<TrendDirection>(["看涨", "看跌", "震荡"]);
const VALID_CONFIDENCE = new Set(["高", "中", "低"]);

function parseTrendAnalysis(raw: unknown): TrendAnalysis {
  const r = (raw ?? {}) as Record<string, unknown>;

  const direction = VALID_DIRECTIONS.has(r.direction as TrendDirection)
    ? (r.direction as TrendDirection)
    : "震荡";

  const confidence = VALID_CONFIDENCE.has(r.confidence as string)
    ? (r.confidence as "高" | "中" | "低")
    : "低";

  const reasoning =
    typeof r.reasoning === "string" && r.reasoning.trim()
      ? r.reasoning.trim()
      : "暂无分析";

  const keyFactors = Array.isArray(r.keyFactors)
    ? (r.keyFactors as unknown[])
        .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
        .slice(0, 5)
    : [];

  return { direction, confidence, reasoning, keyFactors };
}

// ── Main analysis function ────────────────────────────────────────────────────

/**
 * Analyze overall market + BTC + ETH trends in a single gpt-4o call.
 * Items are filtered to price-relevant topics before being sent.
 */
export async function analyzeMarketTrend(
  items: NormalizedItem[]
): Promise<MarketOutlook> {
  const client = getClient();
  if (!client) throw new Error("OPENAI_API_KEY not configured");

  // Filter to relevant topics, newest-first, capped at MAX_ITEMS
  const relevant = items
    .filter((it) => (it.topics ?? []).some((t) => RELEVANT_TOPICS.has(t)))
    .slice(0, MAX_ITEMS);

  if (relevant.length === 0) {
    throw new Error("没有足够的相关新闻条目进行趋势分析");
  }

  // Format: [主题][情绪] 标题
  const numbered = relevant
    .map((it, i) => {
      const title = it.translatedTitle ?? it.title;
      const topics = (it.topics ?? []).join("/");
      const sentiment = it.sentiment ? `[${it.sentiment}]` : "";
      return `${i + 1}. [${topics}]${sentiment} ${title}`;
    })
    .join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);

  try {
    const response = await client.chat.completions.create(
      {
        model: ANALYSIS_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `你是专业的加密货币市场分析师。根据提供的近期新闻，同时分析以下三个维度的近期（1-2周）价格趋势：

1. market（整体加密市场）：综合宏观经济、监管政策、ETF资金流、市场整体情绪
2. BTC（比特币）：聚焦标注含[BTC]的新闻，判断BTC独立走势
3. ETH（以太坊）：聚焦标注含[ETH]的新闻，判断ETH独立走势；若ETH新闻极少，confidence 设为"低"

输出严格的 JSON，格式：
{
  "market": {"direction": "看涨|看跌|震荡", "confidence": "高|中|低", "reasoning": "≤150字", "keyFactors": ["...", "...", "..."]},
  "BTC":    {"direction": "看涨|看跌|震荡", "confidence": "高|中|低", "reasoning": "≤150字", "keyFactors": ["...", "...", "..."]},
  "ETH":    {"direction": "看涨|看跌|震荡", "confidence": "高|中|低", "reasoning": "≤150字", "keyFactors": ["...", "...", "..."]}
}`,
          },
          {
            role: "user",
            content: `以下是最近 ${relevant.length} 条相关新闻（格式：[主题][情绪] 标题）：\n\n${numbered}`,
          },
        ],
      },
      { signal: controller.signal }
    );

    const text = response.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(text) as Record<string, unknown>;

    return {
      market: parseTrendAnalysis(parsed.market),
      coins: {
        BTC: parseTrendAnalysis(parsed.BTC),
        ETH: parseTrendAnalysis(parsed.ETH),
      },
      analyzedItemCount: relevant.length,
      generatedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}
