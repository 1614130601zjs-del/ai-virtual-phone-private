"use client";

import { useState } from "react";
import { loadCharacterContacts } from "@/lib/character-contact-storage";
import { loadUserIdentities } from "@/lib/settings-storage";
import type { GroupMemberIdentity } from "@/lib/chat-storage";
import { ChatFallbackAvatar } from "./chat-fallback-avatar";

export function CharacterGroupCreateModal({
    characterId,
    characterName,
    characterAvatar,
    characterAccountId,
    lineSessionId,
    onClose,
    onCreate,
}: {
    characterId: string;
    characterName: string;
    characterAvatar: string | null;
    characterAccountId?: string;
    lineSessionId: string;
    onClose: () => void;
    onCreate: (name: string, members: GroupMemberIdentity[], userIdentityIds: string[]) => void;
}) {
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [groupName, setGroupName] = useState("");
    const contacts = loadCharacterContacts(characterId, characterAccountId);
    const identities = loadUserIdentities();
    const choices = contacts.map(contact => ({
        contact,
        identity: identities.find(identity => identity.id === contact.userIdentityId),
    })).filter((item): item is typeof item & { identity: NonNullable<typeof item.identity> } => Boolean(item.identity));
    const toggle = (id: string) => setSelectedIds(current => current.includes(id)
        ? current.filter(item => item !== id)
        : [...current, id]);
    const ownerId = `character:${characterId}:${characterAccountId || "main"}`;
    const owner: GroupMemberIdentity = {
        id: ownerId,
        type: "character",
        characterId,
        ...(characterAccountId ? { characterAccountId } : {}),
        lineSessionId,
    };
    const selected = choices.filter(item => selectedIds.includes(item.identity.id));
    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-dialog" onClick={event => event.stopPropagation()}>
                <span className="modal-header-title">由角色创建群聊</span>
                <div className="chat-contact-item" data-identity="">
                    <div className="chat-contact-avatar">{characterAvatar ? <img src={characterAvatar} alt="" /> : <ChatFallbackAvatar />}</div>
                    <span className="chat-contact-name">{characterName}<span className="block ts-11 opacity-65">群主身份</span></span>
                </div>
                <span className="group-create-section-label">选择该角色的联系人</span>
                {choices.length === 0 ? (
                    <p className="menu-desc">这个角色身份还没有联系人。用户接受该身份的好友申请后，会出现在这里。</p>
                ) : (
                    <div className="chat-contact-list">
                        {choices.map(({ identity }) => {
                            const checked = selectedIds.includes(identity.id);
                            return (
                                <div key={identity.id} className="chat-contact-item" data-selected={checked ? "" : undefined} onClick={() => toggle(identity.id)}>
                                    <div className="chat-contact-avatar" style={checked ? { outline: "3px solid var(--c-success)", outlineOffset: "2px" } : undefined}>
                                        {identity.avatarUrl ? <img src={identity.avatarUrl} alt="" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <span className="chat-contact-name">{identity.name}</span>
                                </div>
                            );
                        })}
                    </div>
                )}
                <label className="group-create-section-label" htmlFor="character-group-name">群聊名称</label>
                <input id="character-group-name" className="ui-input w-full" value={groupName} onChange={event => setGroupName(event.target.value)} placeholder={`${characterName}的群聊`} />
                <div className="flex gap-2 w-full">
                    <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={onClose}>取消</button>
                    <button
                        type="button"
                        className="ui-btn ui-btn-success flex-1"
                        disabled={selected.length === 0}
                        onClick={() => {
                            const userIdentityIds = selected.map(item => item.identity.id);
                            const members: GroupMemberIdentity[] = [owner, ...userIdentityIds.map(userIdentityId => ({
                                id: `user:${userIdentityId}`,
                                type: "user" as const,
                                userIdentityId,
                            }))];
                            onCreate(groupName.trim() || `${characterName}的群聊`, members, userIdentityIds);
                        }}
                    >创建群聊（{selected.length}）</button>
                </div>
            </div>
        </div>
    );
}