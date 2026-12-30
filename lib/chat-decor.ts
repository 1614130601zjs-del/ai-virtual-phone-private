"use client";

// 聊天里的气泡和头像挂件：叠在当前美化上面的一层。
// 做好的气泡作品保存在同一份全局库，user 和 char 都能看到；owner 仅保留旧作品来源信息，不参与气泡库过滤。挂件仍按对象区分。选哪个分两层：
//   shared    全部聊天共用的，只分 TA / 我
//   sessions  某个聊天单独选的，按人记（key 和换头像的 avatarOverrides 同一套："self" / self:身份id / 角色 id）
// 单独选的那格没写就是跟随共用的；写 DECOR_NONE 是这里不用。都没选时聊天窗和原来一模一样。

import { useSyncExternalStore } from "react";
import { kvGet, kvRemove, kvSet } from "./kv-db";
import { deleteThemeAsset, getThemeAssetDataUrl, saveThemeAssetRaw } from "./theme-storage";

export const CHAT_DECOR_KEY = "ai_phone_chat_decor_v1";
export const CHAT_DECOR_CHANGED_EVENT = "chat-decor-changed";
/** 这里不用（区别于没选：没选是跟随共用的） */
export const DECOR_NONE = "none";
/** 挂件图片上限。动图不能压缩，太大每条消息都带着会卡 */
export const PENDANT_MAX_BYTES = 3 * 1024 * 1024;

export type SharedDecorKey = "char" | "self";

export type BubbleNineSlice = {
    enabled: boolean;
    assetId?: string;
    assetType?: string;
    sliceTop: number;
    sliceRight: number;
    sliceBottom: number;
    sliceLeft: number;
    borderWidthY: number;
    borderWidthX: number;
    padTop: number;
    padRight: number;
    padBottom: number;
    padLeft: number;
    textOffsetX: number;
    textOffsetY: number;
    repeatMode: "stretch" | "round" | "repeat";
};

export type BubbleSkin = {
    id: string;
    /** 旧作品来源标记；气泡作品库已改为 user / char 共用，不按 owner 过滤 */
    owner: SharedDecorKey;
    name: string;
    css: string;
    /** 可选 PNG/WebP/GIF 九宫格背景；旧版 CSS 气泡无需迁移 */
    nineSlice?: BubbleNineSlice;
    /** v59-style layout snapshot restored when this bubble preset is selected */
    layout?: ChatLayoutConfig;
};

export type AvatarPendant = {
    id: string;
    owner: SharedDecorKey;
    name: string;
    /** image = 传的图（assetId）；code = 写的 CSS，或者贴的一段 <svg> */
    kind: "image" | "code";
    assetId?: string;
    code?: string;
    /** 相对头像的大小，1 = 和头像一样大 */
    scale: number;
    /** 中心相对头像中心的偏移，单位是头像边长的百分比 */
    x: number;
    y: number;
};

export type DecorPick = { bubble?: string; pendant?: string };
export type DecorSlot = keyof DecorPick;

export type ChatLayoutConfig = {
    avatarSize: number;
    avatarRadius: number;
    msgScale: number;
    bubbleScale: number;
    rowGap: number;
    bubbleOffsetX: number;
    bubbleOffsetY: number;
    avatarOffsetY: number;
    nameOffsetX: number;
    nameOffsetY: number;
    metaOffsetX: number;
    metaOffsetY: number;
};
export const DEFAULT_CHAT_LAYOUT: ChatLayoutConfig = {
    avatarSize: 40, avatarRadius: 50, msgScale: 100, bubbleScale: 100, rowGap: 10,
    bubbleOffsetX: 0, bubbleOffsetY: 0, avatarOffsetY: 0,
    nameOffsetX: 0, nameOffsetY: 0, metaOffsetX: 0, metaOffsetY: 0,
};
export type ChatDecorState = {
    bubbles: BubbleSkin[];
    pendants: AvatarPendant[];
    shared: Partial<Record<SharedDecorKey, DecorPick>>;
    sessions: Record<string, Record<string, DecorPick>>;
    layouts: Record<string, ChatLayoutConfig>;
};

const EMPTY: ChatDecorState = { bubbles: [], pendants: [], shared: {}, sessions: {}, layouts: {} };

let cacheRaw: string | null | undefined;
let cache: ChatDecorState = EMPTY;

/** 同一份原文总是给同一个对象，useSyncExternalStore 才不会一直重画 */
export function loadChatDecor(): ChatDecorState {
    if (typeof window === "undefined") return EMPTY;
    const raw = kvGet(CHAT_DECOR_KEY);
    if (raw === cacheRaw) return cache;
    cacheRaw = raw;
    try {
        const parsed = raw ? JSON.parse(raw) as Partial<ChatDecorState> : {};
        cache = {
            bubbles: Array.isArray(parsed.bubbles) ? parsed.bubbles : [],
            pendants: Array.isArray(parsed.pendants) ? parsed.pendants : [],
            shared: parsed.shared && typeof parsed.shared === "object" ? parsed.shared : {},
            sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
            layouts: parsed.layouts && typeof parsed.layouts === "object" ? parsed.layouts : {},
        };
    } catch {
        cache = EMPTY;
    }
    return cache;
}

function saveChatDecor(next: ChatDecorState): void {
    const empty = next.bubbles.length === 0 && next.pendants.length === 0
        && Object.keys(next.shared).length === 0 && Object.keys(next.sessions).length === 0 && Object.keys(next.layouts || {}).length === 0;
    if (empty) kvRemove(CHAT_DECOR_KEY);
    else kvSet(CHAT_DECOR_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CHAT_DECOR_CHANGED_EVENT));
}

export function resolveChatLayout(state: ChatDecorState, sessionId?: string): ChatLayoutConfig {
    const raw = sessionId ? state.layouts?.[sessionId] : state.layouts?.shared;
    return { ...DEFAULT_CHAT_LAYOUT, ...(raw || {}) };
}
export function saveChatLayout(sessionId: string | undefined, layout: ChatLayoutConfig): void {
    const state = loadChatDecor();
    const key = sessionId || "shared";
    saveChatDecor({ ...state, layouts: { ...(state.layouts || {}), [key]: { ...DEFAULT_CHAT_LAYOUT, ...layout } } });
}

function subscribe(callback: () => void): () => void {
    window.addEventListener(CHAT_DECOR_CHANGED_EVENT, callback);
    return () => window.removeEventListener(CHAT_DECOR_CHANGED_EVENT, callback);
}

export function useChatDecor(): ChatDecorState {
    return useSyncExternalStore(subscribe, loadChatDecor, () => EMPTY);
}

export function createDecorId(prefix: "bubble" | "pendant"): string {
    return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ── 做好的气泡、挂件 ──

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
    return list.some(entry => entry.id === item.id)
        ? list.map(entry => (entry.id === item.id ? item : entry))
        : [...list, item];
}

const bubbleImageUrls = new Map<string, string>();
const pendingBubbleImages = new Map<string, Promise<string | null>>();

export async function saveBubbleSkin(skin: BubbleSkin, image?: Blob): Promise<void> {
    let next = skin;
    if (image) {
        const assetId = await saveThemeAssetRaw(image, "chat_bg");
        next = { ...skin, nineSlice: { ...skin.nineSlice!, enabled: true, assetId, assetType: image.type || "application/octet-stream" } };
    }
    const state = loadChatDecor();
    const previous = state.bubbles.find(item => item.id === next.id);
    saveChatDecor({ ...state, bubbles: upsert(state.bubbles, next) });
    if (previous?.nineSlice?.assetId && previous.nineSlice.assetId !== next.nineSlice?.assetId
        && !loadChatDecor().bubbles.some(item => item.nineSlice?.assetId === previous.nineSlice?.assetId)) {
        const oldId = previous.nineSlice.assetId;
        const oldUrl = bubbleImageUrls.get(oldId);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        bubbleImageUrls.delete(oldId);
        await deleteThemeAsset(oldId).catch(() => undefined);
    }
}

export async function loadBubbleSkinImage(skin: BubbleSkin): Promise<string | null> {
    const assetId = skin.nineSlice?.assetId;
    if (!assetId) return null;
    const cached = bubbleImageUrls.get(assetId);
    if (cached) return cached;
    const pending = pendingBubbleImages.get(assetId);
    if (pending) return pending;
    const job = getThemeAssetDataUrl(assetId).then(dataUrl => {
        if (!dataUrl || !loadChatDecor().bubbles.some(item => item.nineSlice?.assetId === assetId)) return null;
        const url = dataUrlToBlobUrl(dataUrl);
        bubbleImageUrls.set(assetId, url);
        return url;
    }).catch(() => null).finally(() => pendingBubbleImages.delete(assetId));
    pendingBubbleImages.set(assetId, job);
    return job;
}

/** image 是新选的图；没换图就不传。换掉的旧图一起删 */
export async function saveAvatarPendant(pendant: AvatarPendant, image?: Blob): Promise<void> {
    let next = pendant;
    if (image) next = { ...pendant, assetId: await saveThemeAssetRaw(image, "chat_bg") };
    if (next.kind === "code") next = { ...next, assetId: undefined };
    const state = loadChatDecor();
    const previous = state.pendants.find(item => item.id === next.id);
    saveChatDecor({ ...state, pendants: upsert(state.pendants, next) });
    if (previous && pendantImageCacheKey(previous) !== pendantImageCacheKey(next)) {
        releasePendantImageIfUnused(previous);
        if (previous.assetId && !loadChatDecor().pendants.some(item => item.assetId === previous.assetId)) {
            await deleteThemeAsset(previous.assetId).catch(() => undefined);
        }
    }
}

function withoutPicked(pick: DecorPick, slot: DecorSlot, id: string): DecorPick {
    if (pick[slot] !== id) return pick;
    const rest = { ...pick };
    delete rest[slot];
    return rest;
}

function dropEmptyPicks<K extends string>(picks: Partial<Record<K, DecorPick>>): Partial<Record<K, DecorPick>> {
    return Object.fromEntries(
        Object.entries(picks).filter(([, pick]) => pick && Object.keys(pick as DecorPick).length > 0),
    ) as Partial<Record<K, DecorPick>>;
}

/** 删掉的同时，选了它的地方都改回没选 */
export async function deleteDecorItem(slot: DecorSlot, id: string): Promise<void> {
    const state = loadChatDecor();
    const clean = <K extends string>(picks: Partial<Record<K, DecorPick>>) => dropEmptyPicks(
        Object.fromEntries(Object.entries(picks).map(([key, pick]) => [key, withoutPicked(pick as DecorPick, slot, id)])) as Partial<Record<K, DecorPick>>,
    );
    const sessions: ChatDecorState["sessions"] = {};
    for (const [sessionId, picks] of Object.entries(state.sessions)) {
        const next = clean(picks) as Record<string, DecorPick>;
        if (Object.keys(next).length > 0) sessions[sessionId] = next;
    }
    const removed = slot === "pendant" ? state.pendants.find(item => item.id === id) : undefined;
    const removedBubble = slot === "bubble" ? state.bubbles.find(item => item.id === id) : undefined;
    saveChatDecor({
        bubbles: slot === "bubble" ? state.bubbles.filter(item => item.id !== id) : state.bubbles,
        pendants: slot === "pendant" ? state.pendants.filter(item => item.id !== id) : state.pendants,
        shared: clean(state.shared),
        sessions,
        layouts: state.layouts || {},
    });
    if (removed) {
        releasePendantImageIfUnused(removed);
        if (removed.assetId && !loadChatDecor().pendants.some(item => item.assetId === removed.assetId)) {
            await deleteThemeAsset(removed.assetId).catch(() => undefined);
        }
    }
    const bubbleAssetId = removedBubble?.nineSlice?.assetId;
    if (bubbleAssetId && !loadChatDecor().bubbles.some(item => item.nineSlice?.assetId === bubbleAssetId)) {
        const url = bubbleImageUrls.get(bubbleAssetId);
        if (url) URL.revokeObjectURL(url);
        bubbleImageUrls.delete(bubbleAssetId);
        await deleteThemeAsset(bubbleAssetId).catch(() => undefined);
    }
}

// ── 选哪个 ──

/** value 不传 = 清掉这一格（单个聊天里就是改回跟随共用的） */
export function setSharedDecor(key: SharedDecorKey, slot: DecorSlot, value: string | undefined): void {
    const state = loadChatDecor();
    const pick = { ...state.shared[key] };
    if (value && value !== DECOR_NONE) pick[slot] = value;
    else delete pick[slot];
    saveChatDecor({ ...state, shared: dropEmptyPicks({ ...state.shared, [key]: pick }) });
}

export function setSessionDecor(sessionId: string, personKey: string, slot: DecorSlot, value: string | undefined): void {
    const state = loadChatDecor();
    const picks = { ...state.sessions[sessionId] };
    const pick = { ...picks[personKey] };
    if (value) pick[slot] = value;
    else delete pick[slot];
    const next = dropEmptyPicks({ ...picks, [personKey]: pick }) as Record<string, DecorPick>;
    const sessions = { ...state.sessions };
    if (Object.keys(next).length > 0) sessions[sessionId] = next;
    else delete sessions[sessionId];
    saveChatDecor({ ...state, sessions });
}

/** 聊天删掉时把它单独选的也去掉 */
/** 合并重复聊天时迁移来源会话的单独装饰；目标会话已有设置时以目标为准。 */
export function mergeSessionDecor(sourceSessionId: string, targetSessionId: string): void {
    if (!sourceSessionId || !targetSessionId || sourceSessionId === targetSessionId) return;
    const state = loadChatDecor();
    const source = state.sessions[sourceSessionId];
    if (!source) return;

    const target = state.sessions[targetSessionId] ?? {};
    const merged: Record<string, DecorPick> = { ...source };
    for (const [personKey, pick] of Object.entries(target)) {
        merged[personKey] = { ...source[personKey], ...pick };
    }

    const sessions = { ...state.sessions, [targetSessionId]: merged };
    delete sessions[sourceSessionId];
    saveChatDecor({ ...state, sessions });
}

export function removeSessionDecor(sessionId: string): void {
    const state = loadChatDecor();
    if (!state.sessions[sessionId]) return;
    const sessions = { ...state.sessions };
    delete sessions[sessionId];
    saveChatDecor({ ...state, sessions });
}

export function sharedDecorKey(personKey: string): SharedDecorKey {
    return personKey === "self" || personKey.startsWith("self:") ? "self" : "char";
}

/** 这个聊天里这个人现在用的是哪个；没有、不用、已经删掉的都是 undefined */
export function resolveDecor(state: ChatDecorState, sessionId: string, personKey: string): DecorPick {
    const own = state.sessions[sessionId]?.[personKey];
    const shared = state.shared[sharedDecorKey(personKey)];
    const bubble = own?.bubble ?? shared?.bubble;
    const pendant = own?.pendant ?? shared?.pendant;
    return {
        bubble: bubble && state.bubbles.some(item => item.id === bubble) ? bubble : undefined,
        pendant: pendant && state.pendants.some(item => item.id === pendant) ? pendant : undefined,
    };
}

// ── CSS ──
//
// 美化里大多带 !important，选择器也长。写在这里的 CSS 要盖得过去，又不能让用户自己去加：
//   - 选择器换成只认这一个气泡 / 挂件的，再带上 :not(#_) 把优先级抬到所有类选择器上面；
//   - 每条声明自动补 !important（@keyframes 里的不能加，加了那条就作废）；
//   - 动画在改的属性不补：带 !important 的声明会压住动画，补了就不动了。

const BOOST = ":not(#_):not(#_)";

type RewriteOptions = {
    /** 一个选择器 → 限定到目标之后的选择器 */
    selector: (selector: string) => string;
    /** 没写选择器、直接写声明时算在谁身上 */
    root: string;
};

/** 从 start 往后找到第一个 stops 里的字符；跳过字符串、括号、注释。找不到给末尾 */
function scanUntil(text: string, start: number, stops: string): number {
    let depth = 0;
    let quote = "";
    for (let i = start; i < text.length; i += 1) {
        const char = text[i];
        if (quote) {
            if (char === "\\") i += 1;
            else if (char === quote) quote = "";
            continue;
        }
        if (char === "\"" || char === "'") { quote = char; continue; }
        if (char === "(" || char === "[") { depth += 1; continue; }
        if (char === ")" || char === "]") { depth = Math.max(0, depth - 1); continue; }
        if (depth === 0 && stops.includes(char)) return i;
    }
    return text.length;
}

function matchBrace(text: string, open: number): number {
    let depth = 0;
    let quote = "";
    for (let i = open; i < text.length; i += 1) {
        const char = text[i];
        if (quote) {
            if (char === "\\") i += 1;
            else if (char === quote) quote = "";
            continue;
        }
        if (char === "\"" || char === "'") { quote = char; continue; }
        if (char === "{") depth += 1;
        else if (char === "}") {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length;
}

function splitSelectors(text: string): string[] {
    const parts: string[] = [];
    let start = 0;
    while (start <= text.length) {
        const end = scanUntil(text, start, ",");
        const part = text.slice(start, end).trim();
        if (part) parts.push(part);
        start = end + 1;
    }
    return parts;
}

/**
 * 带 !important 的声明会压住动画。这几样改成让动画去动一个登记过类型的变量，属性本身照样 !important，
 * 流光（background-position）、变色这类在任何美化上都动得起来。
 */
const VARIABLE_PROPS: Record<string, { syntax: string; initial: string }> = {
    "background-position": { syntax: "<length-percentage>+", initial: "0% 0%" },
    "background-size": { syntax: "<length-percentage>+", initial: "100% 100%" },
    "background-color": { syntax: "<color>", initial: "transparent" },
    "border-color": { syntax: "<color>", initial: "transparent" },
    "border-radius": { syntax: "<length-percentage>+", initial: "0px" },
    color: { syntax: "<color>", initial: "#000" },
};
const variableOf = (prop: string) => `--chat-decor-${prop}`;

type Animations = {
    /** 动画名 → 它改到的、能换成变量的属性 */
    variables: Map<string, Set<string>>;
    /** 动画改到、又换不成变量的属性：声明不补 !important */
    plain: Set<string>;
    /** 名字后面加上自己的 id：两个气泡里都写了 @keyframes shine 也互不影响 */
    suffix: string;
};

function declarationParts(text: string): { prop: string; value: string } | null {
    const colon = text.indexOf(":");
    if (colon <= 0) return null;
    return { prop: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim() };
}

function collectAnimations(css: string, suffix: string): Animations {
    const variables = new Map<string, Set<string>>();
    const plain = new Set<string>();
    const pattern = /@(?:-webkit-)?keyframes\s+([^\s{]+)\s*\{/gi;
    for (let match = pattern.exec(css); match; match = pattern.exec(css)) {
        const open = match.index + match[0].length - 1;
        const props = variables.get(match[1]) ?? new Set<string>();
        for (const frame of css.slice(open + 1, matchBrace(css, open)).matchAll(/\{([^{}]*)\}/g)) {
            for (const text of frame[1].split(";")) {
                const prop = declarationParts(text)?.prop;
                if (!prop) continue;
                if (VARIABLE_PROPS[prop]) props.add(prop);
                else plain.add(prop);
            }
        }
        variables.set(match[1], props);
    }
    return { variables, plain, suffix };
}

function renameAnimations(value: string, animations: Animations): string {
    return value.replace(/[\w-]+/g, word => (animations.variables.has(word) ? `${word}-${animations.suffix}` : word));
}

function strengthen(text: string, animations: Animations): string {
    const parts = declarationParts(text);
    if (!parts || !parts.value) return "";
    const value = /^(-webkit-)?animation(-name)?$/.test(parts.prop) ? renameAnimations(parts.value, animations) : parts.value;
    const fixed = animations.plain.has(parts.prop) || parts.prop.startsWith("--") || /!\s*important$/i.test(value);
    return `${parts.prop}:${value}${fixed ? "" : " !important"};`;
}

/** 声明块：普通声明补 !important，套在里面的规则（CSS 嵌套）同样处理 */
function rewriteBlock(body: string, animations: Animations): string {
    let out = "";
    let i = 0;
    const declared = new Map<string, string>();
    const moving = new Set<string>();
    while (i < body.length) {
        const end = scanUntil(body, i, ";{");
        if (body[end] === "{") {
            const close = matchBrace(body, end);
            out += `${body.slice(i, end).trim()}{${rewriteBlock(body.slice(end + 1, close), animations)}}`;
            i = close + 1;
            continue;
        }
        const text = body.slice(i, end).trim();
        out += strengthen(text, animations);
        const parts = declarationParts(text);
        if (parts) {
            declared.set(parts.prop, parts.value.replace(/\s*!\s*important$/i, ""));
            if (/^(-webkit-)?animation(-name)?$/.test(parts.prop)) {
                for (const word of parts.value.match(/[\w-]+/g) ?? []) animations.variables.get(word)?.forEach(prop => moving.add(prop));
            }
        }
        i = end + 1;
    }
    for (const prop of moving) {
        if (declared.has(prop)) out += `${variableOf(prop)}:${declared.get(prop)};`;
        out += `${prop}:var(${variableOf(prop)}) !important;`;
    }
    return out;
}

function rewriteKeyframes(head: string, body: string, animations: Animations): string {
    const name = head.replace(/^@(?:-webkit-)?keyframes\s+/i, "").trim();
    const frames = body.replace(/\{([^{}]*)\}/g, (_match, inner: string) => `{${inner.split(";").map((text) => {
        const parts = declarationParts(text);
        if (!parts) return "";
        const value = parts.value.replace(/\s*!\s*important$/i, "");
        return `${VARIABLE_PROPS[parts.prop] ? variableOf(parts.prop) : parts.prop}:${value};`;
    }).join("")}}`);
    return `@keyframes ${name}-${animations.suffix}{${frames}}`;
}

function rewriteRules(css: string, options: RewriteOptions, animations: Animations): string {
    let out = "";
    let bare = "";
    let i = 0;
    while (i < css.length) {
        const end = scanUntil(css, i, ";{");
        const head = css.slice(i, end).replace(/^[\s}]+/, "").trim();
        if (end >= css.length || css[end] === ";") {
            // 没写选择器的声明：直接算在气泡 / 挂件本身上。@import 这类不收
            if (head && !head.startsWith("@")) bare += `${head};`;
            i = end + 1;
            continue;
        }
        const close = matchBrace(css, end);
        const body = css.slice(end + 1, close);
        i = close + 1;
        if (head.startsWith("@")) {
            const name = (/^@(?:-webkit-)?([\w-]+)/.exec(head)?.[1] || "").toLowerCase();
            if (name === "keyframes") out += rewriteKeyframes(head, body, animations);
            else if (name === "media" || name === "supports" || name === "container") out += `${head}{${rewriteRules(body, options, animations)}}`;
            else out += `${head}{${body}}`;
            continue;
        }
        const selector = splitSelectors(head).map(options.selector).join(",");
        if (selector) out += `${selector}{${rewriteBlock(body, animations)}}`;
    }
    return `${bare ? `${options.root}{${rewriteBlock(bare, animations)}}` : ""}${out}`;
}

function cleanCss(raw: string): string {
    return raw.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "").replace(/<\/?style[^>]*>/gi, "");
}

function rewriteCss(raw: string, id: string, options: RewriteOptions): string {
    const css = cleanCss(raw);
    const animations = collectAnimations(css, safeId(id));
    const used = new Set(Array.from(animations.variables.values()).flatMap(props => Array.from(props)));
    const registered = Array.from(used).map(prop => (
        `@property ${variableOf(prop)}{syntax:"${VARIABLE_PROPS[prop].syntax}";inherits:false;initial-value:${VARIABLE_PROPS[prop].initial}}`
    )).join("");
    return registered + rewriteRules(css, options, animations);
}

const safeId = (id: string) => id.replace(/[^\w-]/g, "");
const attr = (name: string, id: string) => `[${name}="${safeId(id)}"]`;

/** 美化给气泡画的底、边、投影、切角 */
const PLAIN_BOX = [
    "background:none", "border:0", "box-shadow:none", "outline:0", "filter:none", "-webkit-backdrop-filter:none", "backdrop-filter:none",
    "clip-path:none", "-webkit-mask:none", "mask:none", "margin:0", "overflow:visible", "text-shadow:none",
];
const BUBBLE_RESET = [...PLAIN_BOX, "border-radius:14px", "padding:10px 14px", "position:relative"];
/** ::before / ::after 要连位置、大小一起清：气泡自己拿来画装饰时，不能混进美化留在上面的尾巴 */
const PSEUDO_RESET = [
    ...PLAIN_BOX, "border-radius:0", "padding:0", "position:static", "inset:auto", "display:inline", "z-index:auto",
    "width:auto", "height:auto", "min-width:0", "min-height:0", "max-width:none", "max-height:none",
    "opacity:1", "transform:none", "translate:none", "rotate:none", "scale:none", "animation:none", "transition:none",
    "font:inherit", "color:inherit", "letter-spacing:inherit", "pointer-events:none", "content:none",
];

/**
 * 一个气泡的完整样式：先把美化给气泡画的底、边、尾巴清掉，再放用户写的。
 * 可以写的：
 *   .bubble               气泡本身（TA 和我都算）
 *   .bubble-left / right  只在左边 / 右边那侧（尾巴分左右时用）
 *   .chat-bubble-role-assistant / user  从别的美化里抄来的写法也认
 *   什么选择器都不写      就是气泡本身
 */
export function buildBubbleSkinCss(skin: BubbleSkin, imageUrl?: string | null): string {
    const target = `${attr("data-bubble-skin", skin.id)}${BOOST}`;
    const animated = collectAnimations(cleanCss(skin.css), "").plain;
    // 动画在改的那几样不清：带 !important 的清零会把动画压住
    const important = (items: string[]) => items
        .filter(item => !animated.has(item.slice(0, item.indexOf(":"))))
        .map(item => `${item} !important`).join(";");
    const selector = (text: string): string => {
        const replaced = text
            .replace(/\.bubble-(left|right)(?![\w-])/g, (_match, side: string) => `${target}[data-bubble-side="${side}"]`)
            .replace(/\.bubble(?![\w-])/g, target)
            .replace(/\.chat-bubble-role-(?:user|assistant)(?![\w-])/g, match => `${match}${target}`)
            .replace(/&/g, target);
        if (replaced !== text) return replaced;
        return /^:/.test(text) ? `${target}${text}` : `${target} ${text}`;
    };
    // 有的美化把字的颜色写在气泡里面的文字层上，气泡自己写了 color 也传不进去
    const hasColor = /(^|[;{\s])color\s*:/i.test(skin.css);
    const inner = "> span,> .chat-markdown,> .chat-stream-text,> .chat-bilingual-block,.chat-markdown-paragraph,.chat-quote-message > :last-child"
        .split(",");
    return [
        `${target}{${important(BUBBLE_RESET)}}`,
        `${target}::before,${target}::after{${important(PSEUDO_RESET)}}`,
        // 仿微信那类美化把引用消息、语音条的底画在里面一层，外面换了气泡就会叠成两个
        `${target} .chat-quote-message > :last-child,${target} .voice-msg-bubble{background:none !important;border:0 !important;box-shadow:none !important}`,
        `${target} .chat-quote-message > :last-child{padding:0 !important;margin-left:0 !important;margin-right:0 !important;margin-top:0 !important}`,
        // 有的插件自己加一张引用卡，摆在气泡外面垫着；换了气泡就收进气泡里
        `${target} .chat-quote-message > :not(:last-child):not(.chat-quote-preview){margin:0 0 6px !important;padding:6px 10px !important;max-width:100% !important;border-radius:8px !important}`,
        `${target} .chat-quote-message > :last-child::before,${target} .chat-quote-message > :last-child::after{content:none !important}`,
        hasColor ? `${inner.map(item => `${target} ${item}`).join(",")}{color:inherit !important}` : "",
        rewriteCss(skin.css, skin.id, { selector, root: target }),
        skin.nineSlice?.enabled && imageUrl ? `
${target}{
  background:transparent !important;
  background-color:transparent !important;
  background-image:none !important;
  box-shadow:none !important;
  border-radius:0 !important;
  border-style:solid !important;
  border-color:transparent !important;
  border-width:${skin.nineSlice.borderWidthY}px ${skin.nineSlice.borderWidthX}px !important;
  padding:0 !important;
  border-image-source:url("${imageUrl}") !important;
  border-image-slice:${skin.nineSlice.sliceTop}% ${skin.nineSlice.sliceRight}% ${skin.nineSlice.sliceBottom}% ${skin.nineSlice.sliceLeft}% fill !important;
  border-image-width:${skin.nineSlice.borderWidthY}px ${skin.nineSlice.borderWidthX}px !important;
  border-image-outset:0 !important;
  border-image-repeat:${skin.nineSlice.repeatMode} !important;
  padding:${skin.nineSlice.padTop}px ${skin.nineSlice.padRight}px ${skin.nineSlice.padBottom}px ${skin.nineSlice.padLeft}px !important;
}
${inner.map(item => `${target} ${item}`).join(",")}{
  transform:translate(${skin.nineSlice.textOffsetX}px,${skin.nineSlice.textOffsetY}px) !important;
}
` : "",
    ].filter(Boolean).join("\n");
}

export function isSvgCode(code: string | undefined): boolean {
    return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(code || "");
}

/**
 * 写 CSS 的挂件。可以写的：
 *   .pendant（和它的 ::before / ::after）  盖在头像上的那一层
 *   .avatar   头像本身（描边、发光）
 *   什么选择器都不写  就是 .pendant
 */
export function buildPendantCss(pendant: AvatarPendant): string {
    if (pendant.kind !== "code" || !pendant.code || isSvgCode(pendant.code)) return "";
    const target = `${attr("data-pendant-id", pendant.id)}${BOOST}`;
    const frame = `${attr("data-pendant-frame", pendant.id)}${BOOST}`;
    const selector = (text: string): string => {
        const replaced = text
            .replace(/\.pendant(?![\w-])/g, target)
            .replace(/\.avatar(?![\w-])/g, frame)
            .replace(/&/g, target);
        if (replaced !== text) return replaced;
        return /^:/.test(text) ? `${target}${text}` : `${target} ${text}`;
    };
    return rewriteCss(pendant.code, pendant.id, { selector, root: target });
}

// ── 挂件的图 ──

const imageUrls = new Map<string, string>();
const pendingImages = new Map<string, Promise<string | null>>();

function pendantImageCacheKey(pendant: AvatarPendant): string | undefined {
    if (pendant.kind === "image") return pendant.assetId;
    return isSvgCode(pendant.code) ? `svg:${pendant.code}` : undefined;
}

/** 删除/换图时释放不再被任何挂件引用的 Blob URL，避免长时间编辑后累积占用内存。 */
function releasePendantImageIfUnused(pendant: AvatarPendant): void {
    const key = pendantImageCacheKey(pendant);
    if (!key || loadChatDecor().pendants.some(item => pendantImageCacheKey(item) === key)) return;
    const url = imageUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    imageUrls.delete(key);
}

/** 每条消息的头像都用同一个 blob 地址，不在页面里重复塞几十份 data: 长串 */
function dataUrlToBlobUrl(dataUrl: string): string {
    const comma = dataUrl.indexOf(",");
    const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] || "image/png";
    const binary = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

/** 贴的 <svg> 当图片用：里面的脚本不会跑，自带的动画照常动 */
export function svgCodeToUrl(code: string): string {
    const key = `svg:${code}`;
    const cached = imageUrls.get(key);
    if (cached) return cached;
    const text = /<svg[^>]*\sxmlns=/i.test(code) ? code.trim() : code.trim().replace(/<svg/i, "<svg xmlns=\"http://www.w3.org/2000/svg\"");
    const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    imageUrls.set(key, url);
    return url;
}

/** 已经读出来的直接给；还没读的是 null */
export function peekPendantImage(pendant: AvatarPendant): string | null {
    if (pendant.kind === "code") return isSvgCode(pendant.code) ? svgCodeToUrl(pendant.code!) : null;
    return pendant.assetId ? imageUrls.get(pendant.assetId) ?? null : null;
}

export function loadPendantImage(pendant: AvatarPendant): Promise<string | null> {
    const ready = peekPendantImage(pendant);
    const assetId = pendant.assetId;
    if (ready || pendant.kind === "code" || !assetId) return Promise.resolve(ready);
    const running = pendingImages.get(assetId);
    if (running) return running;
    const job = getThemeAssetDataUrl(assetId)
        .then((dataUrl) => {
            if (!dataUrl || !loadChatDecor().pendants.some(item => item.assetId === assetId)) return null;
            const url = dataUrlToBlobUrl(dataUrl);
            imageUrls.set(assetId, url);
            return url;
        })
        .catch(() => null)
        .finally(() => { pendingImages.delete(assetId); });
    pendingImages.set(assetId, job);
    return job;
}
