import { loadChatMessages, loadChatSessions } from "./chat-storage";
import { loadChatContacts } from "./chat-storage";
import { loadCharacters } from "./character-storage";

export type ChatStreakSnapshotItem = {
    sessionId: string;
    name: string;
    activeDays: string[];
};

export type ChatStreakReminder = {
    sessionId: string;
    name: string;
    streakDays: number;
};

function localDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function shiftLocalDate(date: Date, offset: number): string {
    const value = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
    return localDateKey(value);
}

/** Snapshot is sent to the Android shell so the alarm can evaluate it on the day it fires. */
export function getChatStreakSnapshot(): ChatStreakSnapshotItem[] {
    const sessions = loadChatSessions().filter(session => !session.isGroup);
    const contacts = loadChatContacts();
    const characters = loadCharacters();
    const names = new Map(characters.map(character => [character.id, character.name]));
    const contactById = new Map(contacts.map(contact => [contact.id, contact]));
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 14);
    const cutoffTime = cutoff.getTime();

    return sessions.map(session => {
        const contact = contactById.get(session.contactId);
        const name = session.alias?.trim() || names.get(contact?.characterId || session.contactId) || "角色";
        const activeDays = [...new Set(loadChatMessages(session.id)
            .filter(message => (message.role === "user" || message.role === "assistant")
                && message.status !== "failed"
                && message.mediaType !== "system_instruction"
                && Number.isFinite(new Date(message.createdAt).getTime())
                && new Date(message.createdAt).getTime() >= cutoffTime)
            .map(message => localDateKey(new Date(message.createdAt))))]
            .sort()
            .slice(-14);
        return { sessionId: session.id, name, activeDays };
    }).filter(item => item.activeDays.length > 0);
}

/** A streak is considered active when there are at least two consecutive active days ending yesterday. */
export function getChatStreakReminders(
    snapshot: ChatStreakSnapshotItem[] = getChatStreakSnapshot(),
    now = new Date(),
): ChatStreakReminder[] {
    const today = localDateKey(now);
    const yesterday = shiftLocalDate(now, -1);
    const dayBefore = shiftLocalDate(now, -2);
    return snapshot.flatMap(item => {
        const days = new Set(item.activeDays);
        if (days.has(today) || !days.has(yesterday) || !days.has(dayBefore)) return [];
        let streakDays = 0;
        for (let offset = 1; offset <= 14; offset += 1) {
            if (!days.has(shiftLocalDate(now, -offset))) break;
            streakDays += 1;
        }
        return [{ sessionId: item.sessionId, name: item.name, streakDays }];
    });
}
