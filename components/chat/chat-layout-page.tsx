"use client";

import { useState } from "react";
import { loadChatAppSettings, saveChatAppSettings, type ChatLayoutConfig } from "@/lib/chat-storage";

type Props = {
    value?: ChatLayoutConfig;
    userAvatar?: string | null;
    charAvatar?: string | null;
    userName?: string;
    charName?: string;
    onBack: () => void;
    onSave: (value: ChatLayoutConfig, css: string) => void;
    customCSS?: string;
    embedded?: boolean;
    saveLabel?: string;
};

const DEFAULT_LAYOUT: ChatLayoutConfig = {
    userAvatarSize: 40,
    charAvatarSize: 40,
    avatarGap: 12,
    bubbleMaxWidth: 70,
    messageSpacing: 12,
    showNames: false,
    nameFontSize: 11,
};

function RangeControl({ label, value, min, max, unit, onChange }: {
    label: string; value: number; min: number; max: number; unit: string; onChange: (value: number) => void;
}) {
    return (
        <label className="block py-3">
            <div className="flex items-center justify-between mb-2">
                <span className="ts-13 text-[var(--c-text)]">{label}</span>
                <span className="ts-12 text-[var(--c-text-muted)] tabular-nums">{value}{unit}</span>
            </div>
            <input
                type="range" min={min} max={max} value={value}
                onChange={event => onChange(Number(event.target.value))}
                className="w-full accent-[var(--c-icon-active)]"
            />
        </label>
    );
}

export function ChatLayoutPage({ value, customCSS = "", embedded = false, saveLabel = "保存全局样式", userAvatar, charAvatar, userName = "You", charName = "Character", onBack, onSave }: Props) {
    const [layout, setLayout] = useState<ChatLayoutConfig>({ ...DEFAULT_LAYOUT, ...value, manualFields: value?.manualFields || [] });
    const [css, setCss] = useState(customCSS);
    const [avatarRadiusPercent, setAvatarRadiusPercent] = useState<number | null>(() => {
        const saved = loadChatAppSettings().avatarRadiusPercent;
        return typeof saved === "number" && Number.isFinite(saved) ? Math.max(0, Math.min(50, saved)) : null;
    });
    const updateAvatarRadius = (value: number | null) => {
        setAvatarRadiusPercent(value);
        const settings = loadChatAppSettings();
        saveChatAppSettings({ ...settings, avatarRadiusPercent: value === null ? undefined : value });
    };
    const patch = (updates: Partial<ChatLayoutConfig>) => setLayout(current => ({
        ...current, ...updates,
        manualFields: [...new Set([...(current.manualFields || []), ...Object.keys(updates)])],
    }));
    const resetNative = () => setLayout({ ...DEFAULT_LAYOUT, manualFields: ["userAvatarSize", "charAvatarSize", "avatarGap", "bubbleMaxWidth", "messageSpacing", "showNames", "nameFontSize"] });
    const avatar = (size: number, letter: string, side: "user" | "char", src?: string | null) => (
        <div
            className="shrink-0 rounded-full flex items-center justify-center text-[var(--c-text)]"
            style={{
                width: size, height: size, fontSize: Math.max(12, size * 0.38),
                background: side === "user" ? "var(--c-input)" : "var(--c-card-border)",
                border: "1px solid var(--c-card-border)",
                borderRadius: `${avatarRadiusPercent ?? 50}%`,
            }}
        >{src ? <img src={src} alt="" className="w-full h-full object-cover rounded-full" style={{ borderRadius: `${avatarRadiusPercent ?? 50}%` }} /> : letter}</div>
    );

    return (
        <div className={embedded ? "space-y-4" : "absolute inset-0 z-[10000] overflow-y-auto bg-[var(--c-page-body-bg)]"}>
        {!embedded && <div className="px-4 pt-3"><button type="button" className="ui-btn ui-btn-outline" onClick={onBack}>返回</button></div>}
        <div>
            <div className="px-4 pb-8 space-y-4">
                <section className="rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card-bg)] p-3">
                    <div className="flex items-center justify-between mb-3">
                        <div>
                            <div className="ts-14 font-semibold text-[var(--c-text)]">实时排版预览</div>
                            <div className="ts-11 text-[var(--c-text-muted)] mt-1">拖动下方参数，观察两侧消息布局</div>
                        </div>
                        <span className="ts-10 text-[var(--c-text-muted)]">预览</span>
                    </div>
                    <div className="rounded-xl p-3 space-y-3" style={{ background: "var(--c-page-body-bg)" }}>
                        <div className="flex items-start justify-start" style={{ gap: layout.avatarGap, marginBottom: layout.messageSpacing }}>
                            {avatar(layout.charAvatarSize, "C", "char", charAvatar)}
                            <div className="min-w-0" style={{ maxWidth: layout.bubbleMaxWidth + "%" }}>
                                {layout.showNames && <div className="mb-1 text-[var(--c-text-muted)]" style={{ fontSize: layout.nameFontSize }}>{charName}</div>}
                                <div className="rounded-2xl rounded-tl-sm px-3 py-2 text-[var(--c-text)] text-sm" style={{ background: "var(--c-card-bg)", border: "1px solid var(--c-card-border)" }}>
                                    这边是角色发送的消息预览。
                                </div>
                            </div>
                        </div>
                        <div className="flex items-start justify-end" style={{ gap: layout.avatarGap }}>
                            <div className="min-w-0 flex flex-col items-end" style={{ maxWidth: layout.bubbleMaxWidth + "%" }}>
                                {layout.showNames && <div className="mb-1 text-[var(--c-text-muted)]" style={{ fontSize: layout.nameFontSize }}>{userName}</div>}
                                <div className="rounded-2xl rounded-tr-sm px-3 py-2 text-sm" style={{ background: "var(--c-input)", color: "var(--c-text)", border: "1px solid var(--c-card-border)" }}>
                                    这边是自己的消息预览。
                                </div>
                            </div>
                            {avatar(layout.userAvatarSize, "U", "user", userAvatar)}
                        </div>
                    </div>
                </section>

                <section className="rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card-bg)] px-4">
                    <div className="py-3 border-b border-[var(--c-card-border)]">
                        <div className="ts-14 font-semibold text-[var(--c-text)]">头像与气泡</div>
                        <div className="ts-11 text-[var(--c-text-muted)] mt-1">分别调整 User 和 Char，不会修改头像框作品本身</div>
                    </div>
                    <RangeControl label="User 头像大小" value={layout.userAvatarSize} min={24} max={72} unit=" px" onChange={userAvatarSize => patch({ userAvatarSize })} />
                    <RangeControl label="Char 头像大小" value={layout.charAvatarSize} min={24} max={72} unit=" px" onChange={charAvatarSize => patch({ charAvatarSize })} />
                    <RangeControl label="头像与气泡距离" value={layout.avatarGap} min={0} max={32} unit=" px" onChange={avatarGap => patch({ avatarGap })} />
                    <RangeControl label="气泡最大宽度" value={layout.bubbleMaxWidth} min={45} max={95} unit="%" onChange={bubbleMaxWidth => patch({ bubbleMaxWidth })} />
                </section>

                <section className="rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card-bg)] px-4">
                    <div className="py-3 border-b border-[var(--c-card-border)]">
                        <div className="ts-14 font-semibold text-[var(--c-text)]">全局头像圆角</div>
                        <div className="ts-11 text-[var(--c-text-muted)] mt-1">统一调整主页、联系人、聊天列表、消息气泡与群聊头像；不修改头像图片本身。</div>
                    </div>
                    <label className="block py-3">
                        <div className="flex items-center justify-between mb-2">
                            <span className="ts-13 text-[var(--c-text)]">方形 — 圆形</span>
                            <span className="ts-12 text-[var(--c-text-muted)] tabular-nums">{avatarRadiusPercent === null ? "原样式" : `${avatarRadiusPercent}%`}</span>
                        </div>
                        <input type="range" min={0} max={50} step={1} value={avatarRadiusPercent ?? 50}
                            onChange={event => updateAvatarRadius(Number(event.target.value))}
                            className="w-full accent-[var(--c-icon-active)]" aria-label="全局头像圆角" />
                        <div className="flex justify-between ts-11 text-[var(--c-text-muted)] mt-1"><span>方形</span><span>圆形</span></div>
                    </label>
                    <div className="flex items-center justify-between pb-3">
                        <span className="ts-11 text-[var(--c-text-muted)]">预览会即时更新，设置自动保存</span>
                        <button type="button" className="ts-12 text-[var(--c-text-muted)]" onClick={() => updateAvatarRadius(null)}>恢复各处原样式</button>
                    </div>
                </section>

                <section className="rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card-bg)] px-4">
                    <div className="py-3 border-b border-[var(--c-card-border)]">
                        <div className="ts-14 font-semibold text-[var(--c-text)]">消息排布</div>
                    </div>
                    <RangeControl label="消息上下间距" value={layout.messageSpacing} min={0} max={32} unit=" px" onChange={messageSpacing => patch({ messageSpacing })} />
                    <div className="flex items-center justify-between py-3">
                        <div>
                            <div className="ts-13 text-[var(--c-text)]">显示发送者昵称</div>
                            <div className="ts-11 text-[var(--c-text-muted)] mt-1">在每条消息气泡上方显示名字</div>
                        </div>
                        <input type="checkbox" checked={layout.showNames} onChange={event => patch({ showNames: event.target.checked })} className="w-5 h-5 accent-[var(--c-icon-active)]" />
                    </div>
                    {layout.showNames && (
                        <RangeControl label="昵称字号" value={layout.nameFontSize} min={9} max={18} unit=" px" onChange={nameFontSize => patch({ nameFontSize })} />
                    )}
                </section>

                <section className="rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card-bg)] p-4 space-y-3">
                    <div><div className="ts-14 font-semibold text-[var(--c-text)]">导入聊天 CSS 皮肤</div><div className="ts-11 text-[var(--c-text-muted)] mt-1">CSS 与原生控件相互覆盖；每项以最后一次操作为准。</div></div>
                    <label className="ui-btn ui-btn-outline inline-flex items-center justify-center w-full">
                        选择 CSS 文件
                        <input type="file" accept=".css,text/css" className="hidden" onChange={async event => {
                            const file = event.target.files?.[0]; if (!file) return;
                            setCss(await file.text());
                            setLayout(current => ({ ...current, manualFields: [] }));
                            event.target.value = "";
                        }} />
                    </label>
                    <textarea className="ui-textarea font-mono ts-11 leading-relaxed w-full" rows={7} value={css} onChange={event => {
                        setCss(event.target.value);
                        setLayout(current => ({ ...current, manualFields: [] }));
                    }} placeholder="也可以直接粘贴 CSS…" />
                    <div className="flex items-center justify-between">
                        <span className="ts-11 text-[var(--c-text-muted)]">{css ? "已载入 CSS" : "尚未导入 CSS"}</span>
                        {css && <button type="button" className="ts-12 text-[var(--c-danger)]" onClick={() => { setCss(""); setLayout(current => ({ ...current, manualFields: [] })); }}>移除 CSS</button>}
                    </div>
                </section>
                <div className="flex gap-2">
                    <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={resetNative}>恢复原生默认</button>
                    <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={() => onSave(layout, css)}>{saveLabel}</button>
                </div>
            </div>
        </div>
        </div>
    );
}
