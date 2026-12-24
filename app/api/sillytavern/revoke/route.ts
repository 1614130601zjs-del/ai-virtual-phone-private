import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { encodeSupabaseFilter, supabaseRestFetch } from "@/lib/server/supabase-rest";

export const runtime = "nodejs";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!/^fst_[A-Za-z0-9_-]{30,100}$/.test(token)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const result = await supabaseRestFetch<unknown[]>(
    `float_st_connections?token_hash=eq.${encodeSupabaseFilter(hash(token))}&revoked_at=is.null&select=id`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ revoked_at: new Date().toISOString() }) },
  );
  if (!result.ok) return NextResponse.json({ ok: false, error: "revoke_failed" }, { status: 503 });
  return NextResponse.json({ ok: true, revoked: Array.isArray(result.data) && result.data.length > 0 });
}
