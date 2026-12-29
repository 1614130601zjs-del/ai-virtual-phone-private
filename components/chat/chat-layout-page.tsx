"use client";

import { useState } from "react";
import { PageShell } from "@/components/ui/page-shell";
import type { ChatLayoutConfig } from "@/lib/chat-storage";

type Props = {
    value?: ChatLayoutConfig;
    userAvatar?: string | null;
    charAvatar?: string | null;
    userName?: string;
    charName?: string;
    onBack: () => void;
    onSave: (value: ChatLayoutConfig) => void;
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

export function ChatLayoutPage({ value, userAvatar, charAvatar, userName = "You", charName = "Character", onBack, onSave }: Props) {
    const [layout, setLayout] = useState<ChatLayoutConfig>({ ...DEFAULT_LAYOUT, ...value });
    const patch = (updates: Partial<ChatLayoutConfig>) => setLayout(current => ({ ...current, ...updates }));
    const avatar = (size: number, letter: string, side: "user" | "char", src?: string | null) => (
        <div
            className="shrink-0 rounded-full flex items-center justify-center text-[var(--c-text)]"
            style={{
                width: size, height: size, fontSize: Math.max(12, size * 0.38),
                background: side === "user" ? "var(--c-input)" : "var(--c-card-border)",
                border: "1px solid var(--c-card-border)",
            }}
        >{src ? <img src={src} alt="" className="w-full h-full object-cover rounded-full" /> : letter}</div>
    );

    return (
        <PageShell title="聊天布局与位置" onBack={onBack} className="absolute inset-0 z-[10000]">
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

                <div className="flex gap-2">
                    <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setLayout({ ...DEFAULT_LAYOUT })}>恢复默认</button>
                    <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={() => onSave(layout)}>保存布局</button>
                </div>
            </div>
        </PageShell>
    );
}
