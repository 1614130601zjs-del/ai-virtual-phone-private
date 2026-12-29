import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { encodeSupabaseFilter, supabaseRestFetch } from "@/lib/server/supabase-rest";

export const runtime = "nodejs";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const capabilityByKind: Record<string, string> = {
  character: "characters.read", worldbook: "worldbooks.read", regex: "regex.read",
  variables: "variables.read", chat: "chat.read",
};
type Connection = { id: string; capabilities: string[]; revoked_at?: string | null };
type IncomingRecord = {
  kind?: string; sourceRef?: { sourceId?: string; sourceUpdatedAt?: string; sourceHash?: string };
  rawPayload?: Record<string, unknown>; normalized?: Record<string, unknown>; extensions?: Record<string, unknown>;
};

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!/^fst_[A-Za-z0-9_-]{30,100}$/.test(token)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const found = await supabaseRestFetch<Connection[]>(
      `float_st_connections?token_hash=eq.${encodeSupabaseFilter(hash(token))}&revoked_at=is.null&select=id,capabilities,revoked_at&limit=1`,
    );
    const connection = found.ok ? found.data[0] : null;
    if (!connection) return NextResponse.json({ ok: false, error: "connection_revoked_or_unknown" }, { status: 401 });

    const body = await request.json() as { protocol?: string; protocolVersion?: number; action?: string; connectionId?: string; records?: IncomingRecord[] };
    if (body.protocol !== "float-sillytavern-bridge" || body.protocolVersion !== 1 || body.action !== "sync.push" || body.connectionId !== connection.id || !Array.isArray(body.records)) {
      return NextResponse.json({ ok: false, error: "invalid_sync_envelope" }, { status: 400 });
    }
    if (body.records.length > 100) return NextResponse.json({ ok: false, error: "batch_limit_exceeded" }, { status: 413 });
    const serialized = JSON.stringify(body.records);
    if (new TextEncoder().encode(serialized).byteLength > 4 * 1024 * 1024) return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413 });

    const accepted: string[] = [];
    const rejected: Array<{ sourceId: string; code: string; message: string }> = [];
    for (const record of body.records) {
      const kind = String(record?.kind || "");
      const sourceId = String(record?.sourceRef?.sourceId || "").slice(0, 240);
      const required = capabilityByKind[kind];
      if (!required || !sourceId || !record.rawPayload || typeof record.rawPayload !== "object") {
        rejected.push({ sourceId, code: "invalid_record", message: "Record kind, source ID, or raw payload is invalid." });
        continue;
      }
      if (!connection.capabilities.includes(required)) {
        rejected.push({ sourceId, code: "capability_not_granted", message: `Missing capability: ${required}` });
        continue;
      }
      const row = {
        connection_id: connection.id, kind, source_id: sourceId,
        source_updated_at: record.sourceRef?.sourceUpdatedAt || null,
        source_hash: record.sourceRef?.sourceHash || null,
        raw_payload: record.rawPayload, normalized: record.normalized || null, extensions: record.extensions || null,
        received_at: new Date().toISOString(), imported_at: null,
      };
      const saved = await supabaseRestFetch<unknown[]>("float_st_records?on_conflict=connection_id,kind,source_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row),
      });
      if (saved.ok) accepted.push(sourceId);
      else rejected.push({ sourceId, code: "storage_failed", message: "Record could not be stored." });
    }

    await supabaseRestFetch<unknown[]>(
      `float_st_connections?id=eq.${encodeSupabaseFilter(connection.id)}&select=id`,
      { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen_at: new Date().toISOString() }) },
    );
    return NextResponse.json({
      ok: rejected.length === 0, accepted: accepted.length, rejected,
      serverTime: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "sync_failed" }, { status: 400 });
  }
}
