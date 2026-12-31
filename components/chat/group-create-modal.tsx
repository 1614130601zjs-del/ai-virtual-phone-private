"use client";

import { useState } from "react";
import { loadChatContacts, getChatLineSessions, createOrGetSession, type GroupMemberIdentity } from "@/lib/chat-storage";
import { loadCharacters } from "@/lib/character-storage";
import { loadUserIdentities, resolveUserIdentity } from "@/lib/settings-storage";
import { Character } from "@/lib/character-types";
import { Input } from "@/components/ui/form";
import { ChatFallbackAvatar } from "./chat-fallback-avatar";

type GroupMemberChoice = {
    key: string;
    characterId: string;
    sessionId: string | null;
    character: Character;
    lineName: string;
    characterAccountId?: string;
    displayName: string;
    avatar: string | null;
};

type GroupCreateModalProps = {
    onClose: () => void;
    onCreate: (groupName: string, participantIds: string[], isSpectator: boolean, userIdentityIds: string[], participantLineSessionIds: (string | null)[], groupMembers: GroupMemberIdentity[], groupOwnerIdentity: GroupMemberIdentity) => void;
};

export function GroupCreateModal({ onClose, onCreate }: GroupCreateModalProps) {
    const [step, setStep] = useState<"pick" | "name">("pick");
    const [selectedMemberKeys, setSelectedMemberKeys] = useState<Set<string>>(new Set());
    const [selectedIdentityIds, setSelectedIdentityIds] = useState<string[]>([]);
    const [groupName, setGroupName] = useState("");
    const [isSpectator, setIsSpectator] = useState(false);

    // 建群人只能邀请当前 User 身份自己的联系人；旧联系人没有 userIdentityId 时归属首个主身份。
    const currentIdentity = resolveUserIdentity(undefined, "group_chat");
    const primaryIdentityId = loadUserIdentities()[0]?.id;
    const contacts = loadChatContacts().filter(contact => contact.userIdentityId
        ? contact.userIdentityId === currentIdentity?.id
        : currentIdentity?.id === primaryIdentityId);
    const chars = loadCharacters();
    const identities = loadUserIdentities();
    const choices: GroupMemberChoice[] = contacts.flatMap(contact => {
        const character = chars.find(item => item.id === contact.characterId);
        if (!character) return [];
        const lines = getChatLineSessions(character.id);
        const sessions = lines.length ? lines : [createOrGetSession(character.id)];
        const account = contact.characterAccountId
            ? character.alternateAccounts?.find(item => item.id === contact.characterAccountId)
            : undefined;
        if (contact.characterAccountId && !account) return [];
        return sessions.map(line => ({
            key: `${contact.id}:${line.id}`,
            characterId: character.id,
            sessionId: line.id,
            character,
            lineName: line.lineName || "主线",
            ...(contact.characterAccountId ? { characterAccountId: contact.characterAccountId } : {}),
            displayName: account?.name || character.name,
            avatar: account?.avatar ?? character.avatar,
        }));
    });

    const selectedChoices = choices.filter(choice => selectedMemberKeys.has(choice.key));
    const selectedIdentities = selectedIdentityIds
        .map(id => identities.find(identity => identity.id === id))
        .filter((identity): identity is NonNullable<typeof identity> => Boolean(identity));
    const withIdentities = selectedIdentities.length > 0;
    const charCount = selectedChoices.length;
    const canNext = charCount >= 1 && (isSpectator ? charCount >= 2 : charCount + Math.max(selectedIdentities.length, 1) >= 2);
    const pickedAny = charCount + selectedIdentities.length > 0;

    const toggleMember = (key: string) => {
        const choice = choices.find(item => item.key === key);
        if (!choice) return;
        setSelectedMemberKeys(prev => {
            const next = new Set(prev);
            if (next.has(key)) {
                next.delete(key);
            } else {
                // 支线只决定该角色身份使用哪份聊天上下文，不是另一位独立成员；
                // 同一角色账号在一个群里只能选择一条支线，避免生成重复的成员身份 ID。
                for (const selectedKey of next) {
                    const selected = choices.find(item => item.key === selectedKey);
                    if (selected
                        && selected.characterId === choice.characterId
                        && selected.characterAccountId === choice.characterAccountId) {
                        next.delete(selectedKey);
                    }
                }
                next.add(key);
            }
            return next;
        });
    };
    const toggleIdentity = (id: string) => {
        setSelectedIdentityIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
    };

    const userName = resolveUserIdentity(undefined, "group_chat")?.name || "我";
    const spectating = isSpectator && !withIdentities;
    const displayName = (choice: GroupMemberChoice) => choice.lineName === "主线"
        ? choice.displayName
        : `${choice.displayName}（${choice.lineName}）`;
    const defaultName = spectating
        ? selectedChoices.map(displayName).join("、")
        : [...selectedChoices.map(displayName), ...(withIdentities ? selectedIdentities.map(identity => identity.name) : [userName])].join("、");

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-dialog" onClick={event => event.stopPropagation()}>
                {step === "pick" ? (
                    <>
                        <span className="modal-header-title">选择群成员</span>
                        <span className="group-create-section-label">角色与剧情支线</span>
                        <span className="menu-desc">同一角色账号只能选择一条支线；切换支线会替换该角色的当前选择。</span>
                        {choices.length === 0 ? (
                            <span className="menu-desc">暂无联系人，请先添加好友</span>
                        ) : (
                            <div className="chat-contact-list">
                                {choices.map(choice => {
                                    const isSelected = selectedMemberKeys.has(choice.key);
                                    return (
                                        <div key={choice.key} className="chat-contact-item" data-selected={isSelected ? "" : undefined} onClick={() => toggleMember(choice.key)}>
                                            <div className="chat-contact-avatar" style={isSelected ? { outline: "3px solid var(--c-success)", outlineOffset: "2px" } : undefined}>
                                                {choice.avatar ? <img src={choice.avatar} alt="" /> : <ChatFallbackAvatar />}
                                            </div>
                                            <span className="chat-contact-name">
                                                {choice.displayName}
                                                <span className="block text-[11px] opacity-65">{choice.lineName}</span>
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        {identities.length > 0 && (
                            <>
                                <span className="group-create-section-label">我的面具</span>
                                <div className="chat-contact-list group-create-identity-list">
                                    {identities.map(identity => {
                                        const isSelected = selectedIdentityIds.includes(identity.id);
                                        return (
                                            <div key={identity.id} className="chat-contact-item" data-identity="" data-selected={isSelected ? "" : undefined} onClick={() => toggleIdentity(identity.id)}>
                                                <div className="chat-contact-avatar" style={isSelected ? { outline: "3px solid var(--c-success)", outlineOffset: "2px" } : undefined}>
                                                    {identity.avatarUrl ? <img src={identity.avatarUrl} alt="" /> : <ChatFallbackAvatar />}
                                                </div>
                                                <span className="chat-contact-name">{identity.name}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                        {canNext && <button onClick={() => setStep("name")} className="ui-btn ui-btn-success w-full">下一步（{charCount} 个角色身份 · {selectedIdentities.length} 个我）</button>}
                        {pickedAny && !canNext && <p className="ts-12 text-[var(--c-icon)] text-center m-0">{charCount === 0 ? "至少选 1 个角色身份" : "至少选择 2 位成员"}</p>}
                    </>
                ) : (
                    <>
                        <span className="modal-header-title">群聊名称</span>
                        <div className="w-full">
                            <Input autoFocus value={groupName} onChange={event => setGroupName(event.target.value)} placeholder={defaultName || "请输入群名"} className="ui-input w-full" />
                        </div>
                        <div className="chat-contact-list">
                            {selectedChoices.map(choice => (
                                <div key={choice.key} className="chat-contact-item">
                                    <div className="chat-contact-avatar">{choice.avatar ? <img src={choice.avatar} alt="" /> : <ChatFallbackAvatar />}</div>
                                    <span className="chat-contact-name">{displayName(choice)}</span>
                                </div>
                            ))}
                            {selectedIdentities.map(identity => (
                                <div key={identity.id} className="chat-contact-item" data-identity="">
                                    <div className="chat-contact-avatar">{identity.avatarUrl ? <img src={identity.avatarUrl} alt="" /> : <ChatFallbackAvatar />}</div>
                                    <span className="chat-contact-name">{identity.name}</span>
                                </div>
                            ))}
                        </div>
                        {!withIdentities && (
                            <label className="flex items-start gap-2 w-full cursor-pointer select-none" onClick={() => setIsSpectator(previous => !previous)}>
                                <input type="checkbox" checked={isSpectator} onChange={() => {}} className="mt-[3px] shrink-0" />
                                <span className="ts-13 text-[var(--c-text)]">围观模式：我不加入群聊<span className="block ts-12 text-[var(--c-icon)]">只围观他们自己聊天，你不能发言，群主是第一位成员</span></span>
                            </label>
                        )}
                        <div className="flex gap-2 w-full">
                            <button onClick={() => setStep("pick")} className="ui-btn ui-btn-ghost flex-1">返回</button>
                            <button
                                onClick={() => {
                                    const participantIds = selectedChoices.map(choice => choice.characterId);
                                    const participantLineSessionIds = selectedChoices.map(choice => choice.sessionId);
                                    const ownerId = currentIdentity?.id;
                                    const selectedUserIds = withIdentities ? selectedIdentities.map(identity => identity.id) : [];
                                    const userIds = spectating ? [] : [...new Set([...(ownerId ? [ownerId] : []), ...selectedUserIds])];
                                    const groupMembers: GroupMemberIdentity[] = [
                                        ...selectedChoices.map(choice => ({
                                            id: `character:${choice.characterId}:${choice.characterAccountId || "main"}`,
                                            type: "character" as const,
                                            characterId: choice.characterId,
                                            ...(choice.characterAccountId ? { characterAccountId: choice.characterAccountId } : {}),
                                            ...(choice.sessionId ? { lineSessionId: choice.sessionId } : {}),
                                        })),
                                        ...userIds.map(userIdentityId => ({ id: `user:${userIdentityId}`, type: "user" as const, userIdentityId })),
                                    ];
                                    const groupOwnerIdentity: GroupMemberIdentity = spectating
                                        ? groupMembers.find(member => member.type === "character")!
                                        : { id: `user:${ownerId}`, type: "user", userIdentityId: ownerId! };
                                    onCreate(groupName.trim() || defaultName, participantIds, spectating, userIds, participantLineSessionIds, groupMembers, groupOwnerIdentity);
                                }}
                                className="ui-btn ui-btn-success flex-1"
                                disabled={!spectating && !currentIdentity?.id}
                            >创建</button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
