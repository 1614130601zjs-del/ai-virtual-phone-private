"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ImagePlus, Trash2, X, Copy, RotateCcw } from "lucide-react";
import "./avatar-frame-workshop.css";
import { saveChatImageToIndexedDB, getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { describeAssetSaveError } from "@/lib/theme-storage";
import {
  DEFAULT_AVATAR_FRAME, readAvatarFrameStore, writeAvatarFrameStore, resolveAvatarFrame,
  type AvatarFrameConfig, type AvatarFramePreset, type AvatarFrameStore,
} from "@/lib/avatar-frame-storage";

type Props = {
  onClose: () => void;
  embedded?: boolean;
  initialPreset?: AvatarFramePreset;
  avatar?: string | null;
  onSavePreset?: (preset: AvatarFramePreset) => void;
  onDeletePreset?: (id: string) => void;
};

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
  if (next.mode === "image") next.flipX = !next.flipX;
  next.css = mirrorFrameCssLayout(next.css);
  return next;
}
function rewriteFrameRuleSelectors(css: string, transformHeader: (header: string) => string): string {
  const text = String(css || "");
  if (!text.includes("{") || !text.includes("}")) return text;
  let out = "", buffer = "", depth = 0, rawAtRule = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const comment = end < 0 ? text.slice(i) : text.slice(i, end + 2);
      out += buffer + comment;
      buffer = "";
      if (end < 0) return out;
      i = end + 1;
      continue;
    }
    const ch = text[i];
    if (ch === "{") {
      const head = buffer.trim();
      if (depth === 0 && head.startsWith("@")) rawAtRule = /^@(keyframes|-webkit-keyframes|font-face)\b/i.test(head);
      out += (rawAtRule ? buffer : transformHeader(buffer)) + "{";
      buffer = "";
      depth++;
    } else if (ch === "}") {
      out += buffer + "}";
      buffer = "";
      depth = Math.max(0, depth - 1);
      if (depth === 0) rawAtRule = false;
    } else buffer += ch;
  }
  return out + buffer;
}
function cssForFrame(css: string, scope = ".avf-root"): string {
  const source = String(css || "").trim()
    .replace(/\.qq-(?:char|user|char-side|user-side)?[^,{]*\.qq-avatar-frame/g, ".avf-decoration")
    .replace(/\.qq-avatar-frame/g, ".avf-decoration");
  if (!source) return "";
  if (!source.includes("{") || !source.includes("}")) return `${scope} .avf-decoration { ${source} }`;
  return rewriteFrameRuleSelectors(source, (header) => {
    const trimmed = header.trim();
    if (!trimmed || trimmed.startsWith("@") || trimmed === "from" || trimmed === "to" || /^\d+%$/.test(trimmed)) return header;
    return header.split(",").map(selector => {
      const sel = selector.trim();
      if (!sel || sel.startsWith(scope)) return sel;
      return `${scope} ${sel}`;
    }).join(", ");
  });
}

export function AvatarFrameOverlay({ side, targetId, children, frameOverride, sessionId, personKey }: {
  side: "user" | "char" | "npc"; targetId?: string; children: ReactNode; frameOverride?: AvatarFrameConfig;
  sessionId?: string; personKey?: string;
}) {
  const resolveCurrentFrame = () => {
    const store = readAvatarFrameStore();
    return frameOverride || (sessionId && personKey ? store.sessionById?.[sessionId]?.[personKey] : undefined) || resolveAvatarFrame(store, side, targetId);
  };
  const [frame, setFrame] = useState<AvatarFrameConfig>(() => {
    const resolved = resolveCurrentFrame();
    return side === "char" ? mirrorFrame(resolved) : resolved;
  });
  const [image, setImage] = useState("");
  useEffect(() => {
      const refresh = () => {
      const resolved = resolveCurrentFrame();
      setFrame(side === "char" ? mirrorFrame(resolved) : resolved);
    };
    window.addEventListener("avatar-frame-store-updated", refresh);
    return () => window.removeEventListener("avatar-frame-store-updated", refresh);
  }, [side, targetId, frameOverride, sessionId, personKey]);
  useEffect(() => {
    let alive = true;
    if (frame.imageId) {
      getChatImageFromIndexedDB(frame.imageId).then(value => { if (alive) setImage(value || ""); });
    } else setImage(frame.imageUrl || "");
    return () => { alive = false; };
  }, [frame.imageId, frame.imageUrl]);
  const imageMode = frame.mode === "image" && Boolean(image);
  const scopeClass = "avf-" + side + "-" + (targetId || "default").replace(/[^a-z0-9_-]/gi, "_") + (sessionId ? "-s-" + sessionId.replace(/[^a-z0-9_-]/gi, "_") : "");
  const customCss = frame.mode === "css" ? cssForFrame(frame.css, "." + scopeClass) : "";
  return (
    <div className={"avf-root " + scopeClass} style={{ position: "relative", display: "inline-flex", overflow: "visible", isolation: "isolate" }}>
      <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
      {frame.mode === "preset" && frame.preset !== "none" && (
        <span aria-hidden="true" className={`avf-decoration avf-${frame.preset}`} style={{ position: "absolute", pointerEvents: "none", zIndex: frame.layer === "back" ? 0 : 4, opacity: frame.opacity / 100 }} />
      )}
      {imageMode && (
        <img aria-hidden="true" src={image} alt="" draggable={false}
          style={{ position: "absolute", left: "50%", top: "50%", width: `${frame.sizePct}%`, height: `${frame.sizePct}%`, objectFit: "contain", maxWidth: "none", transform: `translate(calc(-50% + ${frame.offsetX}px), calc(-50% + ${frame.offsetY}px)) rotate(${frame.rotate}deg) scaleX(${frame.flipX ? -1 : 1})`, opacity: frame.opacity / 100, pointerEvents: "none", zIndex: frame.layer === "back" ? 0 : 5 }} />
      )}
      {frame.mode === "css" && <span aria-hidden="true" className="avf-decoration" style={{ position:"absolute", pointerEvents:"none", zIndex:frame.layer === "back" ? 0 : 5, opacity:frame.opacity/100 }} />}
      {customCss && <style>{customCss + "\n." + scopeClass + " .avf-decoration{opacity:" + (frame.opacity / 100) + ";z-index:" + (frame.layer === "back" ? 0 : 5) + ";}"}</style>}

    </div>
  );
}

export function AvatarFrameWorkshop({ onClose, embedded = false, initialPreset, avatar, onSavePreset, onDeletePreset }: Props) {
  const [store, setStore] = useState<AvatarFrameStore>(() => readAvatarFrameStore());
  const [draft, setDraft] = useState<AvatarFrameConfig>(() => cloneFrame(initialPreset?.frame || DEFAULT_AVATAR_FRAME));
  const [presetName, setPresetName] = useState(initialPreset?.name || "");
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
      setDraft(next);
      setStatus(cropIsGif && file.type === "image/gif" ? "GIF 原图已保存，动效保留" : "裁剪图片已保存，透明通道保留");
      setCropSource(""); setCropOriginalFile(null);
    } catch (error) { setStatus(describeAssetSaveError(error, "图片保存失败")); }
    finally { setBusy(false); }
  };
  const savePreset = () => {
    const name = presetName.trim();
    if (!name) { setStatus("先填写方案名称"); return; }
    if (onSavePreset) {
      onSavePreset({ id: initialPreset?.id || crypto.randomUUID(), name, frame: cloneFrame(draft) });
      return;
    }
    const existing = store.presets.find(p => p.name === name);
    const presets = existing
      ? store.presets.map(p => p.id === existing.id ? { ...p, side: undefined, frame: cloneFrame(draft) } : p)
      : [...store.presets, { id: crypto.randomUUID(), name, frame: cloneFrame(draft) }].slice(-100);
    const next = { ...store, presets };
    writeAvatarFrameStore(next); setStore(next); setPresetName("");
    setStatus(existing ? "已覆盖同名头像框方案" : "已保存到头像框库");
  };
  const applyPreset = (preset: AvatarFramePreset) => {
    setDraft(cloneFrame(preset.frame));
    setStatus("已载入头像框方案，可继续调整或覆盖保存");
  };
  const overwritePreset = (id: string) => {
    const next = { ...store, presets: store.presets.map(p => p.id === id ? { ...p, side: undefined, frame: cloneFrame(draft) } : p) };
    writeAvatarFrameStore(next); setStore(next); setStatus("已覆盖该头像框方案");
  };
  const removePreset = (id: string) => {
    const next = { ...store, presets: store.presets.filter(p => p.id !== id) };
    writeAvatarFrameStore(next); setStore(next);
  };
  const mirrorCurrent = () => {
    setDraft(current => mirrorFrame(current));
    setStatus("已左右镜像翻转当前头像框");
  };
  return (
    <div className={embedded ? "relative min-h-0 flex-1 overflow-y-auto bg-[var(--c-page-bg)] p-3 sm:p-5" : "fixed inset-0 z-[240] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"} onClick={embedded ? undefined : onClose}>
      <section className={embedded ? "mx-auto min-h-full w-full max-w-3xl bg-[var(--c-card)] text-[var(--c-text)] p-4 sm:p-5 space-y-4" : "w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--c-card)] text-[var(--c-text)] p-4 space-y-4"} onClick={e => e.stopPropagation()}>
        <header className="flex items-center justify-between"><div><h2 className="text-base font-semibold">{onSavePreset ? "头像框编辑" : "头像框工坊"}</h2><p className="text-xs opacity-65 mt-1">调整外观与位置，保存后回到共用作品库</p></div><button onClick={onClose} aria-label="关闭"><X size={20}/></button></header>
        <div className="flex items-center gap-3 rounded-xl bg-[var(--c-input)] p-3">
          <div className={"avf-root avf-preview relative w-24 h-24 shrink-0 overflow-visible flex items-center justify-center"} style={{isolation:"isolate",touchAction:"none"}} onPointerDown={e => { dragRef.current = { x:e.clientX, y:e.clientY, ox:draft.offsetX, oy:draft.offsetY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (dragRef.current && draft.mode === "image") update({offsetX:Math.max(-80,Math.min(80,dragRef.current.ox+(e.clientX-dragRef.current.x)*2)),offsetY:Math.max(-80,Math.min(80,dragRef.current.oy+(e.clientY-dragRef.current.y)*2))}); }} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}>
            <div className="w-20 h-20 overflow-hidden rounded-[28%] bg-[var(--c-input)] border border-[var(--c-border)]">{avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" draggable={false}/> : <div className="flex h-full w-full items-center justify-center text-xs opacity-45">头像</div>}</div>
            {draft.mode === "preset" && draft.preset !== "none" ? <span className={"absolute inset-[-4px] rounded-[30%] pointer-events-none " + (draft.preset === "glow" ? "border-2 border-pink-200 shadow-[0_0_10px_#f9a]" : "border-2 border-violet-300")} style={{opacity:draft.opacity/100}}/> : null}
            {draft.mode === "image" && previewImage ? <img src={previewImage} alt="" className="absolute max-w-none pointer-events-none" style={{width:draft.sizePct+"%",height:draft.sizePct+"%",objectFit:"contain",left:"50%",top:"50%",transform:"translate(-50%,-50%) translate("+draft.offsetX+"px,"+draft.offsetY+"px) rotate("+draft.rotate+"deg) scaleX("+(draft.flipX?-1:1)+")",opacity:draft.opacity/100,zIndex:draft.layer==="back"?-1:3}}/> : null}
            {draft.mode === "css" ? <><span className="avf-decoration absolute inset-[-4px] rounded-[30%] pointer-events-none"/><style>{cssForFrame(draft.css, ".avf-preview")}</style></> : null}
          </div>
          <div className="min-w-0"><div className="text-sm font-medium">头像框 · 实时预览</div><div className="text-xs opacity-60">拖动图片可调整位置，滑杆可微调大小、偏移和旋转</div></div>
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
            <button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:".avf-decoration::after { content: '★'; position: absolute; right: -4px; top: -6px; font-size: 13px; line-height: 1; color: #FF8FB1; text-shadow: 0 0 3px #fff; pointer-events: none; z-index: 4; }"})}>角标贴纸</button><button type="button" className="rounded-lg bg-[var(--c-input)] px-3 py-2 text-xs" onClick={() => update({css:""})}>清空 CSS</button>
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
          <button onClick={mirrorCurrent} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm"><Copy size={16}/>左右镜像翻转</button>
          <button onClick={() => setDraft(cloneFrame(DEFAULT_AVATAR_FRAME))} className="inline-flex items-center gap-2 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm"><RotateCcw size={16}/>重置</button>
        </div>
        {status && <p className="text-xs opacity-75" role="status">{status}</p>}
        {onSavePreset ? (
          <div className="sticky bottom-0 z-30 -mx-4 border-t border-[var(--c-border)] bg-[var(--c-card)]/95 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-8px_20px_rgba(0,0,0,0.06)] backdrop-blur space-y-2">
            <label className="block text-xs opacity-70">作品名称</label>
            <input value={presetName} onChange={e=>setPresetName(e.target.value)} placeholder="给头像框起个名字" maxLength={40} className="w-full rounded-lg border border-[var(--c-border)] bg-transparent px-3 py-2 text-sm"/>
            {status && <p className="text-xs opacity-70" role="status">{status}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm">取消</button>
              {initialPreset && onDeletePreset && <button type="button" onClick={() => {
                if (window.confirm(`确定删除「${initialPreset.name}」这个头像框作品吗？删除后无法恢复。`)) onDeletePreset(initialPreset.id);
              }} className="rounded-lg border border-[var(--c-danger)] px-3 py-2 text-sm text-[var(--c-danger)]">删除</button>}
              <button type="button" onClick={savePreset} className="flex-1 rounded-lg bg-[var(--c-text)] text-[var(--c-card)] px-3 py-2 text-sm font-semibold shadow-sm">保存</button>
            </div>
          </div>
        ) : (
          <div className="border-t border-[var(--c-border)] pt-3 space-y-2">
            <div className="text-sm font-medium">头像框预设库</div>
            <div className="flex gap-2"><input value={presetName} onChange={e=>setPresetName(e.target.value)} placeholder="方案名称" className="min-w-0 flex-1 rounded-lg border border-[var(--c-border)] bg-transparent px-2 text-sm"/><button onClick={savePreset} className="rounded-lg bg-[var(--c-text)] text-[var(--c-card)] px-3 text-sm font-semibold shadow-sm">保存方案</button></div>
            {store.presets.map(p => <div key={p.id} className="flex items-center gap-2 text-sm"><button className="min-w-0 flex-1 truncate text-left" onClick={()=>applyPreset(p)}>{p.name}</button><button className="rounded bg-[var(--c-input)] px-2 py-1 text-xs" onClick={()=>overwritePreset(p.id)}>覆盖</button><button onClick={()=>removePreset(p.id)} aria-label="删除方案"><Trash2 size={15}/></button></div>)}
          </div>
        )}
      </section>
      {cropSource && <AvatarFrameCropper source={cropSource} isGif={cropIsGif} onCancel={() => {setCropSource("");setCropOriginalFile(null);}} onConfirm={value => void finishCrop(value)} />}
    </div>
  );
}


function AvatarFrameCropper({ source, isGif, onCancel, onConfirm }: {
  source: string;
  isGif: boolean;
  onCancel: () => void;
  onConfirm: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{ mode: "drag" | "pinch"; x: number; y: number; ox: number; oy: number; distance: number; zoom: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  useEffect(() => {
    let alive = true;
    // A new source starts a fresh crop session; never reuse the previous image or its transform.
    setLoaded(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setNatural({ width: 0, height: 0 });
    imageRef.current = null;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    const image = new Image();
    image.onload = () => {
      if (!alive) return;
      imageRef.current = image;
      setNatural({ width: image.naturalWidth, height: image.naturalHeight });
      setLoaded(true);
    };
    image.onerror = () => {
      if (!alive) return;
      imageRef.current = null;
      setLoaded(false);
    };
    image.src = source;
    return () => { alive = false; image.onload = null; image.onerror = null; };
  }, [source]);
  const draw = () => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image || !loaded) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = 360;
    canvas.width = size;
    canvas.height = size;
    ctx.clearRect(0, 0, size, size);
    const base = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const scale = base * zoom;
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.drawImage(image, (size - width) / 2 + offset.x, (size - height) / 2 + offset.y, width, height);
  };
  useEffect(() => { draw(); }, [loaded, zoom, offset, natural.width, natural.height]);
  const confirmCrop = () => {
    const canvas = canvasRef.current;
    if (!canvas || !loaded) return;
    onConfirm(canvas.toDataURL("image/png"));
  };
  return (
    <div className="fixed inset-0 z-[260] flex items-center justify-center bg-black/70 p-3" onClick={onCancel}>
      <section role="dialog" aria-modal="true" aria-label="裁剪头像框图片" className="w-full max-w-sm rounded-2xl bg-[var(--c-card)] p-4 text-[var(--c-text)] space-y-3" onClick={e => e.stopPropagation()}>
        <header className="flex items-center justify-between"><div className="text-sm font-semibold">调整头像框图片</div><button type="button" onClick={onCancel} aria-label="关闭"><X size={18}/></button></header>
        <div className="mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-xl bg-[var(--c-input)] touch-none"
          onPointerDown={e => {
            if (!loaded) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const points = Array.from(pointersRef.current.values());
            if (points.length >= 2) {
              const [a, b] = points;
              gestureRef.current = { mode: "pinch", x: 0, y: 0, ox: offset.x, oy: offset.y, distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
            } else {
              gestureRef.current = { mode: "drag", x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, distance: 0, zoom };
            }
          }}
          onPointerMove={e => {
            if (!pointersRef.current.has(e.pointerId)) return;
            pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const points = Array.from(pointersRef.current.values());
            const gesture = gestureRef.current;
            if (points.length >= 2 && gesture?.mode === "pinch" && gesture.distance > 0) {
              const [a, b] = points;
              const distance = Math.hypot(a.x - b.x, a.y - b.y);
              setZoom(Math.max(0.4, Math.min(4.5, gesture.zoom * distance / gesture.distance)));
            } else if (points.length === 1 && gesture?.mode === "drag") {
              setOffset({
                x: gesture.ox + (e.clientX - gesture.x) * 360 / e.currentTarget.clientWidth,
                y: gesture.oy + (e.clientY - gesture.y) * 360 / e.currentTarget.clientHeight,
              });
            }
          }}
          onPointerUp={e => {
            pointersRef.current.delete(e.pointerId);
            const remaining = Array.from(pointersRef.current.values())[0];
            gestureRef.current = remaining
              ? { mode: "drag", x: remaining.x, y: remaining.y, ox: offset.x, oy: offset.y, distance: 0, zoom }
              : null;
          }}
          onPointerCancel={e => {
            pointersRef.current.delete(e.pointerId);
            gestureRef.current = null;
          }}
          onWheel={e => {
            e.preventDefault();
            setZoom(current => Math.max(0.4, Math.min(4.5, current * (e.deltaY < 0 ? 1.08 : 0.92))));
          }}>
          <canvas ref={canvasRef} className="h-full w-full object-contain" />
        </div>
        {!loaded && <p className="text-xs opacity-65">正在读取图片，或图片格式无法解码。</p>}
        <div className="text-xs opacity-60">单指拖动移动，双指捏合或滚轮缩放；输出为 360 × 360 透明 PNG。</div>
        <label className="block text-xs">缩放 {Math.round(zoom * 100)}%
          <input type="range" min="0.4" max="4.5" step="0.01" value={zoom} onChange={e => setZoom(Number(e.target.value))} className="mt-2 w-full" disabled={!loaded}/>
        </label>
        <div className="flex gap-2">
          <button type="button" className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }); }}>重置位置</button>
          {isGif && <button type="button" className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm" onClick={() => onConfirm(source)}>保留 GIF 动效</button>}
        </div>
        <footer className="flex gap-2">
          <button type="button" className="flex-1 rounded-lg bg-[var(--c-input)] px-3 py-2 text-sm" onClick={onCancel}>取消</button>
          <button type="button" className="flex-1 rounded-lg bg-[var(--c-accent)] px-3 py-2 text-sm text-white disabled:opacity-40" disabled={!loaded} onClick={confirmCrop}>使用裁剪结果</button>
        </footer>
      </section>
    </div>
  );
}
