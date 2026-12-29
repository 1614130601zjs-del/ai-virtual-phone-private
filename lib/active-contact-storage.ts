import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { loadChatMessages } from "./chat-storage";
import { loadIdleReconnectRules, upsertIdleReconnectRule, removeIdleReconnectRule, type IdleReconnectRule } from "./idle-reconnect-storage";
import { armIdleReconnectBailout, cancelBailoutPrefix } from "./push-bailout-client";

const ACTIVE_CONTACT_KEY = "ai_phone_active_contact_config_v1";
registerKvMigration(ACTIVE_CONTACT_KEY);

export type ActiveContactConfig = {
    characterId: string; sessionId: string; enabled: boolean;
    minIntervalHours: number; maxIntervalHours: number; intent: string;
};
function readConfigs(): ActiveContactConfig[] {
    try {
        const raw = kvGet(ACTIVE_CONTACT_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is ActiveContactConfig => Boolean(item
            && typeof item.characterId === "string" && typeof item.sessionId === "string"
            && typeof item.enabled === "boolean" && typeof item.minIntervalHours === "number"
            && typeof item.maxIntervalHours === "number" && typeof item.intent === "string"));
    } catch { return []; }
}
function writeConfigs(configs: ActiveContactConfig[]): void { kvSet(ACTIVE_CONTACT_KEY, JSON.stringify(configs.slice(-100))); }
export function loadActiveContactConfig(characterId: string, sessionId: string): ActiveContactConfig | null {
    return readConfigs().find(item => item.characterId === characterId && item.sessionId === sessionId) || null;
}
export function saveActiveContactConfig(config: ActiveContactConfig): void {
    const next = readConfigs().filter(item => item.characterId !== config.characterId || item.sessionId !== config.sessionId);
    next.push({ ...config,
        minIntervalHours: Math.max(1, Math.min(72, Math.floor(config.minIntervalHours))),
        maxIntervalHours: Math.max(1, Math.min(72, Math.floor(config.maxIntervalHours))),
        intent: config.intent.slice(0, 2000),
    });
    writeConfigs(next);
}
function randomIntervalMinutes(config: ActiveContactConfig): number {
    const min = Math.max(1, Math.min(72, Math.min(config.minIntervalHours, config.maxIntervalHours)));
    const max = Math.max(min, Math.min(72, Math.max(config.minIntervalHours, config.maxIntervalHours)));
    return Math.round((min + Math.random() * (max - min)) * 60);
}
function buildRule(config: ActiveContactConfig): IdleReconnectRule {
    return {
        id: "active-contact:" + config.characterId, characterId: config.characterId, sessionId: config.sessionId,
        intervalMinutes: randomIntervalMinutes(config), intent: config.intent.trim(), consecutiveCount: 0, createdAt: Date.now(),
    };
}
export async function activateActiveContact(config: ActiveContactConfig): Promise<{ ok: boolean; reason?: string }> {
    if (config.minIntervalHours > config.maxIntervalHours) return { ok: false, reason: "最短间隔不能大于最长间隔。" };
    saveActiveContactConfig({ ...config, enabled: true });
    const rule = buildRule(config);
    upsertIdleReconnectRule(rule);
    const hasUserMessage = loadChatMessages(config.sessionId).some(message => message.role === "user" && message.content.trim());
    if (!hasUserMessage) return { ok: false, reason: "已开启。你发送第一条消息后，才会开始随机计时。" };
    const result = await armIdleReconnectBailout(rule);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
}
export async function deactivateActiveContact(characterId: string, sessionId: string): Promise<void> {
    const config = loadActiveContactConfig(characterId, sessionId);
    if (config) saveActiveContactConfig({ ...config, enabled: false });
    removeIdleReconnectRule("active-contact:" + characterId);
    await cancelBailoutPrefix("idle:active-contact:" + characterId + ":");
}
export async function scheduleActiveContactAfterUserMessage(sessionId: string): Promise<void> {
    const config = readConfigs().find(item => item.sessionId === sessionId && item.enabled);
    if (!config) return;
    const rule = buildRule(config);
    upsertIdleReconnectRule(rule);
    await armIdleReconnectBailout(rule);
}
