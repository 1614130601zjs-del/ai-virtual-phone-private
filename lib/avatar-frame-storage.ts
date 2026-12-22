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
  presets: AvatarFramePreset[];
};

export const AVATAR_FRAME_STORAGE_KEY = "ai_phone_avatar_frame_workshop_v1";
export const DEFAULT_AVATAR_FRAME: AvatarFrameConfig = {
  mode: "preset", preset: "none", imageId: "", imageUrl: "",
  sizePct: 120, offsetX: 0, offsetY: 0, rotate: 0, opacity: 100,
  layer: "front", css: "",
};

function normalizeFrame(value: unknown): AvatarFrameConfig {
  const raw = value && typeof value === "object" ? value as Partial<AvatarFrameConfig> : {};
  return {
    ...DEFAULT_AVATAR_FRAME,
    ...raw,
    mode: raw.mode === "image" || raw.mode === "css" ? raw.mode : "preset",
    preset: raw.preset === "cute" || raw.preset === "glow" ? raw.preset : "none",
    imageId: typeof raw.imageId === "string" ? raw.imageId : "",
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : "",
    sizePct: clamp(raw.sizePct, 40, 240, 120),
    offsetX: clamp(raw.offsetX, -80, 80, 0),
    offsetY: clamp(raw.offsetY, -80, 80, 0),
    rotate: clamp(raw.rotate, -180, 180, 0),
    opacity: clamp(raw.opacity, 0, 100, 100),
    layer: raw.layer === "back" ? "back" : "front",
    css: typeof raw.css === "string" ? raw.css.slice(0, 30000) : "",
  };
}
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
export function readAvatarFrameStore(): AvatarFrameStore {
  const raw = kvGet(AVATAR_FRAME_STORAGE_KEY);
  if (!raw) return { version: 1, user: { ...DEFAULT_AVATAR_FRAME }, charById: {}, npcDefault: { ...DEFAULT_AVATAR_FRAME }, npcById: {}, presets: [] };
  try {
    const value = JSON.parse(raw) as Partial<AvatarFrameStore>;
    const charById: Record<string, AvatarFrameConfig> = {};
    const npcById: Record<string, AvatarFrameConfig> = {};
    Object.entries(value.charById || {}).forEach(([id, frame]) => { charById[id] = normalizeFrame(frame); });
    Object.entries(value.npcById || {}).forEach(([id, frame]) => { npcById[id] = normalizeFrame(frame); });
    return {
      version: 1,
      user: normalizeFrame(value.user),
      charById,
      npcDefault: normalizeFrame(value.npcDefault),
      npcById,
      presets: Array.isArray(value.presets) ? value.presets.slice(0, 100).map((p) => ({
        id: String(p.id || ""),
        name: String(p.name || "未命名方案").slice(0, 40),
        side: p.side === "user" || p.side === "char" || p.side === "npc" || p.side === "npc-default" ? p.side : undefined,
        frame: normalizeFrame(p.frame),
      })).filter(p => p.id) : [],
    };
  } catch {
    return { version: 1, user: { ...DEFAULT_AVATAR_FRAME }, charById: {}, npcDefault: { ...DEFAULT_AVATAR_FRAME }, npcById: {}, presets: [] };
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
