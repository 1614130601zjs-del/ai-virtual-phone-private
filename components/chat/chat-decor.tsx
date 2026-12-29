"use client";

// 聊天窗里把选好的气泡和挂件画出来（数据和 CSS 改写在 lib/chat-decor）。

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
    buildBubbleSkinCss,
    buildPendantCss,
    loadBubbleSkinImage,
    loadPendantImage,
    peekPendantImage,
    resolveDecor,
    resolveChatLayout,
    useChatDecor,
    type AvatarPendant,
    type ChatDecorState,
} from "@/lib/chat-decor";

/** 做好的气泡和挂件的样式。选择器只认自己的 id，没人用时不影响任何东西 */
export function ChatDecorStyles({ decor, sessionId }: { decor: ChatDecorState; sessionId?: string }) {
    const [bubbleImages, setBubbleImages] = useState<Record<string, string>>({});
    useEffect(() => {
        let cancelled = false;
        void Promise.all(decor.bubbles.map(async skin => [skin.id, await loadBubbleSkinImage(skin)] as const))
            .then(entries => {
                if (cancelled) return;
                setBubbleImages(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => !!entry[1])));
            });
        return () => { cancelled = true; };
    }, [decor.bubbles]);
    const layout = resolveChatLayout(decor, sessionId);
    const layoutCss = useMemo(() => {
        const scope = sessionId ? ".session-" + sessionId.replace(/[^a-zA-Z0-9_-]/g, "") : "";
        if (!scope) return "";
        const px = (value: number) => value + "px";
        const rules = [
            layout.msgScale !== 100 ? `${scope} .chat-msg-wrapper{zoom:${(layout.msgScale / 100).toFixed(2)} !important}` : "",
            `${scope} .chat-msg-wrapper{column-gap:${layout.rowGap}px !important}`,
            `${scope} .chat-msg-avatar .avf-root > div,${scope} .avf-root > .chat-msg-avatar{width:${layout.avatarSize}px !important;height:${layout.avatarSize}px !important;border-radius:${layout.avatarRadius}% !important}`,
            `${scope} .chat-msg-avatar .chat-avatar-clip,${scope} .avf-root > .chat-msg-avatar .chat-avatar-clip{width:100% !important;height:100% !important;border-radius:${layout.avatarRadius}% !important}`,
            layout.avatarOffsetY ? `${scope} .chat-msg-avatar{position:relative !important;top:${px(layout.avatarOffsetY)} !important}` : "",
            layout.bubbleScale !== 100 ? `${scope} .chat-msg-content-wrap .chat-bubble-role-assistant,${scope} .chat-msg-content-wrap .chat-bubble-role-user,${scope} .chat-msg-content-wrap .chat-stream-bubble,${scope} .voice-msg-text-bubble{zoom:${(layout.bubbleScale / 100).toFixed(2)} !important}` : "",
            layout.bubbleOffsetX < 0 ? `${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-content-wrap > .chat-bubble-role-assistant,${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-content-wrap > .chat-stream-bubble{margin-left:${px(layout.bubbleOffsetX)} !important;max-width:calc(100% + ${-layout.bubbleOffsetX}px) !important}${scope} .chat-msg-wrapper[data-role="user"] .chat-msg-content-wrap > .chat-bubble-role-user{margin-right:${px(layout.bubbleOffsetX)} !important;max-width:calc(100% + ${-layout.bubbleOffsetX}px) !important}` : "",
            layout.bubbleOffsetX > 0 ? `${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-content-wrap > .chat-bubble-role-assistant,${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-content-wrap > .chat-stream-bubble{position:relative !important;left:${px(layout.bubbleOffsetX)} !important}${scope} .chat-msg-wrapper[data-role="user"] .chat-msg-content-wrap > .chat-bubble-role-user{position:relative !important;right:${px(layout.bubbleOffsetX)} !important}` : "",
            layout.bubbleOffsetY ? `${scope} .chat-msg-content-wrap > .chat-bubble-role-assistant,${scope} .chat-msg-content-wrap > .chat-bubble-role-user,${scope} .chat-msg-content-wrap > .chat-stream-bubble{margin-top:${px(layout.bubbleOffsetY)} !important}` : "",
            layout.nameOffsetX || layout.nameOffsetY ? `${scope} .chat-msg-wrapper[data-role="assistant"] .chat-group-sender-name,${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-meta-name{transform:translate(${px(layout.nameOffsetX)},${px(layout.nameOffsetY)}) !important}${scope} .chat-msg-wrapper[data-role="user"] .chat-group-sender-name,${scope} .chat-msg-wrapper[data-role="user"] .chat-msg-meta-name{transform:translate(${px(-layout.nameOffsetX)},${px(layout.nameOffsetY)}) !important}` : "",
            layout.metaOffsetX || layout.metaOffsetY ? `${scope} .chat-msg-wrapper[data-role="assistant"] .chat-msg-meta-time{transform:translate(${px(layout.metaOffsetX)},${px(layout.metaOffsetY)}) !important}${scope} .chat-msg-wrapper[data-role="user"] .chat-msg-meta-time{transform:translate(${px(-layout.metaOffsetX)},${px(layout.metaOffsetY)}) !important}` : "",
        ].filter(Boolean);
        return rules.join("\n");
    }, [sessionId, layout]);
    const css = useMemo(
        () => [...decor.bubbles.map(skin => buildBubbleSkinCss(skin, bubbleImages[skin.id])), ...decor.pendants.map(buildPendantCss), layoutCss].filter(Boolean).join("\n"),
        [decor.bubbles, decor.pendants, bubbleImages, layoutCss],
    );
    return css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null;
}

function usePendantImage(pendant: AvatarPendant): string | null {
    const [url, setUrl] = useState<string | null>(() => peekPendantImage(pendant));
    useEffect(() => {
        let cancelled = false;
        void loadPendantImage(pendant).then((next) => {
            if (!cancelled) setUrl(next);
        });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendant.kind, pendant.assetId, pendant.code]);
    return url;
}

/** 盖在头像上的那一层。imageUrl 只给编辑页用：图还没存，先看效果 */
export function PendantLayer({ pendant, imageUrl }: { pendant: AvatarPendant; imageUrl?: string | null }) {
    const stored = usePendantImage(pendant);
    const url = imageUrl === undefined ? stored : imageUrl;
    return (
        <span
            className="chat-avatar-pendant"
            data-pendant-id={pendant.id}
            aria-hidden="true"
            style={{ "--pendant-scale": pendant.scale, "--pendant-x": `${pendant.x}%`, "--pendant-y": `${pendant.y}%` } as CSSProperties}
        >
            {/* 用背景图，不用 <img>：美化和插件会按「头像里的 img」找头像，不能让它们拿到挂件 */}
            {url ? <span className="chat-avatar-pendant-image" style={{ backgroundImage: `url("${url}")` }} /> : null}
        </span>
    );
}

/**
 * 头像框里的内容。没戴挂件时原样返回，DOM 和以前一样；
 * 戴了才多包一层：框本身要放开裁切让挂件伸出去，头像改由里面这层按原来的圆角裁。
 */
export function PendantAvatar({ pendant, children }: { pendant?: AvatarPendant; children: ReactNode }) {
    if (!pendant) return <>{children}</>;
    return (
        <>
            <span className="chat-avatar-clip">{children}</span>
            <PendantLayer pendant={pendant} />
        </>
    );
}

export type PersonDecor = { bubble?: string; pendant?: AvatarPendant };

/** 这个聊天里某个人（"self" / self:身份id / 角色 id）现在用的气泡和挂件 */
export function useSessionDecor(sessionId: string): { decor: ChatDecorState; decorOf: (personKey: string) => PersonDecor } {
    const decor = useChatDecor();
    const decorOf = useMemo(() => {
        const cache = new Map<string, PersonDecor>();
        return (personKey: string): PersonDecor => {
            const cached = cache.get(personKey);
            if (cached) return cached;
            const pick = resolveDecor(decor, sessionId, personKey);
            const result = { bubble: pick.bubble, pendant: decor.pendants.find(item => item.id === pick.pendant) };
            cache.set(personKey, result);
            return result;
        };
    }, [decor, sessionId]);
    return { decor, decorOf };
}

/** 挂在头像框上的属性：放开裁切、给写 CSS 的挂件认 .avatar 用 */
export const pendantFrameProps = (pendant?: AvatarPendant) => (pendant ? { "data-pendant-frame": pendant.id } : {});
export const pendantHostProps = (pendant?: AvatarPendant) => (pendant ? { "data-has-pendant": "" } : {});
export const bubbleSkinProps = (bubble: string | undefined, side: "left" | "right") => (
    bubble ? { "data-bubble-skin": bubble, "data-bubble-side": side } : {}
);
