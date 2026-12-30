import { NextRequest, NextResponse } from "next/server";
import { ProxyAgent, type Dispatcher } from "undici";
import JSZip from "jszip";
import {
  NOVELAI_DEFAULT_MODEL,
  getNovelAiResolution,
  isNovelAiNoiseSchedule,
  isNovelAiResolution,
  isNovelAiSampler,
  isValidNovelAiModel,
  normalizeNovelAiNoiseSchedule,
  normalizeNovelAiSampler,
  normalizeNovelAiScale,
  normalizeNovelAiSteps,
} from "@/lib/novelai-image-config";

export const maxDuration = 120;

type ImageGenerationRequest = {
  provider?: "openai" | "novelai";
  action?: "generate" | "encode-vibe";
  image?: string;
  informationExtracted?: number;
  vibeReferences?: Array<{ encoding: string; informationExtracted: number; strength: number }>;
  normalizeVibeStrengths?: boolean;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  prompt?: string;
  size?: string;
  quality?: string;
  referenceImageDataUrl?: string;
  // NovelAI 专属参数
  negativePrompt?: string;
  steps?: number;
  scale?: number;
  sampler?: string;
  noiseSchedule?: string;
  qualityToggle?: boolean;
  smea?: boolean;
  smeaDyn?: boolean;
};

type ExtractedImage =
  | { kind: "b64"; b64: string; mimeType?: string; revisedPrompt?: string }
  | { kind: "url"; url: string; revisedPrompt?: string };

function getProxyDispatcher(): Dispatcher | undefined {
  const proxyUrl = process.env.https_proxy || process.env.HTTPS_PROXY
    || process.env.http_proxy || process.env.HTTP_PROXY;
  return proxyUrl ? new ProxyAgent(proxyUrl) : undefined;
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

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1] || "image/png";
  const buffer = Buffer.from(match[2], "base64");
  return { blob: new Blob([buffer], { type: mimeType }), mimeType };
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

async function externalFetch(url: string, init: RequestInit): Promise<Response> {
  const dispatcher = getProxyDispatcher();
  return dispatcher
    ? fetch(url, { ...init, dispatcher } as RequestInit & { dispatcher: Dispatcher })
    : fetch(url, init);
}

async function fetchImageUrl(url: string): Promise<{ b64: string; mimeType: string }> {
  const res = await externalFetch(url, { method: "GET" });
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`图片 URL 下载失败 ${res.status}: ${err.slice(0, 160)}`);
  }
  const mimeType = res.headers.get("content-type") || "image/png";
  const buffer = Buffer.from(await res.arrayBuffer());
  return { b64: buffer.toString("base64"), mimeType };
}

async function runNovelAiGeneration(input: ImageGenerationRequest): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    if (input.apiKey !== undefined && typeof input.apiKey !== "string") {
      return { status: 400, body: { error: "NovelAI API Token 格式无效" } };
    }
    if (input.model !== undefined && typeof input.model !== "string") {
      return { status: 400, body: { error: "NovelAI 模型名格式无效" } };
    }
    if (input.prompt !== undefined && typeof input.prompt !== "string") {
      return { status: 400, body: { error: "NovelAI 提示词格式无效" } };
    }
    if (input.size !== undefined && typeof input.size !== "string") {
      return { status: 400, body: { error: "NovelAI 分辨率格式无效" } };
    }
    if (input.negativePrompt !== undefined && typeof input.negativePrompt !== "string") {
      return { status: 400, body: { error: "NovelAI 负面提示词格式无效" } };
    }
    if (input.steps !== undefined && typeof input.steps !== "number") {
      return { status: 400, body: { error: "NovelAI Steps 格式无效" } };
    }
    if (input.scale !== undefined && typeof input.scale !== "number") {
      return { status: 400, body: { error: "NovelAI CFG Scale 格式无效" } };
    }
    if (input.sampler !== undefined && typeof input.sampler !== "string") {
      return { status: 400, body: { error: "NovelAI 采样器格式无效" } };
    }
    if (input.noiseSchedule !== undefined && typeof input.noiseSchedule !== "string") {
      return { status: 400, body: { error: "NovelAI 调度器格式无效" } };
    }
    for (const [label, value] of [
      ["Quality Toggle", input.qualityToggle],
      ["SMEA", input.smea],
      ["SMEA DYN", input.smeaDyn],
    ] as const) {
      if (value !== undefined && typeof value !== "boolean") {
        return { status: 400, body: { error: `NovelAI ${label} 格式无效` } };
      }
    }

    const apiKey = input.apiKey?.trim();
    const model = input.model?.trim() || NOVELAI_DEFAULT_MODEL;
    const prompt = input.prompt?.trim();

    if (!apiKey) return { status: 400, body: { error: "缺少 NovelAI API Token" } };
    if (!prompt) return { status: 400, body: { error: "缺少提示词" } };
    if (prompt.length > 60_000) return { status: 400, body: { error: "NovelAI 提示词过长" } };
    if (!isValidNovelAiModel(model)) return { status: 400, body: { error: "NovelAI 模型名格式无效" } };
    if (input.negativePrompt && input.negativePrompt.length > 60_000) {
      return { status: 400, body: { error: "NovelAI 负面提示词过长" } };
    }
    if (input.size && !isNovelAiResolution(input.size)) {
      return { status: 400, body: { error: "不支持的 NovelAI 分辨率" } };
    }
    if (input.steps !== undefined && (!Number.isFinite(input.steps) || input.steps < 1 || input.steps > 50)) {
      return { status: 400, body: { error: "NovelAI Steps 必须在 1 到 50 之间" } };
    }
    if (input.scale !== undefined && (!Number.isFinite(input.scale) || input.scale < 1 || input.scale > 30)) {
      return { status: 400, body: { error: "NovelAI CFG Scale 必须在 1 到 30 之间" } };
    }
    if (input.sampler && !isNovelAiSampler(input.sampler)) {
      return { status: 400, body: { error: "不支持的 NovelAI 采样器" } };
    }
    if (input.noiseSchedule && !isNovelAiNoiseSchedule(input.noiseSchedule)) {
      return { status: 400, body: { error: "不支持的 NovelAI 调度器" } };
    }

    const { width, height } = getNovelAiResolution(input.size);

    const baseUrl = (input.baseUrl || "https://image.novelai.net").trim().replace(/\\/+$/, "").replace(/\\/ai\\/(?:generate-image|encode-vibe)$/i, "");
    if (!/^https?:\\/\\//i.test(baseUrl)) return { status: 400, body: { error: "NovelAI Base URL 必须是 http(s) 地址" } };
    const url = `${baseUrl}/ai/generate-image`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Origin: "https://novelai.net",
      Referer: "https://novelai.net/",
    };

    const parameters: Record<string, unknown> = {
      width,
      height,
      scale: normalizeNovelAiScale(input.scale),
      sampler: normalizeNovelAiSampler(input.sampler),
      steps: normalizeNovelAiSteps(input.steps),
      n_samples: 1,
      ucPreset: 0,
      qualityToggle: input.qualityToggle !== false,
      sm: input.smea === true,
      sm_dyn: input.smeaDyn === true,
      dynamic_thresholding: false,
      controlnet_strength: 1,
      legacy: false,
      add_original_image: false,
      uncond_scale: 1,
      cfg_rescale: 0,
      noise_schedule: normalizeNovelAiNoiseSchedule(input.noiseSchedule),
      negative_prompt: input.negativePrompt || "",
    };
    const vibes = Array.isArray(input.vibeReferences) ? input.vibeReferences : [];
    if (vibes.length > 16) return { status: 400, body: { error: "NovelAI 单次最多使用 16 条 Vibe 参考" } };
    if (vibes.length) {
      if (/^nai-diffusion-5-full$/i.test(model)) return { status: 400, body: { error: "NovelAI V5 Full 不支持 Vibe Transfer" } };
      if (vibes.some(v => !v || typeof v.encoding !== "string" || v.encoding.length < 160 || !Number.isFinite(v.strength) || v.strength < 0 || v.strength > 1 || !Number.isFinite(v.informationExtracted) || v.informationExtracted < 0 || v.informationExtracted > 1)) return { status: 400, body: { error: "Vibe 编码、强度或 Information Extracted 无效" } };
      parameters.reference_strength_multiple = vibes.map(v => v.strength);
      parameters.normalize_reference_strength_multiple = input.normalizeVibeStrengths !== false;
      if (/nai-diffusion-3/i.test(model)) {
        parameters.reference_image_multiple = vibes.map(v => v.encoding);
        parameters.reference_information_extracted_multiple = vibes.map(v => v.informationExtracted);
      } else if (/nai-diffusion-4/i.test(model)) {
        parameters.reference_image_multiple_cached = vibes.map(v => ({ cache_secret_key: crypto.randomUUID(), data: v.encoding }));
      } else {
        return { status: 400, body: { error: "当前模型不支持 Vibe Transfer" } };
      }
    }

    const body = JSON.stringify({
      input: prompt,
      model,
      action: "generate",
      parameters,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let res: Response;
    try {
      res = await externalFetch(url, { method: "POST", headers, body, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { status: 502, body: { error: `NovelAI 生图失败 ${res.status}: ${errText.slice(0, 600)}` } };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const buffer = Buffer.from(await res.arrayBuffer());

    // NovelAI 原生返回的是 zip 压缩包（内含 png）
    if (contentType.includes("zip") || buffer.slice(0, 4).toString("hex") === "504b0304") {
      const zip = await JSZip.loadAsync(buffer);
      const files = Object.keys(zip.files);
      const pngFilename = files.find(f => f.endsWith(".png")) || files[0];
      if (!pngFilename) {
        return { status: 502, body: { error: "NovelAI 返回的 ZIP 压缩包内未找到图片文件" } };
      }
      const imageBuffer = await zip.files[pngFilename].async("nodebuffer");
      return {
        status: 200,
        body: {
          b64: imageBuffer.toString("base64"),
          mimeType: "image/png",
        },
      };
    }

    if (contentType.startsWith("image/")) {
      return { status: 200, body: { b64: buffer.toString("base64"), mimeType: contentType } };
    }

    return { status: 502, body: { error: `NovelAI 返回了未知格式的响应 (${contentType || "unknown"})` } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.toLowerCase().includes("abort") ? 504 : 502;
    return { status, body: { error: message } };
  }
}

async function runNovelAiVibeEncoding(input: ImageGenerationRequest): Promise<{ status: number; body: Record<string, unknown> }> {
  const apiKey = input.apiKey?.trim();
  const image = input.image?.trim();
  const model = input.model?.trim() || NOVELAI_DEFAULT_MODEL;
  const informationExtracted = input.informationExtracted ?? 1;
  if (!apiKey || !image) return { status: 400, body: { error: "缺少 NovelAI Token 或图片数据" } };
  if (image.length > 24_000_000) return { status: 413, body: { error: "Vibe 图片数据过大" } };
  if (!Number.isFinite(informationExtracted) || informationExtracted < 0.01 || informationExtracted > 1) return { status: 400, body: { error: "Information Extracted 必须在 0.01 到 1 之间" } };
  const baseUrl = (input.baseUrl || "https://image.novelai.net").trim().replace(/\\/+$/, "").replace(/\\/ai\\/(?:generate-image|encode-vibe)$/i, "");
  if (!/^https?:\\/\\//i.test(baseUrl)) return { status: 400, body: { error: "NovelAI Base URL 必须是 http(s) 地址" } };
  try {
    const response = await externalFetch(`${baseUrl}/ai/encode-vibe`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ image: image.replace(/^data:[^,]*,/, ""), information_extracted: informationExtracted, model }),
    });
    if (!response.ok) return { status: 502, body: { error: `NovelAI Vibe 编码失败 ${response.status}: ${(await response.text().catch(() => "")).slice(0, 400)}` } };
    const bytes = new Uint8Array(await response.arrayBuffer());
    let encoding = "";
    const decoded = new TextDecoder().decode(bytes).trim();
    if (decoded.startsWith("{") || decoded.startsWith('"')) {
      try { const parsed = JSON.parse(decoded); const value = typeof parsed === "string" ? parsed : parsed.encoding || parsed.vibe || parsed.data || parsed.image || ""; if (typeof value === "string") encoding = value.replace(/^data:[^,]*,/, "").replace(/\\s+/g, ""); } catch {}
    }
    if (!encoding && /^[A-Za-z0-9+/=\\s]+$/.test(decoded) && decoded.length > 160 && decoded.length === bytes.length) encoding = decoded.replace(/\\s+/g, "");
    if (!encoding) { let binary = ""; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]); encoding = Buffer.from(binary, "binary").toString("base64"); }
    if (encoding.length < 160) return { status: 502, body: { error: "NovelAI 返回的 Vibe 编码过短" } };
    return { status: 200, body: { encoding, informationExtracted } };
  } catch (error) {
    return { status: 502, body: { error: error instanceof Error ? error.message : String(error) } };
  }
}

async function runImageGeneration(input: ImageGenerationRequest): Promise<{ status: number; body: Record<string, unknown> }> {
  if (input.provider === "novelai" && input.action === "encode-vibe") return runNovelAiVibeEncoding(input);
  if (input.provider === "novelai") {
    return runNovelAiGeneration(input);
  }

  try {
    const apiKey = input.apiKey?.trim();
    const baseUrl = input.baseUrl?.trim();
    const model = input.model?.trim();
    const prompt = input.prompt?.trim();
    const hasReference = Boolean(input.referenceImageDataUrl?.trim());

    if (!apiKey) return { status: 400, body: { error: "缺少 API Key" } };
    if (!baseUrl) return { status: 400, body: { error: "缺少 Base URL" } };
    if (!model) return { status: 400, body: { error: "缺少模型名" } };
    if (!prompt) return { status: 400, body: { error: "缺少提示词" } };

    const url = buildImageUrl(baseUrl, hasReference ? "edits" : "generations");
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    let body: BodyInit;

    if (hasReference) {
      const converted = dataUrlToBlob(input.referenceImageDataUrl || "");
      if (!converted) return { status: 400, body: { error: "参考图格式无效" } };
      const form = new FormData();
      form.set("model", model);
      form.set("prompt", prompt);
      if (input.size && input.size !== "auto") form.set("size", input.size);
      if (input.quality && input.quality !== "auto") form.set("quality", input.quality);
      form.append("image", converted.blob, `reference.${converted.mimeType.split("/")[1] || "png"}`);
      body = form;
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({
        model,
        prompt,
        ...(input.size && input.size !== "auto" ? { size: input.size } : {}),
        ...(input.quality && input.quality !== "auto" ? { quality: input.quality } : {}),
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let res: Response;
    try {
      res = await externalFetch(url, { method: "POST", headers, body, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { status: 502, body: { error: `生图 API 错误 ${res.status}: ${errText.slice(0, 600)}` } };
    }

    if (contentType.startsWith("image/")) {
      const buffer = Buffer.from(await res.arrayBuffer());
      return { status: 200, body: { b64: buffer.toString("base64"), mimeType: contentType } };
    }

    const json = await res.json();
    const extracted = extractFromObject(json);
    if (!extracted) {
      return { status: 502, body: { error: `生图 API 返回中没有找到图片字段：${JSON.stringify(Object.keys(json || {})).slice(0, 200)}` } };
    }

    if (extracted.kind === "url") {
      const downloaded = await fetchImageUrl(extracted.url);
      return { status: 200, body: { ...downloaded, revisedPrompt: extracted.revisedPrompt } };
    }

    return {
      status: 200,
      body: {
        b64: extracted.b64,
        mimeType: extracted.mimeType || "image/png",
        revisedPrompt: extracted.revisedPrompt,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.toLowerCase().includes("abort") ? 504 : 502;
    return { status, body: { error: message } };
  }
}

const IMAGE_STREAM_RESULT_MARKER = "@@RESULT@@";

export async function POST(req: NextRequest) {
  let input: ImageGenerationRequest;
  try {
    input = await req.json() as ImageGenerationRequest;
  } catch {
    return NextResponse.json({ error: "请求体不是有效 JSON" }, { status: 400 });
  }

  // 心跳流式模式:立刻开始返回响应并周期性发送心跳字节,把真正的结果附在流末尾。
  // 这样托管平台(Netlify 等)按"流式响应"计时,不会因为上游生图慢(30~120s)
  // 而在缓冲模式的 10~26s 上限处直接 504。旧客户端不带该头时行为不变。
  if (req.headers.get("x-stream-heartbeat") === "1") {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let finished = false;
        const heartbeat = setInterval(() => {
          if (!finished) {
            try { controller.enqueue(encoder.encode(" ")); } catch { /* 流已关闭 */ }
          }
        }, 3000);
        runImageGeneration(input)
          .then(({ status, body }) => {
            controller.enqueue(encoder.encode("\n" + IMAGE_STREAM_RESULT_MARKER + JSON.stringify({ httpStatus: status, ...body })));
          })
          .catch((err) => {
            const message = err instanceof Error ? err.message : String(err);
            try {
              controller.enqueue(encoder.encode("\n" + IMAGE_STREAM_RESULT_MARKER + JSON.stringify({ httpStatus: 502, error: message })));
            } catch { /* 流已关闭 */ }
          })
          .finally(() => {
            finished = true;
            clearInterval(heartbeat);
            try { controller.close(); } catch { /* 已关闭 */ }
          });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  }

  const { status, body } = await runImageGeneration(input);
  return NextResponse.json(body, { status });
}
