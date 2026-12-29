/**
 * SillyTavern V2/V3 character-card adapter.
 * Parses PNG metadata and normalizes the card payload without changing Float's storage schemas.
 */
export type SillyTavernCard = {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  exampleDialogue: string;
  creator: string;
  characterVersion: string;
  creatorNotes: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  tags: string[];
  characterBook: Record<string, unknown> | null;
  regexScripts: Record<string, unknown>[];
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function parseSillyTavernCard(value: unknown): SillyTavernCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  const data = root.data && typeof root.data === "object" && !Array.isArray(root.data)
    ? root.data as Record<string, unknown>
    : root;
  const spec = asString(root.spec);
  const looksLikeCard = /^chara_card_v[23]/i.test(spec)
    || "first_mes" in data
    || "alternate_greetings" in data
    || "mes_example" in data;
  if (!looksLikeCard) return null;

  const name = asString(data.name).trim();
  if (!name) throw new Error("酒馆角色卡缺少角色名称。");
  const tags = Array.isArray(data.tags)
    ? data.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim()).filter(Boolean)
    : [];
  const alternateGreetings = Array.isArray(data.alternate_greetings)
    ? data.alternate_greetings.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : [];
  const rootExtensions = root.extensions && typeof root.extensions === "object" && !Array.isArray(root.extensions)
    ? root.extensions as Record<string, unknown>
    : {};
  const dataExtensions = data.extensions && typeof data.extensions === "object" && !Array.isArray(data.extensions)
    ? data.extensions as Record<string, unknown>
    : {};
  const extensions = { ...rootExtensions, ...dataExtensions };
  let rawRegexScripts: unknown = extensions.regex_scripts ?? extensions.regexScripts;
  if (typeof rawRegexScripts === "string") {
    try { rawRegexScripts = JSON.parse(rawRegexScripts); } catch { rawRegexScripts = null; }
  }
  if (rawRegexScripts && typeof rawRegexScripts === "object" && !Array.isArray(rawRegexScripts)) {
    const wrapped = rawRegexScripts as Record<string, unknown>;
    rawRegexScripts = Array.isArray(wrapped.scripts)
      ? wrapped.scripts
      : Array.isArray(wrapped.regex_scripts)
        ? wrapped.regex_scripts
        : Array.isArray(wrapped.regexScripts)
          ? wrapped.regexScripts
          : Object.values(wrapped);
  }
  const regexScripts = (Array.isArray(rawRegexScripts) ? rawRegexScripts : [])
    .filter((item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
      && (typeof (item as Record<string, unknown>).findRegex === "string"
        || typeof (item as Record<string, unknown>).regex === "string"));

  return {
    name,
    description: asString(data.description),
    personality: asString(data.personality),
    scenario: asString(data.scenario),
    firstMessage: asString(data.first_mes),
    alternateGreetings,
    exampleDialogue: asString(data.mes_example),
    creator: asString(data.creator),
    characterVersion: asString(data.character_version),
    creatorNotes: asString(data.creator_notes),
    systemPrompt: asString(data.system_prompt),
    postHistoryInstructions: asString(data.post_history_instructions),
    tags,
    characterBook: data.character_book && typeof data.character_book === "object" && !Array.isArray(data.character_book)
      ? data.character_book as Record<string, unknown>
      : null,
    regexScripts,
  };
}

/** Extract the SillyTavern V2/V3 metadata JSON from PNG tEXt/iTXt chunks. */
export function readSillyTavernCardFromPng(buffer: ArrayBuffer): SillyTavernCard | null {
  const bytes = new Uint8Array(buffer);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((byte, index) => bytes[index] === byte)) return null;
  const view = new DataView(buffer);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    if (length > bytes.length - offset - 12) return null;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    let keyword = "";
    let payload = "";
    if (type === "tEXt") {
      const split = chunk.indexOf(0);
      if (split > 0) {
        keyword = new TextDecoder().decode(chunk.subarray(0, split)).toLowerCase();
        payload = new TextDecoder("latin1").decode(chunk.subarray(split + 1));
      }
    } else if (type === "iTXt") {
      const split = chunk.indexOf(0);
      if (split > 0) {
        keyword = new TextDecoder().decode(chunk.subarray(0, split)).toLowerCase();
        let cursor = split + 1;
        const compressed = chunk[cursor] === 1;
        cursor += 2; // compression flag + method
        const languageEnd = chunk.indexOf(0, cursor);
        if (languageEnd >= 0) {
          const translatedEnd = chunk.indexOf(0, languageEnd + 1);
          if (translatedEnd >= 0 && !compressed) {
            payload = new TextDecoder().decode(chunk.subarray(translatedEnd + 1));
          }
        }
      }
    }
    if (keyword === "chara" || keyword === "ccv3") {
      try {
        const json = decodeBase64Utf8(payload.trim());
        const parsed = JSON.parse(json) as unknown;
        const card = parseSillyTavernCard(parsed);
        if (card) return card;
      } catch (error) {
        if (error instanceof Error && error.message.includes("缺少角色名称")) throw error;
        throw new Error("酒馆 PNG 角色卡数据损坏或格式不受支持。");
      }
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return null;
}

/** Read and return the complete raw V2/V3 card JSON embedded in a PNG. */
export function readSillyTavernCardRawFromPng(buffer: ArrayBuffer): Record<string, unknown> | null {
  const bytes = new Uint8Array(buffer);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((byte, index) => bytes[index] === byte)) return null;
  const view = new DataView(buffer);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    if (length > bytes.length - offset - 12) return null;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    let keyword = "";
    let payload = "";
    if (type === "tEXt") {
      const split = chunk.indexOf(0);
      if (split > 0) {
        keyword = new TextDecoder().decode(chunk.subarray(0, split)).toLowerCase();
        payload = new TextDecoder("latin1").decode(chunk.subarray(split + 1));
      }
    } else if (type === "iTXt") {
      const split = chunk.indexOf(0);
      if (split > 0) {
        keyword = new TextDecoder().decode(chunk.subarray(0, split)).toLowerCase();
        let cursor = split + 1;
        const compressed = chunk[cursor] === 1;
        cursor += 2;
        const languageEnd = chunk.indexOf(0, cursor);
        if (languageEnd >= 0) {
          const translatedEnd = chunk.indexOf(0, languageEnd + 1);
          if (translatedEnd >= 0 && !compressed) {
            payload = new TextDecoder().decode(chunk.subarray(translatedEnd + 1));
          }
        }
      }
    }
    if (keyword === "chara" || keyword === "ccv3") {
      try {
        const raw = JSON.parse(decodeBase64Utf8(payload.trim())) as unknown;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
        if (!parseSillyTavernCard(raw)) return null;
        return raw as Record<string, unknown>;
      } catch (error) {
        if (error instanceof Error && error.message.includes("缺少角色名称")) throw error;
        throw new Error("酒馆 PNG 角色卡数据损坏或格式不受支持。");
      }
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return null;
}

/** Convert the card's text-only content into Float's single persona field without silently dropping ST-only fields. */
export function sillyTavernCardToPersona(card: SillyTavernCard): string {
  const sections: string[] = [];
  const add = (title: string, value: string) => {
    const text = value.trim();
    if (text) sections.push(`【${title}】\n${text}`);
  };
  add("角色描述", card.description);
  add("场景", card.scenario);
  add("开场白", card.firstMessage);
  card.alternateGreetings.forEach((greeting, index) => add(`备用开场白 ${index + 1}`, greeting));
  add("示例对话", card.exampleDialogue);
  add("系统提示词", card.systemPrompt);
  add("历史消息指令", card.postHistoryInstructions);
  add("作者备注", card.creatorNotes);
  add("作者", card.creator);
  add("角色版本", card.characterVersion);
  return sections.join("\n\n");
}
