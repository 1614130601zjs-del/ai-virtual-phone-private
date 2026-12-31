import { kvGet, kvSet } from "@/lib/kv-db";

export type AvatarFrameMode = "preset" | "image" | "css";
export type AvatarFrameConfig = {
  mode: AvatarFrameMode;
  preset: "cute" | "glow" | "none";
  imageId: string;
  imageUrl: string;
  sizePct: number;
  offsetX: number;
  offsetY: number;
  rotate: number;
  flipX: boolean;
  opacity: number;
  layer: "front" | "back";
  css: string;
};
export type AvatarFramePreset = { id: string; name: string; side?: "user" | "char" | "npc-default" | "npc"; frame: AvatarFrameConfig };
export type AvatarFrameStore = {
  version: 1;
  user: AvatarFrameConfig;
  charById: Record<string, AvatarFrameConfig>;
  npcDefault: AvatarFrameConfig;
  npcById: Record<string, AvatarFrameConfig>;
  /** 每个聊天、每个参与者单独使用的头像框；不会写入全局 user / charById。 */
  sessionById: Record<string, Record<string, AvatarFrameConfig>>;
  presets: AvatarFramePreset[];
};

export const AVATAR_FRAME_STORAGE_KEY = "ai_phone_avatar_frame_workshop_v1";
/** 默认不装饰头像；用户主动选择的图片/CSS/内置头像框配置仍按原样保留。 */
export const DEFAULT_AVATAR_FRAME: AvatarFrameConfig = {
  mode: "preset", preset: "none", imageId: "", imageUrl: "",
  sizePct: 132, offsetX: 0, offsetY: 0, rotate: 0, flipX: false, opacity: 100,
  layer: "front", css: "",
};
export const DEFAULT_NPC_AVATAR_FRAME: AvatarFrameConfig = {
  ...DEFAULT_AVATAR_FRAME,
  preset: "none",
};

const LEGACY_AUTO_DEFAULT_AVATAR_FRAME: AvatarFrameConfig = {
  ...DEFAULT_AVATAR_FRAME,
  preset: "cute",
};

function isLegacyAutoDefaultFrame(frame: AvatarFrameConfig): boolean {
  return frame.mode === "preset" && frame.preset === "cute" &&
    !frame.imageId && !frame.imageUrl && frame.sizePct === 132 &&
    frame.offsetX === 0 && frame.offsetY === 0 && frame.rotate === 0 &&
    frame.flipX === false && frame.opacity === 100 && frame.layer === "front" && !frame.css;
}

function normalizeFrame(value: unknown, fallback: AvatarFrameConfig = DEFAULT_AVATAR_FRAME): AvatarFrameConfig {
  const raw = value && typeof value === "object" ? value as Partial<AvatarFrameConfig> : {};
  return {
    ...fallback,
    ...raw,
    mode: raw.mode === "image" || raw.mode === "css" || raw.mode === "preset" ? raw.mode : fallback.mode,
    preset: raw.preset === "cute" || raw.preset === "glow" || raw.preset === "none" ? raw.preset : fallback.preset,
    imageId: typeof raw.imageId === "string" ? raw.imageId : "",
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : "",
    sizePct: clamp(raw.sizePct, 40, 240, fallback.sizePct),
    offsetX: clamp(raw.offsetX, -80, 80, fallback.offsetX),
    offsetY: clamp(raw.offsetY, -80, 80, fallback.offsetY),
    rotate: clamp(raw.rotate, -180, 180, fallback.rotate),
    flipX: typeof raw.flipX === "boolean" ? raw.flipX : fallback.flipX,
    opacity: clamp(raw.opacity, 0, 100, fallback.opacity),
    layer: raw.layer === "back" || raw.layer === "front" ? raw.layer : fallback.layer,
    css: typeof raw.css === "string" ? raw.css.slice(0, 30000) : fallback.css,
  };
}
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
export function readAvatarFrameStore(): AvatarFrameStore {
  const raw = kvGet(AVATAR_FRAME_STORAGE_KEY);
  if (!raw) return { version: 1, user: { ...DEFAULT_AVATAR_FRAME }, charById: {}, npcDefault: { ...DEFAULT_NPC_AVATAR_FRAME }, npcById: {}, sessionById: {}, presets: [] };
  try {
    const value = JSON.parse(raw) as Partial<AvatarFrameStore>;
    const charById: Record<string, AvatarFrameConfig> = {};
    const npcById: Record<string, AvatarFrameConfig> = {};
    const sessionById: Record<string, Record<string, AvatarFrameConfig>> = {};
    // 历史版本可能把 cute 默认框写入角色、NPC 或单个聊天参与者的存储项。
    // 仅迁移与旧自动默认值完全一致的配置，保留所有主动调整过的头像框。
    const migrateAutoDefault = (frame: unknown): AvatarFrameConfig => {
      const normalized = normalizeFrame(frame, LEGACY_AUTO_DEFAULT_AVATAR_FRAME);
      return isLegacyAutoDefaultFrame(normalized) ? { ...DEFAULT_AVATAR_FRAME } : normalized;
    };
    Object.entries(value.charById || {}).forEach(([id, frame]) => { charById[id] = migrateAutoDefault(frame); });
    Object.entries(value.npcById || {}).forEach(([id, frame]) => { npcById[id] = migrateAutoDefault(frame); });
    Object.entries((value as Partial<AvatarFrameStore>).sessionById || {}).forEach(([sessionId, people]) => {
      sessionById[sessionId] = {};
      Object.entries(people || {}).forEach(([personKey, frame]) => { sessionById[sessionId][personKey] = migrateAutoDefault(frame); });
    });
    return {
      version: 1,
      // 旧版本曾把 cute 作为自动默认值写入 user；仅迁移这份未改动的默认配置，保留用户自定义头像框。
      user: (() => {
        const userFrame = normalizeFrame(value.user, LEGACY_AUTO_DEFAULT_AVATAR_FRAME);
        return isLegacyAutoDefaultFrame(userFrame) ? { ...DEFAULT_AVATAR_FRAME } : userFrame;
      })(),
      charById,
      npcDefault: migrateAutoDefault(value.npcDefault),
      npcById,
      sessionById,
      presets: Array.isArray(value.presets) ? value.presets.slice(0, 100).map((p) => ({
        id: String(p.id || ""),
        name: String(p.name || "未命名方案").slice(0, 40),
        side: p.side === "user" || p.side === "char" || p.side === "npc" || p.side === "npc-default" ? p.side : undefined,
        frame: normalizeFrame(p.frame),
      })).filter(p => p.id) : [],
    };
  } catch {
    return { version: 1, user: { ...DEFAULT_AVATAR_FRAME }, charById: {}, npcDefault: { ...DEFAULT_NPC_AVATAR_FRAME }, npcById: {}, sessionById: {}, presets: [] };
  }
}
export function writeAvatarFrameStore(store: AvatarFrameStore): void {
  kvSet(AVATAR_FRAME_STORAGE_KEY, JSON.stringify(store));
}
export function resolveAvatarFrame(store: AvatarFrameStore, side: "user" | "char" | "npc", id?: string): AvatarFrameConfig {
  if (side === "user") return store.user;
  if (side === "char") return id ? store.charById[id] || DEFAULT_AVATAR_FRAME : DEFAULT_AVATAR_FRAME;
  return (id && store.npcById[id]) || store.npcDefault;
}
