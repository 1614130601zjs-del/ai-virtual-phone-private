import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { getCurrentAccount } from "@/lib/server/account-auth";
import { supabaseRestFetch } from "@/lib/server/supabase-rest";

export const runtime = "nodejs";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, error: "origin_not_allowed" }, { status: 403 });
  try {
    const account = await getCurrentAccount(request);
    if (!account) return NextResponse.json({ ok: false, error: "请先登录 Float 账号。" }, { status: 401 });
    const code = randomBytes(5).toString("hex").toUpperCase();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const result = await supabaseRestFetch<unknown[]>("float_st_pairing_codes", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ code_hash: hash(code), account_id: account.id, expires_at: expiresAt }),
    });
    if (!result.ok) throw new Error(result.error);
    return NextResponse.json({ ok: true, code, expiresAt });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "pairing_create_failed" }, { status: 503 });
  }
}
