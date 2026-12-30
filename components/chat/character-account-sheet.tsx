"use client";

import { useState } from "react";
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

export function CharacterAccountSheet({ character, activeAccountId, onSelect, onSave, userBlocked, onToggleUserBlock, onClose }: Props) {
  const accounts = character.alternateAccounts || [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [persona, setPersona] = useState("");
  const [personality, setPersonality] = useState("");
  const [profile, setProfile] = useState("");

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

  return (
    <BottomSheet title={`${character.name} · 账号管理`} onClose={onClose}>
      <div style={{ display: "grid", gap: 12, padding: "4px 2px 20px" }}>
        <button type="button" className="chat-speaker-option" onClick={() => onSelect(undefined)} data-active={!activeAccountId ? "" : undefined}>
          <span className="chat-speaker-avatar">{character.avatar ? <img src={character.avatar} alt="" /> : "主"}</span>
          <span className="chat-speaker-name">{character.name}（主号）</span>
          {!activeAccountId ? <span>当前</span> : null}
        </button>
        {accounts.map(account => (
          <div key={account.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="chat-speaker-option" style={{ flex: 1 }} onClick={() => onSelect(account.id)} data-active={activeAccountId === account.id ? "" : undefined}>
              <span className="chat-speaker-avatar">{account.avatar ? <img src={account.avatar} alt="" /> : "小"}</span>
              <span className="chat-speaker-name">{account.name}</span>
              {activeAccountId === account.id ? <span>当前</span> : null}
            </button>
            <button type="button" onClick={() => startEdit(account)} aria-label={`编辑${account.name}`}>编辑</button>
            <button type="button" onClick={() => remove(account.id)} aria-label={`删除${account.name}`}>删除</button>
          </div>
        ))}
        {editingId ? (
          <div style={{ display: "grid", gap: 8, paddingTop: 8 }}>
            <strong>{accounts.some(item => item.id === editingId) ? "编辑小号" : "添加小号"}</strong>
            <input value={name} onChange={event => setName(event.target.value)} placeholder="账号昵称" />
            <input value={avatar} onChange={event => setAvatar(event.target.value)} placeholder="头像 URL（可留空）" />
            <input value={profile} onChange={event => setProfile(event.target.value)} placeholder="对外简介（可留空）" />
            <textarea value={persona} onChange={event => setPersona(event.target.value)} placeholder="小号人设（留空则继承主号）" rows={4} />
            <textarea value={personality} onChange={event => setPersonality(event.target.value)} placeholder="说话风格 / 性格（留空则继承主号）" rows={3} />
            <button type="button" onClick={save} disabled={!name.trim()}>保存账号</button>
            <button type="button" onClick={() => setEditingId(null)}>取消编辑</button>
          </div>
        ) : (
          <button type="button" onClick={() => startEdit()}>＋ 添加角色小号</button>
        )}
        <button type="button" onClick={onToggleUserBlock}>{userBlocked ? "取消拉黑当前角色账号" : "拉黑当前角色账号"}</button>\n        <p style={{ margin: 0, fontSize: 12, opacity: 0.65 }}>小号继承主角色的 API、世界书和聊天关系配置；昵称、头像、人设与说话风格独立。</p>
      </div>
    </BottomSheet>
  );
}
