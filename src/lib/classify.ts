import OpenAI from "openai";

export type Topic =
  | "BTC"
  | "ETH"
  | "宏观"
  | "监管"
  | "ETF"
  | "交易所"
  | "安全事件"
  | "项目/融资"
  | "其他";

export type Sentiment = "利好" | "利空" | "中性";

export type Classified = {
  topics: Topic[];
  sentiment: Sentiment;
  translatedTitle?: string; // Chinese translation when source title is English
};

// ── Rule-based fallback ──────────────────────────────────────────────────────

const TOPIC_RULES: Array<{ topic: Topic; keywords: string[] }> = [
  { topic: "BTC", keywords: ["BTC", "比特币", "Bitcoin"] },
  { topic: "ETH", keywords: ["ETH", "以太坊", "Ethereum"] },
  {
    topic: "宏观",
    keywords: ["美联储", "加息", "降息", "CPI", "通胀", "美元", "国债", "就业"],
  },
  {
    topic: "监管",
    keywords: ["监管", "合规", "牌照", "SEC", "法院", "罚款", "调查", "禁令"],
  },
  {
    topic: "ETF",
    keywords: ["ETF", "现货ETF", "批准", "申购", "赎回"],
  },
  {
    topic: "交易所",
    keywords: ["交易所", "币安", "Binance", "Coinbase", "OKX", "火币", "Bybit"],
  },
  {
    topic: "安全事件",
    keywords: ["黑客", "被盗", "攻击", "漏洞", "Rug", "钓鱼", "冻结", "安全"],
  },
  {
    topic: "项目/融资",
    keywords: ["融资", "轮", "估值", "上线", "空投", "主网", "测试网", "IDO", "IEO"],
  },
];

const BULLISH = ["上涨", "反弹", "突破", "创新高", "增持", "流入", "买入", "利好", "批准"];
const BEARISH = ["下跌", "暴跌", "回撤", "清算", "利空", "被盗", "攻击", "调查", "罚款", "冻结"];

const VALID_TOPICS = new Set<Topic>([
  "BTC", "ETH", "宏观", "监管", "ETF", "交易所", "安全事件", "项目/融资", "其他",
]);
const VALID_SENTIMENTS = new Set<Sentiment>(["利好", "利空", "中性"]);

export function classifyTitle(title: string): Classified {
  const t = title.trim();
  const hay = t.toLowerCase();

  const topics: Topic[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.keywords.some((k) => hay.includes(k.toLowerCase()))) {
      topics.push(rule.topic);
    }
  }
  if (topics.length === 0) topics.push("其他");

  let score = 0;
  for (const w of BULLISH) if (t.includes(w)) score += 1;
  for (const w of BEARISH) if (t.includes(w)) score -= 1;

  const sentiment: Sentiment = score > 0 ? "利好" : score < 0 ? "利空" : "中性";
  return { topics, sentiment };
}

// ── LLM batch classifier ─────────────────────────────────────────────────────

let _client: OpenAI | null = null;

function getClient(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  if (!_client) _client = new OpenAI({ apiKey: key });
  return _client;
}

const CHUNK_SIZE = 20;      // titles per OpenAI call
const CALL_TIMEOUT_MS = 25_000; // abort if one chunk call exceeds this

async function classifyChunk(client: OpenAI, chunk: string[]): Promise<Classified[]> {
  const numbered = chunk.map((t, i) => `${i + 1}. ${t}`).join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    const response = await client.chat.completions.create(
      {
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        temperature: 0,
        messages: [
          {
            role: "system",
            content: `你是加密货币新闻分类助手。对每条标题输出主题标签、情绪倾向，以及中文翻译（仅当标题为英文时）。

主题（可多选，从以下选择）：BTC, ETH, 宏观, 监管, ETF, 交易所, 安全事件, 项目/融资, 其他
情绪（三选一）：利好, 利空, 中性
翻译：若标题是英文，提供简洁准确的中文翻译作为 translatedTitle；若已是中文，translatedTitle 为 null

输出严格的 JSON：{"results": [{"topics": [...], "sentiment": "...", "translatedTitle": "中文翻译或null"}, ...]}
结果数组长度必须与输入标题数量完全一致。`,
          },
          {
            role: "user",
            content: `请分类以下 ${chunk.length} 条新闻标题：\n${numbered}`,
          },
        ],
      },
      { signal: controller.signal }
    );

    const text = response.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(text) as {
      results?: Array<{ topics?: unknown[]; sentiment?: unknown; translatedTitle?: unknown }>;
    };

    const results = parsed.results;
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error(`LLM returned no results for ${chunk.length} titles`);
    }

    // Truncate extras or pad missing entries with rule-based fallback
    const normalised = results.slice(0, chunk.length);
    while (normalised.length < chunk.length) {
      normalised.push({ topics: [], sentiment: "中性" as const });
    }

    return normalised.map((r) => {
      const topics = (Array.isArray(r.topics) ? r.topics : []).filter(
        (t): t is Topic => VALID_TOPICS.has(t as Topic)
      );
      if (topics.length === 0) topics.push("其他");
      const sentiment: Sentiment = VALID_SENTIMENTS.has(r.sentiment as Sentiment)
        ? (r.sentiment as Sentiment)
        : "中性";
      const translatedTitle =
        typeof r.translatedTitle === "string" && r.translatedTitle.trim() && r.translatedTitle !== "null"
          ? r.translatedTitle.trim()
          : undefined;
      return { topics, sentiment, translatedTitle };
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Classify an array of titles using LLM in parallel chunks of 20.
 * Falls back to rule-based per-title classification on any error.
 */
export async function classifyBatch(titles: string[]): Promise<Classified[]> {
  if (titles.length === 0) return [];

  const client = getClient();
  if (!client) {
    console.warn("[classify] OPENAI_API_KEY not set, using rule-based fallback");
    return titles.map(classifyTitle);
  }

  // Split into chunks of CHUNK_SIZE and classify in parallel
  const chunks: string[][] = [];
  for (let i = 0; i < titles.length; i += CHUNK_SIZE) {
    chunks.push(titles.slice(i, i + CHUNK_SIZE));
  }

  const chunkResults = await Promise.allSettled(
    chunks.map((chunk) => classifyChunk(client, chunk))
  );

  // For failed chunks, fall back to rule-based
  const classified: Classified[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const r = chunkResults[i];
    if (r.status === "fulfilled") {
      classified.push(...r.value);
    } else {
      console.error(`[classify] chunk ${i} failed, falling back to rule-based:`, r.reason);
      classified.push(...chunks[i].map(classifyTitle));
    }
  }

  return classified;
}
