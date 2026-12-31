import type { ChatMessage, ChatSession } from "./chat-storage";
import { loadUserIdentities } from "./settings-storage";
import type { UserIdentity } from "@/components/settings/user-identity";

/**
 * 多身份聊天：单聊和群聊都可以用多个 User 身份切换发言。
 * - 群上存 userIdentityIds（建群时选的顺序，第一个是主身份），activeUserIdentityId 是现在以谁发言。
 * - 聊天里现在发言的身份在右边，别的身份跟角色一样在左边。
 * - {{user}} 的消息存 senderIdentityId；老消息没有 = 主身份。
 * - 每个 User 身份在群里都是独立成员，群主 / 管理员 / 禁言权限也分别绑定到身份 ID。
 * 没选过身份的老群、围观群：这里全返回空，照旧用绑定的那一个人设。
 */

type GroupUserSession = Pick<ChatSession, "isGroup" | "isSpectator" | "userIdentityIds" | "activeUserIdentityId">;

/** 这个群里我用的身份（还存在的那些，按选的顺序） */
export function getGroupUserIdentities(
    session: GroupUserSession | null | undefined,
    all: UserIdentity[] = loadUserIdentities(),
): UserIdentity[] {
    if (!session || (session.isGroup && session.isSpectator)) return [];
    const ids = session.userIdentityIds || [];
    if (ids.length === 0) return [];
    return ids.map(id => all.find(identity => identity.id === id)).filter((identity): identity is UserIdentity => Boolean(identity));
}

/** 两个及以上身份时允许切换发言身份。 */
export function isMultiUserGroup(session: GroupUserSession | null | undefined, all?: UserIdentity[]): boolean {
    return getGroupUserIdentities(session, all).length > 1;
}

/** 现在以谁发言；没选过身份时沿用原绑定人设。 */
export function getActiveGroupUserIdentity(
    session: GroupUserSession | null | undefined,
    all?: UserIdentity[],
): UserIdentity | null {
    const list = getGroupUserIdentities(session, all);
    if (list.length === 0) return null;
    return list.find(identity => identity.id === session?.activeUserIdentityId) || list[0];
}

/** {{user}} 这条消息是哪个身份发的；没记（老消息）或那个身份删掉了 = 主身份 */
export function getGroupMessageUserIdentity(
    session: GroupUserSession | null | undefined,
    msg: Pick<ChatMessage, "senderIdentityId">,
    all?: UserIdentity[],
): UserIdentity | null {
    const identities = all || loadUserIdentities();
    const list = getGroupUserIdentities(session, identities);
    // 已退出群聊的身份仍保留在全局身份簿中；历史消息继续显示原身份，不回退成当前主身份。
    if (msg.senderIdentityId) {
        return identities.find(identity => identity.id === msg.senderIdentityId) || list[0] || null;
    }
    return list[0] || null;
}

/** 聊天里换头像用的 key：当前主身份沿用 "self"，其他身份始终使用 self:身份id。 */
export function groupUserAvatarKey(session: GroupUserSession | null | undefined, identityId: string): string {
    const first = session?.userIdentityIds?.[0];
    return first === identityId ? "self" : `self:${identityId}`;
}

/** 这个身份在群里的昵称（只改显示）。主身份就用原来的「我在群里的昵称」（userNickname），其余身份各存一份 */
export function getGroupUserNickname(
    session: (GroupUserSession & Pick<ChatSession, "userIdentityNicknames" | "userNickname">) | null | undefined,
    identityId: string,
): string {
    const first = session?.userIdentityIds?.[0];
    if (first === identityId) return session?.userNickname?.trim() || "";
    return session?.userIdentityNicknames?.[identityId]?.trim() || "";
}

/** 群聊提示词中的 User 身份标签；重名时追加稳定序号，不修改身份原昵称。 */
export function getGroupUserIdentityLabel(
    session: GroupUserSession | null | undefined,
    identityId: string,
    all?: UserIdentity[],
): string {
    const list = getGroupUserIdentities(session, all);
    const identity = list.find(item => item.id === identityId);
    if (!identity) return "";
    const sameName = list.filter(item => item.name === identity.name);
    if (sameName.length < 2) return identity.name;
    const index = sameName.findIndex(item => item.id === identity.id) + 1;
    return `${identity.name}（身份${index}）`;
}

/** 提示词里给模型的 {{user}} 名字表：多身份会话按消息找身份名。 */
export function groupUserNameResolver(
    session: GroupUserSession | null | undefined,
    fallback: string,
    all?: UserIdentity[],
): (msg: Pick<ChatMessage, "senderIdentityId">) => string {
    const list = getGroupUserIdentities(session, all);
    if (list.length < 2) return () => fallback;
    return msg => getGroupUserIdentityLabel(session, msg.senderIdentityId || list[0].id, all) || fallback;
}
