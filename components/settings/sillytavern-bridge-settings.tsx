"use client";

import { useEffect, useState } from "react";
import { Copy, Link2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";

type PairingCode = { code: string; expiresAt: string };
export function SillyTavernBridgeSettings() {
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!pairing) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((Date.parse(pairing.expiresAt) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [pairing]);

  async function createCode() {
    setBusy(true); setError(""); setPairing(null); setCopied(false);
    try {
      const response = await fetch("/api/sillytavern/pairing", { method: "POST" });
      const data = await response.json() as { ok?: boolean; code?: string; expiresAt?: string; error?: string };
      if (!response.ok || !data.ok || !data.code || !data.expiresAt) throw new Error(data.error || "配对码生成失败。");
      setPairing({ code: data.code, expiresAt: data.expiresAt });
    } catch (err) {
      setError(err instanceof Error ? err.message : "配对码生成失败。");
    } finally { setBusy(false); }
  }

  async function copyCode() {
    if (!pairing) return;
    try { await navigator.clipboard.writeText(pairing.code); setCopied(true); }
    catch { setError("复制失败，请手动复制配对码。"); }
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4">
        <div className="flex items-center gap-2 text-base font-semibold"><Link2 size={18} /> SillyTavern 连接</div>
        <p className="mt-2 text-sm opacity-75">让本机酒馆主动连接 Float。配对码只使用一次，5 分钟后自动失效。</p>
        <div className="mt-4 flex items-start gap-2 text-xs opacity-70">
          <ShieldCheck size={16} className="shrink-0" />
          <span>连接建立后由酒馆扩展按授权范围发送数据。原始角色卡结构与暂未适配的字段会保留。</span>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4">
        <div className="text-sm font-semibold">设备配对</div>
        {pairing && remaining > 0 ? (
          <div className="mt-3">
            <div className="rounded-xl bg-[var(--c-bg-secondary)] px-4 py-4 text-center">
              <div className="text-2xl font-bold tracking-[0.28em]">{pairing.code}</div>
              <div className="mt-2 text-xs opacity-65">剩余 {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</div>
            </div>
            <button type="button" onClick={copyCode} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--c-border)] px-3 py-3 text-sm">
              <Copy size={16} /> {copied ? "已复制" : "复制配对码"}
            </button>
          </div>
        ) : (
          <p className="mt-2 text-sm opacity-65">{pairing ? "配对码已过期，请重新生成。" : "生成配对码后，在酒馆连接器中输入。"}</p>
        )}
        <button type="button" disabled={busy} onClick={createCode} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--c-accent)] px-3 py-3 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {busy ? "正在生成…" : "生成一次性配对码"}
        </button>
        {error && <p className="mt-3 break-words text-xs text-[var(--c-danger)]">{error}</p>}
      </div>

      <div className="rounded-2xl border border-[var(--c-border)] p-4 text-xs leading-6 opacity-70">
        <div className="font-semibold opacity-100">首次启用</div>
        <p>请先在自己的 Supabase SQL Editor 执行仓库中的 docs/sillytavern-bridge-supabase.sql。配对信息保存在 Supabase，Float 不会把连接密钥放进配对码或 URL。</p>
        <p className="mt-2">目前已建立配对接口；酒馆扩展和角色卡读取将在下一阶段接入。</p>
      </div>
    </div>
  );
}
