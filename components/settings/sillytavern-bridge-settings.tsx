"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Clipboard, Database, Download, Link2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { createCharacter, loadCharacters, parseCharacterFromJson, saveCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import {
  createWorldBookFromSillyTavern, loadWorldBooks, saveWorldBooks,
  loadRegexes, parseRegexFromJson, saveRegexes, loadBindingConfig, saveBindingConfig, ensureSettingsStorageHydrated,
} from "@/lib/settings-storage";
import type { CharacterBinding, RegexConfig, WorldBookConfig } from "@/lib/settings-types";

type PairingCode = { code: string; expiresAt: string };
type BridgeConnection = {
  id: string; device: Record<string, unknown>; capabilities: string[];
  created_at: string; last_seen_at: string | null; revoked_at: string | null;
};
type BridgeRecord = {
  id: string; connection_id: string; kind: string; source_id: string;
  source_updated_at: string | null; source_hash: string | null;
  raw_payload: Record<string, unknown>; normalized: Record<string, unknown> | null;
  extensions: Record<string, unknown> | null; received_at: string; imported_at: string | null;
};
type KindFilter = "all" | "character" | "worldbook" | "regex" | "variables" | "chat";
const KIND_LABEL: Record<string, string> = {
  character: "角色卡", worldbook: "世界书", regex: "正则", variables: "变量", chat: "聊天记录",
};
const KIND_HINT: Record<string, string> = {
  character: "可导入为 Float 角色档案，并拆分卡内嵌世界书与正则。",
  worldbook: "可导入到 Float 世界书库；原始字段会保留。",
  regex: "可导入到 Float 正则库；暂不支持的扩展字段保留在原始记录中。",
  variables: "已保存原始变量快照，变量运行时映射尚未接入。",
  chat: "已保存原始聊天记录，聊天结构适配与导入尚未接入。",
};
function displayDate(value?: string | null) {
  if (!value) return "尚无同步记录";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
function recordTitle(record: BridgeRecord) {
  const value = record.normalized?.name ?? record.raw_payload?.name ?? record.raw_payload?.title;
  return typeof value === "string" && value.trim() ? value : record.source_id;
}
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function SillyTavernBridgeSettings() {
  const [tab, setTab] = useState<"records" | "connect">("records");
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [copied, setCopied] = useState(false);
  const [connections, setConnections] = useState<BridgeConnection[]>([]);
  const [records, setRecords] = useState<BridgeRecord[]>([]);
  const [filter, setFilter] = useState<KindFilter>("all");
  const [selectedKey, setSelectedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importingKey, setImportingKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!pairing) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((Date.parse(pairing.expiresAt) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [pairing]);

  async function loadRecords() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/sillytavern/records", { credentials: "include", cache: "no-store" });
      const data = await response.json() as { ok?: boolean; error?: string; connections?: BridgeConnection[]; records?: BridgeRecord[] };
      if (!response.ok || !data.ok) throw new Error(data.error || "同步记录读取失败。");
      setConnections(data.connections || []);
      setRecords(data.records || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "同步记录读取失败。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadRecords(); }, []);

  async function createCode() {
    setBusy(true); setError(""); setNotice(""); setPairing(null); setCopied(false);
    try {
      const response = await fetch("/api/sillytavern/pairing", { method: "POST", credentials: "include" });
      const data = await response.json() as { ok?: boolean; code?: string; expiresAt?: string; error?: string };
      if (!response.ok || !data.ok || !data.code || !data.expiresAt) throw new Error(data.error || "配对码生成失败。");
      setPairing({ code: data.code, expiresAt: data.expiresAt });
      setNotice("配对码已生成，请在酒馆扩展中输入。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "配对码生成失败。");
    } finally { setBusy(false); }
  }

  async function copyCode() {
    if (!pairing) return;
    try { await navigator.clipboard.writeText(pairing.code); setCopied(true); }
    catch { setError("复制失败，请手动复制配对码。"); }
  }

  async function markImported(record: BridgeRecord) {
    const response = await fetch("/api/sillytavern/records", {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId: record.connection_id, kind: record.kind, sourceId: record.source_id }),
    });
    const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
    if (!response.ok || !data.ok) throw new Error(data.error || "导入状态保存失败。");
    setRecords(current => current.map(item => item.id === record.id ? { ...item, imported_at: new Date().toISOString() } : item));
  }

  async function importRecord(record: BridgeRecord) {
    const key = record.id;
    setImportingKey(key); setError(""); setNotice("");
    try {
      await ensureSettingsStorageHydrated();
      if (record.kind === "character") {
        const parsed = parseCharacterFromJson(JSON.stringify(record.raw_payload));
        if (!parsed || !parsed.name.trim()) throw new Error("这条角色数据无法识别为酒馆角色卡。");
        const currentCharacters = loadCharacters();
        const existing = currentCharacters.find(item => item.sillyTavernSourceId === record.source_id);
        let character: Character;
        if (existing) {
          character = {
            ...existing,
            name: parsed.name || existing.name,
            persona: parsed.persona || existing.persona,
            personality: parsed.personality ?? existing.personality,
            tags: parsed.tags ?? existing.tags,
            sillyTavernCardRaw: parsed.sillyTavernCardRaw ?? existing.sillyTavernCardRaw,
            updatedAt: new Date().toISOString(),
          };
          saveCharacters(currentCharacters.map(item => item.id === existing.id ? character : item));
        } else {
          const created = createCharacter({
            name: parsed.name,
            avatar: parsed.avatar ?? null,
            persona: parsed.persona,
            personality: parsed.personality,
            tags: parsed.tags,
            sillyTavernCardRaw: parsed.sillyTavernCardRaw,
          });
          character = { ...created, sillyTavernSourceId: record.source_id };
          saveCharacters([...currentCharacters, character]);
        }

        let worldBookId: string | undefined;
        if (parsed.sillyTavernWorldBook) {
          const books = loadWorldBooks();
          const oldBook = books.find(item => item.sourceType === "sillytavern" && item.sourceCharacterId === character.id);
          const incoming = createWorldBookFromSillyTavern(parsed.sillyTavernWorldBook, character.id);
          if (incoming) {
            if (oldBook) {
              incoming.id = oldBook.id;
              incoming.createdAt = oldBook.createdAt;
              saveWorldBooks(books.map(item => item.id === oldBook.id ? incoming : item));
              worldBookId = oldBook.id;
            } else {
              saveWorldBooks([...books, incoming]);
              worldBookId = incoming.id;
            }
          }
        }

        let regexId: string | undefined;
        if (parsed.sillyTavernRegexScripts?.length) {
          const groups = loadRegexes();
          const oldGroup = groups.find(item => item.sourceType === "sillytavern" && item.sourceCharacterId === character.id);
          const incoming = parseRegexFromJson(JSON.stringify({
            name: parsed.name + " · 酒馆正则",
            rules: parsed.sillyTavernRegexScripts,
          }), parsed.name + " · 酒馆正则");
          if (incoming) {
            incoming.sourceType = "sillytavern";
            incoming.sourceCharacterId = character.id;
            if (oldGroup) {
              incoming.id = oldGroup.id;
              incoming.createdAt = oldGroup.createdAt;
              saveRegexes(groups.map(item => item.id === oldGroup.id ? incoming : item));
              regexId = oldGroup.id;
            } else {
              saveRegexes([...groups, incoming]);
              regexId = incoming.id;
            }
          }
        }

        if (worldBookId || regexId) {
          const binding = loadBindingConfig();
          const index = binding.characterBindings.findIndex(item => item.characterId === character.id);
          const current: CharacterBinding = index >= 0 ? binding.characterBindings[index] : { characterId: character.id, defaults: {}, appOverrides: {} };
          const defaults = { ...current.defaults };
          if (worldBookId) defaults.worldBookIds = [...new Set([...(defaults.worldBookIds || []), worldBookId])];
          if (regexId) defaults.regexIds = [...new Set([...(defaults.regexIds || []), regexId])];
          const next = { ...current, defaults };
          if (index >= 0) binding.characterBindings[index] = next;
          else binding.characterBindings.push(next);
          saveBindingConfig(binding);
        }
        await markImported(record);
        setNotice(existing ? "角色卡及关联资源已更新。" : "角色卡已导入；可用的内嵌世界书与正则已拆分并绑定。");
      } else if (record.kind === "worldbook") {
        const incoming = createWorldBookFromSillyTavern(record.raw_payload);
        if (!incoming) throw new Error("这条记录没有可导入的世界书条目。");
        const books = loadWorldBooks();
        const sourceKey = "st:" + record.source_id;
        const old = books.find(item => (item as WorldBookConfig & { sourceRecordKey?: string }).sourceRecordKey === sourceKey);
        (incoming as WorldBookConfig & { sourceRecordKey?: string }).sourceRecordKey = sourceKey;
        if (old) { incoming.id = old.id; incoming.createdAt = old.createdAt; saveWorldBooks(books.map(item => item.id === old.id ? incoming : item)); }
        else saveWorldBooks([...books, incoming]);
        await markImported(record);
        setNotice("世界书已导入 Float 世界书库。");
      } else if (record.kind === "regex") {
        const raw = asRecord(record.raw_payload);
        const scripts = Array.isArray(raw.scripts) ? raw.scripts : Array.isArray(raw.rules) ? raw.rules : [];
        const incoming = parseRegexFromJson(JSON.stringify({ name: raw.name || record.source_id, rules: scripts }), record.source_id);
        if (!incoming) throw new Error("这条记录没有可导入的正则脚本。");
        const groups = loadRegexes();
        const sourceKey = "st:" + record.source_id;
        const old = groups.find(item => (item as RegexConfig & { sourceRecordKey?: string }).sourceRecordKey === sourceKey);
        (incoming as RegexConfig & { sourceRecordKey?: string }).sourceRecordKey = sourceKey;
        if (old) { incoming.id = old.id; incoming.createdAt = old.createdAt; saveRegexes(groups.map(item => item.id === old.id ? incoming : item)); }
        else saveRegexes([...groups, incoming]);
        await markImported(record);
        setNotice("正则组已导入 Float 正则库。");
      } else {
        throw new Error(KIND_HINT[record.kind] || "该类型目前只完成原始数据接收，尚未适配导入。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "导入失败。");
    } finally {
      setImportingKey("");
    }
  }

  const filtered = useMemo(() => records.filter(item => filter === "all" || item.kind === filter), [records, filter]);
  const selected = filtered.find(item => item.id === selectedKey) || null;
  const counts = useMemo(() => ({
    all: records.length,
    character: records.filter(item => item.kind === "character").length,
    worldbook: records.filter(item => item.kind === "worldbook").length,
    regex: records.filter(item => item.kind === "regex").length,
    variables: records.filter(item => item.kind === "variables").length,
    chat: records.filter(item => item.kind === "chat").length,
  }), [records]);
  const canImport = (record: BridgeRecord) => ["character", "worldbook", "regex"].includes(record.kind);
  const deviceName = (connectionId: string) => {
    const connection = connections.find(item => item.id === connectionId);
    return String(connection?.device?.name || "SillyTavern");
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4">
        <div className="flex items-center gap-2 text-base font-semibold"><Link2 size={18} /> SillyTavern 数据桥</div>
        <p className="mt-2 text-sm opacity-75">酒馆主动发送数据到 Float。原始记录先完整保存，再由你选择导入；尚未适配的类型不会被丢弃。</p>
        <div className="mt-3 flex items-start gap-2 text-xs opacity-70"><ShieldCheck size={16} className="shrink-0" /><span>同步记录按当前 Float 账号隔离。只有配对到此账号的酒馆连接才能显示在这里。</span></div>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--c-bg-secondary)] p-1">
        <button type="button" onClick={() => setTab("records")} className={`rounded-lg px-3 py-2.5 text-sm font-medium ${tab === "records" ? "bg-[var(--c-card)] shadow-sm" : "opacity-65"}`}>同步记录</button>
        <button type="button" onClick={() => setTab("connect")} className={`rounded-lg px-3 py-2.5 text-sm font-medium ${tab === "connect" ? "bg-[var(--c-card)] shadow-sm" : "opacity-65"}`}>连接酒馆</button>
      </div>

      {tab === "connect" ? (
        <>
          <div className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4">
            <div className="text-sm font-semibold">设备配对</div>
            <p className="mt-2 text-xs leading-5 opacity-65">生成一次性配对码，在酒馆 Float Bridge 扩展中输入。配对码仅能使用一次，5 分钟后失效。</p>
            {pairing && remaining > 0 ? (
              <div className="mt-3 rounded-xl bg-[var(--c-bg-secondary)] px-4 py-4 text-center">
                <div className="text-2xl font-bold tracking-[0.28em]">{pairing.code}</div>
                <div className="mt-2 text-xs opacity-65">剩余 {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</div>
                <button type="button" onClick={copyCode} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[var(--c-border)] px-3 py-2 text-xs"><Clipboard size={14} />{copied ? "已复制" : "复制配对码"}</button>
              </div>
            ) : pairing ? <p className="mt-3 text-xs text-[var(--c-danger)]">配对码已过期，请重新生成。</p> : null}
            <button type="button" disabled={busy} onClick={createCode} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--c-accent)] px-3 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}{busy ? "正在生成…" : "生成一次性配对码"}
            </button>
          </div>
          <div className="rounded-2xl border border-[var(--c-border)] p-4">
            <div className="mb-3 text-sm font-semibold">已配对设备</div>
            {connections.length ? connections.map(connection => (
              <div key={connection.id} className="border-b border-[var(--c-border)] py-3 last:border-0">
                <div className="flex items-center justify-between gap-2 text-sm"><span className="font-medium">{String(connection.device?.name || "SillyTavern")}</span><span className={connection.revoked_at ? "text-[var(--c-danger)]" : "text-[var(--c-success)]"}>{connection.revoked_at ? "已断开" : "已连接"}</span></div>
                <div className="mt-1 text-xs opacity-60">最近活动：{displayDate(connection.last_seen_at)}</div>
                <div className="mt-1 text-xs opacity-60">授权：{connection.capabilities.join("、") || "无"}</div>
              </div>
            )) : <p className="text-xs opacity-60">当前账号还没有配对设备。</p>}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <div><div className="text-sm font-semibold">接收箱</div><div className="mt-1 text-xs opacity-60">{records.length} 条原始记录 · {connections.length} 台设备</div></div>
            <button type="button" disabled={loading} onClick={() => void loadRecords()} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] px-3 py-2 text-xs disabled:opacity-50"><RefreshCw size={13} className={loading ? "animate-spin" : ""} />刷新</button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {(["all", "character", "worldbook", "regex", "variables", "chat"] as KindFilter[]).map(kind => (
              <button key={kind} type="button" onClick={() => { setFilter(kind); setSelectedKey(""); }} className={`shrink-0 rounded-full border px-3 py-2 text-xs ${filter === kind ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]" : "border-[var(--c-border)]"}`}>{kind === "all" ? "全部" : KIND_LABEL[kind]} {counts[kind]}</button>
            ))}
          </div>
          {loading ? <div className="py-10 text-center text-sm opacity-60"><Loader2 className="mx-auto mb-2 animate-spin" size={20} />正在读取同步记录…</div> : filtered.length ? (
            <div className="flex flex-col gap-2">
              {filtered.map(record => (
                <button key={record.id} type="button" onClick={() => setSelectedKey(selectedKey === record.id ? "" : record.id)} className={`w-full rounded-xl border p-3 text-left ${selectedKey === record.id ? "border-[var(--c-accent)] bg-[var(--c-card)]" : "border-[var(--c-border)] bg-[var(--c-card)]"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0"><div className="truncate text-sm font-semibold">{recordTitle(record)}</div><div className="mt-1 text-xs opacity-60">{KIND_LABEL[record.kind] || record.kind} · {deviceName(record.connection_id)}</div></div>
                    <span className={record.imported_at ? "shrink-0 text-xs text-[var(--c-success)]" : "shrink-0 text-xs opacity-55"}>{record.imported_at ? "已导入" : "待处理"}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] opacity-55"><span>{displayDate(record.received_at)}</span><ChevronDown size={14} className={selectedKey === record.id ? "rotate-180" : ""} /></div>
                </button>
              ))}
            </div>
          ) : <div className="rounded-xl border border-dashed border-[var(--c-border)] px-4 py-10 text-center"><Database size={24} className="mx-auto mb-2 opacity-35" /><div className="text-sm font-medium">还没有同步记录</div><p className="mt-1 text-xs opacity-60">完成酒馆配对并从扩展发送数据后，记录会显示在这里。</p><button type="button" onClick={() => setTab("connect")} className="mt-3 text-xs text-[var(--c-accent)]">去连接酒馆 <ChevronRight className="inline" size={13} /></button></div>}
          {selected && (
            <div className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="text-base font-semibold">{recordTitle(selected)}</div><div className="mt-1 text-xs opacity-60">{KIND_LABEL[selected.kind] || selected.kind} · 来源 ID：{selected.source_id}</div></div><span className="shrink-0 rounded-full border border-[var(--c-border)] px-2 py-1 text-[10px]">{selected.imported_at ? "已导入" : "原始数据已接收"}</span></div>
              <p className="mt-3 text-xs leading-5 opacity-65">{KIND_HINT[selected.kind] || "原始数据已保存。"}</p>
              {selected.normalized && <div className="mt-3 rounded-xl bg-[var(--c-bg-secondary)] p-3"><div className="mb-1 text-xs font-semibold">预览信息</div><pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5">{JSON.stringify(selected.normalized, null, 2)}</pre></div>}
              <details className="mt-3"><summary className="cursor-pointer text-xs font-medium opacity-70">查看完整原始数据</summary><pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-[var(--c-bg-secondary)] p-3 whitespace-pre-wrap break-words text-[10px] leading-4">{JSON.stringify(selected.raw_payload, null, 2)}</pre></details>
              {canImport(selected) ? (
                <button type="button" disabled={importingKey === selected.id} onClick={() => void importRecord(selected)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--c-accent)] px-3 py-3 text-sm font-semibold text-white disabled:opacity-50">
                  {importingKey === selected.id ? <Loader2 size={16} className="animate-spin" /> : selected.imported_at ? <RefreshCw size={16} /> : <Download size={16} />}
                  {importingKey === selected.id ? "正在导入…" : selected.imported_at ? "重新导入 / 更新" : "导入到 Float"}
                </button>
              ) : <div className="mt-4 rounded-xl border border-dashed border-[var(--c-border)] p-3 text-xs leading-5 opacity-65">原始数据已安全接收。此类型的 Float 适配器尚未完成，暂时不会将它转换成聊天或变量数据。</div>}
            </div>
          )}
        </>
      )}
      {notice && <p className="rounded-xl border border-[var(--c-border)] px-3 py-2 text-xs text-[var(--c-success)]">{notice}</p>}
      {error && <p className="rounded-xl border border-[var(--c-danger)] px-3 py-2 text-xs text-[var(--c-danger)]">{error}</p>}
    </div>
  );
}
