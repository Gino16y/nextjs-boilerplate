import { NextRequest, NextResponse } from "next/server";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
};

const CACHED = { ...JSON_HEADERS, "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" };
const NOT_CACHED = { ...JSON_HEADERS, "Cache-Control": "no-store" };
const RETRY_DELAYS = [400, 1200];

const COUNT_PATHS: Record<string, string> = {
  friends: "friends",
  followers: "followers",
  followings: "followings",
};

async function getJson(url: string, extra: Record<string, string> = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0", ...extra },
      next: { revalidate: 300 },
    });
    if (response.ok) return response.json();
    const temporary = response.status === 429 || response.status >= 500;
    if (!temporary || attempt >= RETRY_DELAYS.length) throw new Error(`Roblox answered ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt] + Math.random() * 300));
  }
}

async function getAbout(userId: string): Promise<string | null> {
  const key = process.env.ROBLOX_API_KEY;
  if (!key) return null;
  try {
    const user = await getJson(`https://apis.roblox.com/cloud/v2/users/${userId}`, { "x-api-key": key });
    return typeof user.about === "string" ? user.about : "";
  } catch (e: unknown) {
    console.error("about failed:", e instanceof Error ? e.message : "unknown error");
    return null;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const parts = path || [];
  const kind = parts.length > 1 ? parts[0] : "user";
  const userId = parts.length > 1 ? parts[1] : parts[0];

  if (!userId || !/^\d{1,20}$/.test(userId)) {
    return NextResponse.json({ error: "invalid path" }, { status: 400, headers: JSON_HEADERS });
  }

  try {
    if (COUNT_PATHS[kind]) {
      const data = await getJson(`https://friends.roblox.com/v1/users/${userId}/${COUNT_PATHS[kind]}/count`);
      return NextResponse.json(data, { headers: CACHED });
    }
    if (kind === "user") {
      const user = await getJson(`https://users.roblox.com/v1/users/${userId}`);
      const description = user.description || (await getAbout(userId));
      return NextResponse.json({ ...user, description }, { headers: description === null ? NOT_CACHED : CACHED });
    }
    return NextResponse.json({ error: "invalid path" }, { status: 400, headers: JSON_HEADERS });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: message }, { status: 500, headers: NOT_CACHED });
  }
}
