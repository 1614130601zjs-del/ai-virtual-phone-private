import { buildSingleSourcePayload, getBackupModules } from "../data-management/backup";
import { importSource } from "../data-management/idb";
import type { DataModuleId, ModulePayload } from "../data-management/types";
import { sha256TextHex } from "../sha256-stream";

export type GithubBackupConfig = { repository: string; branch: string; token: string; encryptionPassword: string };
export type GithubBackupProgress = { percent: number; detail: string; uploadedBytes: number; totalBytes: number };
export type GithubBackupManifest = {
  format: "float-github-backup";
  version: 1;
  createdAt: string;
  totalBytes: number;
  totalRecords: number;
  modules: Array<{
    id: DataModuleId;
    label: string;
    records: number;
    bytes: number;
    sources: Array<{ index: number; label: string; records: number; bytes: number; hash: string; parts: string[] }>;
  }>;
};

const API = "https://api.github.com";
// Keep each Contents API object below 1 MiB so GitHub returns its base64 body on restore.
const MAX_PART_BYTES = 700 * 1024;

function headers(token: string): Record<string, string> {
  return { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" };
}
function fileUrl(config: GithubBackupConfig, path: string): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${API}/repos/${config.repository}/contents/${encoded}?ref=${encodeURIComponent(config.branch)}`;
}
async function apiError(response: Response): Promise<Error> {
  const data = await response.json().catch(() => ({})) as { message?: string };
  return new Error(data.message || `GitHub HTTP ${response.status}`);
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const size = 0x8000;
  for (let i = 0; i < bytes.length; i += size) binary += String.fromCharCode(...bytes.subarray(i, i + size));
  return btoa(binary);
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
/** BlobPart 在新版本 TypeScript DOM 类型中要求 ArrayBuffer；复制一份可确保不是 SharedArrayBuffer。 */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
async function gzip(text: string): Promise<Blob> {
  const blob = new Blob([text], { type: "application/json" });
  if (typeof CompressionStream === "undefined") return blob;
  return new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob: Blob): Promise<string> {
  if (typeof DecompressionStream === "undefined") return blob.text();
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
async function readFile(config: GithubBackupConfig, path: string): Promise<{ content: string; sha: string } | null> {
  const response = await fetch(fileUrl(config, path), { headers: headers(config.token), cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw await apiError(response);
  const data = await response.json() as { content?: string; sha?: string; encoding?: string };
  if (data.encoding !== "base64" || typeof data.content !== "string" || !data.sha) throw new Error(`无法读取备份文件：${path}`);
  return { content: data.content, sha: data.sha };
}
async function writeFile(config: GithubBackupConfig, path: string, blob: Blob, message: string): Promise<boolean> {
  const existing = await readFile(config, path);
  if (existing) return false;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const response = await fetch(fileUrl(config, path), {
    method: "PUT",
    headers: { ...headers(config.token), "Content-Type": "application/json" },
    body: JSON.stringify({ message, content: toBase64(bytes), branch: config.branch }),
  });
  if (!response.ok) throw await apiError(response);
  return true;
}
async function encryptBlob(blob: Blob, password: string): Promise<Blob> {
  if (!password || password.length < 10) throw new Error("加密密码至少需要 10 个字符。");
  if (!globalThis.crypto?.subtle) throw new Error("当前浏览器不支持安全加密。");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await blob.arrayBuffer()));
  return new Blob([new Uint8Array([1]), salt, iv, encrypted], { type: "application/octet-stream" });
}
async function decryptBlob(blob: Blob, password: string): Promise<Blob> {
  if (!password) throw new Error("请先输入备份加密密码。");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length < 30 || bytes[0] !== 1) throw new Error("备份加密格式无效或版本不受支持。");
  const salt = bytes.slice(1, 17); const iv = bytes.slice(17, 29); const ciphertext = bytes.slice(29);
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new Blob([plain]);
  } catch { throw new Error("解密失败：密码错误，或备份文件已损坏。"); }
}
function splitBlob(blob: Blob): Blob[] {
  const parts: Blob[] = [];
  for (let offset = 0; offset < blob.size; offset += MAX_PART_BYTES) parts.push(blob.slice(offset, offset + MAX_PART_BYTES));
  return parts.length ? parts : [new Blob([])];
}

export async function runGithubBackup(
  config: GithubBackupConfig,
  onProgress: (progress: GithubBackupProgress) => void = () => {},
): Promise<GithubBackupManifest> {
  if (!config.encryptionPassword) throw new Error("请先输入备份加密密码。");
  const modules = getBackupModules();
  const totalSources = Math.max(1, modules.reduce((sum, module) => sum + module.sources.length, 0));
  const manifestModules: GithubBackupManifest["modules"] = [];
  let totalBytes = 0;
  let totalRecords = 0;
  let doneSources = 0;
  let uploadedBytes = 0;

  onProgress({ percent: 1, detail: "准备 GitHub 仓库…", uploadedBytes, totalBytes: 0 });
  const moduleStats: Array<{ id: DataModuleId; label: string; records: number; bytes: number; sources: GithubBackupManifest["modules"][number]["sources"] }> = [];

  for (const module of modules) {
    const sources: GithubBackupManifest["modules"][number]["sources"] = [];
    let moduleRecords = 0;
    let moduleBytes = 0;
    for (let sourceIndex = 0; sourceIndex < module.sources.length; sourceIndex += 1) {
      const sourceLabel = module.sources[sourceIndex].label ?? `数据源 ${sourceIndex + 1}`;
      const base = 3 + (doneSources / totalSources) * 90;
      onProgress({ percent: base, detail: `读取 ${module.label} · ${sourceLabel}…`, uploadedBytes, totalBytes });
      const built = await buildSingleSourcePayload(module, sourceIndex, { excludeMedia: true });
      if (built.warnings.length) throw new Error(built.warnings.join("；"));
      const json = JSON.stringify(built.payload);
      const hash = await sha256TextHex(json);
      const rawBytes = new Blob([json]).size;
      onProgress({ percent: base + 8 / totalSources, detail: `压缩 ${module.label} · ${sourceLabel}…`, uploadedBytes, totalBytes });
      const compressed = await gzip(json);
      const encrypted = await encryptBlob(compressed, config.encryptionPassword);
      const slices = splitBlob(encrypted);
      const parts: string[] = [];
      for (let partIndex = 0; partIndex < slices.length; partIndex += 1) {
        const path = `data/${hash}.${partIndex}.enc`;
        onProgress({ percent: base + 12 / totalSources + (72 / totalSources) * ((partIndex + 0.2) / slices.length), detail: `上传 ${module.label} · 分片 ${partIndex + 1}/${slices.length}`, uploadedBytes, totalBytes });
        const didUpload = await writeFile(config, path, slices[partIndex], `backup: upload ${module.id} source ${sourceIndex + 1}`);
        if (didUpload) uploadedBytes += slices[partIndex].size;
        parts.push(path);
      }
      sources.push({ index: sourceIndex, label: sourceLabel, records: built.records, bytes: rawBytes, hash, parts });
      moduleRecords += built.records;
      moduleBytes += rawBytes;
      doneSources += 1;
    }
    moduleStats.push({ id: module.id, label: module.label, records: moduleRecords, bytes: moduleBytes, sources });
    totalRecords += moduleRecords;
    totalBytes += moduleBytes;
  }

  onProgress({ percent: 95, detail: "写入备份清单…", uploadedBytes, totalBytes });
  const manifest: GithubBackupManifest = {
    format: "float-github-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    totalBytes,
    totalRecords,
    modules: moduleStats,
  };
  const stamp = manifest.createdAt.replace(/[:.]/g, "-");
  const manifestPlain = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
  const manifestBlob = await encryptBlob(manifestPlain, config.encryptionPassword);
  await writeFile(config, `manifests/${stamp}.json.enc`, manifestBlob, "backup: write encrypted manifest");
  onProgress({ percent: 100, detail: "备份完成", uploadedBytes, totalBytes });
  return manifest;
}

export type GithubBackupListItem = { path: string; manifest: GithubBackupManifest };
export async function listGithubBackups(config: GithubBackupConfig): Promise<GithubBackupListItem[]> {
  if (!config.encryptionPassword) throw new Error("请先输入备份加密密码。");
  const url = `${API}/repos/${config.repository}/contents/manifests?ref=${encodeURIComponent(config.branch)}`;
  const response = await fetch(url, { headers: headers(config.token), cache: "no-store" });
  if (response.status === 404) return [];
  if (!response.ok) throw await apiError(response);
  const entries = await response.json() as Array<{ name: string; type: string; path: string }>;
  const files = entries.filter(item => item.type === "file" && item.name.endsWith(".json.enc")).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 30);
  const result: GithubBackupListItem[] = [];
  for (const entry of files) {
    const file = await readFile(config, entry.path);
    if (!file) continue;
    try {
      const encrypted = new Blob([toArrayBuffer(fromBase64(file.content))]);
      const plain = await decryptBlob(encrypted, config.encryptionPassword);
      const manifest = JSON.parse(await plain.text()) as GithubBackupManifest;
      if (manifest.format === "float-github-backup" && manifest.version === 1 && Array.isArray(manifest.modules)) result.push({ path: entry.path, manifest });
    } catch { /* ignore malformed manifest */ }
  }
  return result;
}

export async function restoreGithubBackup(
  config: GithubBackupConfig,
  item: GithubBackupListItem,
  onProgress: (progress: GithubBackupProgress) => void = () => {},
): Promise<{ added: number; skipped: number; overwritten: number; errors: string[] }> {
  if (!config.encryptionPassword) throw new Error("请先输入备份加密密码。");
  const sources = item.manifest.modules.flatMap(module => module.sources.map(source => ({ moduleId: module.id, moduleLabel: module.label, source })));
  const total = Math.max(1, sources.length);
  const result = { added: 0, skipped: 0, overwritten: 0, errors: [] as string[] };
  for (let index = 0; index < sources.length; index += 1) {
    const entry = sources[index];
    onProgress({ percent: (index / total) * 95, detail: `下载并校验 ${entry.moduleLabel} · ${entry.source.label}…`, uploadedBytes: index, totalBytes: total });
    try {
      const blobs: Blob[] = [];
      for (const path of entry.source.parts) {
        const file = await readFile(config, path);
        if (!file) throw new Error(`云端文件缺失：${path}`);
        blobs.push(new Blob([toArrayBuffer(fromBase64(file.content))]));
      }
      const encrypted = new Blob(blobs);
      const compressed = await decryptBlob(encrypted, config.encryptionPassword);
      const json = await gunzip(compressed);
      if (await sha256TextHex(json) !== entry.source.hash) throw new Error("完整性校验失败");
      const payload = JSON.parse(json) as ModulePayload;
      if (payload.moduleId !== entry.moduleId || !Array.isArray(payload.sources)) throw new Error("数据结构不匹配");
      for (const source of payload.sources) {
        const imported = await importSource(source, false);
        result.added += imported.added;
        result.skipped += imported.skipped;
        result.overwritten += imported.overwritten;
        result.errors.push(...imported.errors);
      }
    } catch (error) {
      result.errors.push(`${entry.moduleLabel} · ${entry.source.label}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  onProgress({ percent: 100, detail: "恢复完成", uploadedBytes: total, totalBytes: total });
  return result;
}
