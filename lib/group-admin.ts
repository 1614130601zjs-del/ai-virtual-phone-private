// lib/group-admin.ts
// Group admin roles: owner / admin / member, mute state, permission checks,
// action application and the {{groupRoster}} prompt macro.
// Current groups use GroupMemberIdentity.id; legacy groups still accept "self" / characterId keys.

import { ChatSession, GroupMemberIdentity, getGroupMemberIdentities, getGroupOwnerIdentity, loadChatContacts, loadChatSessions, saveChatSessions } from "./chat-storage";
import { loadCharacterContacts } from "./character-contact-storage";
import { loadCharacters } from "./character-storage";
import { loadUserIdentities } from "./settings-storage";
import { getGroupUserIdentities, getGroupUserIdentityLabel } from "./group-user-identities";

export const GROUP_SELF_KEY = "self";

function getLegacyMemberKey(session: ChatSession, member?: GroupMemberIdentity): string | undefined {
    if (member?.type === "character" && !member.characterAccountId) return member.characterId;
    if (member?.type === "user" && member.userIdentityId === session.userIdentityIds?.[0]) return GROUP_SELF_KEY;
    return undefined;
}

export type GroupAdminAction =
    | "transfer_owner"
    | "set_admin"
    | "unset_admin"
    | "kick"
    | "invite"
    | "mute"
    | "unmute";

export type GroupRole = "owner" | "admin" | "member";

// ── Roles ──────────────────────────────────────────────

export function getGroupOwnerKey(session: ChatSession): string {
    if (session.groupOwnerIdentity) return session.groupOwnerIdentity.id;
    if (session.groupOwnerId) {
        const members = getGroupMemberIdentities(session);
        const exact = members.find(member => member.id === session.groupOwnerId);
        if (exact) return exact.id;
        if (session.groupOwnerId === GROUP_SELF_KEY) {
            const primaryId = session.userIdentityIds?.[0];
            const user = members.find(member => member.type === "user" && member.userIdentityId === primaryId)
                || members.find(member => member.type === "user");
            return user?.id || GROUP_SELF_KEY;
        }
        const character = members.find(member => member.type === "character" && member.characterId === session.groupOwnerId && !member.characterAccountId)
            || members.find(member => member.type === "character" && member.characterId === session.groupOwnerId);
        return character?.id || session.groupOwnerId;
    }
    const owner = getGroupOwnerIdentity(session);
    if (owner) return owner.id;
    const members = getGroupMemberIdentities(session);
    if (session.isSpectator) return members.find(member => member.type === "character")?.id || session.participantIds?.[0] || GROUP_SELF_KEY;
    return members.find(member => member.type === "user")?.id || GROUP_SELF_KEY;
}

export function getGroupRole(session: ChatSession, key: string): GroupRole {
    if (getGroupOwnerKey(session) === key) return "owner";
    if ((session.groupAdminIds || []).includes(key)) return "admin";
    // Backward compatibility: old role keys were base character IDs or "self".
    const members = getGroupMemberIdentities(session);
    const primaryUserId = session.userIdentityIds?.[0];
    const legacyMatch = key === GROUP_SELF_KEY
        ? members.find(member => member.type === "user" && member.userIdentityId === primaryUserId)
        : members.find(member => member.type === "character" && member.characterId === key && !member.characterAccountId);
    const exactMember = members.find(member => member.id === key);
    const isLegacyPrimaryIdentity = exactMember?.type === "user"
        ? exactMember.userIdentityId === primaryUserId
        : exactMember?.type === "character" ? !exactMember.characterAccountId : false;
    const legacyKey = exactMember?.type === "user" && isLegacyPrimaryIdentity
        ? GROUP_SELF_KEY
        : exactMember?.type === "character" && isLegacyPrimaryIdentity ? exactMember.characterId : null;
    if (legacyKey && (session.groupAdminIds || []).includes(legacyKey)) return "admin";
    if (legacyMatch && legacyMatch.id !== key) {
        if (getGroupOwnerKey(session) === legacyMatch.id) return "owner";
        if ((session.groupAdminIds || []).includes(legacyMatch.id)) return "admin";
    }
    return "member";
}

/** Group permissions are keyed by exact member identity; legacy keys remain readable. */
export function isGroupMemberKey(session: ChatSession, key: string): boolean {
    const members = getGroupMemberIdentities(session);
    if (members.some(member => member.id === key)) return true;
    // "self" is only a valid legacy key when the group has no explicit User identities.
    if (key === GROUP_SELF_KEY) return !session.isSpectator && !session.groupMembers?.length && !session.userIdentityIds?.length;
    return (session.participantIds || []).includes(key);
}

/** Resolve a concrete member identity for a character message. */
export function getCharacterGroupMemberKey(
    session: ChatSession,
    characterId: string,
    characterAccountId?: string,
): string | null {
    const members = getGroupMemberIdentities(session);
    const found = members.find((member): member is Extract<GroupMemberIdentity, { type: "character" }> =>
        member.type === "character" && (characterAccountId
            ? member.characterAccountId === characterAccountId && member.characterId === characterId
            : member.characterId === characterId || member.lineSessionId === characterId));
    return found?.id || (members.length ? null : characterId);
}

export function getActiveGroupUserMemberKey(session: ChatSession): string {
    const activeId = session.activeUserIdentityId || session.userIdentityIds?.[0];
    if (!activeId) return GROUP_SELF_KEY;
    return getGroupMemberIdentities(session).find(member => member.type === "user" && member.userIdentityId === activeId)?.id || GROUP_SELF_KEY;
}

// ── Mute state ─────────────────────────────────────────

export function getGroupMuteRemainingMs(session: ChatSession, key: string, now?: number): number {
    const members = getGroupMemberIdentities(session);
    const member = members.find(item => item.id === key);
    const isPrimaryUser = member?.type === "user" && member.userIdentityId === session.userIdentityIds?.[0];
    const isMainCharacter = member?.type === "character" && !member.characterAccountId;
    const legacyKey = isPrimaryUser ? GROUP_SELF_KEY : isMainCharacter ? member.characterId : undefined;
    const until = session.groupMutes?.[key] || (legacyKey ? session.groupMutes?.[legacyKey] : undefined);
    if (!until) return 0;
    const ms = new Date(until).getTime() - (now ?? Date.now());
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function isGroupMuted(session: ChatSession, key: string, now?: number): boolean {
    return getGroupMuteRemainingMs(session, key, now) > 0;
}

export function formatMuteDurationLabel(minutes: number): string {
    if (minutes % 1440 === 0 && minutes >= 1440) return `${minutes / 1440}天`;
    if (minutes % 60 === 0 && minutes >= 60) return `${minutes / 60}小时`;
    return `${minutes}分钟`;
}

export function formatMuteRemainingLabel(ms: number): string {
    const totalMinutes = Math.ceil(ms / 60000);
    if (totalMinutes >= 1440) return `${Math.ceil(totalMinutes / 1440)}天`;
    if (totalMinutes >= 60) return `${Math.ceil(totalMinutes / 60)}小时`;
    return `${Math.max(totalMinutes, 1)}分钟`;
}

// ── Permission matrix ──────────────────────────────────

/**
 * Whether `actorKey` may perform `action` on `targetKey`.
 * Rules mirror WeChat: owner may do everything; admins may kick/invite/mute
 * plain members only; nobody targets the owner; admins don't target admins.
 * Characters may not target the user unless the session opts in.
 */
export function canGroupAdminAct(
    session: ChatSession,
    actorKey: string,
    action: GroupAdminAction,
    targetKey: string,
): boolean {
    if (!actorKey || !targetKey) return false;
    if (!isGroupMemberKey(session, actorKey)) return false;
    const actorRole = getGroupRole(session, actorKey);
    if (actorRole === "member") return false;
    if (actorKey === targetKey && action !== "unmute") return false;

    // Character identities cannot remove or mute any User identity unless the
    // explicit mute opt-in is enabled. User aliases remain separately addressable.
    const members = getGroupMemberIdentities(session);
    const actorMember = members.find(member => member.id === actorKey);
    const targetMember = members.find(member => member.id === targetKey);
    const targetIsUser = targetKey === GROUP_SELF_KEY || targetMember?.type === "user";
    const actorIsCharacter = actorMember?.type === "character" || (!actorMember && actorKey !== GROUP_SELF_KEY && !actorKey.startsWith("user:"));
    if (targetIsUser && actorIsCharacter) {
        if (action === "kick") return false;
        if (action === "mute" && session.allowAdminActionsOnUser !== true) return false;
    }

    switch (action) {
        case "transfer_owner":
        case "set_admin":
        case "unset_admin": {
            if (actorRole !== "owner") return false;
            if (!isGroupMemberKey(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (action === "set_admin") return targetRole === "member";
            if (action === "unset_admin") return targetRole === "admin";
            return true; // transfer_owner: any member/admin target
        }
        case "kick":
        case "mute": {
            if (!isGroupMemberKey(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (targetRole === "owner") return false;
            if (actorRole === "admin" && targetRole === "admin") return false;
            if (action === "mute" && isGroupMuted(session, targetKey)) return false;
            return true;
        }
        case "unmute": {
            if (!isGroupMuted(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (actorRole === "admin" && targetRole === "admin" && actorKey !== targetKey) return false;
            return true;
        }
        case "invite": {
            const alreadyMember = members.some(member => member.id === targetKey);
            if (alreadyMember) return false;
            // 邀请权限按实际执行者的身份联系人列表校验；不能借用群主的联系人权限。
            const inviterMember = actorMember;
            if (inviterMember?.type === "user") {
                if (!targetKey.startsWith("character:")) return false;
                const parts = targetKey.split(":");
                const characterId = parts[1];
                const characterAccountId = parts[2] && parts[2] !== "main" ? parts[2] : undefined;
                const primaryUserIdentityId = loadUserIdentities()[0]?.id;
                return loadChatContacts().some(contact =>
                    contact.characterId === characterId
                    && (contact.characterAccountId || undefined) === characterAccountId
                    && (contact.userIdentityId || primaryUserIdentityId) === inviterMember.userIdentityId
                );
            }
            if (inviterMember?.type === "character") {
                if (!targetKey.startsWith("user:")) return false;
                const targetUserIdentityId = targetKey.slice("user:".length);
                return loadCharacterContacts(inviterMember.characterId, inviterMember.characterAccountId)
                    .some(contact => contact.userIdentityId === targetUserIdentityId);
            }
            // Legacy groups retain the old character-only invite behavior.
            if (targetKey === GROUP_SELF_KEY || targetKey.startsWith("user:")) return false;
            const targetCharacterId = targetKey.startsWith("character:") ? targetKey.split(":")[1] : targetKey;
            return !(session.participantIds || []).includes(targetCharacterId);
        }
        default:
            return false;
    }
}

// ── Name resolution ────────────────────────────────────

/** Resolve a display name from AI output to a member key. Returns null if unknown. */
export function resolveGroupMemberKeyByName(
    session: ChatSession,
    name: string,
    userName: string,
    options?: { includeOutsiders?: boolean },
): string | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const members = getGroupMemberIdentities(session);
    const activeId = session.activeUserIdentityId || session.userIdentityIds?.[0];
    if (trimmed === "你") return activeId ? `user:${activeId}` : GROUP_SELF_KEY;

    const matchedKeys = new Set<string>();
    const userIdentities = getGroupUserIdentities(session);
    for (const identity of userIdentities) {
        if (getGroupUserIdentityLabel(session, identity.id) === trimmed) {
            matchedKeys.add(`user:${identity.id}`);
        }
    }
    // 旧群没有显式 User 成员时，才使用原始 userName 作为兼容标签。
    if (userIdentities.length === 0 && trimmed === userName) {
        matchedKeys.add(activeId ? `user:${activeId}` : GROUP_SELF_KEY);
    }

    const chars = loadCharacters();
    const characterMembers = members.filter((member): member is Extract<GroupMemberIdentity, { type: "character" }> => member.type === "character");
    const lineSessions = loadChatSessions();
    const display = characterMembers.map(member => {
        const base = chars.find(character => character.id === member.characterId);
        const account = member.characterAccountId ? base?.alternateAccounts?.find(item => item.id === member.characterAccountId) : undefined;
        const line = member.lineSessionId ? lineSessions.find(item => item.id === member.lineSessionId && !item.isGroup) : undefined;
        const accountName = account?.name || base?.name || "";
        const lineName = line?.lineName && line.lineName !== "主线" ? line.lineName : "";
        return {
            member,
            name: lineName ? `${accountName}（${lineName}）` : accountName,
            isBranch: Boolean(line && !line.isDefaultLine),
        };
    });
    // 与 group-chat-engine 的 speaker label 生成规则保持一致。
    const counts = new Map<string, number>();
    display.forEach(item => counts.set(item.name, (counts.get(item.name) || 0) + 1));
    const seen = new Map<string, number>();
    for (const item of display) {
        const count = counts.get(item.name) || 0;
        const index = (seen.get(item.name) || 0) + 1;
        seen.set(item.name, index);
        const identityLabel = item.member.characterAccountId ? `小号${index}` : item.isBranch ? `支线${index}` : "主号";
        const label = count > 1 ? `${item.name}（${identityLabel}）` : item.name;
        if (trimmed === label) matchedKeys.add(item.member.id);
    }

    if (options?.includeOutsiders) {
        const groupUserIds = new Set(userIdentities.map(identity => identity.id));
        for (const identity of loadUserIdentities()) {
            if (!groupUserIds.has(identity.id) && identity.name === trimmed) matchedKeys.add(`user:${identity.id}`);
        }
        const groupCharacterKeys = new Set(characterMembers.map(member => member.id));
        for (const character of chars) {
            if (character.name === trimmed) {
                const key = `character:${character.id}:main`;
                if (!groupCharacterKeys.has(key)) matchedKeys.add(key);
            }
            for (const account of character.alternateAccounts || []) {
                if (account.name === trimmed) {
                    const key = `character:${character.id}:${account.id}`;
                    if (!groupCharacterKeys.has(key)) matchedKeys.add(key);
                }
            }
        }
    }

    // User 与角色跨类型同名也视为歧义，禁止把管理动作误投给其中一方。
    return matchedKeys.size === 1 ? [...matchedKeys][0] : null;
}

export function getGroupMemberDisplayName(key: string, userName: string, session?: ChatSession): string {
    if (key === GROUP_SELF_KEY) return userName;
    const members = session ? getGroupMemberIdentities(session) : [];
    const member = members.find(item => item.id === key);
    if (member?.type === "user") {
        return getGroupUserIdentityLabel(session, member.userIdentityId) || userName;
    }
    if (member?.type === "character") {
        const characters = loadCharacters();
        const sessions = loadChatSessions();
        const getDisplay = (item: Extract<GroupMemberIdentity, { type: "character" }>) => {
            const character = characters.find(entry => entry.id === item.characterId);
            const account = item.characterAccountId
                ? character?.alternateAccounts?.find(entry => entry.id === item.characterAccountId)
                : undefined;
            const line = item.lineSessionId
                ? sessions.find(entry => entry.id === item.lineSessionId && !entry.isGroup)
                : undefined;
            const accountName = account?.name || character?.name || "未知";
            const lineName = line?.lineName && line.lineName !== "主线" ? line.lineName : "";
            return {
                member: item,
                name: lineName ? `${accountName}（${lineName}）` : accountName,
                isBranch: Boolean(line && !line.isDefaultLine),
            };
        };
        const display = members
            .filter((item): item is Extract<GroupMemberIdentity, { type: "character" }> => item.type === "character")
            .map(getDisplay);
        const current = display.find(item => item.member.id === key);
        if (!current) return "未知";
        const sameName = display.filter(item => item.name === current.name);
        if (sameName.length < 2) return current.name;
        const index = sameName.findIndex(item => item.member.id === key) + 1;
        const identityLabel = member.characterAccountId ? `小号${index}` : current.isBranch ? `支线${index}` : "主号";
        return `${current.name}（${identityLabel}）`;
    }
    const keyParts = key.split(":");
    const legacyCharacterId = key.startsWith("character:") ? keyParts[1] : key;
    const char = loadCharacters().find(c => c.id === legacyCharacterId);
    if (key.startsWith("character:") && keyParts[2] && keyParts[2] !== "main") {
        return char?.alternateAccounts?.find(account => account.id === keyParts[2])?.name || char?.name || "未知";
    }
    return char?.name || "未知";
}

// ── Notice text (third person; the UI converts the user's name to 你) ──

export function buildGroupAdminNoticeText(
    action: GroupAdminAction,
    actorName: string,
    targetName: string,
    muteMinutes?: number,
): string {
    switch (action) {
        case "transfer_owner":
            if (actorName === targetName) return `${actorName}收回了群主身份`;
            return `${actorName}将群主转让给了${targetName}`;
        case "set_admin": return `${actorName}将${targetName}设为了管理员`;
        case "unset_admin": return `${actorName}取消了${targetName}的管理员`;
        case "kick": return `${actorName}将${targetName}移出了群聊`;
        case "invite": return `${actorName}邀请${targetName}加入了群聊`;
        case "mute": return `${actorName}将${targetName}禁言${formatMuteDurationLabel(muteMinutes || 10)}`;
        case "unmute": return `${actorName}解除了${targetName}的禁言`;
    }
}

/**
 * Canonical protocol tag for prompt history — same bracket format the AI is
 * taught to output, so user actions and AI actions read identically in context
 * (mirrors how [A领取了B的红包] / call tags replay through history).
 */
export function buildGroupAdminBracketText(
    action: GroupAdminAction,
    actorName: string,
    targetName: string,
    muteMinutes?: number,
): string {
    switch (action) {
        case "transfer_owner":
            // 上帝按钮收回群主：非协议动作，写成事实陈述即可
            if (actorName === targetName) return `[${actorName}收回了群主身份]`;
            return `[${actorName}将群主转让给了${targetName}]`;
        case "set_admin": return `[${actorName}将${targetName}设为了管理员]`;
        case "unset_admin": return `[${actorName}取消了${targetName}的管理员]`;
        case "kick": return `[${actorName}将${targetName}移出了群聊]`;
        case "invite": return `[${actorName}邀请${targetName}加入了群聊]`;
        case "mute": return `[${actorName}禁言了${targetName}:${formatMuteDurationLabel(muteMinutes || 10)}]`;
        case "unmute": return `[${actorName}解除了${targetName}的禁言]`;
    }
}

// ── Action application ─────────────────────────────────

/**
 * Apply a permitted admin action to the persisted session.
 * Does NOT check permission — call canGroupAdminAct first.
 * Returns the updated fields (also merged into the passed session object).
 */
export function applyGroupAdminAction(
    session: ChatSession,
    action: GroupAdminAction,
    actorKey: string,
    targetKey: string,
    muteMinutes?: number,
): Partial<ChatSession> {
    const updates: Partial<ChatSession> = {};
    const currentMembers = getGroupMemberIdentities(session);
    const exactMembers = session.groupMembers?.length ? [...session.groupMembers] : null;
    const targetMember = currentMembers.find(member => member.id === targetKey);
    switch (action) {
        case "transfer_owner": {
            updates.groupOwnerId = targetKey;
            if (targetMember) updates.groupOwnerIdentity = targetMember;
            const legacyTargetKey = getLegacyMemberKey(session, targetMember);
            const actorMember = currentMembers.find(member => member.id === actorKey);
            const legacyActorKey = getLegacyMemberKey(session, actorMember);
            // 新群主不再保留管理员标记；原群主也不继承历史遗留的管理员别名。
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id =>
                id !== targetKey
                && id !== legacyTargetKey
                && id !== actorKey
                && id !== legacyActorKey
            );
            // 新群主不能继承普通成员阶段的禁言状态。
            if (session.groupMutes?.[targetKey] || (legacyTargetKey && session.groupMutes?.[legacyTargetKey])) {
                const mutes = { ...session.groupMutes };
                delete mutes[targetKey];
                if (legacyTargetKey) delete mutes[legacyTargetKey];
                updates.groupMutes = mutes;
            }
            break;
        }
        case "set_admin": {
            const admins = new Set(session.groupAdminIds || []);
            admins.add(targetKey);
            updates.groupAdminIds = [...admins];
            break;
        }
        case "unset_admin": {
            const legacyAdminKey = getLegacyMemberKey(session, targetMember);
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id => id !== targetKey && id !== legacyAdminKey);
            break;
        }
        case "kick": {
            if (exactMembers && targetMember) {
                const remaining = exactMembers.filter(member => member.id !== targetKey);
                updates.groupMembers = remaining;
                const characterMembers = remaining.filter((member): member is Extract<GroupMemberIdentity, { type: "character" }> => member.type === "character");
                updates.participantIds = characterMembers.map(member => member.characterId);
                updates.participantLineSessionIds = characterMembers.map(member => member.lineSessionId || null);
                const remainingUserIds = remaining.filter((member): member is Extract<GroupMemberIdentity, { type: "user" }> => member.type === "user").map(member => member.userIdentityId);
                updates.userIdentityIds = remainingUserIds;
                if (session.activeUserIdentityId && !remainingUserIds.includes(session.activeUserIdentityId)) {
                    updates.activeUserIdentityId = remainingUserIds[0];
                }
            } else if (targetMember?.type === "character") {
                const characterMembers = currentMembers.filter((member): member is Extract<GroupMemberIdentity, { type: "character" }> => member.type === "character");
                const targetIndex = characterMembers.findIndex(member => member.id === targetKey);
                if (targetIndex >= 0) {
                    updates.participantIds = (session.participantIds || []).filter((_, index) => index !== targetIndex);
                    updates.participantLineSessionIds = (session.participantLineSessionIds || []).filter((_, index) => index !== targetIndex);
                }
            } else if (targetMember?.type === "user") {
                const remainingUserIds = (session.userIdentityIds || []).filter(id => id !== targetMember.userIdentityId);
                updates.userIdentityIds = remainingUserIds;
                if (session.activeUserIdentityId === targetMember.userIdentityId) updates.activeUserIdentityId = remainingUserIds[0];
            } else if (targetKey !== GROUP_SELF_KEY) {
                updates.participantIds = (session.participantIds || []).filter(id => id !== targetKey);
            }
            if (targetMember?.type === "user" && targetMember.userIdentityId === session.userIdentityIds?.[0]) {
                const removedIdentityId = targetMember.userIdentityId;
                const nextPrimaryId = (updates.userIdentityIds || []).find(id => id !== removedIdentityId);
                const avatarOverrides = { ...(session.avatarOverrides || {}) };
                if (avatarOverrides.self) avatarOverrides[`self:${removedIdentityId}`] = avatarOverrides.self;
                const nextPrimaryAvatarKey = nextPrimaryId ? `self:${nextPrimaryId}` : undefined;
                if (nextPrimaryAvatarKey && avatarOverrides[nextPrimaryAvatarKey]) {
                    avatarOverrides.self = avatarOverrides[nextPrimaryAvatarKey];
                } else {
                    delete avatarOverrides.self;
                }
                if (nextPrimaryAvatarKey) delete avatarOverrides[nextPrimaryAvatarKey];
                updates.avatarOverrides = Object.keys(avatarOverrides).length > 0 ? avatarOverrides : undefined;

                const nicknames = { ...(session.userIdentityNicknames || {}) };
                if (session.userNickname?.trim()) nicknames[removedIdentityId] = session.userNickname;
                updates.userNickname = nextPrimaryId ? nicknames[nextPrimaryId] || "" : "";
                if (nextPrimaryId) delete nicknames[nextPrimaryId];
                updates.userIdentityNicknames = Object.keys(nicknames).length > 0 ? nicknames : undefined;
            }
            const legacyTargetKey = getLegacyMemberKey(session, targetMember);
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id => id !== targetKey && id !== legacyTargetKey);
            if (session.groupMutes?.[targetKey] || (legacyTargetKey && session.groupMutes?.[legacyTargetKey])) {
                const mutes = { ...session.groupMutes };
                delete mutes[targetKey];
                if (legacyTargetKey) delete mutes[legacyTargetKey];
                updates.groupMutes = mutes;
            }
            break;
        }
        case "invite": {
            // 新旧群统一升级为精确成员列表；旧群不能把 user:xxx 或 character:xxx:account
            // 直接塞进 participantIds，否则角色加载会把身份键误当成角色档案 ID。
            const members = exactMembers || currentMembers;
            if (!members.some(member => member.id === targetKey)) {
                let invited: GroupMemberIdentity;
                if (targetKey.startsWith("user:")) {
                    const userIdentityId = targetKey.slice("user:".length);
                    invited = { id: targetKey, type: "user", userIdentityId };
                } else {
                    const targetParts = targetKey.split(":");
                    const characterId = targetKey.startsWith("character:") ? targetParts[1] : targetKey;
                    const characterAccountId = targetKey.startsWith("character:") && targetParts[2] && targetParts[2] !== "main" ? targetParts[2] : undefined;
                    invited = {
                        id: targetKey.startsWith("character:") ? targetKey : `character:${characterId}:${characterAccountId || "main"}`,
                        type: "character",
                        characterId,
                        ...(characterAccountId ? { characterAccountId } : {}),
                    };
                }
                const nextMembers = [...members, invited];
                const characterMembers = nextMembers.filter((member): member is Extract<GroupMemberIdentity, { type: "character" }> => member.type === "character");
                updates.groupMembers = nextMembers;
                updates.participantIds = characterMembers.map(member => member.characterId);
                updates.participantLineSessionIds = characterMembers.map(member => member.lineSessionId || null);
                updates.userIdentityIds = nextMembers
                    .filter((member): member is Extract<GroupMemberIdentity, { type: "user" }> => member.type === "user")
                    .map(member => member.userIdentityId);
            }
            break;
        }
        case "mute": {
            const until = new Date(Date.now() + (muteMinutes || 10) * 60000).toISOString();
            updates.groupMutes = { ...(session.groupMutes || {}), [targetKey]: until };
            break;
        }
        case "unmute": {
            const mutes = { ...(session.groupMutes || {}) };
            delete mutes[targetKey];
            // 只清理当前身份实际继承的旧版键：主 User 对应 "self"，角色主号对应 characterId。
            // 小号/其他 User 身份没有旧版别名，不能顺手解除另一个身份的禁言。
            const legacyTargetKey = getLegacyMemberKey(session, targetMember);
            if (legacyTargetKey) delete mutes[legacyTargetKey];
            updates.groupMutes = mutes;
            break;
        }
    }

    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], ...updates };
        saveChatSessions(sessions);
    }
    Object.assign(session, updates);
    return updates;
}

/** Drop expired mute entries from storage (passive expiry). */
export function pruneExpiredGroupMutes(session: ChatSession): void {
    const mutes = session.groupMutes;
    if (!mutes) return;
    const now = Date.now();
    const active: Record<string, string> = {};
    let changed = false;
    for (const [key, until] of Object.entries(mutes)) {
        const ms = new Date(until).getTime() - now;
        if (Number.isFinite(ms) && ms > 0) active[key] = until;
        else changed = true;
    }
    if (!changed) return;
    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], groupMutes: active };
        saveChatSessions(sessions);
    }
    session.groupMutes = active;
}

// ── {{groupRoster}} macro ──────────────────────────────

/**
 * Build the roster block injected via the {{groupRoster}} preset macro.
 * Pure data: who owns the group, who administrates, who is muted.
 */
export function buildGroupRosterMacro(
    session: ChatSession,
    memberNames: { id: string; name: string }[],
    userName: string,
): string {
    pruneExpiredGroupMutes(session);
    const identityMembers = getGroupMemberIdentities(session);
    // 将旧版 self / characterId 权限键统一映射回精确成员身份，避免群名单漏掉管理员或显示“未知”。
    const canonicalKey = (key: string): string => {
        if (identityMembers.some(member => member.id === key)) return key;
        return identityMembers.find(member => getLegacyMemberKey(session, member) === key)?.id || key;
    };
    const nameOf = (key: string): string => {
        const exactKey = canonicalKey(key);
        const member = identityMembers.find(item => item.id === exactKey);
        if (member?.type === "user") {
            return getGroupUserIdentityLabel(session, member.userIdentityId) || userName;
        }
        if (exactKey === GROUP_SELF_KEY) return `${userName}（用户本人）`;
        return memberNames.find(m => m.id === exactKey)?.name || "未知";
    };
    const ownerKey = canonicalKey(getGroupOwnerKey(session));
    const adminKeys = [...new Set((session.groupAdminIds || []).map(canonicalKey))]
        .filter(key => key !== ownerKey && isGroupMemberKey(session, key));
    const hasUserIdentities = identityMembers.some(member => member.type === "user");
    const allKeys: string[] = [
        ...(!session.isSpectator && !hasUserIdentities ? [GROUP_SELF_KEY] : []),
        ...identityMembers.map(member => member.id),
        ...(identityMembers.length ? [] : memberNames.map(member => member.id)),
    ];
    const plainKeys = [...new Set(allKeys.map(canonicalKey))]
        .filter(key => key !== ownerKey && !adminKeys.includes(key));

    const lines: string[] = ["<group_roster>"];
    lines.push(`群主：${nameOf(ownerKey)}`);
    if (adminKeys.length > 0) lines.push(`管理员：${adminKeys.map(nameOf).join("、")}`);
    if (plainKeys.length > 0) lines.push(`普通成员：${plainKeys.map(nameOf).join("、")}`);
    const mutedKeys = [...new Set(Object.keys(session.groupMutes || {}).map(canonicalKey))]
        .filter(key => isGroupMemberKey(session, key));
    const mutedEntries = mutedKeys
        .map(key => {
            const ms = getGroupMuteRemainingMs(session, key);
            return ms > 0 ? `${nameOf(key)}（剩余${formatMuteRemainingLabel(ms)}）` : "";
        })
        .filter(Boolean);
    if (mutedEntries.length > 0) {
        lines.push(`禁言中：${mutedEntries.join("、")}（被禁言者在解除前不得发出任何群消息，线下场景不受影响）`);
    }
    lines.push("</group_roster>");
    return lines.join("\n");
}
