"use client";

// 「气泡和挂件」：选谁用哪个气泡、戴哪个挂件，以及做新的。
// 聊天信息里打开的是这个聊天的；聊天主页里打开的是全部聊天共用的。单个聊天没选的格子跟随共用的。

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ImagePlus, Pencil, Plus } from "lucide-react";
import {
    buildBubbleSkinCss,
    buildPendantCss,
    createDecorId,
    DECOR_NONE,
    deleteDecorItem,
    isSvgCode,
    loadBubbleSkinImage,
    PENDANT_MAX_BYTES,
    resolveDecor,
    saveAvatarPendant,
    saveBubbleSkin,
    saveChatLayout,
    resolveChatLayout,
    type ChatLayoutConfig,
    setSessionDecor,
    setSharedDecor,
    sharedDecorKey,
    useChatDecor,
    type AvatarPendant,
    type BubbleSkin,
    type DecorSlot,
    type SharedDecorKey,
} from "@/lib/chat-decor";
import { ChatDecorStyles, PendantLayer } from "@/components/chat/chat-decor";
import { ChatFallbackAvatar } from "@/components/chat/chat-fallback-avatar";
import { ConfirmDialog } from "@/components/ui/modal";
import { PageShell } from "@/components/ui/page-shell";
import { DEFAULT_AVATAR_FRAME, DEFAULT_NPC_AVATAR_FRAME, readAvatarFrameStore, writeAvatarFrameStore, type AvatarFrameConfig, type AvatarFramePreset } from "@/lib/avatar-frame-storage";
import { AvatarFrameOverlay, AvatarFrameWorkshop } from "@/components/chat/avatar-frame-workshop";
import { getChatImageFromIndexedDB, saveChatImageToIndexedDB } from "@/lib/chat-asset-storage";

export type DecorPerson = { key: string; name: string; avatar: string | null };

const bubbleExample = (side: "left" | "right") => `/* 气泡本身 */
.bubble {
  background: linear-gradient(135deg, #ffe3ec, #ffd0de);
  color: #7a3b50;
  border: 1.5px solid #ffb6cb;
  border-radius: 18px;
  border-bottom-${side}-radius: 4px;
}

/* 角上的小装饰 */
.bubble::after {
  content: "♡";
  position: absolute;
  top: -9px;
  ${side}: -5px;
  font-size: 14px;
  color: #ff7fa3;
}
`;

const PREVIEW_TEXTS = {
    left: ["在干嘛", "今天会下雨，出门记得带伞"],
    right: ["好呀", "知道啦，伞已经放进包里了"],
};

const ownerName = (owner: SharedDecorKey) => (owner === "self" ? "我" : " TA ");

const PENDANT_CSS_EXAMPLE = `/* 盖在头像上的那一层 */
.pendant {
  border-radius: 50%;
  border: 2px dashed #ff9dbb;
  animation: spin 12s linear infinite;
}

/* 头像本身 */
.avatar { box-shadow: 0 0 10px #ffc2d4; }

@keyframes spin {
  to { rotate: 360deg; }
}
`;

const PENDANT_SVG_EXAMPLE = `<svg viewBox="0 0 100 100">
  <g fill="#ff8fb1">
    <path d="M74 20c-6-9-19-3-15 7 2 6 9 9 15 14 6-5 13-8 15-14 4-10-9-16-15-7z">
      <animateTransform attributeName="transform" type="translate"
        values="0 0; 0 -4; 0 0" dur="1.6s" repeatCount="indefinite"/>
    </path>
  </g>
</svg>
`;

function AvatarPicture({ src }: { src: string | null }) {
    return src ? <img src={src} alt="" className="w-full h-full object-cover" draggable={false} /> : <ChatFallbackAvatar />;
}

function DecorAvatar({ src, pendant, imageUrl, size }: { src: string | null; pendant?: AvatarPendant; imageUrl?: string | null; size: number }) {
    return (
        <span className="chat-decor-avatar" style={{ width: size, height: size }} {...(pendant ? { "data-pendant-frame": pendant.id } : {})}>
            <span className="chat-avatar-clip"><AvatarPicture src={src} /></span>
            {pendant && <PendantLayer pendant={pendant} imageUrl={imageUrl} />}
        </span>
    );
}

function DecorBubble({ skinId, side, children }: { skinId?: string; side: "left" | "right"; children: string }) {
    return (
        <span
            className={`chat-decor-bubble chat-bubble-role-${side === "right" ? "user" : "assistant"}`}
            {...(skinId ? { "data-bubble-skin": skinId, "data-bubble-side": side } : {})}
        >
            <span>{children}</span>
        </span>
    );
}

type Editing =
    | { slot: "bubble"; item: BubbleSkin; isNew: boolean }
    | { slot: "pendant"; item: AvatarPendant; isNew: boolean };

/** sessionId 不传 = 改全部聊天共用的，people 传 key 为 "char"、"self" 的两个 */
export function ChatDecorPage({ sessionId, people, onBack }: {
    sessionId?: string;
    people: DecorPerson[];
    onBack: () => void;
}) {
    const decor = useChatDecor();
    const [personKey, setPersonKey] = useState(people[0]?.key ?? "self");
    const [editing, setEditing] = useState<Editing | null>(null);
    const [layout, setLayout] = useState<ChatLayoutConfig>(() => resolveChatLayout(decor, sessionId));
    useEffect(() => setLayout(resolveChatLayout(decor, sessionId)), [sessionId]);
    const patchLayout = (patch: Partial<ChatLayoutConfig>) => {
        setLayout(current => {
            const next = { ...current, ...patch };
            saveChatLayout(sessionId, next);
            return next;
        });
    };
    const layoutSlider = (label: string, key: keyof ChatLayoutConfig, min: number, max: number, suffix = "") => (
        <label key={key} className="block min-w-0 text-xs">
            <span className="mb-1 flex justify-between gap-2"><span>{label}</span><span className="tabular-nums">{layout[key]}{suffix}</span></span>
            <input className="w-full" type="range" min={min} max={max} step={1} value={layout[key]} onChange={event => patchLayout({ [key]: Number(event.target.value) })} />
        </label>
    );
    const [frameStore, setFrameStore] = useState(() => readAvatarFrameStore());
    const [editingFrame, setEditingFrame] = useState<{ preset: AvatarFramePreset; isNew: boolean } | null>(null);
    useEffect(() => {
        const refresh = () => setFrameStore(readAvatarFrameStore());
        window.addEventListener("avatar-frame-store-updated", refresh);
        return () => window.removeEventListener("avatar-frame-store-updated", refresh);
    }, []);

    const person = people.find(item => item.key === personKey) ?? people[0];
    const sharedKey = sharedDecorKey(person.key);
    const side = sharedKey === "self" ? "right" : "left";

    // 气泡作品库左右通用；挂件仍按对象分别管理。
    const bubbles = decor.bubbles;

    const sharedPick = decor.shared[sharedKey] ?? {};
    const sharedResolved = resolveDecor({ ...decor, sessions: {} }, "", sharedKey === "self" ? "self" : "char");
    const sharedResolvedBubbleId = sharedResolved.bubble;
    const pickedOf = (slot: DecorSlot): string | undefined => (
        sessionId ? decor.sessions[sessionId]?.[person.key]?.[slot] : sharedPick[slot] ?? DECOR_NONE
    );
    const pick = (slot: DecorSlot, value: string | undefined) => {
        if (sessionId) setSessionDecor(sessionId, person.key, slot, value);
        else setSharedDecor(sharedKey, slot, value);
    };
    const pickBubble = (value: string | undefined) => {
        pick("bubble", value);
        const targetId = value === undefined && sessionId ? sharedResolvedBubbleId : value;
    };

    if (editing?.slot === "bubble") {
        return (
            <BubbleEditor
                initial={editing.item}
                isNew={editing.isNew}
                previewSide={side}
                onClose={() => setEditing(null)}
                onSaved={(skin) => {
                    if (editing.isNew) pick("bubble", skin.id);
                    setEditing(null);
                }}
            />
        );
    }
    if (editing?.slot === "pendant") {
        return (
            <PendantEditor
                initial={editing.item}
                isNew={editing.isNew}
                avatar={person.avatar}
                onClose={() => setEditing(null)}
                onSaved={(pendant) => {
                    if (editing.isNew) pick("pendant", pendant.id);
                    setEditing(null);
                }}
            />
        );
    }
    if (editingFrame) {
        return (
            <PageShell title={editingFrame.isNew ? "新建头像框" : "编辑头像框"} onBack={() => setEditingFrame(null)}>
                <AvatarFrameWorkshop
                    embedded
                    avatar={person.avatar}
                    initialPreset={editingFrame.preset}
                    onClose={() => setEditingFrame(null)}
                    onSavePreset={(preset) => {
                        const self = personKey === "self" || personKey.startsWith("self:");
                        const savedPreset: AvatarFramePreset = { id: preset.id, name: preset.name, frame: { ...preset.frame } };
                        const exists = frameStore.presets.some(item => item.id === preset.id);
                        const presets = editingFrame.isNew || !exists
                            ? [...frameStore.presets, savedPreset]
                            : frameStore.presets.map(item => item.id === preset.id ? savedPreset : item);
                        const next = {
                            ...frameStore,
                            presets,
                            user: self ? { ...preset.frame } : frameStore.user,
                            charById: !self ? { ...frameStore.charById, [personKey]: { ...preset.frame } } : frameStore.charById,
                            npcById: !self ? { ...frameStore.npcById, [personKey]: { ...preset.frame } } : frameStore.npcById,
                        };
                        writeAvatarFrameStore(next);
                        setFrameStore(next);
                        window.dispatchEvent(new Event("avatar-frame-store-updated"));
                        setEditingFrame(null);
                    }}
                />
            </PageShell>
        );
    }

    const bubblePicked = pickedOf("bubble");
    const sampleText = side === "right" ? "好呀" : "在干嘛";
    const isSelfPerson = personKey === "self" || personKey.startsWith("self:");
    const applyFrameConfig = (frame: AvatarFrameConfig) => {
        const next = {
            ...frameStore,
            user: isSelfPerson ? { ...frame } : frameStore.user,
            charById: !isSelfPerson ? { ...frameStore.charById, [personKey]: { ...frame } } : frameStore.charById,
            npcById: !isSelfPerson ? { ...frameStore.npcById, [personKey]: { ...frame } } : frameStore.npcById,
        };
        writeAvatarFrameStore(next);
        setFrameStore(next);
        window.dispatchEvent(new Event("avatar-frame-store-updated"));
    };
    const applyFramePreset = (preset: AvatarFramePreset) => applyFrameConfig(preset.frame);
    const saveFramePreset = (presetId: string, name: string, frame: AvatarFrameConfig, isNew = false) => {
        const savedPreset: AvatarFramePreset = { id: presetId, name, frame: { ...frame } };
        const exists = frameStore.presets.some(item => item.id === presetId);
        const presets = isNew || !exists
            ? [...frameStore.presets, savedPreset]
            : frameStore.presets.map(item => item.id === presetId ? savedPreset : item);
        const next = {
            ...frameStore,
            presets,
            user: isSelfPerson ? { ...frame } : frameStore.user,
            charById: !isSelfPerson ? { ...frameStore.charById, [personKey]: { ...frame } } : frameStore.charById,
            npcById: !isSelfPerson ? { ...frameStore.npcById, [personKey]: { ...frame } } : frameStore.npcById,
        };
        writeAvatarFrameStore(next);
        setFrameStore(next);
        window.dispatchEvent(new Event("avatar-frame-store-updated"));
        setEditingFrame(null);
    };
    const clearAppliedFrame = () => {
        const next = {
            ...frameStore,
            user: isSelfPerson ? { ...frameStore.user, mode: "preset" as const, preset: "none" as const } : frameStore.user,
            charById: !isSelfPerson ? { ...frameStore.charById, [personKey]: { ...(frameStore.charById[personKey] || DEFAULT_AVATAR_FRAME), mode: "preset" as const, preset: "none" as const } } : frameStore.charById,
            npcById: !isSelfPerson ? { ...frameStore.npcById, [personKey]: { ...(frameStore.npcById[personKey] || DEFAULT_NPC_AVATAR_FRAME), mode: "preset" as const, preset: "none" as const } } : frameStore.npcById,
        };
        writeAvatarFrameStore(next);
        setFrameStore(next);
        window.dispatchEvent(new Event("avatar-frame-store-updated"));
    };

    return (
        <PageShell title="气泡和挂件" onBack={onBack}>
            <ChatDecorStyles decor={decor} sessionId={sessionId} />
            <div className="chat-decor-page">
                <div className="chat-decor-people hide-scrollbar">
                    {people.map(item => (
                        <button
                            key={item.key}
                            type="button"
                            className="ui-chip shrink-0"
                            {...(item.key === person.key ? { "data-selected": "" } : {})}
                            onClick={() => setPersonKey(item.key)}
                        >
                            <span className="ui-chip-avatar"><AvatarPicture src={item.avatar} /></span>
                            {item.name}
                        </button>
                    ))}
                </div>

                <div className="chat-decor-heading">气泡 <span className="text-xs font-normal opacity-60">左右通用</span></div>
                <div className="chat-decor-grid" data-slot="bubble">
                    {sessionId && (
                        <Tile label="跟随全部聊天" selected={!bubblePicked} onPick={() => pickBubble(undefined)}>
                            <DecorBubble skinId={sharedResolved.bubble} side={side}>{sampleText}</DecorBubble>
                        </Tile>
                    )}
                    <Tile label="不换" selected={bubblePicked === DECOR_NONE} onPick={() => pickBubble(DECOR_NONE)}>
                        <DecorBubble side={side}>{sampleText}</DecorBubble>
                    </Tile>
                    <WorkLibrary
                        items={bubbles}
                        selectedId={bubblePicked}
                        getId={skin => skin.id}
                        getName={skin => skin.name}
                        onPick={skin => pickBubble(skin.id)}
                        onEdit={skin => setEditing({ slot: "bubble", item: skin, isNew: false })}
                        onCreate={() => setEditing({ slot: "bubble", isNew: true, item: { id: createDecorId("bubble"), owner: sharedKey, name: `气泡 ${bubbles.length + 1}`, css: "" } })}
                        renderPreview={skin => <DecorBubble skinId={skin.id} side={side}>{sampleText}</DecorBubble>}
                    />
                </div>

                <div className="chat-decor-heading">聊天布局与位置</div>
                <section className="rounded-xl border border-[var(--c-border)] p-3 space-y-3">
                    <p className="text-xs opacity-65">{sessionId ? "仅作用于当前聊天" : "作用于全部聊天"}。可分别调整头像、气泡、昵称和时间戳的位置。</p>
                    <div className="text-xs font-medium">头像</div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                        {layoutSlider("头像大小", "avatarSize", 28, 64, "px")}
                        {layoutSlider("头像圆角", "avatarRadius", 0, 50, "%")}
                        {layoutSlider("头像上下偏移", "avatarOffsetY", -36, 36, "px")}
                    </div>
                    <div className="text-xs font-medium">整体与气泡</div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                        {layoutSlider("整体缩放（头像＋气泡）", "msgScale", 65, 135, "%")}
                        {layoutSlider("独立气泡缩放", "bubbleScale", 65, 135, "%")}
                        {layoutSlider("头像与气泡间距", "rowGap", 4, 28, "px")}
                        {layoutSlider("气泡水平偏移", "bubbleOffsetX", -40, 40, "px")}
                        {layoutSlider("气泡垂直偏移", "bubbleOffsetY", -36, 36, "px")}
                    </div>
                    <div className="text-xs font-medium">昵称与时间戳</div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                        {layoutSlider("昵称水平偏移", "nameOffsetX", -36, 36, "px")}
                        {layoutSlider("昵称垂直偏移", "nameOffsetY", -28, 28, "px")}
                        {layoutSlider("时间戳水平偏移", "metaOffsetX", -28, 28, "px")}
                        {layoutSlider("时间戳垂直偏移", "metaOffsetY", -28, 28, "px")}
                    </div>
                    <button type="button" className="ui-btn ui-btn-outline w-full" onClick={() => patchLayout({ avatarSize:40, avatarRadius:50, msgScale:100, bubbleScale:100, rowGap:10, bubbleOffsetX:0, bubbleOffsetY:0, avatarOffsetY:0, nameOffsetX:0, nameOffsetY:0, metaOffsetX:0, metaOffsetY:0 })}>重置布局参数</button>
                </section>

                <div className="chat-decor-heading">头像框 <span className="text-xs font-normal opacity-60">作品库共用</span></div>
                <p className="mb-2 text-xs opacity-60">保存一次，user 和 char 都能使用；两边可分别选择，char 自动镜像。</p>
                <div className="chat-decor-grid" data-slot="avatar-frame">
                    <WorkLibrary
                        items={frameStore.presets}
                        selectedId={frameStore.presets.find(preset => JSON.stringify(isSelfPerson ? frameStore.user : (frameStore.charById[personKey] || DEFAULT_AVATAR_FRAME)) === JSON.stringify(preset.frame))?.id}
                        getId={preset => preset.id}
                        getName={preset => preset.name}
                        onPick={applyFramePreset}
                        onEdit={preset => setEditingFrame({ preset, isNew: false })}
                        onCreate={() => setEditingFrame({
                            isNew: true,
                            preset: { id: `frame_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name: `头像框 ${frameStore.presets.length + 1}`, frame: { ...DEFAULT_AVATAR_FRAME } },
                        })}
                        renderPreview={preset => (
                            <span className="relative inline-flex h-12 w-12 items-center justify-center overflow-visible">
                                <AvatarFrameOverlay side={isSelfPerson ? "user" : "char"} targetId={personKey} frameOverride={preset.frame}>
                                    <span className="block h-10 w-10 overflow-hidden rounded-[28%] border border-[var(--c-border)]">
                                        <AvatarPicture src={person.avatar} />
                                    </span>
                                </AvatarFrameOverlay>
                            </span>
                        )}
                    />
                </div>
                <div className="mt-2 flex justify-end">
                    <button type="button" className="ui-btn ui-btn-outline text-xs" onClick={clearAppliedFrame}>清除当前对象的头像框</button>
                </div>


            </div>
        </PageShell>
    );
}

function AvatarFrameInlineEditor({ preset, avatar, onCancel, onSave }: {
    preset: AvatarFramePreset;
    avatar: string | null;
    onCancel: () => void;
    onSave: (id: string, name: string, frame: AvatarFrameConfig) => void;
}) {
    const [name, setName] = useState(preset.name);
    const [draft, setDraft] = useState<AvatarFrameConfig>({ ...preset.frame });
    const [imagePreview, setImagePreview] = useState("");
    const [busy, setBusy] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        let alive = true;
        if (draft.imageId) {
            void getChatImageFromIndexedDB(draft.imageId).then(value => { if (alive) setImagePreview(value || ""); });
        } else setImagePreview(draft.imageUrl || "");
        return () => { alive = false; };
    }, [draft.imageId, draft.imageUrl]);
    const patch = (value: Partial<AvatarFrameConfig>) => setDraft(current => ({ ...current, ...value }));
    const upload = async (file?: File) => {
        if (!file || !file.type.startsWith("image/")) return;
        setBusy(true);
        try {
            const imageId = await saveChatImageToIndexedDB(file);
            patch({ mode: "image", imageId, imageUrl: "" });
        } finally { setBusy(false); }
    };
    const range = (label: string, key: "sizePct" | "offsetX" | "offsetY" | "rotate" | "opacity", min: number, max: number, suffix: string) => (
        <label className="block min-w-0 text-xs">
            <span className="mb-1 flex justify-between gap-2"><span>{label}</span><span className="tabular-nums">{draft[key]}{suffix}</span></span>
            <input className="w-full" type="range" min={min} max={max} value={draft[key]} onChange={event => patch({ [key]: Number(event.target.value) })} />
        </label>
    );
    return (
        <div className="rounded-xl border border-[var(--c-border)] p-3 space-y-3">
            <div className="text-sm font-medium">调整这件头像框</div>
            <input className="ui-input" value={name} maxLength={40} onChange={event => setName(event.target.value)} aria-label="头像框名称" />
            <div className="flex flex-wrap gap-2">
                {(["preset", "image", "css"] as const).map(mode => (
                    <button key={mode} type="button" className={`ui-btn ${draft.mode === mode ? "ui-btn-soft-action" : "ui-btn-outline"}`} onClick={() => patch({ mode })}>
                        {mode === "preset" ? "内置样式" : mode === "image" ? "图片" : "CSS"}
                    </button>
                ))}
            </div>
            {draft.mode === "preset" && (
                <div className="flex flex-wrap gap-2">
                    {(["none", "cute", "glow"] as const).map(value => <button key={value} type="button" className="ui-btn ui-btn-outline" onClick={() => patch({ preset: value })}>{value === "none" ? "无" : value === "cute" ? "渐变环" : "柔光环"}</button>)}
                </div>
            )}
            <div className="flex items-center gap-3 rounded-xl bg-[var(--c-input)] p-3">
                <div className="relative h-20 w-20 shrink-0 overflow-visible rounded-[28%]">
                    {avatar ? <img src={avatar} alt="" className="h-full w-full rounded-[28%] object-cover" /> : <div className="h-full w-full rounded-[28%] bg-[var(--c-border)]" />}
                    {draft.mode === "preset" && draft.preset !== "none" && <span className="pointer-events-none absolute inset-[-4px] rounded-[32%]" style={{ border: "2px solid " + (draft.preset === "glow" ? "#f3b4d2" : "#a9a4e8"), boxShadow: draft.preset === "glow" ? "0 0 12px #f3b4d2" : "none", opacity: draft.opacity / 100 }} />}
                    {draft.mode === "image" && imagePreview && <img src={imagePreview} alt="" className="pointer-events-none absolute left-1/2 top-1/2 max-w-none object-contain" style={{ width: draft.sizePct + "%", height: draft.sizePct + "%", transform: "translate(-50%,-50%) translate(" + draft.offsetX + "px," + draft.offsetY + "px) rotate(" + draft.rotate + "deg) scaleX(" + (draft.flipX ? -1 : 1) + ")", opacity: draft.opacity / 100, zIndex: draft.layer === "back" ? 0 : 5 }} />}
                </div>
                <div className="min-w-0 text-xs opacity-70">实时预览 · {draft.mode === "css" ? "CSS 样式" : draft.mode === "image" ? "图片头像框" : "内置样式"}<div className="mt-1">调整后保存会同步更新当前对象。</div></div>
            </div>
            {draft.mode === "image" && (
                <div className="space-y-2">
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={event => { void upload(event.target.files?.[0]); event.currentTarget.value = ""; }} />
                    <button type="button" className="ui-btn ui-btn-outline w-full" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "正在保存图片…" : "上传头像框图片"}</button>
                    <input className="ui-input" value={draft.imageUrl} placeholder="或粘贴图片链接" onChange={event => patch({ imageUrl: event.target.value, imageId: "" })} />
                </div>
            )}
            {draft.mode === "css" && <textarea className="ui-input min-h-28 font-mono text-xs" value={draft.css} onChange={event => patch({ css: event.target.value })} placeholder="输入头像框 CSS" />}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                {range("大小", "sizePct", 40, 240, "%")}
                {range("透明度", "opacity", 0, 100, "%")}
                {range("水平偏移", "offsetX", -80, 80, "px")}
                {range("垂直偏移", "offsetY", -80, 80, "px")}
                {range("旋转", "rotate", -180, 180, "°")}
                <label className="block text-xs">图层
                    <select className="ui-input mt-1" value={draft.layer} onChange={event => patch({ layer: event.target.value as "front" | "back" })}><option value="front">头像框在前</option><option value="back">头像框在后</option></select>
                </label>
            </div>
            <div className="flex flex-wrap gap-2">
                <button type="button" className="ui-btn ui-btn-outline" onClick={() => patch({ flipX: !draft.flipX })}>左右翻转：{draft.flipX ? "已开启" : "关闭"}</button>
                <button type="button" className="ui-btn ui-btn-outline" onClick={() => setDraft({ ...preset.frame })}>恢复原方案</button>
            </div>
            <div className="flex gap-2">
                <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={onCancel}>取消</button>
                <button type="button" className="ui-btn ui-btn-soft-action flex-1" disabled={busy} onClick={() => onSave(preset.id, name.trim() || preset.name, draft)}>保存并应用</button>
            </div>
        </div>
    );
}

function Tile({ label, selected, onPick, onEdit, children }: {
    label: string;
    selected?: boolean;
    onPick: () => void;
    onEdit?: () => void;
    children: React.ReactNode;
}) {
    return (
        <div className="chat-decor-tile" {...(selected ? { "data-selected": "" } : {})}>
            <button type="button" className="chat-decor-tile-main" aria-pressed={!!selected} onClick={onPick}>
                <span className="chat-decor-tile-stage">{children}</span>
                <span className="chat-decor-tile-name">{label}</span>
            </button>
            {onEdit && (
                <button type="button" className="chat-decor-tile-edit" aria-label={`编辑${label}`} onClick={onEdit}>
                    <Pencil size={13} strokeWidth={1.8} />
                </button>
            )}
        </div>
    );
}


function WorkLibrary<T>({ items, selectedId, getId, getName, onPick, onEdit, onCreate, createLabel = "做一个", renderPreview }: {
    items: T[];
    selectedId?: string;
    getId: (item: T) => string;
    getName: (item: T) => string;
    onPick: (item: T) => void;
    onEdit: (item: T) => void;
    onCreate: () => void;
    createLabel?: string;
    renderPreview: (item: T) => React.ReactNode;
}) {
    return (
        <>
            {items.map(item => {
                const id = getId(item);
                return (
                    <Tile
                        key={id}
                        label={getName(item)}
                        selected={selectedId === id}
                        onPick={() => onPick(item)}
                        onEdit={() => onEdit(item)}
                    >
                        {renderPreview(item)}
                    </Tile>
                );
            })}
            <Tile label={createLabel} onPick={onCreate}>
                <Plus size={20} strokeWidth={1.6} />
            </Tile>
        </>
    );
}

function EditorFooter({ isNew, disabled, saving, onDelete, onSave }: {
    isNew: boolean;
    disabled: boolean;
    saving?: boolean;
    onDelete: () => void;
    onSave: () => void;
}) {
    return (
        <div className="flex gap-2">
            {!isNew && <button type="button" className="ui-btn ui-btn-soft-danger flex-1" onClick={onDelete} disabled={saving}>删除</button>}
            <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={onSave} disabled={disabled || saving}>{saving ? "保存中…" : "保存"}</button>
        </div>
    );
}

function BubbleEditor({ initial, isNew, previewSide, onClose, onSaved }: {
    initial: BubbleSkin;
    isNew: boolean;
    previewSide: "left" | "right";
    onClose: () => void;
    onSaved: (skin: BubbleSkin) => void;
}) {
    const defaults = {
        enabled: false, sliceTop: 32, sliceRight: 32, sliceBottom: 32, sliceLeft: 32,
        borderWidthY: 12, borderWidthX: 16, padTop: 0, padRight: 2, padBottom: 0, padLeft: 2,
        textOffsetX: 0, textOffsetY: 0, repeatMode: "stretch" as "stretch" | "round" | "repeat",
    };
    const [name, setName] = useState(initial.name);
    const [css, setCss] = useState(initial.css);
    const [nineSlice, setNineSlice] = useState({ ...defaults, ...initial.nineSlice });
    const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
    const [storedImageUrl, setStoredImageUrl] = useState<string | null>(null);
    const [imageSize, setImageSize] = useState({ width: 1, height: 1 });
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const previewId = initial.id + "-draft";
    const side = previewSide;
    const imageUrl = image?.url ?? storedImageUrl;
    const previewSkin = { ...initial, id: previewId, css, nineSlice: { ...nineSlice, enabled: nineSlice.enabled && !!imageUrl } };
    const previewCss = useMemo(() => buildBubbleSkinCss(previewSkin, imageUrl), [initial, previewId, css, nineSlice, imageUrl]);

    useEffect(() => {
        let cancelled = false;
        if (initial.nineSlice?.assetId) {
            void loadBubbleSkinImage(initial).then(url => { if (!cancelled) setStoredImageUrl(url); });
        }
        return () => { cancelled = true; };
    }, [initial]);
    useEffect(() => () => { if (image?.url) URL.revokeObjectURL(image.url); }, [image]);

    const patchNine = (patch: Partial<typeof defaults>) => setNineSlice(current => ({ ...current, ...patch }));
    const chooseImage = (file?: File) => {
        if (!file || !file.type.startsWith("image/")) return;
        if (file.type === "image/gif" && file.size > 3 * 1024 * 1024) return;
        const url = URL.createObjectURL(file);
        const probe = new Image();
        probe.onload = () => {
            setImageSize({ width: probe.naturalWidth || 1, height: probe.naturalHeight || 1 });
            setImage(previous => { if (previous?.url) URL.revokeObjectURL(previous.url); return { blob: file, url }; });
            setStoredImageUrl(null);
            patchNine({ enabled: true });
        };
        probe.onerror = () => URL.revokeObjectURL(url);
        probe.src = url;
    };
    const flipImage = () => {
        if (!imageUrl || image?.blob.type === "image/gif" || initial.nineSlice?.assetType === "image/gif") return;
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.translate(canvas.width, 0); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0);
            canvas.toBlob(blob => {
                if (!blob) return;
                const url = URL.createObjectURL(blob);
                setImage(previous => { if (previous?.url) URL.revokeObjectURL(previous.url); return { blob, url }; });
                setStoredImageUrl(null);
                setNineSlice(current => ({ ...current, sliceLeft: current.sliceRight, sliceRight: current.sliceLeft, padLeft: current.padRight, padRight: current.padLeft, textOffsetX: -current.textOffsetX }));
            }, "image/png");
        };
        img.src = imageUrl;
    };
    const save = async () => {
        setSaving(true);
        const skin: BubbleSkin = { ...initial, name: name.trim() || initial.name, css, nineSlice: { ...nineSlice, enabled: nineSlice.enabled && !!imageUrl } };
        try {
            await saveBubbleSkin(skin, image?.blob);
            onSaved(skin);
        } finally { setSaving(false); }
    };
    type NineSliceNumericKey = "sliceTop" | "sliceRight" | "sliceBottom" | "sliceLeft" | "borderWidthY" | "borderWidthX" | "padTop" | "padRight" | "padBottom" | "padLeft" | "textOffsetX" | "textOffsetY";
    const range = (label: string, key: NineSliceNumericKey, min: number, max: number, suffix = "") => (
        <label className="block text-xs">
            <span className="flex justify-between"><span>{label}</span><span>{String(nineSlice[key])}{suffix}</span></span>
            <input type="range" min={min} max={max} step={1} value={Number(nineSlice[key])} onChange={event => patchNine({ [key]: Number(event.target.value) } as Partial<typeof defaults>)} className="w-full" />
        </label>
    );

    return (
        <PageShell title={isNew ? "制作气泡" : "编辑气泡"} onBack={onClose}>
            <style dangerouslySetInnerHTML={{ __html: previewCss }} />
            <div className="chat-decor-page space-y-3">
                <div className="chat-decor-preview" data-slot="bubble" data-side={side}>
                    {PREVIEW_TEXTS[side].map(text => <DecorBubble key={text} skinId={previewId} side={side}>{text}</DecorBubble>)}
                </div>
                <input className="ui-input" value={name} maxLength={20} aria-label="名字" placeholder="给这套气泡起名" onChange={event => setName(event.target.value)} />
                <section className="rounded-xl border border-[var(--c-border)] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div><div className="text-sm font-medium">PNG 九宫格气泡</div><div className="text-xs opacity-60">四角保持形状，中间随文字长度伸缩</div></div>
                        <label className="text-xs flex items-center gap-2"><input type="checkbox" checked={nineSlice.enabled} disabled={!imageUrl} onChange={event => patchNine({ enabled: event.target.checked })}/>启用</label>
                    </div>
                    <input ref={fileRef} type="file" accept="image/png,image/webp,image/gif" className="hidden" onChange={event => { chooseImage(event.target.files?.[0]); event.currentTarget.value = ""; }} />
                    <div className="flex gap-2">
                        <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => fileRef.current?.click()}>{imageUrl ? "更换气泡图片" : "上传 PNG / WebP / GIF"}</button>
                        <button type="button" className="ui-btn ui-btn-outline" disabled={!imageUrl || image?.blob.type === "image/gif" || initial.nineSlice?.assetType === "image/gif"} onClick={flipImage}>水平翻转</button>
                    </div>
                    {imageUrl && <div className="relative mx-auto w-full max-w-[280px] rounded-lg overflow-hidden" style={{ aspectRatio: imageSize.width / imageSize.height, backgroundImage: "linear-gradient(45deg,#ddd 25%,transparent 25%),linear-gradient(-45deg,#ddd 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#ddd 75%),linear-gradient(-45deg,transparent 75%,#ddd 75%)", backgroundSize: "16px 16px", backgroundPosition: "0 0,0 8px,8px -8px,-8px 0" }}>
                        <img src={imageUrl} alt="九宫格切线预览" className="w-full h-full object-contain" onLoad={event => setImageSize({ width: event.currentTarget.naturalWidth || 1, height: event.currentTarget.naturalHeight || 1 })}/>
                        <span className="absolute inset-0 pointer-events-none">
                            <i className="absolute left-0 right-0 border-t-2 border-red-500" style={{top: nineSlice.sliceTop + "%"}}/>
                            <i className="absolute left-0 right-0 border-t-2 border-red-500" style={{bottom: nineSlice.sliceBottom + "%"}}/>
                            <i className="absolute top-0 bottom-0 border-l-2 border-blue-500" style={{left: nineSlice.sliceLeft + "%"}}/>
                            <i className="absolute top-0 bottom-0 border-l-2 border-blue-500" style={{right: nineSlice.sliceRight + "%"}}/>
                        </span>
                    </div>}
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        {range("上切线", "sliceTop", 0, 100, "%")}
                        {range("下切线", "sliceBottom", 0, 100, "%")}
                        {range("左切线", "sliceLeft", 0, 100, "%")}
                        {range("右切线", "sliceRight", 0, 100, "%")}
                        {range("上下边框厚度", "borderWidthY", 0, 36, "px")}
                        {range("左右边框厚度", "borderWidthX", 0, 40, "px")}
                    </div>
                    <div className="text-xs font-medium">文字留白与位置</div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        {range("上留白", "padTop", -20, 24, "px")}
                        {range("下留白", "padBottom", -20, 24, "px")}
                        {range("左留白", "padLeft", -24, 28, "px")}
                        {range("右留白", "padRight", -24, 28, "px")}
                        {range("文字水平偏移", "textOffsetX", -24, 24, "px")}
                        {range("文字垂直偏移", "textOffsetY", -24, 24, "px")}
                    </div>
                    <label className="block text-xs">边缘适配方式
                        <select className="ui-input mt-1" value={nineSlice.repeatMode} onChange={event => patchNine({ repeatMode: event.target.value as "stretch" | "round" | "repeat" })}>
                            <option value="stretch">平滑拉伸</option><option value="round">无缝平铺适应</option><option value="repeat">重复平铺</option>
                        </select>
                    </label>
                </section>
                <section className="space-y-2">
                    <div className="text-sm font-medium">CSS 气泡样式（可选）</div>
                    <textarea className="ui-textarea font-mono ts-13 leading-relaxed" style={{ minHeight: 180, resize: "vertical" }} value={css} aria-label="气泡的 CSS" placeholder={".bubble {\n  background: #fff0f5;\n  border-radius: 18px;\n}"} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={event => setCss(event.target.value)}/>
                    <button type="button" className="ui-btn ui-btn-outline" onClick={() => setCss(bubbleExample(side))}>CSS 示例</button>
                </section>
                <EditorFooter isNew={isNew} disabled={!css.trim() && !(nineSlice.enabled && !!imageUrl)} saving={saving} onDelete={() => setConfirmDelete(true)} onSave={() => void save()}/>
            </div>
            {confirmDelete && <ConfirmDialog title={"删除「" + initial.name + "」？"} message="用着它的聊天会变回原来的气泡。" confirmLabel="删除" variant="danger" onCancel={() => setConfirmDelete(false)} onConfirm={() => { void deleteDecorItem("bubble", initial.id); onClose(); }}/>}
        </PageShell>
    );
}
const STAGE_AVATAR = 96;

/** 从「文件」里选的 svg / apng，系统有时不给类型，按后缀补上，不然图显示不出来 */
function withImageType(file: File): Blob {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension === "svg" && file.type !== "image/svg+xml") return new Blob([file], { type: "image/svg+xml" });
    if (extension === "apng" || file.type === "image/apng") return new Blob([file], { type: "image/png" });
    return file;
}

function PendantEditor({ initial, isNew, avatar, onClose, onSaved }: {
    initial: AvatarPendant;
    isNew: boolean;
    avatar: string | null;
    onClose: () => void;
    onSaved: (pendant: AvatarPendant) => void;
}) {
    const [draft, setDraft] = useState<AvatarPendant>(initial);
    const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const patch = (next: Partial<AvatarPendant>) => setDraft(current => ({ ...current, ...next }));

    useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

    const previewId = `${initial.id}-draft`;
    const code = draft.code ?? "";
    const isSvg = isSvgCode(code);
    const previewCss = useMemo(
        () => buildPendantCss({ ...draft, id: previewId }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [previewId, draft.kind, draft.code],
    );
    // 边打边看：没保存的代码不进 blob 缓存，直接用 data: 地址
    const svgUrl = useMemo(() => {
        if (draft.kind !== "code" || !isSvg) return null;
        const text = /<svg[^>]*\sxmlns=/i.test(code) ? code.trim() : code.trim().replace(/<svg/i, "<svg xmlns=\"http://www.w3.org/2000/svg\"");
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    }, [draft.kind, isSvg, code]);
    const imageUrl = draft.kind === "code" ? svgUrl : image?.url;

    const chooseFile = (file: File | undefined) => {
        if (!file) return;
        setError("");
        if (file.size > PENDANT_MAX_BYTES) {
            setError(`图片要小于 3MB，这张有 ${(file.size / 1024 / 1024).toFixed(1)}MB`);
            return;
        }
        const blob = withImageType(file);
        const url = URL.createObjectURL(blob);
        const probe = new Image();
        probe.onload = () => setImage({ blob, url });
        probe.onerror = () => {
            URL.revokeObjectURL(url);
            setError("这张图片打不开，换一张试试");
        };
        probe.src = url;
    };

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // 拿不到也能拖，只是手指移出框外就不跟了
        }
    };
    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const from = dragRef.current;
        if (!from || from.id !== event.pointerId) return;
        const clamp = (value: number) => Math.round(Math.max(-150, Math.min(150, value)) * 10) / 10;
        const dx = ((event.clientX - from.x) / STAGE_AVATAR) * 100;
        const dy = ((event.clientY - from.y) / STAGE_AVATAR) * 100;
        dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        setDraft(current => ({ ...current, x: clamp(current.x + dx), y: clamp(current.y + dy) }));
    };
    const endDrag = () => { dragRef.current = null; };

    const ready = draft.kind === "code" ? !!code.trim() : !!(image || draft.assetId);

    const save = async () => {
        setSaving(true);
        setError("");
        const pendant = { ...draft, name: draft.name.trim() || initial.name };
        try {
            await saveAvatarPendant(pendant, pendant.kind === "image" ? image?.blob : undefined);
            onSaved(pendant);
        } catch {
            setError("保存失败，请重试");
            setSaving(false);
        }
    };

    return (
        <PageShell title={`${isNew ? "做" : "编辑"}${ownerName(initial.owner)}的挂件`} onBack={onClose}>
            {previewCss && <style dangerouslySetInnerHTML={{ __html: previewCss }} />}
            <div className="chat-decor-page">
                <div
                    className="chat-decor-preview"
                    data-slot="pendant"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                >
                    <DecorAvatar src={avatar} size={STAGE_AVATAR} pendant={{ ...draft, id: previewId }} imageUrl={imageUrl} />
                </div>
                <div className="ui-slider-row">
                    <span className="ui-slider-label">大小</span>
                    <input
                        type="range"
                        className="ui-slider"
                        min={0.3}
                        max={3}
                        step={0.05}
                        value={draft.scale}
                        aria-label="大小"
                        onChange={event => patch({ scale: Number(event.target.value) })}
                    />
                    <button type="button" className="chat-decor-center" disabled={draft.x === 0 && draft.y === 0} onClick={() => patch({ x: 0, y: 0 })}>居中</button>
                </div>
                <input className="ui-input" value={draft.name} maxLength={20} aria-label="名字" placeholder="名字" onChange={event => patch({ name: event.target.value })} />
                <div className="chat-decor-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={draft.kind === "image"} onClick={() => patch({ kind: "image" })}>传图</button>
                    <button type="button" role="tab" aria-selected={draft.kind === "code"} onClick={() => patch({ kind: "code" })}>写代码</button>
                </div>
                {draft.kind === "image" ? (
                    <>
                        <input
                            ref={fileRef}
                            type="file"
                            accept="image/*,.svg,.apng,.gif,.webp"
                            className="hidden"
                            onChange={(event) => {
                                chooseFile(event.target.files?.[0]);
                                event.target.value = "";
                            }}
                        />
                        <button type="button" className="ui-btn ui-btn-outline" onClick={() => fileRef.current?.click()}>
                            <ImagePlus size={16} /> {image || draft.assetId ? "换一张" : "上传"}
                        </button>
                    </>
                ) : (
                    <>
                        <textarea
                            className="ui-textarea font-mono ts-13 leading-relaxed"
                            style={{ minHeight: 220, resize: "vertical" }}
                            value={code}
                            aria-label="挂件的 CSS 或 SVG"
                            placeholder={".pendant {\n  border: 2px solid #ff9dbb;\n  border-radius: 50%;\n}\n\n或者直接贴 <svg>…</svg>"}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoCorrect="off"
                            onChange={event => patch({ code: event.target.value })}
                        />
                        <div className="flex gap-2">
                            <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => patch({ code: PENDANT_CSS_EXAMPLE })}>CSS 示例</button>
                            <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => patch({ code: PENDANT_SVG_EXAMPLE })}>SVG 示例</button>
                        </div>
                    </>
                )}
                {error && <span className="menu-desc text-[var(--c-danger)]">{error}</span>}
                <EditorFooter isNew={isNew} disabled={!ready} saving={saving} onDelete={() => setConfirmDelete(true)} onSave={() => void save()} />
            </div>
            {confirmDelete && (
                <ConfirmDialog
                    title={`删除「${initial.name}」？`}
                    message="戴着它的头像会变回原来的样子。"
                    confirmLabel="删除"
                    variant="danger"
                    onCancel={() => setConfirmDelete(false)}
                    onConfirm={() => {
                        void deleteDecorItem("pendant", initial.id);
                        onClose();
                    }}
                />
            )}
        </PageShell>
    );
}
