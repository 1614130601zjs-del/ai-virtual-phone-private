"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { ImagePlus, Save, Trash2, X, Copy, RotateCcw } from "lucide-react";
import type { ChatSession } from "@/lib/chat-storage";
import { loadCharacters } from "@/lib/character-storage";
import { saveChatImageToIndexedDB, getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { describeAssetSaveError } from "@/lib/theme-storage";
import {
  DEFAULT_AVATAR_FRAME, DEFAULT_NPC_AVATAR_FRAME, readAvatarFrameStore, writeAvatarFrameStore, resolveAvatarFrame,
  type AvatarFrameConfig, type AvatarFramePreset, type AvatarFrameStore,
} from "@/lib/avatar-frame-storage";

type Side = "user" | "char" | "npc-default" | "npc";
type Props = { session: ChatSession; onClose: () => void };

function cloneFrame(frame: AvatarFrameConfig): AvatarFrameConfig { return { ...frame }; }

function splitCssDeclarations(block: string): string[] {
  const out: string[] = [];
  let current = "", quote: string | null = null, parenDepth = 0;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (quote) {
      current += ch;
      if (ch === "\\" && i + 1 < block.length) current += block[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "\"" || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === ";" && parenDepth === 0) { out.push(current); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) out.push(current);
  return out;
}
function mirrorCssDeclarationsBlock(bodyText: string): string {
  const comments: string[] = [];
  const masked = bodyText.replace(/\/\*[\s\S]*?\*\//g, m => { comments.push(m); return `__QQ_MIR_CMT_${comments.length - 1}__`; });
  const swap: Record<string, string> = {
    "margin-left":"margin-right","margin-right":"margin-left","padding-left":"padding-right","padding-right":"padding-left",
    "border-left":"border-right","border-right":"border-left","border-left-color":"border-right-color","border-right-color":"border-left-color",
    "border-left-width":"border-right-width","border-right-width":"border-left-width","border-left-style":"border-right-style","border-right-style":"border-left-style",
    "border-top-left-radius":"border-top-right-radius","border-top-right-radius":"border-top-left-radius",
    "border-bottom-left-radius":"border-bottom-right-radius","border-bottom-right-radius":"border-bottom-left-radius",
  };
  const rebuilt = splitCssDeclarations(masked).map(raw => {
    const lead = raw.match(/^\s*/)?.[0] || "";
    const value = raw.trim();
    if (!value) return "";
    const colon = value.indexOf(":");
    if (colon < 0) return raw;
    const propRaw = value.slice(0, colon).trim(), prop = propRaw.toLowerCase();
    let val = value.slice(colon + 1).trim();
    const important = val.match(/(\s*!important)\s*$/i)?.[1] || "";
    const pure = important ? val.slice(0, -important.length).trim() : val;
    if (prop === "left" || prop === "right") {
      if (pure === "50%") return `${lead}${propRaw}: ${pure}${important};`;
      return `${lead}${prop === "left" ? "right" : "left"}: ${pure}${important};`;
    }
    if (prop === "inset") {
      const t = pure.split(/\s+/).filter(Boolean);
      return `${lead}${propRaw}: ${t.length === 4 ? [t[0],t[3],t[2],t[1]].join(" ") : pure}${important};`;
    }
    if (prop === "border-radius" && !pure.includes("/")) {
      const t = pure.split(/\s+/).filter(Boolean);
      return `${lead}${propRaw}: ${t.length === 4 ? [t[1],t[0],t[3],t[2]].join(" ") : pure}${important};`;
    }
    if (prop === "transform-origin") return `${lead}${propRaw}: ${pure.replace(/\b(left|right)\b/gi,m => m.toLowerCase()==="left"?"right":"left")}${important};`;
    if (swap[prop]) return `${lead}${swap[prop]}: ${pure}${important};`;
    return `${lead}${propRaw}: ${pure}${important};`;
  }).filter(Boolean).join("\n");
  return rebuilt.replace(/__QQ_MIR_CMT_(\d+)__/g, (_m, n) => comments[Number(n)] || "");
}
function mirrorFrameCssLayout(css: string): string {
  const source = String(css || "");
  if (!source.trim()) return source;
  if (!source.includes("{") || !source.includes("}")) return mirrorCssDeclarationsBlock(source);
  let out = "", buffer = "", depth = 0, rawAtRule = false, groupAtRule = false;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "/" && source[i+1] === "*") {
      const end = source.indexOf("*/", i+2), comment = end < 0 ? source.slice(i) : source.slice(i,end+2);
      out += buffer + comment; buffer = ""; i = end < 0 ? source.length : end+1; continue;
    }
    const ch = source[i];
    if (ch === "{") {
      const head = buffer.trim();
      if (depth === 0 && head.startsWith("@")) {
        if (/^@(keyframes|-webkit-keyframes|font-face)\b/i.test(head)) { rawAtRule = true; groupAtRule = false; }
        else { groupAtRule = true; rawAtRule = false; }
      }
      out += buffer + "{"; buffer = ""; depth++;
    } else if (ch === "}") {
      if (rawAtRule) out += buffer + "}";
      else if ((depth === 1 && !groupAtRule) || (depth === 2 && groupAtRule)) out += "\n" + mirrorCssDeclarationsBlock(buffer) + "\n}";
      else out += buffer + "}";
      buffer = ""; depth = Math.max(0,depth-1);
      if (!depth) { rawAtRule = false; groupAtRule = false; }
    } else buffer += ch;
  }
  return out + buffer;
}
function mirrorFrame(frame: AvatarFrameConfig): AvatarFrameConfig {
  const next = cloneFrame(frame);
  next.offsetX = -next.offsetX;
  next.rotate = -next.rotate;
  next.css = mirrorFrameCssLayout(next.css);
  return next;
}
function rewriteFrameRuleSelectors(css: string, transformHeader: (header: string) => string): string {
  let out = "", buffer = "", depth = 0, rawAtRule = false;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const comment = end < 0 ? css.slice(i) : css.slice(i, end + 2);
      out += buffer + comment; buffer = "";
      if (end < 0) return out;
      i = end + 1;
      continue;
    }
    const ch = css[i];
    if (ch === "{") {
      const head = buffer.trim();
      if (depth === 0 && head.startsWith("@")) rawAtRule = /^@(keyframes|-webkit-keyframes|font-face)\b/i.test(head);
      out += (rawAtRule ? buffer : transformHeader(buffer)) + "{";
      buffer = ""; depth++;
    } else if (ch === "}") {
      out += buffer + "}"; buffer = ""; depth = Math.max(0, depth - 1);
      if (depth === 0) rawAtRule = false;
    } else buffer += ch;
  }
  return out + buffer;
}
function cssForFrame(css: string, scope = ".avf-root"): string {
  const source = css.trim()
    .replace(/\.qq-(?:char|user)-avatar-wrap::after/g, ".avf-root::after")
    .replace(/\.qq-(?:char|user|char-side|user-side)?[^,{]*\.qq-avatar-frame/g, ".avf-decoration")
    .replace(/\.qq-avatar-frame/g, ".avf-decoration");
  if (!source) return "";
  if (!source.includes("{") || !source.includes("}")) return `${scope} .avf-decoration { ${source} }`;
  return rewriteFrameRuleSelectors(source, header => {
    const selectors = header.split(",").map(value => value.trim()).filter(Boolean);
    return selectors.map(selector => {
      if (selector.startsWith("@") || selector === "from" || selector === "to" || /^\d+%$/.test(selector)) return selector;
      if (selector.startsWith(".avf-root")) return `${scope}${selector.slice(".avf-root".length)}`;
      return `${scope} ${selector}`;
    }).join(", ");
  });
}

function AvatarFrameCropper({ source, isGif, onCancel, onConfirm }: {
  source: string; isGif: boolean; onCancel: () => void; onConfirm: (value: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; scale: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [scale, setScale] = useState(1);
  const [baseScale, setBaseScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [circle, setCircle] = useState(true);
  const stageSize = 256;
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!alive) return;
      imageRef.current = img;
      const contain = Math.min(stageSize / img.naturalWidth, stageSize / img.naturalHeight);
      setBaseScale(contain);
      setScale(contain);
      setOffset({ x: 0, y: 0 });
      setReady(true);
    };
    img.onerror = () => { if (alive) setReady(false); };
    img.src = source;
    return () => { alive = false; img.onload = null; img.onerror = null; };
  }, [source]);
  useEffect(() => {
    const canvas = canvasRef.current, img = imageRef.current;
    if (!canvas || !img || !ready) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, stageSize, stageSize);
    const width = img.naturalWidth * scale, height = img.naturalHeight * scale;
    ctx.drawImage(img, (stageSize-width)/2+offset.x, (stageSize-height)/2+offset.y, width, height);
  }, [ready, scale, offset]);
  const pointerDistance = (points: Map<number, { x: number; y: number }>) => {
    const values = [...points.values()];
    return values.length < 2 ? 0 : Math.hypot(values[0].x-values[1].x, values[0].y-values[1].y);
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x:event.clientX, y:event.clientY });
    if (pointersRef.current.size >= 2) {
      dragRef.current = null;
      pinchRef.current = { distance:pointerDistance(pointersRef.current), scale };
    } else dragRef.current = { x:event.clientX, y:event.clientY };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x:event.clientX, y:event.clientY });
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const distance = pointerDistance(pointersRef.current);
      if (pinchRef.current.distance > 0) setScale(Math.max(baseScale*0.4,Math.min(baseScale*4.5,pinchRef.current.scale*distance/pinchRef.current.distance)));
      return;
    }
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.x, dy = event.clientY - dragRef.current.y;
    dragRef.current = { x:event.clientX, y:event.clientY };
    setOffset(value => ({ x:value.x+dx, y:value.y+dy }));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(event.pointerId);
    pinchRef.current = null;
    const remaining = [...pointersRef.current.values()][0];
    dragRef.current = remaining || null;
  };
  const confirm = () => {
    if (!ready || !canvasRef.current) return;
    try {
      const output = document.createElement("canvas");
      output.width = 360; output.height = 360;
      const ctx = output.getContext("2d");
      const img = imageRef.current;
      if (!ctx || !img) return;
      const ratio = 360 / stageSize;
      const width = img.naturalWidth * scale * ratio, height = img.naturalHeight * scale * ratio;
      ctx.drawImage(img, (360-width)/2+offset.x*ratio, (360-height)/2+offset.y*ratio, width, height);
      onConfirm(output.toDataURL("image/png"));
    } catch {
      onConfirm(source);
    }
  };
  return (
    <div className="fixed inset-0 z-[260] flex items-center justify-center bg-black/70 p-3" onClick={onCancel}>
      <section className="w-full max-w-sm rounded-2xl bg-[var(--c-card)] p-4 text-[var(--c-text)] space-y-3" onClick={event => event.stopPropagation()}>
        <div className="flex items-center justify-between"><strong className="text-sm">裁剪头像框图片</strong><button type="button" onClick={onCancel} aria-label="关闭"><X size={19}/></button></div>
        <div className="flex justify-center">
          <div className="relative h-64 w-64 overflow-hidden rounded-xl bg-[var(--c-input)]" style={{ touchAction: "none" }}>
            <canvas ref={canvasRef} width={256} height={256} className="h-64 w-64 cursor-move" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={event => { event.preventDefault(); setScale(value => Math.max(baseScale*0.4,Math.min(baseScale*4.5,value*(event.deltaY<0?1.08:0.92)))); }}/>
            <div className={"pointer-events-none absolute inset-0 border border-white/80 " + (circle ? "rounded-full" : "rounded-none")}/>
            {!ready && <div className="absolute inset-0 grid place-items-center text-xs opacity-60">正在载入图片…</div>}
          </div>
        </div>
        <div className="flex items-center justify-between text-xs"><span>缩放</span><span>{baseScale ? Math.round(scale/baseScale*100) : 100}%</span></div>
        <input aria-label="图片缩放" type="range" min={baseScale*0.4} max={baseScale*4.5} step={Math.max(baseScale/200,0.001)} value={scale} onChange={event => setScale(Number(event.target.value))} className="w-full" disabled={!ready}/>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => {setScale(baseScale);setOffset({x:0,y:0});}}>居中复位</button>
          <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => {const img=imageRef.current;if(img){const contain=Math.min(256/img.naturalWidth,256/img.naturalHeight);setScale(contain);setBaseScale(contain);setOffset({x:0,y:0});}}}>完整适应</button>
          <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => setCircle(value=>!value)}>参考线：{circle?"圆形":"方形"}</button>
        </div>
        <p className="text-xs opacity-60">{isGif ? "裁剪会生成静态 PNG；选择“直接用原图”可保留 GIF 动效。" : "拖动图片调整位置，滑杆或滚轮缩放；输出保留 PNG 透明通道。"}</p>
        <div className="flex gap-2">
          <button type="button" className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm" onClick={onCancel}>取消</button>
          <button type="button" className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm" onClick={() => onConfirm(source)}>直接用原图</button>
          <button type="button" disabled={!ready} className="flex-1 rounded-lg bg-[var(--c-accent)] px-3 py-2 text-sm text-white disabled:opacity-40" onClick={confirm}>确认裁剪</button>
        </div>
      </section>
    </div>
  );
}

export function AvatarFrameOverlay({ side, targetId, children }: {
  side: "user" | "char" | "npc"; targetId?: string; children: ReactNode;
}) {
  const [frame, setFrame] = useState<AvatarFrameConfig>(() => resolveAvatarFrame(readAvatarFrameStore(), side, targetId));
  const [image, setImage] = useState("");
  useEffect(() => {
    const refresh = () => setFrame(resolveAvatarFrame(readAvatarFrameStore(), side, targetId));
    window.addEventListener("avatar-frame-store-updated", refresh);
    return () => window.removeEventListener("avatar-frame-store-updated", refresh);
  }, [side, targetId]);
  useEffect(() => {
    let alive = true;
    if (frame.imageId) {
      getChatImageFromIndexedDB(frame.imageId).then(value => { if (alive) setImage(value || ""); });
    } else setImage(frame.imageUrl || "");
    return () => { alive = false; };
  }, [frame.imageId, frame.imageUrl]);
  const imageMode = frame.mode === "image" && Boolean(image);
  const scopeClass = "avf-" + side + "-" + (targetId || "default").replace(/[^a-z0-9_-]/gi, "_");
  const customCss = frame.mode === "css" ? cssForFrame(frame.css, "." + scopeClass) : "";
  return (
    <div className={"avf-root " + scopeClass} style={{ position: "relative", display: "inline-flex", overflow: "visible", isolation: "isolate" }}>
      {children}
      {frame.mode === "preset" && frame.preset !== "none" && (
        <span aria-hidden="true" className={`avf-decoration avf-${frame.preset}`} style={{ position: "absolute", pointerEvents: "none", zIndex: frame.layer === "back" ? 0 : 4, opacity: frame.opacity / 100 }} />
      )}
      {imageMode && (
        <img aria-hidden="true" src={image} alt="" draggable={false}
          style={{ position: "absolute", left: "50%", top: "50%", width: `${frame.sizePct}%`, height: `${frame.sizePct}%`, objectFit: "contain", maxWidth: "none", transform: `translate(calc(-50% + ${frame.offsetX}px), calc(-50% + ${frame.offsetY}px)) rotate(${frame.rotate}deg)`, opacity: frame.opacity / 100, pointerEvents: "none", zIndex: frame.layer === "back" ? 0 : 5 }} />
      )}
      {frame.mode === "css" && <span aria-hidden="true" className="avf-decoration" style={{ position:"absolute", pointerEvents:"none", zIndex:frame.layer === "back" ? 0 : 5, opacity:frame.opacity/100 }} />}
      {customCss && <style>{customCss + "\n." + scopeClass + " .avf-decoration{opacity:" + (frame.opacity / 100) + ";z-index:" + (frame.layer === "back" ? 0 : 5) + ";}"}</style>}
      <style>{`
        .avf-decoration{box-sizing:border-box}
        .avf-cute{inset:-3px;border-radius:30%;border:2px solid transparent;background:linear-gradient(135deg,#FFB5C8,#B5D9FF) border-box;-webkit-mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);-webkit-mask-composite:xor;mask-composite:exclude;filter:drop-shadow(0 0 4px rgba(255,145,205,.45))}
        .avf-root[class*="avf-char-"] .avf-cute{background:linear-gradient(135deg,#FFB5C8,#B5D9FF) border-box}
        .avf-root[class*="avf-user-"] .avf-cute,.avf-root.avf-user-preview .avf-cute{background:linear-gradient(135deg,#74CCFF,#A69BFF) border-box}
        .avf-cute::after{content:"✦";position:absolute;right:-3px;bottom:-2px;font-size:11px;line-height:1;text-shadow:0 0 3px #fff,0 0 3px #fff;pointer-events:none;z-index:4;color:#FF8FB1}
        .avf-root[class*="avf-user-"] .avf-cute::after,.avf-root.avf-user-preview .avf-cute::after{color:#36A3FF}
        .avf-glow{inset:-2px;border:2px solid rgba(255,255,255,.92);border-radius:30%;box-shadow:0 0 0 2px rgba(255,255,255,.92),0 0 8px rgba(255,160,190,.65)}
        .avf-root[class*="avf-user-"] .avf-glow,.avf-root.avf-user-preview .avf-glow{box-shadow:0 0 0 2px rgba(255,255,255,.92),0 0 8px rgba(116,204,255,.7)}
      `}</style>
    </div>
  );
}

export function AvatarFrameWorkshop({ session, onClose }: Props) {
  const characters = useMemo(() => {
    const all = loadCharacters();
    const ids = session.isGroup ? (session.participantIds || []) : [session.contactId];
    return all.filter(c => ids.includes(c.id));
  }, [session.contactId, session.isGroup, session.participantIds]);
  const [store, setStore] = useState<AvatarFrameStore>(() => readAvatarFrameStore());
  const [side, setSide] = useState<Side>("char");
  const [targetId, setTargetId] = useState(characters[0]?.id || session.contactId);
  const [draft, setDraft] = useState<AvatarFrameConfig>(() => cloneFrame(DEFAULT_AVATAR_FRAME));
  const [presetName, setPresetName] = useState("");
  const [status, setStatus] = useState("");
  const [previewImage, setPreviewImage] = useState("");
  const [cropSource, setCropSource] = useState("");
  const [cropOriginalFile, setCropOriginalFile] = useState<File | null>(null);
  const [cropIsGif, setCropIsGif] = useState(false);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    if (draft.imageId) getChatImageFromIndexedDB(draft.imageId).then(value => { if (alive) setPreviewImage(value || ""); });
    else setPreviewImage(draft.imageUrl || "");
    return () => { alive = false; };
  }, [draft.imageId, draft.imageUrl]);
  const targetFrame = (nextStore: AvatarFrameStore, nextSide: Side, id: string) => {
    if (nextSide === "user") return nextStore.user;
    if (nextSide === "char") return nextStore.charById[id] || DEFAULT_AVATAR_FRAME;
    if (nextSide === "npc") return nextStore.npcById[id] || nextStore.npcDefault;
    return nextStore.npcDefault;
  };
  // Only a target switch should replace the draft; preset-library updates must not discard unsaved edits.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setDraft(cloneFrame(targetFrame(store, side, targetId))); }, [side, targetId]);
  const commit = (next: AvatarFrameConfig) => {
    const nextStore = { ...store, charById: { ...store.charById }, npcById: { ...store.npcById } };
    if (side === "user") nextStore.user = next;
    else if (side === "char") nextStore.charById[targetId] = next;
    else if (side === "npc") nextStore.npcById[targetId] = next;
    else nextStore.npcDefault = next;
    writeAvatarFrameStore(nextStore);
    setStore(nextStore);
    window.dispatchEvent(new Event("avatar-frame-store-updated"));
  };
  const update = (patch: Partial<AvatarFrameConfig>) => setDraft(current => ({ ...current, ...patch }));
  const upload = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setStatus("请选择图片文件"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") { setStatus("图片读取失败"); return; }
      setCropOriginalFile(file);
      setCropIsGif(file.type === "image/gif");
      setCropSource(reader.result);
    };
    reader.onerror = () => setStatus("图片读取失败");
    reader.readAsDataURL(file);
  };
  const finishCrop = async (dataUrl: string) => {
    setBusy(true);
    try {
      let file: File;
      const useOriginal = dataUrl === cropSource;
      if (cropOriginalFile && useOriginal) file = cropOriginalFile;
      else {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        const mime = useOriginal && blob.type.startsWith("image/") ? blob.type : "image/png";
        const extension = mime === "image/jpeg" ? "jpg" : (mime.split("/")[1] || "png");
        const baseName = (cropOriginalFile?.name || "avatar-frame").split(".").slice(0, -1).join(".") || "avatar-frame";
        file = new File([blob], baseName + "." + extension, { type: mime });
      }
      const id = await saveChatImageToIndexedDB(file);
      const next = { ...draft, mode: "image" as const, imageId: id, imageUrl: "" };
      setDraft(next); commit(next);
      setStatus(cropIsGif && file.type === "image/gif" ? "GIF 原图已保存，动效保留" : "裁剪图片已保存，透明通道保留");
      setCropSource(""); setCropOriginalFile(null);
    } catch (error) { setStatus(describeAssetSaveError(error, "图片保存失败")); }
    finally { setBusy(false); }
  };
  const savePreset = () => {
    const name = presetName.trim();
    if (!name) { setStatus("先填写方案名称"); return; }
    const existing = store.presets.find(p => p.name === name);
    const presets = existing
      ? store.presets.map(p => p.id === existing.id ? { ...p, side, frame: cloneFrame(draft) } : p)
      : [...store.presets, { id: crypto.randomUUID(), name, side, frame: cloneFrame(draft) }].slice(-100);
    const next = { ...store, presets };
    writeAvatarFrameStore(next); setStore(next); setPresetName("");
    setStatus(existing ? "已覆盖同名头像框方案" : "已保存到头像框库");
  };
  const applyPreset = (preset: AvatarFramePreset) => {
    const crossSide = (preset.side === "char" && side === "user") || (preset.side === "user" && side === "char");
    const next = crossSide ? mirrorFrame(preset.frame) : cloneFrame(preset.frame);
    setDraft(next); commit(next);
    setStatus(crossSide ? "已按目标侧自动镜像套用方案" : "已套用头像框方案");
  };
  const overwritePreset = (id: string) => { const next = { ...store, presets: store.presets.map(p => p.id === id ? { ...p, side, frame: cloneFrame(draft) } : p) }; writeAvatarFrameStore(next); setStore(next); setStatus("已覆盖该头像框方案"); };
  const removePreset = (id: string) => {
    const next = { ...store, presets: store.presets.filter(p => p.id !== id) };
    writeAvatarFrameStore(next); setStore(next);
  };
  const mirrorToOther = (shouldMirror = true) => {
    const next = shouldMirror ? mirrorFrame(draft) : cloneFrame(draft);
    const nextStore = { ...store, user: cloneFrame(store.user), charById: { ...store.charById }, npcById: { ...store.npcById } };
    if (side === "user") nextStore.charById[targetId] = next;
    else if (side === "char") nextStore.user = next;
    else if (side === "npc") nextStore.user = next;
    else nextStore.user = next;
    writeAvatarFrameStore(nextStore); setStore(nextStore); window.dispatchEvent(new Event("avatar-frame-store-updated"));
    setStatus(shouldMirror ? "已镜像复制到另一侧" : "已原方向复制到另一侧");
  };
  const selectedLabel = side === "user" ? "User" : side === "char" ? "Char" : side === "npc" ? "NPC 独立" : "NPC 通用兜底";
  return (
    <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4" onClick={onClose}>
      <section className="w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--c-card)] text-[var(--c-text)] p-4 space-y-4" onClick={e => e.stopPropagation()}>
        <header className="flex items-center justify-between"><div><h2 className="text-base font-semibold">头像框工坊</h2><p className="text-xs opacity-65 mt-1">独立于聊天头像保存，不修改原头像</p></div><button onClick={onClose} aria-label="关闭"><X size={20}/></button></header>
        <div className="grid grid-cols-2 gap-2">
          {(["char","user","npc-default","npc"] as Side[]).map(value => <button key={value} onClick={() => setSide(value)} className={`rounded-lg border px-3 py-2 text-sm ${side===value?"border-[var(--c-accent)] bg-[var(--c-accent)]/10":"border-[var(--c-border)]"}`}>{value==="char"?"Char（角色）":value==="user"?"User（用户）":value==="npc-default"?"NPC 通用兜底":"NPC 独立"}</button>)}
        </div>
        {(side === "char" || side === "npc") && <select value={targetId} onChange={e => setTargetId(e.target.value)} className="w-full rounded-lg border border-[var(--c-border)] bg-transparent p-2 text-sm">
          {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          {!characters.length && <option value={session.contactId}>{session.contactId}</option>}
        </select>}
        <div className="flex items-center gap-3 rounded-xl bg-[var(--c-input)] p-3">
          <div className={"avf-root avf-preview " + (side === "user" ? "avf-user-preview" : "avf-char-preview") + " relative w-10 h-10 shrink-0 overflow-visible flex items-center justify-center"} style={{isolation:"isolate",touchAction:"none"}} onPointerDown={e => { dragRef.current = { x:e.clientX, y:e.clientY, ox:draft.offsetX, oy:draft.offsetY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (dragRef.current && draft.mode === "image") update({offsetX:Math.max(-80,Math.min(80,dragRef.current.ox+(e.clientX-dragRef.current.x)*2)),offsetY:Math.max(-80,Math.min(80,dragRef.current.oy+(e.clientY-dragRef.current.y)*2))}); }} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}>
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-pink-300 to-violet-400"/>
            {draft.mode === "preset" && draft.preset !== "none" ? <span className={"absolute inset-[-4px] rounded-[30%] pointer-events-none " + (draft.preset === "glow" ? "border-2 border-pink-200 shadow-[0_0_10px_#f9a]" : "border-2 border-violet-300")} style={{opacity:draft.opacity/100}}/> : null}
            {draft.mode === "image" && previewImage ? <img src={previewImage} alt="" className="absolute max-w-none pointer-events-none" style={{width:draft.sizePct+"%",height:draft.sizePct+"%",objectFit:"contain",left:"50%",top:"50%",transform:"translate(-50%,-50%) translate("+draft.offsetX+"px,"+draft.offsetY+"px) rotate("+draft.rotate+"deg)",opacity:draft.opacity/100,zIndex:draft.layer==="back"?-1:3}}/> : null}
            {draft.mode === "css" ? <><span className="avf-decoration absolute inset-[-4px] rounded-[30%] pointer-events-none"/><style>{cssForFrame(draft.css, ".avf-preview")}</style></> : null}
          </div>
          <div className="min-w-0"><div className="text-sm font-medium">{selectedLabel} · 实时预览</div><div className="text-xs opacity-60">拖动图片可调整位置，滑杆可微调大小、偏移和旋转</div></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["preset","image","css"] as const).map(mode => <button key={mode} onClick={() => update({mode})} className={`rounded-lg px-3 py-2 text-sm ${draft.mode===mode?"bg-[var(--c-accent)] text-white":"bg-[var(--c-input)]"}`}>{mode==="preset"?"内置预设":mode==="image"?"上传图片 / 链接":"CSS 代码"}</button>)}
        </div>
        {draft.mode==="preset" && <div className="flex gap-2">{(["none","cute","glow"] as const).map(p => <button key={p} onClick={() => update({preset:p})} className={`rounded-lg border px-3 py-2 text-sm ${draft.preset===p?"border-[var(--c-accent)]":"border-[var(--c-border)]"}`}>{p==="none"?"无":p==="cute"?"渐变环 + 星芒":"柔光光环"}</button>)}</div>}
        {draft.mode==="image" && <div className="space-y-2">
          <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--c-border)] p-4 text-sm"><ImagePlus size={18}/>上传 PNG / WebP / GIF / JPEG<input type="file" accept="image/png,image/webp,image/gif,image/jpeg,image/apng" className="hidden" disabled={busy} onChange={e => { void upload(e.target.files?.[0]); e.currentTarget.value = ""; }}/></label>
          <input value={draft.imageUrl} onChange={e => update({imageUrl:e.target.value,imageId:""})} placeholder="或粘贴图片链接" className="w-full rounded-lg border border-[var(--c-border)] bg-transparent p-2 text-sm"/>
          {previewImage && <button type="button" className="w-full rounded-lg bg-[var(--c-input)] p-2 text-xs" onClick={() => {setCropOriginalFile(null);setCropIsGif(previewImage.startsWith("data:image/gif"));setCropSource(previewImage);}}>裁剪 / 移动当前图片</button>}
          <div className="flex items-center justify-between gap-2"><div className="text-xs opacity-60">裁剪输出保留透明 PNG；GIF 可直接使用原图保留动效。</div><button className="text-xs text-[var(--c-danger)]" onClick={() => update({imageId:"",imageUrl:""})}>清除图片</button></div>
        </div>}
        {draft.mode==="css" && <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:mirrorFrameCssLayout(draft.css)})}>左右镜像 CSS</button>
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:"inset: -4px; border: 2px dashed #C77D98; border-radius: 50%; box-shadow: 0 0 0 2px rgba(255,255,255,.85);"})}>虚线圆框</button>
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:"inset: -3px; border: 1.5px solid #1F242D; border-radius: 0; box-shadow: 2px 2px 0 rgba(31,36,45,.18);"})}>直角黑框</button>
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:"inset: -3px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #9CC8FF, 0 0 10px rgba(96,170,255,.7);"})}>发光白环</button>
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:(side === "user" ? ".qq-user-avatar-wrap" : ".qq-char-avatar-wrap") + "::after { content: '★'; position: absolute; right: -4px; top: -6px; font-size: 13px; line-height: 1; color: " + (side === "user" ? "#36A3FF" : "#FF8FB1") + "; text-shadow: 0 0 3px #fff; pointer-events: none; z-index: 4; }"})}>角标贴纸</button><button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:""})}>清空 CSS</button>
          </div>
          <textarea value={draft.css} onChange={e => update({css:e.target.value})} rows={7} placeholder="写 CSS 声明，也支持完整选择器规则。" className="w-full rounded-lg border border-[var(--c-border)] bg-transparent p-3 font-mono text-xs"/>
        </div>}
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label>大小 {draft.sizePct}%<input type="range" min="40" max="240" value={draft.sizePct} onChange={e=>update({sizePct:Number(e.target.value)})} className="w-full"/></label>
          <label>透明度 {draft.opacity}%<input type="range" min="0" max="100" value={draft.opacity} onChange={e=>update({opacity:Number(e.target.value)})} className="w-full"/></label>
          <label>水平偏移 {draft.offsetX}px<input type="range" min="-80" max="80" value={draft.offsetX} onChange={e=>update({offsetX:Number(e.target.value)})} className="w-full"/></label>
          <label>垂直偏移 {draft.offsetY}px<input type="range" min="-80" max="80" value={draft.offsetY} onChange={e=>update({offsetY:Number(e.target.value)})} className="w-full"/></label>
          <label>旋转 {draft.rotate}°<input type="range" min="-180" max="180" value={draft.rotate} onChange={e=>update({rotate:Number(e.target.value)})} className="w-full"/></label>
          <label>图层<select value={draft.layer} onChange={e=>update({layer:e.target.value as "front"|"back"})} className="mt-1 w-full rounded-lg border border-[var(--c-border)] bg-transparent p-2"><option value="front">头像框在前</option><option value="back">头像框在后</option></select></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => {commit(draft);setStatus("已保存");}} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-accent)] px-4 py-2 text-sm text-white"><Save size={16}/>保存当前侧</button>
          {side !== "npc" && side !== "npc-default" && <><button onClick={() => mirrorToOther(true)} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm"><Copy size={16}/>镜像复制到另一侧</button><button onClick={() => mirrorToOther(false)} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm"><Copy size={16}/>仅复制</button></>}
          <button onClick={() => {const resetFrame = side === "npc-default" ? cloneFrame(DEFAULT_NPC_AVATAR_FRAME) : cloneFrame(DEFAULT_AVATAR_FRAME);setDraft(resetFrame);commit(resetFrame);}} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm"><RotateCcw size={16}/>重置</button>
        </div>
        {status && <p className="text-xs opacity-75" role="status">{status}</p>}
        <div className="border-t border-[var(--c-border)] pt-3 space-y-2">
          <div className="text-sm font-medium">头像框预设库</div>
          <div className="flex gap-2"><input value={presetName} onChange={e=>setPresetName(e.target.value)} placeholder="方案名称" className="min-w-0 flex-1 rounded-lg border border-[var(--c-border)] bg-transparent px-2 text-sm"/><button onClick={savePreset} className="rounded-lg bg-[var(--c-input)] px-3 text-sm">保存方案</button></div>
          {store.presets.map(p => <div key={p.id} className="flex items-center gap-2 text-sm"><button className="min-w-0 flex-1 truncate text-left" onClick={()=>applyPreset(p)}>{p.name}</button><button className="rounded bg-[var(--c-input)] px-2 py-1 text-xs" onClick={()=>overwritePreset(p.id)}>覆盖</button><button onClick={()=>removePreset(p.id)} aria-label="删除方案"><Trash2 size={15}/></button></div>)}
        </div>
      </section>
      {cropSource && <AvatarFrameCropper source={cropSource} isGif={cropIsGif} onCancel={() => {setCropSource("");setCropOriginalFile(null);}} onConfirm={value => void finishCrop(value)} />}
    </div>
  );
}
