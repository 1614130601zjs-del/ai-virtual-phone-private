"use client";

import { useMemo, useState } from "react";
import { Check, Camera, Pencil, UserRound, X } from "lucide-react";
import { AvatarCropDialog } from "./avatar-crop-dialog";
import type { UserIdentity } from "@/components/settings/user-identity";
import { loadUserIdentities, saveUserIdentities, loadBindingConfig, saveBindingConfig } from "@/lib/settings-storage";

type Props = {
    currentIdentityId?: string;
    onClose: () => void;
    onChanged: (identity: UserIdentity) => void;
};

export function UserIdentitySwitcherSheet({ currentIdentityId, onClose, onChanged }: Props) {
    const [identities, setIdentities] = useState<UserIdentity[]>(() => loadUserIdentities());
    const [selectedId, setSelectedId] = useState(currentIdentityId || identities[0]?.id || "");
    const [editing, setEditing] = useState(false);
    const selected = useMemo(() => identities.find(item => item.id === selectedId) || identities[0] || null, [identities, selectedId]);
    const [draft, setDraft] = useState<Partial<UserIdentity>>({});
    const [avatarFile, setAvatarFile] = useState<File | null>(null);

    const switchTo = (identity: UserIdentity) => {
        const config = loadBindingConfig();
        config.globalDefaults = {
            ...config.globalDefaults,
            userIdentityId: identity.id,
            userIdentityIds: undefined,
        };
        saveBindingConfig(config);
        window.dispatchEvent(new CustomEvent("user-identity-changed", { detail: { identityId: identity.id } }));
        onChanged(identity);
        onClose();
    };

    const beginEdit = (identity: UserIdentity) => {
        setSelectedId(identity.id);
        setDraft({
            name: identity.name || "",
            bio: identity.bio || "",
            gender: identity.gender || "保密",
            age: identity.age || "",
            occupation: identity.occupation || "",
            customSettings: identity.customSettings || "",
        });
        setEditing(true);
    };

    const saveEdit = () => {
        if (!selected) return;
        const updated = { ...selected, ...draft, name: String(draft.name || "").trim() || "未命名用户" };
        const next = identities.map(item => item.id === selected.id ? updated : item);
        saveUserIdentities(next);
        setIdentities(next);
        setEditing(false);
        setDraft({});
        if (updated.id === currentIdentityId) {
            window.dispatchEvent(new CustomEvent("user-identity-changed", { detail: { identityId: updated.id } }));
            onChanged(updated);
        } else {
            window.dispatchEvent(new CustomEvent("user-identities-updated"));
        }
    };

    const fieldClass = "w-full rounded-xl border border-[var(--c-card-border)] bg-[var(--c-input)] px-3 py-2.5 text-sm text-[var(--c-text-title)] outline-none";
    const labelClass = "mb-1 block text-xs text-[var(--c-icon)]";

    return (
        <>
        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" role="dialog" aria-modal="true" aria-label="User 身份" onClick={onClose}>
            <div className="modal-dialog w-full max-w-none" onClick={event => event.stopPropagation()} style={{ width: "min(560px, calc(100vw - 32px))", maxHeight: "86dvh", overflowY: "auto" }}>
                <div className="flex items-center justify-between mb-3">
                    <div className="font-semibold text-[var(--c-text-title)]">当前 User</div>
                    <button type="button" className="ui-bare-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
                </div>
                {!editing ? (
                    <>
                        <div className="flex flex-col gap-2">
                            {identities.map(identity => {
                                const active = identity.id === currentIdentityId;
                                return (
                                    <div key={identity.id} className="flex items-center gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: active ? "var(--c-accent)" : "var(--c-card-border)", background: active ? "var(--c-card-active-bg, var(--c-card))" : "var(--c-card)" }}>
                                        <button type="button" onClick={() => switchTo(identity)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                                            <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--c-input)]">
                                                {identity.avatarUrl ? <img src={identity.avatarUrl} alt="" className="h-full w-full object-cover" /> : <UserRound size={19} className="text-[var(--c-icon)]" />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm font-semibold text-[var(--c-text-title)]">{identity.name || "未命名用户"}</span>
                                                <span className="block text-[11px] text-[var(--c-icon)]">{active ? "正在使用" : "切换为当前 User"}</span>
                                            </span>
                                            {active && <Check size={17} className="shrink-0 text-[var(--c-success)]" />}
                                        </button>
                                        <button type="button" className="ui-bare-btn shrink-0" onClick={() => beginEdit(identity)} aria-label={`编辑${identity.name}`}><Pencil size={16} /></button>
                                    </div>
                                );
                            })}
                        </div>
                        <p className="mt-3 text-[11px] leading-relaxed text-[var(--c-icon)]">切换后，消息首页和联系人页的「当前」筛选会同步切换；聊天记录不会移动或合并。</p>
                    </>
                ) : (
                    <div className="flex flex-col gap-3">
                        <div className="text-sm font-medium text-[var(--c-text-title)]">编辑 {selected?.name || "User"}</div>
                        <label className="flex items-center gap-3 rounded-xl border border-[var(--c-card-border)] p-3">
                            <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--c-input)]">
                                {selected?.avatarUrl ? <img src={selected.avatarUrl} alt="" className="h-full w-full object-cover" /> : <UserRound size={22} className="text-[var(--c-icon)]" />}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-[var(--c-text-title)]">头像</span>
                                <span className="block text-[11px] text-[var(--c-icon)]">更换当前身份头像</span>
                            </span>
                            <span className="flex items-center gap-1 text-xs text-[var(--c-text)]"><Camera size={15} />选择</span>
                            <input type="file" accept="image/*" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) setAvatarFile(file); event.currentTarget.value = ""; }} />
                        </label>
                        <label><span className={labelClass}>名称</span><input className={fieldClass} value={String(draft.name ?? "")} onChange={event => setDraft(value => ({ ...value, name: event.target.value }))} /></label>
                        <label><span className={labelClass}>简介</span><textarea className={fieldClass} rows={2} value={String(draft.bio ?? "")} onChange={event => setDraft(value => ({ ...value, bio: event.target.value }))} /></label>
                        <div className="grid grid-cols-2 gap-2">
                            <label><span className={labelClass}>性别</span><input className={fieldClass} value={String(draft.gender ?? "")} onChange={event => setDraft(value => ({ ...value, gender: event.target.value }))} /></label>
                            <label><span className={labelClass}>年龄</span><input className={fieldClass} value={String(draft.age ?? "")} onChange={event => setDraft(value => ({ ...value, age: event.target.value }))} /></label>
                        </div>
                        <label><span className={labelClass}>职业</span><input className={fieldClass} value={String(draft.occupation ?? "")} onChange={event => setDraft(value => ({ ...value, occupation: event.target.value }))} /></label>
                        <label><span className={labelClass}>补充设定</span><textarea className={fieldClass} rows={4} value={String(draft.customSettings ?? "")} onChange={event => setDraft(value => ({ ...value, customSettings: event.target.value }))} /></label>
                        <div className="flex gap-2">
                            <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={() => setEditing(false)}>返回</button>
                            <button type="button" className="ui-btn ui-btn-success flex-1" onClick={saveEdit}>保存设定</button>
                        </div>
                    </div>
                )}
            </div>
        </div>
            {avatarFile && selected && (
                <AvatarCropDialog
                    title={`编辑 ${selected.name} 的头像`}
                    currentUrl={selected.avatarUrl || null}
                    canReset={false}
                    initialFile={avatarFile}
                    onClose={() => setAvatarFile(null)}
                    onSave={async blob => {
                        const avatarUrl = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(String(reader.result || ""));
                            reader.onerror = () => reject(new Error("头像读取失败"));
                            reader.readAsDataURL(blob);
                        });
                        const updated = { ...selected, avatarUrl };
                        const next = identities.map(item => item.id === selected.id ? updated : item);
                        saveUserIdentities(next);
                        setIdentities(next);
                        if (updated.id === currentIdentityId) {
                            window.dispatchEvent(new CustomEvent("user-identity-changed", { detail: { identityId: updated.id } }));
                            onChanged(updated);
                        } else {
                            window.dispatchEvent(new CustomEvent("user-identities-updated"));
                        }
                        setAvatarFile(null);
                    }}
                />
            )}
        </>
    );
}
