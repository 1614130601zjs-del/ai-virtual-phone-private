import { kvGet, kvSet, registerKvMigration } from "@/lib/kv-db";
import type { ChatLayoutConfig } from "@/lib/chat-storage";

export const GLOBAL_CHAT_STYLE_KEY = "float_global_chat_style_v1";
export const GLOBAL_CHAT_STYLE_UPDATED_EVENT = "float-global-chat-style-updated";
registerKvMigration(GLOBAL_CHAT_STYLE_KEY);

export type GlobalChatStyle = { layout: ChatLayoutConfig; css: string };
export const DEFAULT_GLOBAL_CHAT_LAYOUT: ChatLayoutConfig = {
    userAvatarSize: 40, charAvatarSize: 40, avatarGap: 12,
    bubbleMaxWidth: 70, messageSpacing: 12, showNames: false, nameFontSize: 11,
    manualFields: [],
};

export function loadGlobalChatStyle(): GlobalChatStyle {
    const raw = kvGet(GLOBAL_CHAT_STYLE_KEY);
    if (raw) {
        try {
            const parsed = JSON.parse(raw) as Partial<GlobalChatStyle>;
            return {
                layout: { ...DEFAULT_GLOBAL_CHAT_LAYOUT, ...(parsed.layout || {}), manualFields: Array.isArray(parsed.layout?.manualFields) ? parsed.layout.manualFields : [] },
                css: typeof parsed.css === "string" ? parsed.css : "",
            };
        } catch { /* use defaults */ }
    }
    return { layout: { ...DEFAULT_GLOBAL_CHAT_LAYOUT }, css: "" };
}

export function saveGlobalChatStyle(value: GlobalChatStyle): void {
    kvSet(GLOBAL_CHAT_STYLE_KEY, JSON.stringify(value));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(GLOBAL_CHAT_STYLE_UPDATED_EVENT));
}
