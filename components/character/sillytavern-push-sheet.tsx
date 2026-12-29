"use client";

import { useMemo, useState } from "react";
import type { Character } from "@/lib/character-types";

type Props = {
  characters: Character[];
  getPayload: (character: Character) => Record<string, unknown>;
  onClose: () => void;
  onNotice: (message: string) => void;
};

function getCardOnlyPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
  const stripExtras = (record: Record<string, unknown>) => {
    delete record.character_book;
    const extensions = record.extensions;
    if (extensions && typeof extensions === "object" && !Array.isArray(extensions)) {
      const cleanExtensions = { ...(extensions as Record<string, unknown>) };
      delete cleanExtensions.regex_scripts;
      delete cleanExtensions.regexScripts;
      record.extensions = cleanExtensions;
    } else if (typeof extensions === "string") {
      try {
        const parsed = JSON.parse(extensions) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const cleanExtensions = { ...(parsed as Record<string, unknown>) };
          delete cleanExtensions.regex_scripts;
          delete cleanExtensions.regexScripts;
          record.extensions = JSON.stringify(cleanExtensions);
        }
      } catch {
        // 保留无法识别的扩展字符串，不猜测或破坏未知格式。
      }
    }
  };

  stripExtras(copy);
  if (copy.data && typeof copy.data === "object" && !Array.isArray(copy.data)) {
    stripExtras(copy.data as Record<string, unknown>);
  }
  return copy;
}

export function SillyTavernPushSheet({ characters, getPayload, onClose, onNotice }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return characters.filter(character => !query || character.name.toLowerCase().includes(query));
  }, [characters, search]);
  const selected = characters.filter(character => selectedIds.includes(character.id));

  function toggle(id: string) {
    setSelectedIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  function pushSelected() {
    if (!selected.length) return;
    const bundle = {
      format: "float-sillytavern-card-transfer",
      version: 1,
      created_at: new Date().toISOString(),
      cards: selected.map(character => ({
        source_character_id: character.id,
        name: character.name || "未命名角色",
        // 头像单独携带，酒馆端可选择写入 PNG 或作为导入封面。
        avatar: character.avatar || null,
        payload: getCardOnlyPayload(getPayload(character)),
      })),
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "Float-ST角色卡-" + selected.length + "张.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotice("已生成酒馆推送包（" + selected.length + " 张角色卡）");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/50 sm:items-center sm:px-4" role="dialog" aria-modal="true" aria-label="推送角色卡到酒馆">
      <div className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[var(--c-panel-border)] bg-[var(--c-page-body-bg)] text-[var(--c-text)] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[var(--c-panel-border)] px-4 py-3">
          <div>
            <div className="font-bold">PUSH TO SILLYTAVERN</div>
            <div className="mt-1 text-xs opacity-60">选择要交给酒馆端接收的角色卡</div>
          </div>
          <button type="button" className="px-2 py-1 text-sm" onClick={onClose}>关闭</button>
        </div>
        <div className="border-b border-[var(--c-panel-border)] p-3">
          <input className="w-full rounded-lg border border-[var(--c-panel-border)] bg-transparent px-3 py-2 text-sm" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索角色卡" />
          <div className="mt-2 flex items-center justify-between text-xs opacity-70">
            <span>已选 {selectedIds.length} / {characters.length}</span>
            <div className="flex gap-3">
              <button type="button" onClick={() => setSelectedIds(visible.map(character => character.id))}>全选当前结果</button>
              <button type="button" onClick={() => setSelectedIds([])}>清空</button>
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {visible.length ? visible.map(character => (
            <label key={character.id} className="flex cursor-pointer items-center gap-3 border-b border-[var(--c-panel-border)] px-2 py-3">
              <input type="checkbox" checked={selectedIds.includes(character.id)} onChange={() => toggle(character.id)} />
              {character.avatar ? <img src={character.avatar} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-black/10 text-sm">{(character.name || "?").slice(0, 1)}</div>}
              <span className="min-w-0 flex-1 truncate text-sm">{character.name || "未命名角色"}</span>
              <span className="text-[10px] opacity-50">{character.sillyTavernCardRaw ? "ST 原卡" : "Float 卡"}</span>
            </label>
          )) : <div className="py-10 text-center text-sm opacity-50">没有匹配的角色卡</div>}
        </div>
        <div className="border-t border-[var(--c-panel-border)] p-3">
          <button type="button" disabled={!selected.length} onClick={pushSelected} className="w-full rounded-xl bg-[var(--c-text)] px-4 py-3 text-sm font-semibold text-[var(--c-page-body-bg)] disabled:opacity-35">
            生成推送包 · {selected.length} 张
          </button>
          <p className="mt-2 text-center text-[11px] opacity-50">包含角色卡原始 JSON 与头像数据；不包含世界书、正则或聊天数据。</p>
        </div>
      </div>
    </div>
  );
}
