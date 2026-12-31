import type { ImageGenerationSettings, NovelAiPreset } from "./settings-types";
import { loadImageGenerationSettings, DEFAULT_NOVELAI_PRESET, loadBindingConfig, resolveBinding } from "./settings-storage";
import JSZip from "jszip";
import { jsonrepair } from "jsonrepair";
import { getChatImageFromIndexedDB } from "./chat-asset-storage";
import { storeMediaBlob } from "./media-cache-storage";
import { throwIfAborted } from "./abort-utils";
import {
  NOVELAI_COMMON_MODELS,
  getNovelAiResolution,
  normalizeNovelAiModel,
  normalizeNovelAiNoiseSchedule,
  normalizeNovelAiSampler,
  normalizeNovelAiScale,
  normalizeNovelAiSteps,
} from "./novelai-image-config";

export type ImageGenerationResult = {
  mediaRef: string;
  dataUrl: string;
  blob: Blob;
  mimeType: string;
  prompt: string;
  usedReferenceImage: boolean;
  revisedPrompt?: string;
};

type ExtractedImage =
  | { kind: "b64"; b64: string; mimeType?: string; revisedPrompt?: string }
  | { kind: "url"; url: string; revisedPrompt?: string };

type ImageGenerationApiResponse = {
  b64: string;
  mimeType?: string;
  revisedPrompt?: string;
};

const IMAGE_MODEL_HINTS = [
  "image",
  "img",
  "dall",
  "flux",
  "stable",
  "sd",
  "midjourney",
  "mj",
  "ideogram",
  "imagen",
  "qwen-image",
  "kolors",
  "wan",
];

function mergePrompt(description: string, extraPrompt: string): string {
  const main = description.trim();
  const extra = extraPrompt.trim();
  return extra ? `${main}\n\n${extra}` : main;
}

function base64ToBlob(b64: string, mimeType: string): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

function dataUrlMimeType(dataUrl: string): string {
  const match = /^data:([^;]+);base64,/.exec(dataUrl);
  return match?.[1]?.toLowerCase() || "";
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) return null;
  return { blob: base64ToBlob(match[2], match[1] || "image/png"), mimeType: match[1] || "image/png" };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.readAsDataURL(blob);
  });
}

function loadDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("参考图解码失败"));
    image.src = dataUrl;
  });
}

async function normalizeReferenceImageForEdit(dataUrl: string): Promise<string> {
  if (dataUrlMimeType(dataUrl) === "image/png") return dataUrl;
  if (typeof document === "undefined") return dataUrl;

  try {
    const image = await loadDataUrlImage(dataUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) return dataUrl;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return dataUrl;
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}

function imageExtension(mimeType: string): string {
  const subtype = mimeType.split("/")[1] || "png";
  return subtype.replace("jpeg", "jpg");
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/images\/(?:generations|edits)$/i, "")
    .replace(/\/images$/i, "");
}

function buildImageUrl(baseUrl: string, mode: "generations" | "edits"): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (/\/images\/(?:generations|edits)$/i.test(trimmed)) {
    return trimmed.replace(/\/images\/(?:generations|edits)$/i, `/images/${mode}`);
  }
  if (/\/images$/i.test(trimmed)) return `${trimmed}/${mode}`;
  return `${normalizeBaseUrl(trimmed)}/images/${mode}`;
}

function buildModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (/\/models$/i.test(trimmed)) return trimmed;
  return `${normalizeBaseUrl(trimmed)}/models`;
}

function cleanBase64(value: string): { b64: string; mimeType?: string } {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(value.trim());
  if (match) return { mimeType: match[1], b64: match[2] };
  return { b64: value.trim() };
}

function extractFromObject(data: unknown): ExtractedImage | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const revisedPrompt = typeof record.revised_prompt === "string" ? record.revised_prompt : undefined;

  for (const key of ["b64_json", "base64", "b64", "image", "result"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      if (/^https?:\/\//i.test(value.trim())) return { kind: "url", url: value.trim(), revisedPrompt };
      const cleaned = cleanBase64(value);
      return { kind: "b64", ...cleaned, revisedPrompt };
    }
  }

  for (const key of ["url", "image_url"]) {
    const value = record[key];
    if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) {
      return { kind: "url", url: value.trim(), revisedPrompt };
    }
    if (value && typeof value === "object") {
      const nested = (value as Record<string, unknown>).url;
      if (typeof nested === "string" && /^https?:\/\//i.test(nested.trim())) {
        return { kind: "url", url: nested.trim(), revisedPrompt };
      }
    }
  }

  for (const key of ["data", "images", "output", "content"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim()) {
          if (/^https?:\/\//i.test(item.trim())) return { kind: "url", url: item.trim(), revisedPrompt };
          const cleaned = cleanBase64(item);
          return { kind: "b64", ...cleaned, revisedPrompt };
        }
        const nested = extractFromObject(item);
        if (nested) return { ...nested, revisedPrompt: nested.revisedPrompt || revisedPrompt };
      }
    }
  }

  return null;
}

function extractModels(data: unknown): string[] {
  const results: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== "string") return;
    const normalized = value.replace(/^models\//, "").trim();
    if (normalized) results.push(normalized);
  };

  if (Array.isArray(data)) {
    data.forEach(item => {
      if (typeof item === "string") push(item);
      else if (item && typeof item === "object") {
        const row = item as Record<string, unknown>;
        push(row.id ?? row.name ?? row.model);
      }
    });
  } else if (data && typeof data === "object") {
    const row = data as Record<string, unknown>;
    for (const key of ["data", "models", "items"]) {
      const value = row[key];
      if (Array.isArray(value)) results.push(...extractModels(value));
    }
    push(row.id ?? row.name ?? row.model);
  }

  return Array.from(new Set(results));
}

async function fetchImageUrlAsBase64(url: string, signal?: AbortSignal): Promise<{ b64: string; mimeType: string }> {
  throwIfAborted(signal);
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`图片 URL 下载失败 ${res.status}: ${text.slice(0, 160)}`);
  }
  const blob = await res.blob();
  const dataUrl = await blobToDataUrl(blob);
  const cleaned = cleanBase64(dataUrl);
  return { b64: cleaned.b64, mimeType: cleaned.mimeType || blob.type || "image/png" };
}

async function parseImageGenerationResponse(res: Response, signal?: AbortSignal): Promise<ImageGenerationApiResponse> {
  throwIfAborted(signal);
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`生图 API 错误 ${res.status}: ${text.slice(0, 600)}`);
  }

  if (contentType.startsWith("image/")) {
    const blob = await res.blob();
    throwIfAborted(signal);
    const dataUrl = await blobToDataUrl(blob);
    const cleaned = cleanBase64(dataUrl);
    return { b64: cleaned.b64, mimeType: cleaned.mimeType || contentType };
  }

  const json = await res.json();
  throwIfAborted(signal);
  const extracted = extractFromObject(json);
  if (!extracted) {
    throw new Error(`生图 API 返回中没有找到图片字段：${JSON.stringify(Object.keys(json || {})).slice(0, 200)}`);
  }

  if (extracted.kind === "url") {
    const downloaded = await fetchImageUrlAsBase64(extracted.url, signal);
    return { ...downloaded, revisedPrompt: extracted.revisedPrompt };
  }

  return {
    b64: extracted.b64,
    mimeType: extracted.mimeType || "image/png",
    revisedPrompt: extracted.revisedPrompt,
  };
}

export function filterLikelyImageModels(models: string[]): string[] {
  const filtered = models.filter(model => {
    const lower = model.toLowerCase();
    return IMAGE_MODEL_HINTS.some(hint => lower.includes(hint));
  });
  return filtered.length > 0 ? filtered : models;
}

export async function fetchImageGenerationModels(settings: Pick<ImageGenerationSettings, "apiKey" | "baseUrl" | "requestMode">): Promise<string[]> {
  if (settings.requestMode === "direct") {
    try {
      const res = await fetch(buildModelsUrl(settings.baseUrl), {
        method: "GET",
        headers: { Authorization: `Bearer ${settings.apiKey}` },
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`模型列表 API 错误 ${res.status}: ${text.slice(0, 400)}`);
      }
      return extractModels(JSON.parse(text));
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error("浏览器直连失败：该 API 可能未允许跨域请求。");
      }
      throw error;
    }
  }

  const res = await fetch("/api/image-generation/models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
    }),
  });
  const data = await res.json().catch(() => ({})) as { models?: string[]; error?: string };
  if (!res.ok || data.error) {
    throw new Error(data.error || `模型列表请求失败 ${res.status}`);
  }
  return Array.isArray(data.models) ? data.models : [];
}

// 通用生图代理(Cloudflare Worker)。配置后,「服务端中转」模式改为:
// 浏览器 → 本代理(带CORS、等待无时长限制) → 用户自己的生图API,
// 不再经过 Netlify 函数(其流式响应有 60s 硬上限,慢生图必死且中转站照样计费)。
// 留空 = 关闭,沿用 Netlify 心跳流式路由。自部署请配置自己的代理地址。
export const IMAGE_GEN_PROXY_URL = (process.env.NEXT_PUBLIC_IMAGE_GEN_PROXY_URL || "").trim().replace(/\/+$/, "");

async function generateImageDirect(params: {
  settings: ImageGenerationSettings;
  prompt: string;
  referenceImageDataUrl: string | null;
  signal?: AbortSignal;
  /** 走通用代理:请求发往代理地址,真实上游放进 x-upstream-base-url 头 */
  proxyBaseUrl?: string;
}): Promise<ImageGenerationApiResponse> {
  const { settings, prompt, referenceImageDataUrl, signal, proxyBaseUrl } = params;
  throwIfAborted(signal);
  const hasReference = Boolean(referenceImageDataUrl);
  const url = buildImageUrl(proxyBaseUrl || settings.baseUrl, hasReference ? "edits" : "generations");
  const headers: Record<string, string> = { Authorization: `Bearer ${settings.apiKey}` };
  if (proxyBaseUrl) headers["x-upstream-base-url"] = normalizeBaseUrl(settings.baseUrl);
  let body: BodyInit;

  if (hasReference) {
    const converted = dataUrlToBlob(referenceImageDataUrl || "");
    if (!converted) throw new Error("参考图格式无效");
    const form = new FormData();
    form.set("model", settings.model);
    form.set("prompt", prompt);
    if (settings.size && settings.size !== "auto") form.set("size", settings.size);
    if (settings.quality && settings.quality !== "auto") form.set("quality", settings.quality);
    form.append("image", converted.blob, `reference.${imageExtension(converted.mimeType)}`);
    body = form;
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({
      model: settings.model,
      prompt,
      ...(settings.size && settings.size !== "auto" ? { size: settings.size } : {}),
      ...(settings.quality && settings.quality !== "auto" ? { quality: settings.quality } : {}),
    });
  }

  // 总超时 360s,外部 signal 联动;防止上游悬挂导致界面永久转圈。
  // 部分中转的按次生图（如 gpt-image 系）单张实测 3~5 分钟,180s 会在完成前掐断(钱照扣图丢失)。
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) signal.addEventListener("abort", onOuterAbort, { once: true });
  const totalTimer = setTimeout(() => controller.abort(), 360_000);
  try {
    return await parseImageGenerationResponse(await fetch(url, { method: "POST", headers, body, signal: controller.signal }), signal);
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) {
      throw new Error(proxyBaseUrl ? "生图代理超时（360 秒未返回）" : "生图请求超时（360 秒未返回）");
    }
    if (error instanceof TypeError) {
      throw new Error(proxyBaseUrl ? "生图代理连接失败" : "浏览器直连失败：该 API 可能未允许跨域请求。");
    }
    throw error;
  } finally {
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

// 「代理中转」模式:配置了通用代理(CF Worker)就只走它——用户选择什么模式就走什么链路,
// 不做隐藏回落(不再兜底到 Netlify 函数,那会消耗站点额度且有 60s 上限)。
// 常量未配置时保留旧的 Netlify 心跳流式路由(自部署无 Worker 的场景)。
//
// Netlify 心跳路由是站点额度的最大计算开销之一(每张图占用函数 30~120s),而不少
// 选了「服务端转发」的用户,其生图 API 其实允许跨域。因此走 Netlify 前先试一次
// 浏览器直连:直连因 CORS 失败(预检被拒,真实请求未发出,上游不会计费)才回落
// 到服务端,并按 baseUrl 记住失败结果,本次会话内不再重复探测。
const directCorsFailedBaseUrls = new Set<string>();

async function generateImageViaServerOrProxy(params: {
  settings: ImageGenerationSettings;
  prompt: string;
  referenceImageDataUrl: string | null;
  signal?: AbortSignal;
}): Promise<ImageGenerationApiResponse> {
  if (IMAGE_GEN_PROXY_URL) {
    try {
      return await generateImageDirect({ ...params, proxyBaseUrl: IMAGE_GEN_PROXY_URL });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("生图代理连接失败")) {
        throw new Error("生图代理连接失败:当前网络可能无法访问代理服务器(部分地区需开启代理),或稍后重试。");
      }
      throw error;
    }
  }
  const baseUrlKey = normalizeBaseUrl(params.settings.baseUrl);
  if (!directCorsFailedBaseUrls.has(baseUrlKey)) {
    try {
      return await generateImageDirect(params);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 只有连接层失败(CORS/断网)才回落;API 自身的错误(密钥无效、余额不足等)
      // 说明直连是通的,换服务端转发也会得到同样错误,直接抛出避免重复计费。
      if (!message.includes("浏览器直连失败")) throw error;
      throwIfAborted(params.signal);
      directCorsFailedBaseUrls.add(baseUrlKey);
    }
  }
  return generateImageViaServer(params);
}

async function generateImageViaServer(params: {
  settings: ImageGenerationSettings;
  prompt: string;
  referenceImageDataUrl: string | null;
  signal?: AbortSignal;
}): Promise<ImageGenerationApiResponse> {
  const { settings, prompt, referenceImageDataUrl, signal } = params;
  throwIfAborted(signal);
  // 防"无限卡住":函数被平台中途击杀时流可能既不关闭也不报错。
  // 总超时 180s + 断流检测(心跳每 3s 一个字节,超过 25s 没有任何字节视为断流)。
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) signal.addEventListener("abort", onOuterAbort, { once: true });
  const totalTimer = setTimeout(() => controller.abort(), 180_000);
  try {
    // x-stream-heartbeat:服务端以心跳流响应,真正的结果附在流末尾的 @@RESULT@@ 标记后。
    // 避免托管平台对缓冲响应的 10~26s 超时把慢生图(30~120s)掐成 504。
    const res = await fetch("/api/image-generation", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-stream-heartbeat": "1" },
      signal: controller.signal,
      body: JSON.stringify({
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        model: settings.model,
        prompt,
        size: settings.size,
        quality: settings.quality,
        referenceImageDataUrl: referenceImageDataUrl || undefined,
      }),
    });
    throwIfAborted(signal);

    type ServerImagePayload = { httpStatus?: number; b64?: string; mimeType?: string; revisedPrompt?: string; error?: string };
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    let data: ServerImagePayload;
    if (contentType.includes("text/plain")) {
      let text = "";
      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          for (;;) {
            idleTimer = setTimeout(() => controller.abort(), 25_000);
            const { done, value } = await reader.read();
            clearTimeout(idleTimer);
            if (done) break;
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
        } catch (err) {
          clearTimeout(idleTimer);
          if (controller.signal.aborted && !signal?.aborted) {
            throw new Error("生图请求失败（服务器连接中断,超过 25 秒没有响应）");
          }
          throw err;
        }
      } else {
        text = await res.text();
      }
      const marker = "@@RESULT@@";
      const idx = text.lastIndexOf(marker);
      if (idx < 0) throw new Error(`生图请求失败 ${res.status}（流式响应中断,未收到结果）`);
      try {
        data = JSON.parse(text.slice(idx + marker.length)) as ServerImagePayload;
      } catch {
        throw new Error("生图请求失败（流式结果解析出错）");
      }
      throwIfAborted(signal);
      if (data.error || !data.b64) {
        throw new Error(data.error || `生图请求失败 ${data.httpStatus ?? res.status}`);
      }
    } else {
      // 非流式回退(旧服务端等)
      data = await res.json().catch(() => ({})) as ServerImagePayload;
      throwIfAborted(signal);
      if (!res.ok || data.error || !data.b64) {
        throw new Error(data.error || `生图请求失败 ${res.status}`);
      }
    }
    return { b64: data.b64, mimeType: data.mimeType, revisedPrompt: data.revisedPrompt };
  } finally {
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

function normalizeNovelAiBaseUrl(value?: string): string {
  const base = (value || "https://image.novelai.net").trim().replace(/\/+$/, "");
  return (base || "https://image.novelai.net").replace(/\/ai\/generate-image$/i, "").replace(/\/ai\/encode-vibe$/i, "");
}

function getNovelAiVibeParameters(model: string, vibes: Array<{ encoding: string; informationExtracted: number; strength: number }>, normalize: boolean): Record<string, unknown> {
  if (!vibes.length) return {};
  if (vibes.length > 16) throw new Error("NovelAI 单次最多使用 16 条 Vibe 参考。");
  if (/^nai-diffusion-5-full$/i.test(model)) throw new Error("NovelAI V5 Full 不支持 Vibe Transfer。");
  if (vibes.some(v => !v.encoding || v.encoding.length < 160 || !Number.isFinite(v.strength) || v.strength < 0 || v.strength > 1 || !Number.isFinite(v.informationExtracted) || v.informationExtracted < 0 || v.informationExtracted > 1)) {
    throw new Error("Vibe 编码无效，且强度与 Information Extracted 必须在 0 到 1 之间。");
  }
  const common = {
    reference_strength_multiple: vibes.map(v => v.strength),
    normalize_reference_strength_multiple: normalize,
  };
  if (/nai-diffusion-3/i.test(model)) return {
    ...common,
    reference_image_multiple: vibes.map(v => v.encoding),
    reference_information_extracted_multiple: vibes.map(v => v.informationExtracted),
  };
  if (/nai-diffusion-4/i.test(model)) return {
    ...common,
    reference_image_multiple_cached: vibes.map(v => ({
      cache_secret_key: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `vibe-${Math.random().toString(36).slice(2)}`,
      data: v.encoding,
    })),
  };
  throw new Error("当前 NovelAI 模型不支持 Vibe Transfer，请切换到 V3 或 V4/V4.5。");
}

export type NovelAiVibeImport = {
  name: string;
  encoding: string;
  informationExtracted: number;
  strength: number;
};

function novelAiVibeModelKey(model: string): string {
  if (/nai-diffusion-5-curated/i.test(model)) return "v5curated";
  if (/nai-diffusion-5-full/i.test(model)) return "v5full";
  if (/nai-diffusion-4-5-curated/i.test(model)) return "v4-5curated";
  if (/nai-diffusion-4-5-full/i.test(model)) return "v4-5full";
  if (/nai-diffusion-4-curated/i.test(model)) return "v4curated";
  if (/nai-diffusion-4-full/i.test(model)) return "v4full";
  if (/nai-diffusion-3/i.test(model)) return "v3";
  return "v4-5full";
}

function parseNovelAiVibeEntry(raw: any, model: string): Omit<NovelAiVibeImport, "name"> | null {
  const key = novelAiVibeModelKey(model);
  const normalizeKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const clean = (value: unknown) => String(value || "").trim()
    .replace(/^data:(?:application\/octet-stream|image\/[^;]+);base64,/i, "")
    .replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const valid = (value: unknown) => {
    const valueClean = clean(value);
    return valueClean.length > 160 && /^[A-Za-z0-9+/]+={0,2}$/.test(valueClean) ? valueClean : "";
  };
  const seen = new WeakSet<object>();
  let found = "";
  let foundGroup: any = null;
  let extracted = Number(raw?.importInfo?.information_extracted ?? raw?.importInfo?.informationExtracted ?? 1);
  let strength = Number(raw?.importInfo?.strength ?? raw?.strength ?? 0.6);
  const unwrap = (node: any): { payload: string; group: any } | null => {
    if (typeof node === "string") { const payload = valid(node); return payload ? { payload, group: null } : null; }
    if (!node || typeof node !== "object") return null;
    const direct = node.encoding ?? node.encoded ?? node.data ?? node.payload ?? node.base64;
    if (typeof direct === "string" && valid(direct)) return { payload: valid(direct), group: node };
    for (const child of Object.values(node)) { const result = unwrap(child); if (result) return result; }
    return null;
  };
  const walk = (value: any, property = "", canonical = false): void => {
    if (found || value == null) return;
    if (typeof value === "string") {
      if (canonical || /^(?:encoding|encoded|encodedVibe|encoded_vibe|vibeEncoding|vibe_encoding|vibeData|vibe_data|payload|base64|imageBase64|image_base64|referenceImage|reference_image)$/i.test(property)) found = valid(value);
      return;
    }
    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { value.forEach(item => walk(item, property, canonical)); return; }
    const isCanonical = value.identifier === "novelai-vibe-transfer";
    if (value.encodings && typeof value.encodings === "object") {
      const encodings = Object.entries(value.encodings as Record<string, unknown>);
      const matching = encodings.find(([name]) => normalizeKey(name) === normalizeKey(key)
        || normalizeKey(name).replace(/^v/, "") === normalizeKey(key).replace(/^v/, ""));
      const candidates = [...(matching ? [matching] : []), ...encodings.filter(item => item !== matching)];
      for (const [, group] of candidates) {
        const result = unwrap(group);
        if (!result) continue;
        found = result.payload;
        foundGroup = result.group;
        break;
      }
    }
    if (!found && isCanonical && typeof value.image === "string" && valid(value.image)) found = valid(value.image);
    if (!found) for (const [name, child] of Object.entries(value)) {
      if (name === "encodings" || (isCanonical && name === "image")) continue;
      walk(child, name, isCanonical);
    }
  };
  walk(raw);
  if (!found) return null;
  const infoValue = foundGroup?.params?.information_extracted
    ?? foundGroup?.params?.informationExtracted ?? foundGroup?.infoExtracted
    ?? raw?.importInfo?.information_extracted ?? raw?.importInfo?.informationExtracted
    ?? raw?.information_extracted ?? raw?.informationExtracted ?? raw?.info_extracted ?? raw?.infoExtracted ?? extracted;
  const strengthValue = raw?.importInfo?.strength ?? raw?.strength ?? raw?.reference_strength ?? raw?.referenceStrength ?? strength;
  extracted = Number(infoValue);
  strength = Number(strengthValue);
  return {
    encoding: found,
    informationExtracted: Math.max(0, Math.min(1, Number.isFinite(extracted) ? extracted : 1)),
    strength: Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0.6)),
  };
}

function collectNovelAiVibeCandidates(raw: any, fileName: string): Array<{ name: string; raw: any; entries?: any[] }> {
  const output: Array<{ name: string; raw: any; entries?: any[] }> = [];
  const seen = new WeakSet<object>();
  const directArrays = ["entries", "images", "references", "vibeData", "vibes", "items"];
  const groupKeys = /^(?:vibes?|vibeGroups?|groups|参考图组|参考组|氛围转移)$/i;
  const walk = (value: any, fallbackName = fileName): void => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { value.forEach((item, index) => walk(item, fallbackName + " " + (index + 1))); return; }
    const name = String(value.name || value.title || value.label || value.filename || fallbackName || "导入的 Vibe").trim();

    // Shizhen stores encoded Vibes once in vibePool and keeps each original group
    // as refs to those pool IDs. Import both layers: the pool remains available
    // for single-item selection, while each refs array becomes an intact group.
    const shizhenPool = Array.isArray(value.vibePool) ? value.vibePool
      : Array.isArray(value.vibeReferences) ? value.vibeReferences : null;
    const shizhenGroups = Array.isArray(value.vibes) ? value.vibes
      : Array.isArray(value.vibeGroups) ? value.vibeGroups : null;
    if (shizhenPool && shizhenGroups) {
      for (let index = 0; index < shizhenPool.length; index++) {
        const item = shizhenPool[index];
        if (item && typeof item === "object") output.push({
          name: String(item.name || item.title || `Vibe ${index + 1}`),
          raw: item,
        });
      }
      const poolById = new Map(shizhenPool.filter((item: any) => item && typeof item === "object" && item.id != null)
        .map((item: any) => [String(item.id), item]));
      for (let index = 0; index < shizhenGroups.length; index++) {
        const group = shizhenGroups[index];
        if (!group || typeof group !== "object") continue;
        const refs = Array.isArray(group.refs) ? group.refs : Array.isArray(group.entries) ? group.entries : [];
        const entries = refs.map((ref: any) => {
          const poolItem = poolById.get(String(ref?.poolId ?? ref?.id ?? ""));
          const item = poolItem || ref;
          if (!item || typeof item !== "object") return null;
          return {
            ...item,
            ...(ref?.strength != null ? { strength: ref.strength } : {}),
            ...(ref?.informationExtracted != null ? { informationExtracted: ref.informationExtracted } : {}),
          };
        }).filter(Boolean);
        if (entries.length) output.push({
          name: String(group.name || group.title || `Vibe 组 ${index + 1}`),
          raw: group,
          entries,
        });
      }
      return;
    }

    const entriesKey = directArrays.find(key => Array.isArray(value[key]) && value[key].length);
    if (entriesKey && value[entriesKey].some((item: any) => item && typeof item === "object"
      && ("image" in item || "raw" in item || "encoding" in item || "identifier" in item || "encodings" in item))) {
      output.push({ name, raw: value, entries: value[entriesKey] });
      return;
    }
    if (value.identifier === "novelai-vibe-transfer" || value.encodings
      || ["encoding", "encoded", "encodedVibe", "encoded_vibe", "vibeEncoding", "payload", "base64"].some(key => typeof value[key] === "string")) {
      output.push({ name, raw: value });
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (Array.isArray(child) && groupKeys.test(key)) {
        child.forEach((item: any, index: number) => walk(item, String(item?.name || item?.title || name + " " + (index + 1))));
      } else if (child && typeof child === "object") walk(child, name);
    }
  };
  walk(raw);
  return output;
}

export type NovelAiVibeImportGroup = { name: string; entries: NovelAiVibeImport[] };
export type NovelAiVibeImportBatch = { singles: NovelAiVibeImport[]; groups: NovelAiVibeImportGroup[] };

export function parseNovelAiVibeImportBatch(raw: unknown, model: string, fileName = "导入的 Vibe"): NovelAiVibeImportBatch {
  const candidates = collectNovelAiVibeCandidates(raw, fileName);
  const output: NovelAiVibeImportBatch = { singles: [], groups: [] };
  const seenSingles = new Set<string>();
  const parseItem = (item: any, fallbackName: string): NovelAiVibeImport | null => {
    const source = item?.raw ? { ...item.raw, image: item.image || item.raw.image || "" } : item;
    const parsed = parseNovelAiVibeEntry(source, model);
    if (!parsed) return null;
    return {
      name: String(item?.name || item?.title || item?.label || item?.filename || fallbackName).trim(),
      ...parsed,
      informationExtracted: Math.max(0, Math.min(1, Number(item?.informationExtracted ?? item?.information_extracted ?? parsed.informationExtracted))),
      strength: Math.max(0, Math.min(1, Number(item?.strength ?? parsed.strength))),
    };
  };
  for (const candidate of candidates) {
    const name = candidate.name || fileName;
    if (candidate.entries?.length) {
      // Keep the same pool item in every group that originally referenced it.
      const seenInGroup = new Set<string>();
      const entries = candidate.entries.map((item, index) => parseItem(item, name + " " + (index + 1)))
        .filter((item): item is NovelAiVibeImport => {
          if (!item || seenInGroup.has(item.encoding)) return false;
          seenInGroup.add(item.encoding);
          return true;
        });
      if (entries.length) output.groups.push({ name, entries });
    } else {
      const item = parseItem(candidate.raw, name);
      if (item && !seenSingles.has(item.encoding)) {
        seenSingles.add(item.encoding);
        output.singles.push(item);
      }
    }
  }
  return output;
}

export function parseNovelAiVibeImports(raw: unknown, model: string, fileName = "导入的 Vibe"): NovelAiVibeImport[] {
  const batch = parseNovelAiVibeImportBatch(raw, model, fileName);
  return [...batch.singles, ...batch.groups.flatMap(group => group.entries)];
}

export async function parseNovelAiVibeImportBundleFile(file: File, model: string): Promise<NovelAiVibeImportBatch> {
  const parseText = (text: string): any => {
    const trimmed = text.replace(/^\uFEFF/, "").trim();
    if (!trimmed) return null;
    try { return JSON.parse(trimmed); } catch {
      try { return JSON.parse(jsonrepair(trimmed)); } catch { return null; }
    }
  };
  const directText = await file.text().catch(() => "");
  const direct = parseText(directText);
  if (direct != null) {
    const parsed = parseNovelAiVibeImportBatch(direct, model, file.name);
    if (parsed.singles.length || parsed.groups.length) return parsed;
  }
  const readArchive = async (blob: Blob, depth = 0): Promise<Array<{ name: string; value: any }>> => {
    if (depth > 3) return [];
    let zip: JSZip;
    try { zip = await JSZip.loadAsync(blob); } catch { return []; }
    const results: Array<{ name: string; value: any }> = [];
    const entries = Object.values(zip.files).filter(entry => !entry.dir && /\.(?:json|json5|txt|zip|naiv4vibe|naiv4vibebundle)$/i.test(entry.name));
    for (const entry of entries) {
      const content = await entry.async("uint8array");
      const parsed = parseText(new TextDecoder().decode(content));
      if (parsed != null) results.push({ name: entry.name, value: parsed });
      else if (/\.(?:naiv4vibebundle|zip)$/i.test(entry.name)) {
        results.push(...await readArchive(new Blob([content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer]), depth + 1));
      }
    }
    return results;
  };
  const archived = await readArchive(file);
  const combined: NovelAiVibeImportBatch = { singles: [], groups: [] };
  const seenSingles = new Set<string>();
  for (const item of archived) {
    const batch = parseNovelAiVibeImportBatch(item.value, model, item.name || file.name);
    for (const single of batch.singles) {
      if (!seenSingles.has(single.encoding)) {
        seenSingles.add(single.encoding);
        combined.singles.push(single);
      }
    }
    // Group membership is semantic: shared Vibe entries must remain in each original group.
    combined.groups.push(...batch.groups);
  }
  if (combined.singles.length || combined.groups.length) return combined;
  const plain = directText.trim().replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (plain.length > 160 && /^[A-Za-z0-9+/=_-]+$/.test(plain)) {
    return { singles: [{ name: file.name.replace(/\.[^.]+$/, "") || "导入的 Vibe", encoding: plain.replace(/-/g, "+").replace(/_/g, "/"), informationExtracted: 1, strength: 0.6 }], groups: [] };
  }
  throw new Error("没有识别到可用的 Vibe 编码。支持 .naiv4vibe、.naiv4vibeBundle、JSON/JSON5/TXT、拾帧 Vibe 分组导出及包含这些文件的 ZIP；分组会原样保留。");
}

export async function parseNovelAiVibeImportFile(file: File, model: string): Promise<NovelAiVibeImport[]> {
  const batch = await parseNovelAiVibeImportBundleFile(file, model);
  return [...batch.singles, ...batch.groups.flatMap(group => group.entries)];
}

export async function parseNovelAiVibeImport(raw: unknown, model: string): Promise<{ encoding: string; informationExtracted: number; strength: number } | null> {
  const first = parseNovelAiVibeImports(raw, model)[0];
  return first ? { encoding: first.encoding, informationExtracted: first.informationExtracted, strength: first.strength } : null;
}

async function generateNovelAiDirect(params: {
  apiKey: string;
  baseUrl?: string;
  preset: NovelAiPreset;
  prompt: string;
  vibeReferences?: Array<{ encoding: string; informationExtracted: number; strength: number }>;
  normalizeVibeStrengths?: boolean;
  signal?: AbortSignal;
}): Promise<ImageGenerationApiResponse> {
  const { apiKey, baseUrl, preset, prompt, vibeReferences = [], normalizeVibeStrengths = true, signal } = params;
  throwIfAborted(signal);

  const { width, height } = getNovelAiResolution(preset.resolution);

  const url = `${normalizeNovelAiBaseUrl(baseUrl)}/ai/generate-image`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };

  const body = JSON.stringify({
    input: prompt,
    model: normalizeNovelAiModel(preset.model),
    action: "generate",
    parameters: {
      width,
      height,
      scale: normalizeNovelAiScale(preset.scale),
      sampler: normalizeNovelAiSampler(preset.sampler),
      steps: normalizeNovelAiSteps(preset.steps),
      n_samples: 1,
      ucPreset: 0,
      qualityToggle: preset.qualityToggle !== false,
      sm: preset.smea === true,
      sm_dyn: preset.smeaDyn === true,
      dynamic_thresholding: false,
      controlnet_strength: 1,
      legacy: false,
      add_original_image: false,
      uncond_scale: 1,
      cfg_rescale: 0,
      noise_schedule: normalizeNovelAiNoiseSchedule(preset.noiseSchedule),
      negative_prompt: preset.negativePrompt || "",
      ...getNovelAiVibeParameters(normalizeNovelAiModel(preset.model), vibeReferences, normalizeVibeStrengths),
    },
  });

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) signal.addEventListener("abort", onOuterAbort, { once: true });
  const totalTimer = setTimeout(() => controller.abort(), 180_000);

  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`NovelAI 接口报错 ${res.status}: ${errText.slice(0, 200)}`);
    }

    const arrayBuf = await res.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuf);
    const isZip = (uint8[0] === 0x50 && uint8[1] === 0x4b && uint8[2] === 0x03 && uint8[3] === 0x04)
      || (res.headers.get("content-type") || "").toLowerCase().includes("zip");

    if (isZip) {
      const zip = await JSZip.loadAsync(arrayBuf);
      const files = Object.keys(zip.files);
      const pngFile = files.find(f => f.endsWith(".png")) || files[0];
      if (!pngFile) throw new Error("NovelAI 返回的压缩包内未找到图片");
      const b64 = await zip.files[pngFile].async("base64");
      return { b64, mimeType: "image/png" };
    }

    let binary = "";
    for (let i = 0; i < uint8.length; i++) {
      binary += String.fromCharCode(uint8[i]);
    }
    return { b64: btoa(binary), mimeType: res.headers.get("content-type") || "image/png" };
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) {
      throw new Error("NovelAI 直连请求超时（180 秒未返回）");
    }
    if (error instanceof TypeError) {
      throw new Error("NovelAI 浏览器直连失败：可能受到浏览器跨域 (CORS) 限制，请在生图设置中将请求方式切换为「服务端转发」。");
    }
    throw error;
  } finally {
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

async function generateNovelAiViaServer(params: {
  apiKey: string;
  baseUrl?: string;
  preset: NovelAiPreset;
  prompt: string;
  vibeReferences?: Array<{ encoding: string; informationExtracted: number; strength: number }>;
  normalizeVibeStrengths?: boolean;
  signal?: AbortSignal;
}): Promise<ImageGenerationApiResponse> {
  const { apiKey, baseUrl, preset, prompt, vibeReferences = [], normalizeVibeStrengths = true, signal } = params;
  throwIfAborted(signal);

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) signal.addEventListener("abort", onOuterAbort, { once: true });
  const totalTimer = setTimeout(() => controller.abort(), 180_000);

  try {
    const resolution = getNovelAiResolution(preset.resolution);
    const res = await fetch("/api/image-generation", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-stream-heartbeat": "1" },
      signal: controller.signal,
      body: JSON.stringify({
        provider: "novelai",
        apiKey,
        baseUrl: normalizeNovelAiBaseUrl(baseUrl),
        model: normalizeNovelAiModel(preset.model),
        prompt,
        size: resolution.value,
        negativePrompt: preset.negativePrompt || "",
        steps: normalizeNovelAiSteps(preset.steps),
        scale: normalizeNovelAiScale(preset.scale),
        sampler: normalizeNovelAiSampler(preset.sampler),
        noiseSchedule: normalizeNovelAiNoiseSchedule(preset.noiseSchedule),
        qualityToggle: preset.qualityToggle,
        smea: preset.smea,
        smeaDyn: preset.smeaDyn,
        vibeReferences,
        normalizeVibeStrengths,
      }),
    });
    throwIfAborted(signal);

    type ServerImagePayload = { httpStatus?: number; b64?: string; mimeType?: string; revisedPrompt?: string; error?: string };
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    let data: ServerImagePayload;

    if (contentType.includes("text/plain")) {
      let text = "";
      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          for (;;) {
            idleTimer = setTimeout(() => controller.abort(), 25_000);
            const { done, value } = await reader.read();
            clearTimeout(idleTimer);
            if (done) break;
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
        } catch (err) {
          clearTimeout(idleTimer);
          if (controller.signal.aborted && !signal?.aborted) {
            throw new Error("NovelAI 请求失败（服务器连接中断，超过 25 秒没有响应）");
          }
          throw err;
        }
      } else {
        text = await res.text();
      }
      const marker = "@@RESULT@@";
      const idx = text.lastIndexOf(marker);
      if (idx < 0) throw new Error(`NovelAI 请求失败 ${res.status}（流式响应中断，未收到结果）`);
      try {
        data = JSON.parse(text.slice(idx + marker.length)) as ServerImagePayload;
      } catch {
        throw new Error("NovelAI 请求失败（流式结果解析出错）");
      }
      throwIfAborted(signal);
      if (data.error || !data.b64) {
        throw new Error(data.error || `NovelAI 请求失败 ${data.httpStatus ?? res.status}`);
      }
    } else {
      data = await res.json().catch(() => ({})) as ServerImagePayload;
      throwIfAborted(signal);
      if (!res.ok || data.error || !data.b64) {
        throw new Error(data.error || `NovelAI 请求失败 ${res.status}`);
      }
    }
    return { b64: data.b64, mimeType: data.mimeType, revisedPrompt: data.revisedPrompt };
  } finally {
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

export async function fetchNovelAiModels(apiKey: string, baseUrl?: string): Promise<string[]> {
  const token = apiKey.trim();
  if (!token) throw new Error("请先填写 NovelAI API Token。");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${normalizeNovelAiBaseUrl(baseUrl)}/user/data`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (res.status === 401 || res.status === 403) {
        throw new Error("NovelAI API Token 无效或已失效，请重新获取后再试。");
      }
      throw new Error(`NovelAI Token 验证失败 ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}`);
    }
    return [...NOVELAI_COMMON_MODELS];
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("NovelAI Token 验证超时，请检查网络后重试。");
    }
    if (error instanceof TypeError) {
      throw new Error("无法连接 NovelAI，请检查网络后重试。");
    }
    if (error instanceof Error) throw error;
    throw new Error("NovelAI Token 验证失败，请检查网络后重试。");
  } finally {
    clearTimeout(timeout);
  }
}

/** 生图没打开或没填全。这不算「生成失败」：各处自动生图碰到它不弹窗 */
export class ImageGenerationNotConfiguredError extends Error {
  constructor() {
    super("生图未配置或已关闭");
    this.name = "ImageGenerationNotConfiguredError";
  }
}

export function isImageGenerationNotConfiguredError(error: unknown): boolean {
  return error instanceof ImageGenerationNotConfiguredError;
}

/** 生图打开了、当前用的那套必填项也都填了（和 generateImageFromConfiguredApi 返回 null 的条件一致） */
function getActiveImageApiConnection(settings: ImageGenerationSettings) {
  const provider = settings.provider === "novelai" ? "novelai" : "openai";
  return settings.imageApiConnections?.find(item =>
    item.id === settings.activeImageApiConnectionId && item.provider === provider
  ) || settings.imageApiConnections?.find(item => item.provider === provider);
}

export function isImageGenerationConfigured(settings: ImageGenerationSettings = loadImageGenerationSettings()): boolean {
  if (!settings.enabled) return false;
  const binding = resolveBinding(loadBindingConfig(), undefined, "chat");
  const effective = { ...settings };
  if (binding.imageApiConfigId) {
    const selected = settings.imageApiConnections?.find(item => item.id === binding.imageApiConfigId);
    if (selected) {
      effective.activeImageApiConnectionId = selected.id;
      effective.provider = selected.provider;
    }
  }
  if (binding.imagePresetId) {
    const openAiPreset = settings.openaiPresets?.find(item => item.id === binding.imagePresetId);
    const novelAiPreset = settings.novelai?.stylePresets?.find(item => item.id === binding.imagePresetId);
    if (openAiPreset) {
      effective.activeOpenAiPresetId = openAiPreset.id;
      effective.provider = "openai";
    } else if (novelAiPreset && settings.novelai) {
      effective.novelai = {
        ...settings.novelai,
        apiKey: settings.novelai.apiKey ?? "",
        activePresetId: settings.novelai.activePresetId ?? "",
        presets: settings.novelai.presets ?? [],
        activeStylePresetId: novelAiPreset.id,
      };
      effective.provider = "novelai";
    }
  }
  const connection = getActiveImageApiConnection(effective);
  if (effective.provider === "novelai") return Boolean((connection?.apiKey || effective.novelai?.apiKey)?.trim());
  const preset = effective.openaiPresets?.find(item => item.id === effective.activeOpenAiPresetId) || effective.openaiPresets?.[0];
  const active = preset ? { ...effective, ...preset } : effective;
  return Boolean((connection?.apiKey || active.apiKey).trim() && (connection?.baseUrl || active.baseUrl).trim() && active.model.trim());
}

export async function generateImageFromConfiguredApi(params: {
  description: string;
  characterId?: string;
  useReferenceImage?: boolean;
  settings?: ImageGenerationSettings;
  signal?: AbortSignal;
}): Promise<ImageGenerationResult | null> {
  let settings = params.settings ?? loadImageGenerationSettings();
  const binding = resolveBinding(loadBindingConfig(), params.characterId, "chat");
  const next = { ...settings };
  if (binding.imageApiConfigId) {
    const selectedConnection = settings.imageApiConnections?.find(item => item.id === binding.imageApiConfigId);
    if (selectedConnection) {
      next.activeImageApiConnectionId = selectedConnection.id;
      next.provider = selectedConnection.provider;
    }
  }
  if (binding.imagePresetId) {
    if (settings.openaiPresets?.some(item => item.id === binding.imagePresetId)) {
      next.activeOpenAiPresetId = binding.imagePresetId;
      next.provider = "openai";
    }
    if (settings.novelai?.stylePresets?.some(item => item.id === binding.imagePresetId)) {
      next.novelai = {
        ...settings.novelai,
        activeStylePresetId: binding.imagePresetId,
        characterStylePresetBindings: params.characterId
          ? {
              ...(settings.novelai.characterStylePresetBindings || {}),
              [params.characterId]: binding.imagePresetId,
            }
          : settings.novelai.characterStylePresetBindings,
      };
      next.provider = "novelai";
    }
  }
  settings = next;
  if (!settings.enabled) return null;

  const description = params.description.trim();
  if (!description) return null;

  const activeImageConnection = getActiveImageApiConnection(settings);

  // NovelAI 模式
  if (settings.provider === "novelai") {
    const naiApiKey = (activeImageConnection?.apiKey || settings.novelai?.apiKey)?.trim();
    if (!naiApiKey) return null;

    const nai = {
      ...settings.novelai,
      apiKey: naiApiKey,
      baseUrl: activeImageConnection?.baseUrl || settings.novelai?.baseUrl,
    };
    const presets = nai?.presets && nai.presets.length > 0 ? nai.presets : [DEFAULT_NOVELAI_PRESET];
    const fallbackPreset = presets.find(p => p.id === nai?.activePresetId) || presets[0];
    const stylePresets = nai?.stylePresets || [];
    const characterStylePresetId = params.characterId ? nai?.characterStylePresetBindings?.[params.characterId] : undefined;
    const stylePreset = stylePresets.find(item => item.id === characterStylePresetId)
      || stylePresets.find(item => item.id === nai?.activeStylePresetId)
      || stylePresets[0];
    const activePreset = presets.find(preset => preset.id === stylePreset?.presetId) || fallbackPreset;
    const positiveParts: string[] = [];
    if (activePreset.positivePrompt?.trim()) positiveParts.push(activePreset.positivePrompt.trim());
    if (description) positiveParts.push(description);
    const fullPrompt = positiveParts.join(", ");
    // Canvas dimensions are shared; all other NAI parameters follow the character's artist preset.
    const activeGenerationPreset = {
      ...activePreset,
      resolution: nai?.resolution || fallbackPreset.resolution || activePreset.resolution || "832x1216",
    };
    const vibePool = nai?.vibePool || nai?.vibeReferences || [];
    const selectedGroupIds = stylePreset?.vibeGroupIds || [];
    const selectedPoolRefs = stylePreset?.vibePoolRefs || (stylePreset?.vibeReferenceIds || []).map(poolId => ({ poolId }));
    const materialized: Array<{ poolId: string; encoding: string; informationExtracted: number; strength: number }> = [];
    for (const group of (nai?.vibeGroups || []).filter(item => selectedGroupIds.includes(item.id))) {
      for (const ref of group.refs || []) {
        const poolItem = vibePool.find(item => item.id === ref.poolId);
        if (!poolItem) continue;
        materialized.push({
          poolId: poolItem.id, encoding: poolItem.encoding,
          informationExtracted: Number(ref.informationExtracted ?? poolItem.informationExtracted),
          strength: Number(ref.strength ?? poolItem.strength),
        });
      }
    }
    for (const ref of selectedPoolRefs) {
      const poolItem = vibePool.find(item => item.id === ref.poolId);
      if (poolItem) materialized.push({
        poolId: poolItem.id, encoding: poolItem.encoding,
        informationExtracted: Number(ref.informationExtracted ?? poolItem.informationExtracted),
        strength: Number(ref.strength ?? poolItem.strength),
      });
    }
    // A Vibe can be included through more than one selected group, or through
    // both a group and the direct single-item list. Send each pool item once.
    // Keep the first group's per-member settings when groups overlap; an
    // explicitly configured direct single reference takes precedence over them.
    const uniqueVibes = new Map<string, { encoding: string; informationExtracted: number; strength: number }>();
    for (const item of materialized) {
      if (!uniqueVibes.has(item.poolId)) {
        uniqueVibes.set(item.poolId, {
          encoding: item.encoding,
          informationExtracted: item.informationExtracted,
          strength: item.strength,
        });
      }
    }
    for (const ref of selectedPoolRefs) {
      const poolItem = vibePool.find(item => item.id === ref.poolId);
      if (!poolItem) continue;
      uniqueVibes.set(poolItem.id, {
        encoding: poolItem.encoding,
        informationExtracted: Number(ref.informationExtracted ?? poolItem.informationExtracted),
        strength: Number(ref.strength ?? poolItem.strength),
      });
    }
    const vibeReferences = [...uniqueVibes.values()];

    const data = settings.requestMode === "direct"
      ? await generateNovelAiDirect({ apiKey: naiApiKey, baseUrl: nai?.baseUrl, preset: activeGenerationPreset, prompt: fullPrompt, vibeReferences, normalizeVibeStrengths: nai?.normalizeVibeStrengths !== false, signal: params.signal })
      : await generateNovelAiViaServer({ apiKey: naiApiKey, baseUrl: nai?.baseUrl, preset: activeGenerationPreset, prompt: fullPrompt, vibeReferences, normalizeVibeStrengths: nai?.normalizeVibeStrengths !== false, signal: params.signal });

    throwIfAborted(params.signal);
    const mimeType = data.mimeType || "image/png";
    const blob = base64ToBlob(data.b64, mimeType);
    throwIfAborted(params.signal);
    const mediaRef = await storeMediaBlob(blob, mimeType, "image");
    throwIfAborted(params.signal);
    return {
      mediaRef,
      dataUrl: `data:${mimeType};base64,${data.b64}`,
      blob,
      mimeType,
      prompt: fullPrompt,
      usedReferenceImage: false,
      revisedPrompt: data.revisedPrompt,
    };
  }

  // OpenAI 兼容模式：使用当前激活预设（旧配置由存储层迁移后仍保持兼容）
  const openaiPreset = settings.openaiPresets?.find(preset => preset.id === settings.activeOpenAiPresetId)
    || settings.openaiPresets?.[0];
  const openaiSettings = {
    ...(openaiPreset ? { ...settings, ...openaiPreset } : settings),
    ...(activeImageConnection ? {
      apiKey: activeImageConnection.apiKey,
      baseUrl: activeImageConnection.baseUrl,
      requestMode: activeImageConnection.requestMode,
    } : {}),
  };
  if (!openaiSettings.apiKey.trim() || !openaiSettings.baseUrl.trim() || !openaiSettings.model.trim()) return null;

  const reference = params.characterId ? settings.characterReferences[params.characterId] : undefined;
  const rawReferenceImageDataUrl = params.useReferenceImage && reference?.assetId
    ? await getChatImageFromIndexedDB(reference.assetId)
    : null;
  throwIfAborted(params.signal);
  const referenceImageDataUrl = rawReferenceImageDataUrl
    ? await normalizeReferenceImageForEdit(rawReferenceImageDataUrl)
    : null;
  throwIfAborted(params.signal);
  const prompt = mergePrompt(description, openaiSettings.extraPrompt);

  const data = openaiSettings.requestMode === "direct"
    ? await generateImageDirect({ settings: openaiSettings, prompt, referenceImageDataUrl, signal: params.signal })
    : await generateImageViaServerOrProxy({ settings: openaiSettings, prompt, referenceImageDataUrl, signal: params.signal });

  throwIfAborted(params.signal);
  const mimeType = data.mimeType || "image/png";
  const blob = base64ToBlob(data.b64, mimeType);
  throwIfAborted(params.signal);
  const mediaRef = await storeMediaBlob(blob, mimeType, "image");
  throwIfAborted(params.signal);
  return {
    mediaRef,
    dataUrl: `data:${mimeType};base64,${data.b64}`,
    blob,
    mimeType,
    prompt,
    usedReferenceImage: Boolean(referenceImageDataUrl),
    revisedPrompt: data.revisedPrompt,
  };
}

export function generatedImageFilename(description: string, mimeType = "image/png"): string {
  const safe = description
    .replace(/\s+/g, "-")
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]+/g, "")
    .slice(0, 28) || "generated-image";
  return `${safe}.${imageExtension(mimeType)}`;
}

export function hasCharacterReferenceImage(characterId?: string): boolean {
  if (!characterId) return false;
  const settings = loadImageGenerationSettings();
  const ref = settings.characterReferences?.[characterId];
  return Boolean(ref?.assetId);
}
