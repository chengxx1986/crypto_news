import { NextResponse } from "next/server";
import { analyzeMarketTrend } from "@/lib/btc-outlook";
import type { NormalizedItem } from "@/lib/feeds";

export async function POST(req: Request) {
  let items: NormalizedItem[];
  try {
    const body = (await req.json()) as { items?: unknown };
    if (!Array.isArray(body.items)) {
      return NextResponse.json({ error: "body.items must be an array" }, { status: 400 });
    }
    items = body.items as NormalizedItem[];
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const result = await analyzeMarketTrend(items);
    return NextResponse.json(result);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    if (message.includes("OPENAI_API_KEY not configured")) {
      return NextResponse.json({ error: message }, { status: 503 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
