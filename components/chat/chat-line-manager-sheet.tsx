"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AvatarCropDialog } from "./avatar-crop-dialog";
import { Download, FileUp, Plus, Pencil, Check, X, Archive, ImagePlus, RotateCcw, Trash2, Eye, EyeOff, Star } from "lucide-react";
import {
    type ChatSession,
    createChatLineSession,
    exportChatLine,
    getChatLineSessions,
    importChatLine,
    renameChatLineSession,
    setChatLineAvatar,
    setChatSessionHomeDisplay,
    setDefaultChatLineSession,
    isChatSessionShownOnHome,
    pushChatMessage,
} from "@/lib/chat-storage";
import { CHAT_OPEN_SESSION_EVENT } from "@/lib/chat-notification-events";
import { removeChatSessionCompletely } from "@/lib/chat-session-remove";
import { clearChatOfflineTurns, loadChatOfflineTurns, saveChatOfflineTurns } from "@/lib/chat-offline-storage";
import { saveChatImageToIndexedDB, getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { createWorldBook, loadBindingConfig, loadWorldBooks, resolveBinding, saveWorldBooks } from "@/lib/settings-storage";
import { useChatAvatarOverrides } from "./use-chat-avatar-overrides";
import { loadCharacters } from "@/lib/character-storage";

type Props = {
    session: ChatSession;
    onClose: () => void;
};

export function ChatLineManagerSheet({ session, onClose }: Props) {
    const [revision, setRevision] = useState(0);
    const [newName, setNewName] = useState("");
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState("");
    const [importMode, setImportMode] = useState<"append" | "replace">("append");
    const [dedicatedWorldBook, setDedicatedWorldBook] = useState(true);
    const [useGreeting, setUseGreeting] = useState(true);
    const [greetingOnline, setGreetingOnline] = useState(false);
    const [selectedGreetingIndex, setSelectedGreetingIndex] = useState(0);
    const [customGreeting, setCustomGreeting] = useState("");
    const [previewGreeting, setPreviewGreeting] = useState<string | null>(null);
    const [avatarPreviews, setAvatarPreviews] = useState<Record<string, string>>({});
    const [avatarCropSessionId, setAvatarCropSessionId] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const avatarUrls = useChatAvatarOverrides(session.avatarOverrides);
    const lines = useMemo(() => getChatLineSessions(session.contactId), [session.contactId, revision]);
    const characterGreetings = useMemo(
        () => loadCharacters().find(item => item.id === session.contactId)?.greetings || [],
        [session.contactId],
    );

    useEffect(() => {
        let cancelled = false;
        void Promise.all(lines.map(async item => {
            const ref = item.avatarOverrides?.[item.contactId];
            if (!ref) return [item.id, ""] as const;
            const url = /^(data:|https?:|blob:)/i.test(ref) ? ref : await getChatImageFromIndexedDB(ref);
            return [item.id, url || ""] as const;
        })).then(entries => {
            if (!cancelled) setAvatarPreviews(Object.fromEntries(entries.filter(([, url]) => Boolean(url))));
        });
        return () => { cancelled = true; };
    }, [lines]);

    const refresh = () => setRevision(value => value + 1);
    const switchTo = (sessionId: string) => {
        window.dispatchEvent(new CustomEvent(CHAT_OPEN_SESSION_EVENT, { detail: { sessionId } }));
        onClose();
    };

    const createArchive = () => {
        try {
            if (lines.some(item => item.lineName?.trim() === newName.trim())) {
                throw new Error("这个角色已经有同名存档了");
            }
            let lineWorldBookId: string | undefined;
            if (dedicatedWorldBook) {
                const books = loadWorldBooks();
                const binding = resolveBinding(loadBindingConfig(), session.contactId, "chat");
                const source = (binding.worldBookIds || []).map(id => books.find(book => book.id === id)).find(Boolean);
                const base = createWorldBook(source ? `${source.name} · ${newName.trim()}` : `${newName.trim()} · 专属世界书`);
                const cloned = source ? {
                    ...base,
                    description: source.description,
                    entries: source.entries.map((entry, index) => ({
                        ...entry,
                        uid: `line_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
                    })),
                } : base;
                saveWorldBooks([...books, cloned]);
                lineWorldBookId = cloned.id;
            }
            const created = createChatLineSession(session.contactId, newName, { lineWorldBookId });
            const opening = useGreeting
                ? customGreeting.trim() || (selectedGreetingIndex >= 0 ? characterGreetings[selectedGreetingIndex] || "" : "")
                : "";
            if (opening.trim()) {
                pushChatMessage({ sessionId: created.id, role: "assistant", content: opening.trim(), status: "sent", localOnly: !greetingOnline });
            }
            setNewName("");
            setCustomGreeting("");
            refresh();
            if (dedicatedWorldBook && lineWorldBookId) {
                const shouldOpenWorldBook = window.confirm("专属世界书已复制完成。现在跳转到这本世界书，调整它的条目吗？");
                if (shouldOpenWorldBook) {
                    sessionStorage.setItem("float-open-worldbook-id", lineWorldBookId);
                    window.dispatchEvent(new CustomEvent("open-app", { detail: { appId: "settings" } }));
                    window.setTimeout(() => {
                        window.dispatchEvent(new CustomEvent("settings-navigate", { detail: { page: "worldbook" } }));
                        window.dispatchEvent(new CustomEvent("worldbook-open-book", { detail: { bookId: lineWorldBookId } }));
                    }, 250);
                    onClose();
                    return;
                }
            }
            switchTo(created.id);
        } catch (error) {
            window.alert(error instanceof Error ? error.message : "创建存档失败");
        }
    };

    const saveArchiveName = () => {
        if (!renamingId) return;
        try {
            renameChatLineSession(renamingId, renameValue);
            setRenamingId(null);
            setRenameValue("");
            refresh();
        } catch (error) {
            window.alert(error instanceof Error ? error.message : "修改名称失败");
        }
    };

    const resetAvatar = (item: ChatSession) => {
        setChatLineAvatar(item.id);
        if (item.id === session.id) {
            const next = { ...(session.avatarOverrides || {}) };
            delete next[session.contactId];
            Object.assign(session, { avatarOverrides: Object.keys(next).length ? next : undefined });
        }
        refresh();
    };

    const toggleHomeDisplay = (item: ChatSession) => {
        setChatSessionHomeDisplay(item.id, isChatSessionShownOnHome(item) ? "hidden" : "shown");
        refresh();
    };

    const setAsDefaultDisplay = (item: ChatSession) => {
        if (item.isDefaultLine) return;
        setDefaultChatLineSession(item.id);
        refresh();
    };

    const deleteArchive = (item: ChatSession) => {
        const siblings = lines.filter(line => line.id !== item.id);
        const fallback = item.isDefaultLine ? siblings[0] : undefined;
        const message = [
            `确定永久删除「${item.lineName || "这个存档"}」及其独立聊天记录吗？`,
            item.lineWorldBookId ? "它专属的世界书也会一并删除。" : "",
            item.isDefaultLine
                ? (fallback ? `「${fallback.lineName || "其他存档"}」将自动成为默认展示。` : "删除后该角色将暂时没有聊天存档，下次打开聊天时会自动创建新存档。")
                : "",
        ].filter(Boolean).join("\n");
        if (!window.confirm(message)) return;

        // 删除当前默认展示的存档前，先将另一条存档设为默认展示。
        if (fallback) setDefaultChatLineSession(fallback.id);
        // 一站式清理线上消息、线下记录及所有按 sessionId 保存的状态。
        removeChatSessionCompletely(item.id);

        const remaining = getChatLineSessions(session.contactId);
        refresh();
        if (item.id === session.id) {
            const next = remaining.find(line => line.isDefaultLine) || remaining[0];
            if (next) switchTo(next.id);
            else onClose();
        }
    };

    const exportArchive = (item: ChatSession) => {
        try {
            const payload = { ...exportChatLine(item.id), offlineTurns: loadChatOfflineTurns(item.id) };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `float-聊天记录-${(item.lineName || "存档").replace(/[\\/:*?"<>|]/g, "_")}.json`;
            anchor.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            window.alert(error instanceof Error ? error.message : "导出失败");
        }
    };

    const importFile = async (file?: File) => {
        if (!file) return;
        try {
            const payload: unknown = JSON.parse(await file.text());
            if (!payload || typeof payload !== "object") throw new Error("聊天记录文件格式不正确");
            const data = payload as { offlineTurns?: unknown };
            if (data.offlineTurns !== undefined && (!Array.isArray(data.offlineTurns) || data.offlineTurns.some(turn =>
                !turn || typeof turn !== "object" || typeof (turn as { userContent?: unknown }).userContent !== "string"
                || typeof (turn as { assistantContent?: unknown }).assistantContent !== "string"
                || typeof (turn as { createdAt?: unknown }).createdAt !== "string"))) {
                throw new Error("线下聊天记录格式不正确，未导入任何内容");
            }
            const count = importChatLine(session.id, payload, importMode);
            const offlineTurns = Array.isArray(data.offlineTurns) ? data.offlineTurns as Array<Record<string, unknown>> : [];
            const currentTurns = importMode === "append" ? loadChatOfflineTurns(session.id) : [];
            if (importMode === "replace") clearChatOfflineTurns(session.id);
            saveChatOfflineTurns(session.id, [
                ...currentTurns,
                ...offlineTurns.map((turn, index) => ({
                    ...turn,
                    id: `offline_import_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
                    sessionId: session.id,
                })),
            ] as unknown as ReturnType<typeof loadChatOfflineTurns>);
            window.alert(`已导入 ${count} 条线上消息和 ${offlineTurns.length} 条线下记录到「${session.lineName || "存档"}」。`);
            refresh();
        } catch (error) {
            window.alert(error instanceof Error ? error.message : "导入失败，原聊天记录未被修改");
        } finally {
            if (fileRef.current) fileRef.current.value = "";
        }
    };

    return (
        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" role="dialog" aria-modal="true" aria-label="存档" onClick={onClose}>
            <div className="modal-sheet w-full max-h-[82vh] flex flex-col gap-4 p-4" onClick={event => event.stopPropagation()}>
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <Archive size={19} />
                        <div className="font-semibold text-[var(--c-text)]">存档</div>
                    </div>
                    <button type="button" className="ui-bare-btn" onClick={onClose} aria-label="关闭"><X size={19} /></button>
                </div>

                <div className="flex flex-col gap-2 overflow-y-auto min-h-0">
                    {lines.map(item => (
                        <div key={item.id} className="rounded-xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-wrap items-center gap-2">
                            <button type="button" className="min-w-0 flex-[1_1_100%] text-left" onClick={() => switchTo(item.id)}>
                                <div className="flex items-center gap-2">
                                    <span className="font-medium text-[var(--c-text)] truncate">{["主线", "支线"].includes(item.lineName || "") ? "存档" : (item.lineName || "存档")}</span>
                                    {item.id === session.id && <span className="text-[11px] text-[var(--c-accent)]">当前</span>}
                                    {item.isDefaultLine && <span className="text-[11px] text-[var(--c-icon)]">默认展示中</span>}
                                    {!item.isDefaultLine && isChatSessionShownOnHome(item) && <span className="text-[11px] text-[var(--c-icon)]">已展开</span>}
                                </div>
                                <div className="text-xs text-[var(--c-icon)] mt-1 truncate">{item.lastMessagePreview || "还没有聊天记录"}</div>
                            </button>
                            <div className="flex flex-wrap items-center justify-end gap-1 w-full">
                                {!item.isDefaultLine && (
                                    <button type="button" className="ui-btn ui-btn-outline text-xs px-2 py-1" onClick={() => setAsDefaultDisplay(item)} aria-label="设为默认展示" title="设为默认展示"><Star size={14} />设为默认展示</button>
                                )}
                                <button type="button" className="ui-bare-btn" onClick={() => toggleHomeDisplay(item)} aria-label={isChatSessionShownOnHome(item) ? "从聊天主页收纳" : "展开到聊天主页"} title={isChatSessionShownOnHome(item) ? "从主页收纳" : "展开到主页"}>
                                    {isChatSessionShownOnHome(item) ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                                <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--c-input)] shrink-0 border border-[var(--c-border)]">
                                    {avatarPreviews[item.id] || (item.id === session.id ? avatarUrls[item.contactId] : "") ? (
                                        <img src={avatarPreviews[item.id] || avatarUrls[item.contactId]} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="w-full h-full flex items-center justify-center text-xs text-[var(--c-icon)]">原图</span>
                                    )}
                                </div>
                                <button type="button" className="ui-bare-btn" onClick={() => setAvatarCropSessionId(item.id)} aria-label="更换这个存档的头像"><ImagePlus size={17} /></button>
                                {item.avatarOverrides?.[item.contactId] && <button type="button" className="ui-bare-btn" onClick={() => resetAvatar(item)} aria-label="恢复角色原头像"><RotateCcw size={16} /></button>}
                            </div>
                            {renamingId === item.id ? (
                                <div className="flex items-center gap-1">
                                    <input value={renameValue} onChange={event => setRenameValue(event.target.value)} className="w-24 rounded-lg bg-[var(--c-input)] px-2 py-1 text-sm" aria-label="存档名称" />
                                    <button type="button" className="ui-bare-btn" onClick={saveArchiveName} aria-label="保存名称"><Check size={17} /></button>
                                    <button type="button" className="ui-bare-btn" onClick={() => setRenamingId(null)} aria-label="取消修改"><X size={17} /></button>
                                </div>
                            ) : (
                                <button type="button" className="ui-bare-btn" onClick={() => { setRenamingId(item.id); setRenameValue(item.lineName || "存档"); }} aria-label="重命名"><Pencil size={17} /></button>
                            )}
                            <button type="button" className="ui-bare-btn" onClick={() => exportArchive(item)} aria-label="导出这个存档"><Download size={17} /></button>
                            <button type="button" className="ui-bare-btn text-[var(--c-danger)]" onClick={() => deleteArchive(item)} aria-label="删除这个存档" title="删除这个存档"><Trash2 size={17} /></button>
                        </div>
                    ))}
                </div>

                {avatarCropSessionId && (
                    <AvatarCropDialog
                        key={avatarCropSessionId}
                        title="调整存档头像"
                        currentUrl={avatarPreviews[avatarCropSessionId] || null}
                        canReset={false}
                        onClose={() => setAvatarCropSessionId(null)}
                        onSave={async blob => {
                            const target = lines.find(item => item.id === avatarCropSessionId);
                            if (!target) throw new Error("找不到对应存档，请重新打开裁剪窗口");
                            try {
                                // 存档头像只允许保存裁剪器导出的结果，绝不回退保存原图。
                                const avatarId = await saveChatImageToIndexedDB(blob);
                                setChatLineAvatar(target.id, avatarId);
                                if (target.id === session.id) {
                                    Object.assign(session, {
                                        avatarOverrides: { ...(session.avatarOverrides || {}), [session.contactId]: avatarId },
                                    });
                                }
                                setAvatarCropSessionId(null);
                                refresh();
                            } catch (error) {
                                throw new Error(error instanceof Error ? error.message : "头像保存失败");
                            }
                        }}
                    />
                )}
                <div className="border-t border-[var(--c-border)] pt-3 flex flex-col gap-2">
                    <div className="text-sm font-medium text-[var(--c-text)]">新建存档</div>
                    <div className="flex gap-2">
                        <input value={newName} onChange={event => setNewName(event.target.value)} placeholder="例如：古代、学生时期" className="min-w-0 flex-1 rounded-xl border border-[var(--c-border)] bg-[var(--c-input)] px-3 py-2 text-sm" />
                        <button type="button" className="ui-btn ui-btn-primary" onClick={createArchive} disabled={!newName.trim()}><Plus size={16} />创建</button>
                    </div>
                    <label className="flex items-start gap-2 text-xs text-[var(--c-icon)]"><input type="checkbox" checked={dedicatedWorldBook} onChange={event => setDedicatedWorldBook(event.target.checked)} className="mt-0.5" /><span>独立世界书：复制一份专属世界书（关闭则沿用角色原世界书）</span></label>
                    <label className="flex items-start gap-2 text-xs text-[var(--c-icon)]"><input type="checkbox" checked={useGreeting} onChange={event => setUseGreeting(event.target.checked)} className="mt-0.5" /><span>使用开场白（关闭则创建空白开场）</span></label>
                    {useGreeting && (
                        <div className="flex flex-col gap-2">
                            <label className="flex items-start gap-2 text-xs text-[var(--c-icon)]"><input type="checkbox" checked={greetingOnline} onChange={event => setGreetingOnline(event.target.checked)} className="mt-0.5" /><span>线上注入开场白（默认关闭；关闭时只保存在本地聊天记录，不发送给线上模型）</span></label>
                            <select value={selectedGreetingIndex} onChange={event => setSelectedGreetingIndex(Number(event.target.value))} className="w-full rounded-xl border border-[var(--c-border)] bg-[var(--c-input)] px-3 py-2 text-sm">
                                <option value={-1}>不使用酒馆开场白</option>
                                {characterGreetings.map((greeting, index) => (
                                    <option key={index} value={index}>{index === 0 ? "默认开场" : `备用开场 ${index}`} · {greeting.replace(/\s+/g, " ").slice(0, 48)}</option>
                                ))}
                            </select>
                            {customGreeting.trim() || (selectedGreetingIndex >= 0 && characterGreetings[selectedGreetingIndex]) ? (
                                <button type="button" className="ui-btn ui-btn-outline w-full" onClick={() => setPreviewGreeting(customGreeting.trim() || characterGreetings[selectedGreetingIndex] || "")}>
                                    查看完整开场白
                                </button>
                            ) : null}
                            {characterGreetings.length === 0 && (
                                <p className="text-xs text-[var(--c-icon)]">当前角色尚未保存酒馆开场白。重新导入这张酒馆卡后，这里会列出默认开场和全部备用开场；也可以直接填写本存档专属开场白。</p>
                            )}
                            <textarea value={customGreeting} onChange={event => setCustomGreeting(event.target.value)} placeholder="也可以在这里编写本存档专属开场白（留空则使用上方选择）" rows={2} className="w-full rounded-xl border border-[var(--c-border)] bg-[var(--c-input)] px-3 py-2 text-sm resize-y" />
                        </div>
                    )}
                </div>

                {previewGreeting !== null && (
                    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4" onClick={() => setPreviewGreeting(null)}>
                        <div className="w-full max-w-lg max-h-[80vh] overflow-hidden rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] shadow-xl" onClick={event => event.stopPropagation()}>
                            <div className="flex items-center justify-between border-b border-[var(--c-border)] px-4 py-3">
                                <span className="font-semibold text-[var(--c-text)]">完整开场白</span>
                                <button type="button" className="ui-bare-btn" onClick={() => setPreviewGreeting(null)} aria-label="关闭">×</button>
                            </div>
                            <div className="max-h-[65vh] overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 text-sm leading-6 text-[var(--c-text)]">{previewGreeting}</div>
                        </div>
                    </div>
                )}
                <div className="border-t border-[var(--c-border)] pt-3 flex flex-col gap-2">
                    <div className="text-sm font-medium text-[var(--c-text)]">导入聊天记录到当前存档</div>
                    <div className="flex items-center gap-2">
                        <select value={importMode} onChange={event => setImportMode(event.target.value as "append" | "replace")} className="min-w-0 flex-1 rounded-xl border border-[var(--c-border)] bg-[var(--c-input)] px-3 py-2 text-sm">
                            <option value="append">追加到现有记录</option>
                            <option value="replace">替换当前存档记录</option>
                        </select>
                        <button type="button" className="ui-btn ui-btn-outline" onClick={() => fileRef.current?.click()}><FileUp size={16} />选择文件</button>
                        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={event => void importFile(event.target.files?.[0])} />
                    </div>
                    <p className="text-xs text-[var(--c-icon)]">导出文件只包含当前存档。导入会重新分配消息编号，不会写入同角色的其他存档。</p>
                </div>
            </div>
        </div>
    );
}
