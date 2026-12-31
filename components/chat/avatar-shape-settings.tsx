"use client";

import { useEffect, useState } from "react";
import { loadChatAppSettings, saveChatAppSettings } from "@/lib/chat-storage";

const DEFAULT_AVATAR_RADIUS = 50;

export function AvatarShapeSettings() {
    const [radius, setRadius] = useState(DEFAULT_AVATAR_RADIUS);

    useEffect(() => {
        const stored = loadChatAppSettings().avatarRadius;
        const next = typeof stored === "number" && Number.isFinite(stored)
            ? Math.max(0, Math.min(50, stored))
            : DEFAULT_AVATAR_RADIUS;
        setRadius(next);
        document.documentElement.style.setProperty("--float-avatar-radius", `${next}%`);
    }, []);

    const updateRadius = (value: number) => {
        const next = Math.max(0, Math.min(50, Math.round(value)));
        setRadius(next);
        document.documentElement.style.setProperty("--float-avatar-radius", `${next}%`);
        saveChatAppSettings({ ...loadChatAppSettings(), avatarRadius: next });
    };

    return (
        <section className="rounded-2xl border p-4 flex flex-col gap-3" style={{ borderColor: "var(--c-card-border)", background: "var(--c-card)" }}>
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="text-sm font-semibold" style={{ color: "var(--c-text-title)" }}>全局头像方圆</div>
                    <div className="text-xs mt-1" style={{ color: "var(--c-text-muted)" }}>统一调整主页、联系人与聊天中的头像外观</div>
                </div>
                <div className="text-xs tabular-nums shrink-0" style={{ color: "var(--c-text-muted)" }}>{radius}%</div>
            </div>
            <div className="flex items-center justify-between px-2">
                <div className="h-12 w-12 overflow-hidden flex items-center justify-center text-xs font-semibold" style={{ borderRadius: `${radius}%`, background: "var(--c-input)", color: "var(--c-text)" }}>U</div>
                <div className="h-12 w-12 overflow-hidden flex items-center justify-center text-xs font-semibold" style={{ borderRadius: `${radius}%`, background: "var(--c-card-border)", color: "var(--c-text)" }}>C</div>
            </div>
            <div className="flex items-center gap-3">
                <span className="text-xs shrink-0" style={{ color: "var(--c-text-muted)" }}>方形</span>
                <input
                    aria-label="全局头像方圆"
                    type="range"
                    min={0}
                    max={50}
                    step={1}
                    value={radius}
                    onChange={event => updateRadius(Number(event.target.value))}
                    className="flex-1 accent-[var(--c-icon-active)]"
                />
                <span className="text-xs shrink-0" style={{ color: "var(--c-text-muted)" }}>圆形</span>
            </div>
        </section>
    );
}
