import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { supabaseRestFetch } from "@/lib/server/supabase-rest";

export const runtime = "nodejs";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const ALLOWED = new Set(["characters.read", "characters.watch", "worldbooks.read", "regex.read", "variables.read", "chat.read", "chat.watch", "assets.read"]);

export async function POST(request: Request) {
  try {
    const body = await request.json() as {
      protocol?: string; protocolVersion?: number; action?: string; pairingCode?: string;
      device?: { id?: string; name?: string; extensionVersion?: string; sillyTavernVersion?: string; capabilities?: string[] };
    };
    if (body.protocol !== "float-sillytavern-bridge" || body.protocolVersion !== 1 || body.action !== "pair.request") {
      return NextResponse.json({ ok: false, error: { code: "protocol_mismatch", message: "Unsupported bridge protocol." } }, { status: 400 });
    }
    const code = String(body.pairingCode || "").replace(/[^a-f0-9]/gi, "").toUpperCase();
    const device = body.device;
    if (code.length !== 10 || !device?.id || !device?.name || !device?.extensionVersion) {
      return NextResponse.json({ ok: false, error: { code: "invalid_request", message: "Pairing code or device metadata is incomplete." } }, { status: 400 });
    }
    const capabilities = Array.isArray(device.capabilities) ? device.capabilities.filter((v): v is string => typeof v === "string" && ALLOWED.has(v)) : [];
    const token = "fst_" + randomBytes(32).toString("base64url");
    const result = await supabaseRestFetch<Array<{ connection_id: string }>>("rpc/float_st_consume_pairing", {
      method: "POST",
      body: JSON.stringify({
        p_code_hash: hash(code),
        p_token_hash: hash(token),
        p_device: {
          id: String(device.id).slice(0, 160),
          name: String(device.name).slice(0, 120),
          extensionVersion: String(device.extensionVersion).slice(0, 40),
          sillyTavernVersion: String(device.sillyTavernVersion || "").slice(0, 40),
        },
        p_capabilities: capabilities,
      }),
    });
    if (!result.ok || !result.data?.[0]?.connection_id) {
      return NextResponse.json({ ok: false, error: { code: "pairing_rejected", message: "Pairing code is invalid, expired, or already used." } }, { status: 401 });
    }
    return NextResponse.json({
      ok: true,
      connectionId: result.data[0].connection_id,
      accessToken: token,
      expiresAt: null,
      grantedCapabilities: capabilities,
    });
  } catch {
    return NextResponse.json({ ok: false, error: { code: "pairing_failed", message: "Unable to complete pairing." } }, { status: 400 });
  }
}
