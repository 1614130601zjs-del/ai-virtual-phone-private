"use client";

import { useRef, useState } from "react";
import { AvatarCropDialog } from "@/components/chat/avatar-crop-dialog";
import { BottomSheet } from "@/components/ui/modal";
import type { Character, CharacterAccount } from "@/lib/character-types";

type Props = {
  character: Character;
  activeAccountId?: string;
  onSelect: (accountId?: string) => void;
  onSave: (accounts: CharacterAccount[]) => void;
  userBlocked: boolean;
  onToggleUserBlock: () => void;
  onClose: () => void;
};

const newId = () => `char_account_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(new Error("图片读取失败")); reader.readAsDataURL(blob); });

const actionButtonStyle = {
  border: "1px solid var(--c-border, rgba(30, 41, 59, .12))",
  borderRadius: 12,
  minWidth: 38,
  height: 36,
  padding: "0 10px",
  background: "var(--c-card-bg, rgba(255,255,255,.72))",
  color: "var(--c-text-secondary, #64748b)",
  fontSize: 12,
  fontWeight: 600,
};

export function CharacterAccountSheet({ character, activeAccountId, onSelect, onSave, userBlocked, onToggleUserBlock, onClose }: Props) {
  const accounts = character.alternateAccounts || [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [persona, setPersona] = useState("");
  const [personality, setPersonality] = useState("");
  const [profile, setProfile] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const startEdit = (account?: CharacterAccount) => {
    setEditingId(account?.id || newId());
    setName(account?.name || "");
    setAvatar(account?.avatar || "");
    setPersona(account?.persona || "");
    setPersonality(account?.personality || "");
    setProfile(account?.profile || "");
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next: CharacterAccount = {
      id: editingId || newId(),
      name: trimmed,
      avatar: avatar.trim() || null,
      persona: persona.trim(),
      personality: personality.trim() || undefined,
      profile: profile.trim() || undefined,
      createdAt: accounts.find(item => item.id === editingId)?.createdAt || new Date().toISOString(),
    };
    const updated = accounts.some(item => item.id === next.id)
      ? accounts.map(item => item.id === next.id ? next : item)
      : [...accounts, next];
    onSave(updated);
    setEditingId(null);
  };

  const remove = (id: string) => {
    const updated = accounts.filter(item => item.id !== id);
    onSave(updated);
    if (activeAccountId === id) onSelect(undefined);
    if (editingId === id) setEditingId(null);
  };

  const fieldStyle = {
    width: "100%",
    minHeight: 42,
    boxSizing: "border-box" as const,
    border: "1px solid var(--c-border, rgba(30,41,59,.12))",
    borderRadius: 12,
    padding: "10px 12px",
    background: "var(--c-input-bg, rgba(255,255,255,.72))",
    color: "var(--c-text-title, #293241)",
    fontSize: 14,
    outline: "none",
  };

  const renderAccount = (account?: CharacterAccount) => {
    const isMain = !account;
    const active = isMain ? !activeAccountId : activeAccountId === account.id;
    const label = isMain ? character.name : account.name;
    const image = isMain ? character.avatar : account.avatar;
    return (
      <div key={account?.id || "main"} style={{
        display: "flex", alignItems: "center", gap: 10, padding: "11px 12px",
        borderRadius: 16, border: active ? "1px solid var(--c-accent, #64748b)" : "1px solid var(--c-border, rgba(30,41,59,.10))",
        background: active ? "var(--c-card-active-bg, rgba(100,116,139,.09))" : "var(--c-card-bg, rgba(255,255,255,.62))",
        boxShadow: active ? "0 4px 14px rgba(15,23,42,.045)" : "none",
      }}>
        <button type="button" onClick={() => onSelect(account?.id)} aria-label={`切换到${label}`} style={{
          display: "flex", flex: 1, minWidth: 0, alignItems: "center", gap: 12,
          border: 0, padding: 0, background: "transparent", color: "inherit", textAlign: "left",
        }}>
          <span style={{
            width: 46, height: 46, flex: "0 0 46px", overflow: "hidden", borderRadius: 15,
            display: "grid", placeItems: "center", background: "var(--c-page-body-bg, #eef0f3)",
            color: "var(--c-text-secondary, #64748b)", fontSize: 16, fontWeight: 700,
          }}>
            {image ? <img src={image} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (isMain ? "主" : "小")}
          </span>
          <span style={{ display: "grid", gap: 4, minWidth: 0 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, color: "var(--c-text-title, #293241)", fontSize: 15, fontWeight: 650 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
              <span style={{ flex: "0 0 auto", fontSize: 10, fontWeight: 600, color: "var(--c-text-secondary, #7b8491)", background: "var(--c-page-body-bg, #f1f3f5)", borderRadius: 6, padding: "3px 6px" }}>{isMain ? "主号" : "小号"}</span>
            </span>
            <span style={{ color: "var(--c-text-secondary, #8a929d)", fontSize: 11 }}>{isMain ? "角色默认账号" : "独立昵称与人设"}</span>
          </span>
        </button>
        {active ? (
          <span style={{ flex: "0 0 auto", borderRadius: 999, padding: "5px 9px", background: "var(--c-accent-soft, rgba(100,116,139,.13))", color: "var(--c-text-title, #475569)", fontSize: 11, fontWeight: 650 }}>当前使用</span>
        ) : (
          <span style={{ flex: "0 0 auto", color: "var(--c-text-tertiary, #a0a7b1)", fontSize: 11 }}>切换</span>
        )}
        {account ? (
          <div style={{ display: "flex", gap: 5 }}>
            <button type="button" style={actionButtonStyle} onClick={() => startEdit(account)} aria-label={`编辑${account.name}`}>编辑</button>
            <button type="button" style={{ ...actionButtonStyle, minWidth: 38, padding: "0 8px", color: "var(--c-danger, #b45353)" }} onClick={() => remove(account.id)} aria-label={`删除${account.name}`}>删除</button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
    <BottomSheet title={`${character.name} · 账号管理`} onClose={onClose}>
      <div style={{ display: "grid", gap: 14, padding: "2px 2px 22px" }}>
        <div style={{ display: "grid", gap: 5, padding: "2px 2px 4px" }}>
          <div style={{ color: "var(--c-text-title, #293241)", fontSize: 15, fontWeight: 700 }}>角色账号</div>
          <div style={{ color: "var(--c-text-secondary, #89919d)", fontSize: 12, lineHeight: 1.55 }}>切换当前角色在这段聊天中使用的身份</div>
        </div>
        <div style={{ display: "grid", gap: 9 }}>
          {renderAccount()}
          {accounts.map(account => renderAccount(account))}
        </div>

        {editingId ? (
          <section style={{ display: "grid", gap: 11, padding: 14, borderRadius: 18, border: "1px solid var(--c-border, rgba(30,41,59,.12))", background: "var(--c-card-bg, rgba(255,255,255,.58))" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <strong style={{ color: "var(--c-text-title, #293241)", fontSize: 15 }}>{accounts.some(item => item.id === editingId) ? "编辑角色小号" : "创建角色小号"}</strong>
              <span style={{ color: "var(--c-text-secondary, #9299a3)", fontSize: 11 }}>信息可随时修改</span>
            </div>
            <input style={fieldStyle} value={name} onChange={event => setName(event.target.value)} placeholder="账号昵称（必填）" />
            <div style={{ display: "grid", gap: 8 }}><div style={{ display: "flex", alignItems: "center", gap: 10 }}>{avatar ? <img src={avatar} alt="头像预览" style={{ width: 52, height: 52, borderRadius: 14, objectFit: "cover" }} /> : <span style={{ width: 52, height: 52, borderRadius: 14, display: "grid", placeItems: "center", background: "var(--c-page-body-bg, #eef0f3)", color: "var(--c-text-secondary, #64748b)", fontSize: 12 }}>头像</span>}<button type="button" onClick={() => fileInputRef.current?.click()} style={actionButtonStyle}>上传并裁剪</button></div><input ref={fileInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={event => { const file = event.target.files?.[0]; if (file) setCropFile(file); event.target.value = ""; }} /><input style={fieldStyle} value={avatar} onChange={event => setAvatar(event.target.value)} placeholder="或粘贴头像 URL（可留空）" /></div>
            <input style={fieldStyle} value={profile} onChange={event => setProfile(event.target.value)} placeholder="对外简介（可留空）" />
            <textarea style={{ ...fieldStyle, minHeight: 88, resize: "vertical" }} value={persona} onChange={event => setPersona(event.target.value)} placeholder="小号人设（留空则继承主号）" rows={4} />
            <textarea style={{ ...fieldStyle, minHeight: 72, resize: "vertical" }} value={personality} onChange={event => setPersonality(event.target.value)} placeholder="说话风格 / 性格（留空则继承主号）" rows={3} />
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setEditingId(null)} style={{ ...actionButtonStyle, flex: 1, height: 42 }}>取消</button>
              <button type="button" onClick={save} disabled={!name.trim()} style={{
                flex: 1, height: 42, border: 0, borderRadius: 12, background: "var(--c-text-title, #293241)",
                color: "#fff", fontSize: 13, fontWeight: 700, opacity: name.trim() ? 1 : .45,
              }}>保存账号</button>
            </div>
          </section>
        ) : (
          <button type="button" onClick={() => startEdit()} style={{
            width: "100%", minHeight: 48, display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            border: "1px dashed var(--c-border, rgba(100,116,139,.35))", borderRadius: 15,
            background: "transparent", color: "var(--c-text-title, #475569)", fontSize: 13, fontWeight: 650,
          }}>
            <span style={{ fontSize: 18, lineHeight: 1 }}>＋</span> 添加角色小号
          </button>
        )}

        <div style={{ display: "grid", gap: 9, padding: "12px 13px", borderRadius: 15, background: "var(--c-page-body-bg, rgba(100,116,139,.07))" }}>
          <div style={{ color: "var(--c-text-title, #475569)", fontSize: 12, fontWeight: 650 }}>账号继承规则</div>
          <p style={{ margin: 0, color: "var(--c-text-secondary, #858e9a)", fontSize: 11, lineHeight: 1.65 }}>
            小号继承主角色的 API、世界书和聊天关系配置；昵称、头像、人设与说话风格独立。
          </p>
          <button type="button" onClick={onToggleUserBlock} style={{
            justifySelf: "start", border: "1px solid var(--c-border, rgba(30,41,59,.12))", borderRadius: 10,
            padding: "8px 11px", background: "var(--c-card-bg, rgba(255,255,255,.5))",
            color: userBlocked ? "var(--c-text-secondary, #64748b)" : "var(--c-danger, #b45353)",
            fontSize: 11, fontWeight: 600,
          }}>{userBlocked ? "取消拉黑当前角色账号" : "拉黑当前角色账号"}</button>
        </div>
      </div>
    </BottomSheet>
    {cropFile && editingId ? <AvatarCropDialog title="裁剪角色小号头像" currentUrl={avatar || null} canReset={false} initialFile={cropFile} onSave={async blob => { setAvatar(await blobToDataUrl(blob)); setCropFile(null); }} onClose={() => setCropFile(null)} /> : null}
    </>
  );
}
