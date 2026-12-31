import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const CHARACTER_CONTACTS_KEY = "ai_phone_character_contacts_v1";
export const CHARACTER_CONTACTS_UPDATED_EVENT = "character-contacts-updated";
registerKvMigration(CHARACTER_CONTACTS_KEY);

/**
 * Character-side contacts are reciprocal friend relationships, not the User contact list.
 * The owner is an exact Character identity: base character + optional alternate account.
 */
export type CharacterContact = {
    id: string;
    characterId: string;
    characterAccountId?: string;
    userIdentityId: string;
    addedAt: string;
};

function readContacts(): CharacterContact[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = kvGet(CHARACTER_CONTACTS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is CharacterContact => Boolean(item)
            && typeof item === "object"
            && typeof (item as CharacterContact).id === "string"
            && typeof (item as CharacterContact).characterId === "string"
            && typeof (item as CharacterContact).userIdentityId === "string"
        );
    } catch {
        return [];
    }
}

function writeContacts(contacts: CharacterContact[]): void {
    if (typeof window === "undefined") return;
    kvSet(CHARACTER_CONTACTS_KEY, JSON.stringify(contacts));
    window.dispatchEvent(new CustomEvent(CHARACTER_CONTACTS_UPDATED_EVENT));
}

export function loadCharacterContacts(characterId?: string, characterAccountId?: string): CharacterContact[] {
    return readContacts().filter(contact =>
        (characterId === undefined || contact.characterId === characterId)
        && (characterId === undefined || (contact.characterAccountId || undefined) === characterAccountId)
    );
}

export function addCharacterContact(characterId: string, userIdentityId: string, characterAccountId?: string): CharacterContact {
    const contacts = readContacts();
    const existing = contacts.find(contact => contact.characterId === characterId
        && (contact.characterAccountId || undefined) === characterAccountId
        && contact.userIdentityId === userIdentityId);
    if (existing) return existing;
    const contact: CharacterContact = {
        id: `char_contact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        characterId,
        ...(characterAccountId ? { characterAccountId } : {}),
        userIdentityId,
        addedAt: new Date().toISOString(),
    };
    writeContacts([...contacts, contact]);
    return contact;
}

export function removeCharacterContact(characterId: string, userIdentityId: string, characterAccountId?: string): void {
    const contacts = readContacts();
    writeContacts(contacts.filter(contact => contact.characterId !== characterId
        || (contact.characterAccountId || undefined) !== characterAccountId
        || contact.userIdentityId !== userIdentityId));
}

/** Remove every Character-side friendship that points to a deleted User identity. */
export function removeCharacterContactsForUserIdentity(userIdentityId: string): void {
    const contacts = readContacts();
    const remaining = contacts.filter(contact => contact.userIdentityId !== userIdentityId);
    if (remaining.length !== contacts.length) writeContacts(remaining);
}

export function hasCharacterContact(characterId: string, userIdentityId: string, characterAccountId?: string): boolean {
    return readContacts().some(contact => contact.characterId === characterId
        && (contact.characterAccountId || undefined) === characterAccountId
        && contact.userIdentityId === userIdentityId);
}