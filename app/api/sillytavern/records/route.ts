import { NextResponse } from "next/server";
import { getCurrentAccount } from "@/lib/server/account-auth";
import { encodeSupabaseFilter, supabaseRestFetch } from "@/lib/server/supabase-rest";

export const runtime = "nodejs";

type ConnectionRow = {
  id: string;
  device: Record<string, unknown>;
  capabilities: string[];
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
};
type RecordRow = {
  id: string;
  connection_id: string;
  kind: string;
  source_id: string;
  source_updated_at: string | null;
  source_hash: string | null;
  raw_payload: Record<string, unknown>;
  normalized: Record<string, unknown> | null;
  extensions: Record<string, unknown> | null;
  received_at: string;
  imported_at: string | null;
};

export async function GET(request: Request) {
  try {
    const account = await getCurrentAccount(request);
    if (!account) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const connectionsResult = await supabaseRestFetch<ConnectionRow[]>(
      `float_st_connections?account_id=eq.${encodeSupabaseFilter(account.id)}&select=id,device,capabilities,created_at,last_seen_at,revoked_at&order=created_at.desc`,
    );
    if (!connectionsResult.ok) return NextResponse.json({ ok: false, error: "连接记录读取失败。" }, { status: 503 });
    const connections = connectionsResult.data;
    if (!connections.length) return NextResponse.json({ ok: true, connections: [], records: [] });
    const ids = connections.map(item => item.id).filter(id => /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return NextResponse.json({ ok: true, connections, records: [] });
    const recordsResult = await supabaseRestFetch<RecordRow[]>(
      `float_st_records?connection_id=in.(${ids.join(",")})&select=id,connection_id,kind,source_id,source_updated_at,source_hash,raw_payload,normalized,extensions,received_at,imported_at&order=received_at.desc&limit=500`,
    );
    if (!recordsResult.ok) return NextResponse.json({ ok: false, error: "同步记录读取失败。" }, { status: 503 });
    return NextResponse.json({ ok: true, connections, records: recordsResult.data });
  } catch {
    return NextResponse.json({ ok: false, error: "bridge_records_failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const account = await getCurrentAccount(request);
    if (!account) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const body = await request.json() as { connectionId?: string; kind?: string; sourceId?: string };
    const connectionId = String(body.connectionId || "");
    const kind = String(body.kind || "");
    const sourceId = String(body.sourceId || "");
    if (!/^[0-9a-f-]{36}$/i.test(connectionId) || !kind || !sourceId) {
      return NextResponse.json({ ok: false, error: "invalid_record_reference" }, { status: 400 });
    }
    const owner = await supabaseRestFetch<Array<{ id: string }>>(
      `float_st_connections?id=eq.${encodeSupabaseFilter(connectionId)}&account_id=eq.${encodeSupabaseFilter(account.id)}&select=id&limit=1`,
    );
    if (!owner.ok || !owner.data.length) return NextResponse.json({ ok: false, error: "record_not_found" }, { status: 404 });
    const updated = await supabaseRestFetch<unknown[]>(
      `float_st_records?connection_id=eq.${encodeSupabaseFilter(connectionId)}&kind=eq.${encodeSupabaseFilter(kind)}&source_id=eq.${encodeSupabaseFilter(sourceId)}&select=id`,
      { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ imported_at: new Date().toISOString() }) },
    );
    if (!updated.ok) return NextResponse.json({ ok: false, error: "record_status_update_failed" }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "record_status_update_failed" }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const account = await getCurrentAccount(request);
    if (!account) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const body = await request.json() as { connectionId?: string };
    const connectionId = String(body.connectionId || "");
    if (!/^[0-9a-f-]{36}$/i.test(connectionId)) {
      return NextResponse.json({ ok: false, error: "invalid_connection_id" }, { status: 400 });
    }
    const result = await supabaseRestFetch<unknown[]>(
      `float_st_connections?id=eq.${encodeSupabaseFilter(connectionId)}&account_id=eq.${encodeSupabaseFilter(account.id)}&revoked_at=is.null&select=id`,
      { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ revoked_at: new Date().toISOString() }) },
    );
    if (!result.ok) return NextResponse.json({ ok: false, error: "connection_revoke_failed" }, { status: 503 });
    if (!Array.isArray(result.data) || result.data.length === 0) {
      return NextResponse.json({ ok: false, error: "connection_not_found_or_already_revoked" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "connection_revoke_failed" }, { status: 400 });
  }
}
