"use client";
import { useEffect, useMemo, useState } from "react";
import { BellRing, Flame, Clock3 } from "lucide-react";
import type { CSSProperties } from "react";
import type { ChatSession } from "@/lib/chat-storage";
import { loadChatMessages } from "@/lib/chat-storage";
import { loadActiveContactConfig, saveActiveContactConfig, activateActiveContact, deactivateActiveContact, type ActiveContactConfig } from "@/lib/active-contact-storage";
import { loadIdleReconnectRules } from "@/lib/idle-reconnect-storage";

function localDayKey(date: Date): string {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}
function calculateStreak(sessionId: string): number {
    const days = new Set(loadChatMessages(sessionId)
        .filter(message => message.role === "user" && message.content.trim())
        .map(message => localDayKey(new Date(message.createdAt))));
    if (!days.size) return 0;
    const cursor = new Date();
    if (!days.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (days.has(localDayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
    return streak;
}

export function ActiveContactSettings({ session }: { session: ChatSession }) {
    const [config, setConfig] = useState<ActiveContactConfig>(() => loadActiveContactConfig(session.contactId, session.id) || {
        characterId: session.contactId, sessionId: session.id, enabled: false,
        minIntervalHours: 2, maxIntervalHours: 12,
        intent: "像平时一样自然地想起我，主动发起聊天。符合你自己的性格，不要提及主动联系规则。",
    });
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [revision, setRevision] = useState(0);
    const streak = useMemo(() => calculateStreak(session.id), [session.id, revision]);
    const ruleActive = loadIdleReconnectRules().some(rule => rule.sessionId === session.id);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1);
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, []);
    const update = (patch: Partial<ActiveContactConfig>) => {
        const next = { ...config, ...patch };
        setConfig(next); saveActiveContactConfig(next);
    };
    const toggle = async (enabled: boolean) => {
        if (busy) return;
        const next = { ...config, enabled };
        setConfig(next); saveActiveContactConfig(next); setBusy(true); setMessage("");
        try {
            if (enabled) {
                const result = await activateActiveContact(next);
                setMessage(result.ok ? "已开启，下一次主动联系会在随机时间触发。" : (result.reason || "预约失败，请检查离线推送设置。"));
            } else {
                await deactivateActiveContact(session.contactId, session.id);
                setMessage("已关闭主动联系。");
            }
            setRevision(value => value + 1);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "设置失败。");
        } finally { setBusy(false); }
    };
    return (
        <div className="menu-group" data-ui="active-contact-settings">
            <div className="menu-item" style={{ cursor: "default" }}>
                <span className="chat-info-icon" style={{ "--icon-color": "var(--c-accent)" } as CSSProperties}><BellRing size={22} strokeWidth={1.75} /></span>
                <div className="menu-label-group">
                    <span className="menu-label">角色主动联系 · 续火花</span>
                    <span className="menu-desc">角色会在随机时机主动来找你；你回复后才会续上当天火花。</span>
                </div>
                <div className="menu-right">
                    <label className="sr-only" htmlFor={"active-contact-" + session.id}>开启角色主动联系</label>
                    <input id={"active-contact-" + session.id} type="checkbox" checked={config.enabled} disabled={busy}
                        onChange={event => void toggle(event.target.checked)} className="accent-[var(--c-accent)]" />
                </div>
            </div>
            <div className="px-4 pb-3 pl-[72px] flex flex-col gap-3">
                <div className="flex items-center gap-2 text-[var(--c-sub)] ts-12">
                    <Flame size={15} /><span>连续火花</span><strong className="text-[var(--c-text)]">{streak} 天</strong>
                    <span className="ml-auto">{ruleActive ? "主动联系已排期" : "尚未排期"}</span>
                </div>
                <div className="flex items-center gap-2">
                    <Clock3 size={15} className="text-[var(--c-sub)] shrink-0" /><span className="menu-desc !mt-0">随机间隔</span>
                    <input aria-label="最短主动联系间隔（小时）" type="number" min={1} max={72} value={config.minIntervalHours}
                        onChange={event => update({ minIntervalHours: Math.max(1, Math.min(72, Number(event.target.value) || 1)) })}
                        className="w-14 rounded-lg border border-[var(--c-border)] bg-[var(--c-input)] px-2 py-1 ts-13 text-center text-[var(--c-text)]" />
                    <span className="menu-desc !mt-0">至</span>
                    <input aria-label="最长主动联系间隔（小时）" type="number" min={1} max={72} value={config.maxIntervalHours}
                        onChange={event => update({ maxIntervalHours: Math.max(1, Math.min(72, Number(event.target.value) || 1)) })}
                        className="w-14 rounded-lg border border-[var(--c-border)] bg-[var(--c-input)] px-2 py-1 ts-13 text-center text-[var(--c-text)]" />
                    <span className="menu-desc !mt-0">小时</span>
                </div>
                <textarea aria-label="主动联系意图" value={config.intent} onChange={event => update({ intent: event.target.value })} rows={2}
                    placeholder="角色主动联系时的额外倾向（可留空）"
                    className="w-full resize-y rounded-xl border border-[var(--c-border)] bg-[var(--c-input)] px-3 py-2 ts-12 text-[var(--c-text)]" />
                {config.minIntervalHours > config.maxIntervalHours && <span className="menu-desc text-[var(--c-danger)]">最短间隔不能大于最长间隔。</span>}
                {message && <span className="menu-desc" role="status">{message}</span>}
                <span className="menu-desc">后台主动消息依赖个人离线推送已开启。未回复的主动消息不会增加火花。</span>
            </div>
        </div>
    );
}
