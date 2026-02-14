import { NextResponse } from "next/server";
import { fetchNews, getSources } from "@/lib/feeds";

export const revalidate = 60; // seconds (Next.js data cache)

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const sourceId = searchParams.get("source");

  const sources = getSources();
  const filteredSources = sourceId
    ? sources.filter((s) => s.id === sourceId)
    : sources;

  const data = await fetchNews({ sources: filteredSources });

  return NextResponse.json({
    ...data,
    sources,
  });
}
