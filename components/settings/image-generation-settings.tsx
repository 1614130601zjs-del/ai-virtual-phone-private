"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertCircle, Camera, ChevronDown, Image, Info, Plus, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import type { ImageGenerationSettings as ImageGenerationSettingsType, ImageApiConnection, NovelAiPreset, NovelAiStylePreset, OpenAiImagePreset } from "@/lib/settings-types";
import {
    DEFAULT_IMAGE_GENERATION_SETTINGS,
    DEFAULT_NOVELAI_PRESET,
    loadImageGenerationSettings,
    saveImageGenerationSettings,
} from "@/lib/settings-storage";
import { loadCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import { getChatImageFromIndexedDB, saveChatImageToIndexedDB } from "@/lib/chat-asset-storage";
import {
    fetchImageGenerationModels,
    fetchNovelAiModels,
    parseNovelAiVibeImportBundleFile,
    filterLikelyImageModels,
    generateImageFromConfiguredApi,
} from "@/lib/image-generation-service";
import { Alert } from "@/components/ui/feedback";
import { Input, Select, Textarea, Toggle } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import {
    NOVELAI_COMMON_MODELS,
    NOVELAI_NOISE_SCHEDULE_OPTIONS,
    NOVELAI_RESOLUTION_OPTIONS,
    NOVELAI_SAMPLER_OPTIONS,
} from "@/lib/novelai-image-config";

const SIZE_OPTIONS = ["auto", "1024x1024", "1024x1536", "1536x1024"];
const QUALITY_OPTIONS = ["auto", "low", "medium", "high"];

// Some relay APIs (e.g. dzzi 的 gpt-image-2) ignore the `size` param and pick
// their own aspect ratio. As a fallback we append a natural-language ratio hint
// to the prompt, which these models DO respect. The marker lets us replace the
// previously-appended hint instead of stacking them when the size changes.
const RATIO_HINT_MARKER = "【画面比例】";
const SIZE_RATIO_HINTS: Record<string, string> = {
    "1024x1024": "正方形 1:1 构图，square 1:1 composition",
    "1024x1536": "竖向 2:3 构图，vertical portrait composition",
    "1536x1024": "横向 3:2 构图，horizontal landscape composition",
};

// Remove any auto-appended ratio hint line(s), preserving the user's own text.
function stripRatioHint(text: string): string {
    return text.replace(new RegExp(`\\s*${RATIO_HINT_MARKER}[^\\n]*`, "g"), "").replace(/\s+$/, "");
}

// Return the prompt with the ratio hint for `size` appended (replacing any
// previous hint). `auto` strips the hint entirely.
function withRatioHint(extraPrompt: string, size: string): string {
    const base = stripRatioHint(extraPrompt);
    const hint = SIZE_RATIO_HINTS[size];
    if (!hint) return base;
    return base ? `${base}\n${RATIO_HINT_MARKER}${hint}` : `${RATIO_HINT_MARKER}${hint}`;
}
const IMAGE_HOSTING_PROVIDER_OPTIONS = [
    { value: "none", label: "不使用图床" },
    { value: "imgbb", label: "ImgBB" },
] as const;
const imageGenerationIconStyle = { "--icon-color": "#0EA5E9" } as CSSProperties;

type Status = { success: boolean; message: string };

export function ImageGenerationSettings() {
    const [settings, setSettings] = useState<ImageGenerationSettingsType>(DEFAULT_IMAGE_GENERATION_SETTINGS);
    const [characters, setCharacters] = useState<Character[]>([]);
    const [referencePreviews, setReferencePreviews] = useState<Record<string, string>>({});
    const [models, setModels] = useState<string[]>([]);
    const [isFetchingModels, setIsFetchingModels] = useState(false);
    const [naiModels, setNaiModels] = useState<string[]>(NOVELAI_COMMON_MODELS);
    const [isFetchingNaiModels, setIsFetchingNaiModels] = useState(false);
    const [isTesting, setIsTesting] = useState(false);
    const [status, setStatus] = useState<Status | null>(null);
    const [naiTokenStatus, setNaiTokenStatus] = useState<Status | null>(null);
    const [testPreviewUrl, setTestPreviewUrl] = useState<string | null>(null);
    const [pendingDeletePresetId, setPendingDeletePresetId] = useState<string | null>(null);
    const [naiLibraryTab, setNaiLibraryTab] = useState<"artist" | "vibe" | "preset">("artist");
    const [naiBindingCharacterId, setNaiBindingCharacterId] = useState("");
    const [expandedVibeGroupIds, setExpandedVibeGroupIds] = useState<string[]>([]);
    const [vibePoolExpanded, setVibePoolExpanded] = useState(false);
    const [vibeGroupsExpanded, setVibeGroupsExpanded] = useState(false);
    const [pendingDeleteOpenAiPresetId, setPendingDeleteOpenAiPresetId] = useState<string | null>(null);
    const [editingNaiArtistPrompt, setEditingNaiArtistPrompt] = useState(false);
    const [editingOpenAiPrompt, setEditingOpenAiPrompt] = useState(false);
    const openaiPresets = useMemo<OpenAiImagePreset[]>(() => (
        settings.openaiPresets?.length ? settings.openaiPresets : [{
            id: "preset_openai_default",
            name: "默认方案",
            requestMode: settings.requestMode,
            apiKey: settings.apiKey,
            baseUrl: settings.baseUrl,
            model: settings.model,
            size: settings.size,
            quality: settings.quality,
            extraPrompt: settings.extraPrompt,
        }]
    ), [settings]);
    const activeOpenAiPresetId = settings.activeOpenAiPresetId && openaiPresets.some(p => p.id === settings.activeOpenAiPresetId)
        ? settings.activeOpenAiPresetId
        : openaiPresets[0].id;
    const activeOpenAiPreset = openaiPresets.find(p => p.id === activeOpenAiPresetId) || openaiPresets[0];
    const imageConnections = settings.imageApiConnections || [];
    const activeImageApiConnection = imageConnections.find(item => item.id === settings.activeImageApiConnectionId && item.provider === (settings.provider || "openai"))
        || imageConnections.find(item => item.provider === (settings.provider || "openai"));

    const updateImageApiConnection = useCallback((patch: Partial<ImageApiConnection>) => {
        if (!activeImageApiConnection) return;
        const nextConnections = imageConnections.map(item => item.id === activeImageApiConnection.id ? { ...item, ...patch } : item);
        persist({ ...settings, imageApiConnections: nextConnections });
    }, [activeImageApiConnection, imageConnections, persist, settings]);

    const addImageApiConnection = useCallback(() => {
        const provider = settings.provider || "openai";
        const id = `image_api_${provider}_${Date.now()}`;
        const connection: ImageApiConnection = {
            id,
            name: provider === "novelai" ? "新建 NovelAI 接口" : "新建生图接口",
            provider,
            requestMode: "direct",
            apiKey: "",
            baseUrl: provider === "openai" ? "https://api.openai.com/v1" : "",
        };
        persist({ ...settings, imageApiConnections: [...imageConnections, connection], activeImageApiConnectionId: id });
    }, [imageConnections, persist, settings]);

    const deleteImageApiConnection = useCallback(() => {
        if (!activeImageApiConnection || imageConnections.filter(item => item.provider === activeImageApiConnection.provider).length <= 1) return;
        const nextConnections = imageConnections.filter(item => item.id !== activeImageApiConnection.id);
        const nextActive = nextConnections.find(item => item.provider === activeImageApiConnection.provider);
        persist({ ...settings, imageApiConnections: nextConnections, activeImageApiConnectionId: nextActive?.id || "" });
    }, [activeImageApiConnection, imageConnections, persist, settings]);

    useEffect(() => {
        // Sync the ratio hint to the saved size on load, so the hint is present
        // by default (not only after the user manually switches the size).
        const loaded = loadImageGenerationSettings();
        const syncedExtra = withRatioHint(loaded.extraPrompt, loaded.size);
        if (syncedExtra !== loaded.extraPrompt) {
            const next = { ...loaded, extraPrompt: syncedExtra };
            saveImageGenerationSettings(next);
            setSettings(next);
        } else {
            setSettings(loaded);
        }
        setCharacters(loadCharacters());
    }, []);

    useEffect(() => {
        let cancelled = false;
        const refs = settings.characterReferences || {};
        Promise.all(Object.entries(refs).map(async ([characterId, ref]) => {
            const dataUrl = ref.assetId ? await getChatImageFromIndexedDB(ref.assetId) : null;
            return [characterId, dataUrl] as const;
        })).then(entries => {
            if (cancelled) return;
            const next: Record<string, string> = {};
            for (const [characterId, dataUrl] of entries) {
                if (dataUrl) next[characterId] = dataUrl;
            }
            setReferencePreviews(next);
        });
        return () => { cancelled = true; };
    }, [settings.characterReferences]);

    useEffect(() => {
        return () => {
            if (testPreviewUrl) URL.revokeObjectURL(testPreviewUrl);
        };
    }, [testPreviewUrl]);

    const persist = useCallback((next: ImageGenerationSettingsType) => {
        setSettings(next);
        saveImageGenerationSettings(next);
    }, []);

    const updateSettings = useCallback((patch: Partial<ImageGenerationSettingsType>) => {
        persist({ ...settings, ...patch });
    }, [persist, settings]);

    const updateOpenAiPreset = useCallback((patch: Partial<OpenAiImagePreset>) => {
        const nextPresets = openaiPresets.map(preset => preset.id === activeOpenAiPresetId ? { ...preset, ...patch } : preset);
        const active = nextPresets.find(preset => preset.id === activeOpenAiPresetId) || nextPresets[0];
        persist({ ...settings, openaiPresets: nextPresets, activeOpenAiPresetId, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [activeOpenAiPresetId, openaiPresets, persist, settings]);

    const addOpenAiPreset = useCallback(() => {
        const newId = `preset_openai_${Date.now()}`;
        const newPreset = { ...activeOpenAiPreset, id: newId, name: "新建提示词", extraPrompt: "" };
        setEditingOpenAiPrompt(true);
        persist({ ...settings, openaiPresets: [...openaiPresets, newPreset], activeOpenAiPresetId: newId, requestMode: newPreset.requestMode, apiKey: newPreset.apiKey, baseUrl: newPreset.baseUrl, model: newPreset.model, size: newPreset.size, quality: newPreset.quality, extraPrompt: newPreset.extraPrompt });
    }, [activeOpenAiPreset, openaiPresets, persist, settings]);

    const deleteOpenAiPreset = useCallback(() => {
        if (openaiPresets.length <= 1) return;
        const next = openaiPresets.filter(preset => preset.id !== activeOpenAiPresetId);
        const active = next[0];
        persist({ ...settings, openaiPresets: next, activeOpenAiPresetId: active.id, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [activeOpenAiPresetId, openaiPresets, persist, settings]);

    const selectOpenAiPreset = useCallback((id: string) => {
        const active = openaiPresets.find(preset => preset.id === id);
        if (!active) return;
        persist({ ...settings, activeOpenAiPresetId: id, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [openaiPresets, persist, settings]);

    // NovelAI 预设管理与状态
    const naiSettings = useMemo(() => {
        const nai = settings.novelai;
        const presets = nai?.presets && nai.presets.length ? nai.presets : [DEFAULT_NOVELAI_PRESET];
        const fallbackPreset = presets.find(p => p.id === nai?.activePresetId) || presets[0];
        const vibePool = nai?.vibePool || nai?.vibeReferences || [];
        const vibeGroups = nai?.vibeGroups || [];
        const groupedPoolIds = new Set(vibeGroups.flatMap(group => group.refs.map(ref => ref.poolId)));
        const stylePresets: NovelAiStylePreset[] = nai?.stylePresets?.length ? nai.stylePresets : [{
            id: "nai_style_default", name: "默认预设", presetId: fallbackPreset.id,
            vibeGroupIds: vibeGroups.map(group => group.id),
            vibePoolRefs: vibePool.filter(item => !groupedPoolIds.has(item.id)).map(item => ({ poolId: item.id })),
        }];
        const activeStylePreset = stylePresets.find(item => item.id === nai?.activeStylePresetId) || stylePresets[0];
        const activePreset = presets.find(p => p.id === activeStylePreset.presetId) || fallbackPreset;
        return {
            apiKey: nai?.apiKey || "",
            connectionMode: nai?.connectionMode || (nai?.baseUrl ? "thirdParty" : "official"),
            activePresetId: activePreset.id, presets, activePreset,
            resolution: nai?.resolution || fallbackPreset.resolution || "832x1216",
            vibePool, vibeGroups, stylePresets,
            activeStylePresetId: activeStylePreset.id, activeStylePreset,
            characterStylePresetBindings: nai?.characterStylePresetBindings || {},
        };
    }, [settings.novelai]);

    const updateNovelAi = useCallback((patch: Partial<import("@/lib/settings-types").NovelAiSettings>) => {
        persist({
            ...settings,
            novelai: {
                ...(settings.novelai || {}),
                apiKey: naiSettings.apiKey,
                activePresetId: naiSettings.activePresetId,
                presets: naiSettings.presets,
                ...patch,
            },
        });
    }, [naiSettings, persist, settings]);

    const updateActivePreset = useCallback((patch: Partial<NovelAiPreset>) => {
        const { resolution, ...presetPatch } = patch;
        const nextPresets = naiSettings.presets.map(p => p.id === naiSettings.activePreset.id ? { ...p, ...presetPatch } : p);
        updateNovelAi({ presets: nextPresets, ...(resolution ? { resolution } : {}) });
    }, [naiSettings, updateNovelAi]);

    const addPreset = useCallback(() => {
        const newId = `preset_nai_${Date.now()}`;
        const newPreset: NovelAiPreset = {
            ...naiSettings.activePreset,
            id: newId,
            name: "新建画师串",
            positivePrompt: "",
            negativePrompt: "",
        };
        setEditingNaiArtistPrompt(true);
        updateNovelAi({
            presets: [...naiSettings.presets, newPreset],
            activePresetId: newId,
            stylePresets: naiSettings.stylePresets.map(item => item.id === naiSettings.activeStylePresetId ? { ...item, presetId: newId } : item),
        });
    }, [naiSettings, updateNovelAi]);

    const deletePreset = useCallback((presetId: string) => {
        if (naiSettings.presets.length <= 1) return;
        const deletedIndex = naiSettings.presets.findIndex(p => p.id === presetId);
        if (deletedIndex < 0) return;
        const nextPresets = naiSettings.presets.filter(p => p.id !== presetId);
        const nextActivePreset = nextPresets[Math.min(deletedIndex, nextPresets.length - 1)];
        updateNovelAi({
            presets: nextPresets,
            activePresetId: nextActivePreset.id,
            stylePresets: naiSettings.stylePresets.map(item => item.presetId === presetId ? { ...item, presetId: nextActivePreset.id } : item),
        });
    }, [naiSettings, updateNovelAi]);

    const addStylePreset = useCallback(() => {
        const item = {
            id: `nai_style_${Date.now()}`,
            name: "新预设",
            presetId: naiSettings.activePresetId,
            vibeGroupIds: [...(naiSettings.activeStylePreset.vibeGroupIds || [])],
            vibePoolRefs: [...(naiSettings.activeStylePreset.vibePoolRefs || [])],
        };
        updateNovelAi({
            stylePresets: [...naiSettings.stylePresets, item],
            activeStylePresetId: item.id,
        });
        setNaiLibraryTab("preset");
    }, [naiSettings, updateNovelAi]);

    const updateStylePreset = useCallback((patch: Partial<import("@/lib/settings-types").NovelAiStylePreset>) => {
        updateNovelAi({
            stylePresets: naiSettings.stylePresets.map(item => item.id === naiSettings.activeStylePresetId
                ? { ...item, ...patch } : item),
        });
    }, [naiSettings, updateNovelAi]);

    const deleteStylePreset = useCallback(() => {
        if (naiSettings.stylePresets.length <= 1) return;
        const next = naiSettings.stylePresets.filter(item => item.id !== naiSettings.activeStylePresetId);
        const active = next[0];
        const bindings = Object.fromEntries(Object.entries(naiSettings.characterStylePresetBindings)
            .filter(([, presetId]) => presetId !== naiSettings.activeStylePresetId));
        updateNovelAi({ stylePresets: next, activeStylePresetId: active.id, characterStylePresetBindings: bindings });
    }, [naiSettings, updateNovelAi]);

    const bindStylePresetToCharacter = useCallback((characterId: string, presetId: string) => {
        const bindings = { ...naiSettings.characterStylePresetBindings };
        if (presetId) bindings[characterId] = presetId;
        else delete bindings[characterId];
        updateNovelAi({ characterStylePresetBindings: bindings });
    }, [naiSettings.characterStylePresetBindings, updateNovelAi]);

    const updateVibeGroupMember = useCallback((
        groupId: string,
        refIndex: number,
        patch: { strength?: number; informationExtracted?: number },
    ) => {
        updateNovelAi({
            vibeGroups: naiSettings.vibeGroups.map(group => group.id !== groupId ? group : ({
                ...group,
                refs: group.refs.map((ref, index) => index === refIndex ? { ...ref, ...patch } : ref),
            })),
        });
    }, [naiSettings.vibeGroups, updateNovelAi]);



    useEffect(() => {
        if (!naiBindingCharacterId && characters.length) setNaiBindingCharacterId(characters[0].id);
    }, [characters, naiBindingCharacterId]);

    const updateImageHosting = useCallback((patch: Partial<ImageGenerationSettingsType["imageHosting"]>) => {
        persist({
            ...settings,
            imageHosting: {
                ...settings.imageHosting,
                ...patch,
            },
        });
    }, [persist, settings]);

    const likelyModels = useMemo(() => filterLikelyImageModels(models), [models]);

    const fetchModels = async () => {
        setStatus(null);
        if (!activeOpenAiPreset.apiKey.trim() || !activeOpenAiPreset.baseUrl.trim()) {
            setStatus({ success: false, message: "请先填写 Base URL 和 API Key。" });
            return;
        }
        setIsFetchingModels(true);
        try {
            const fetched = await fetchImageGenerationModels({
                ...activeOpenAiPreset,
                apiKey: activeImageApiConnection?.apiKey || "",
                baseUrl: activeImageApiConnection?.baseUrl || "",
                requestMode: activeImageApiConnection?.requestMode || activeOpenAiPreset.requestMode,
            });
            setModels(fetched);
            setStatus({
                success: true,
                message: fetched.length > 0 ? `已拉取 ${fetched.length} 个模型。` : "接口返回为空，可手动填写模型名。",
            });
        } catch (err) {
            setModels([]);
            setStatus({ success: false, message: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsFetchingModels(false);
        }
    };

    const fetchNaiModels = async () => {
        setNaiTokenStatus(null);
        const naiApiKey = activeImageApiConnection?.apiKey || "";
        const naiBaseUrl = activeImageApiConnection?.baseUrl || "";
        if (!naiApiKey.trim()) {
            setNaiTokenStatus({ success: false, message: "请先填写当前 NovelAI 接入的 Token。" });
            return;
        }
        setIsFetchingNaiModels(true);
        try {
            const fetched = await fetchNovelAiModels(
                naiApiKey,
                naiBaseUrl || undefined,
            );
            setNaiModels(fetched);
            setNaiTokenStatus({
                success: true,
                message: `NAI Token 有效，已加载 ${fetched.length} 个常用模型。`,
            });
        } catch (err) {
            setNaiTokenStatus({ success: false, message: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsFetchingNaiModels(false);
        }
    };

    const importVibeFile = async (file: File) => {
        try {
            const imported = await parseNovelAiVibeImportBundleFile(file, naiSettings.activePreset.model);
            const pool = [...naiSettings.vibePool];
            const findOrCreate = (item: { name: string; encoding: string; informationExtracted: number; strength: number }) => {
                const existing = pool.find(entry => entry.encoding === item.encoding);
                if (existing) return existing.id;
                const id = `nai_vibe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                pool.push({ id, name: item.name || "导入的 Vibe", model: naiSettings.activePreset.model,
                    encoding: item.encoding, informationExtracted: item.informationExtracted, strength: item.strength });
                return id;
            };
            const groups = [...naiSettings.vibeGroups];
            for (const group of imported.groups) {
                groups.push({
                    id: `nai_vibe_group_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    name: group.name || file.name.replace(/\.[^.]+$/, "") || "导入的 Vibe 组",
                    refs: group.entries.map(item => ({ poolId: findOrCreate(item), strength: item.strength, informationExtracted: item.informationExtracted })),
                });
            }
            imported.singles.forEach(findOrCreate);
            const total = imported.singles.length + imported.groups.reduce((sum, group) => sum + group.entries.length, 0);
            if (!total) throw new Error("文件中没有可导入的 Vibe。");
            updateNovelAi({ vibePool: pool, vibeGroups: groups });
            setNaiTokenStatus({ success: true, message: `已导入 ${imported.singles.length} 条独立 Vibe、${imported.groups.length} 个分组（共 ${total} 条编码）；原分组结构已保留。` });
        } catch (error) {
            setNaiTokenStatus({ success: false, message: error instanceof Error ? error.message : String(error) });
        }
    };

    const encodeVibeFile = async (file: File) => {
        try {
            if (!(activeImageApiConnection?.apiKey || "").trim()) throw new Error("请先填写当前 NovelAI 接入的 Token。");
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片读取失败"));
                reader.onerror = () => reject(new Error("图片读取失败"));
                reader.readAsDataURL(file);
            });
            const encoded = await new Promise<string>((resolve, reject) => {
                const image = new window.Image();
                image.onload = () => {
                    const scale = Math.min(1, 1536 / Math.max(image.naturalWidth, image.naturalHeight));
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                    const context = canvas.getContext("2d");
                    if (!context) return reject(new Error("无法处理图片"));
                    context.fillStyle = "#fff";
                    context.fillRect(0, 0, canvas.width, canvas.height);
                    context.drawImage(image, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL("image/png").split(",")[1]);
                };
                image.onerror = () => reject(new Error("图片解码失败"));
                image.src = dataUrl;
            });
            const response = await fetch("/api/image-generation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    provider: "novelai", action: "encode-vibe", apiKey: activeImageApiConnection?.apiKey || "",
                    baseUrl: activeImageApiConnection?.baseUrl || undefined, model: naiSettings.activePreset.model,
                    image: encoded, informationExtracted: 1,
                }),
            });
            const result = await response.json() as { encoding?: string; error?: string; informationExtracted?: number };
            if (!response.ok || !result.encoding) throw new Error(result.error || "Vibe 编码失败");
            const current = naiSettings.vibePool;
            if (current.length >= 64) throw new Error("Vibe 池最多保存 64 条，请先清理不再使用的条目。");
            updateNovelAi({ vibePool: [...current, {
                id: `nai_vibe_${Date.now()}`, name: file.name.replace(/\.[^.]+$/, "") || "图片 Vibe",
                model: naiSettings.activePreset.model, encoding: result.encoding,
                informationExtracted: result.informationExtracted ?? 1, strength: 0.6,
            }] });
            setNaiTokenStatus({ success: true, message: `图片已编码并添加为 Vibe：${file.name}` });
        } catch (error) {
            setNaiTokenStatus({ success: false, message: error instanceof Error ? error.message : String(error) });
        }
    };

    const testGeneration = async () => {
        setStatus(null);
        setIsTesting(true);
        try {
            const result = await generateImageFromConfiguredApi({
                description: settings.provider === "novelai"
                    ? "1girl, solo, upper body, white coffee cup on the wooden table, soft window light"
                    : "一张放在桌面上的白色咖啡杯，柔和自然光，真实照片风格",
                settings: { ...settings, enabled: true },
            });
            if (!result) throw new Error("图像生成未返回结果。");
            if (testPreviewUrl) URL.revokeObjectURL(testPreviewUrl);
            setTestPreviewUrl(URL.createObjectURL(result.blob));
            setStatus({ success: true, message: "测试生图成功。" });
        } catch (err) {
            setStatus({ success: false, message: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsTesting(false);
        }
    };

    const uploadReference = async (characterId: string, file: File) => {
        const assetId = await saveChatImageToIndexedDB(file);
        persist({
            ...settings,
            characterReferences: {
                ...(settings.characterReferences || {}),
                [characterId]: { assetId, updatedAt: Date.now() },
            },
        });
    };

    const removeReference = (characterId: string) => {
        const nextRefs = { ...(settings.characterReferences || {}) };
        delete nextRefs[characterId];
        persist({ ...settings, characterReferences: nextRefs });
        setReferencePreviews(prev => {
            const next = { ...prev };
            delete next[characterId];
            return next;
        });
    };

    return (
        <div className="flex flex-col gap-6 pb-8">
            <div className="flex items-center">
                <h2 className="m-0 mx-2 ts-28 font-bold italic leading-none text-black">Image Generation</h2>
            </div>

            <div className="menu-group">
                <div className="menu-item">
                    <span className="card-icon" style={imageGenerationIconStyle}>
                        <Sparkles size={22} strokeWidth={1.75} />
                    </span>
                    <span className="settings-tools-menu-copy">
                        <span className="menu-label appearance-menu-item-label">启用自动生图</span>
                        <span className="menu-desc settings-tools-menu-desc">角色输出照片标签时自动调用图像生成 API。</span>
                    </span>
                    <span className="menu-right settings-tools-menu-toggle">
                        <Toggle checked={settings.enabled} onChange={(enabled) => updateSettings({ enabled })} className="settings-toggle-control" />
                    </span>
                </div>
            </div>

            <div className="menu-group p-4 flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                    <label className="menu-desc ml-1">生图提供方 / 引擎</label>
                    <Select
                        value={settings.provider || "openai"}
                        onChange={(event) => {
                            const provider = event.target.value as "openai" | "novelai";
                            const nextConnection = imageConnections.find(item => item.provider === provider);
                            updateSettings({ provider, activeImageApiConnectionId: nextConnection?.id || "" });
                        }}
                    >
                        <option value="openai">OpenAI</option>
                        <option value="novelai">NovelAI</option>
                    </Select>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-[var(--c-card-border)] bg-[var(--c-input)]/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                            <label className="menu-desc ml-1">生图 API 接入（独立于提示词预设）</label>
                            <Select value={activeImageApiConnection?.id || ""} onChange={event => updateSettings({ activeImageApiConnectionId: event.target.value })}>
                                {imageConnections.filter(item => item.provider === (settings.provider || "openai")).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </Select>
                        </div>
                        <button type="button" onClick={addImageApiConnection} className="ui-btn ui-btn-soft-action min-h-10 shrink-0 !px-3 text-xs"><Plus size={14} />新增</button>
                        {imageConnections.filter(item => item.provider === (settings.provider || "openai")).length > 1 && (
                            <button type="button" onClick={deleteImageApiConnection} className="ui-btn ui-btn-danger min-h-10 shrink-0 !px-3 text-xs"><Trash2 size={14} />删除</button>
                        )}
                    </div>
                    {activeImageApiConnection ? (
                        <>
                            <label className="menu-desc">接口名称</label>
                            <Input value={activeImageApiConnection.name} onChange={event => updateImageApiConnection({ name: event.target.value })} placeholder="接口名称" />
                            {settings.provider !== "novelai" && (
                                <>
                                    <label className="menu-desc">请求方式</label>
                                    <Select value={activeImageApiConnection.requestMode} onChange={event => updateImageApiConnection({ requestMode: event.target.value as ImageGenerationSettingsType["requestMode"] })}>
                                        <option value="server">服务端转发（推荐）</option>
                                        <option value="direct">浏览器直连</option>
                                    </Select>
                                </>
                            )}
                            <label className="menu-desc">Base URL（NovelAI 官方接口留空）</label>
                            <Input type="url" value={activeImageApiConnection.baseUrl} onChange={event => updateImageApiConnection({ baseUrl: event.target.value })} placeholder={settings.provider === "novelai" ? "官方接口留空；第三方填写 URL" : "https://api.example.com/v1"} />
                            <label className="menu-desc">{settings.provider === "novelai" ? "NovelAI Token" : "API Key"}</label>
                            <Input type="password" value={activeImageApiConnection.apiKey} onChange={event => updateImageApiConnection({ apiKey: event.target.value })} placeholder={settings.provider === "novelai" ? "pst-..." : "sk-..."} />
                            {settings.provider === "novelai" && <span className="menu-desc">填写官方 Persistent API Token；使用第三方接口时同时填写 Base URL。</span>}
                        </>
                    ) : (
                        <span className="menu-desc">当前提供方还没有 API 接入，请先新增一条。</span>
                    )}
                </div>

                {settings.provider === "novelai" ? (
                    /* --- NovelAI 配置面板 --- */
                    <>
                        {naiTokenStatus && (
                            <div role={naiTokenStatus.success ? "status" : "alert"} className="mt-2">
                                <Alert variant={naiTokenStatus.success ? "success" : "danger"}>
                                    <AlertCircle size={16} className="mt-[2px] shrink-0" />
                                    <span className="break-all leading-[1.5]">{naiTokenStatus.message}</span>
                                </Alert>
                            </div>
                        )}

                        <div className="flex flex-col gap-2">
                            <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="NAI 素材管理">
                                {([
                                    ["artist", "画师串"],
                                    ["vibe", "Vibe"],
                                    ["preset", "预设"],
                                ] as const).map(([key, label]) => (
                                    <button key={key} type="button" role="tab" aria-selected={naiLibraryTab === key}
                                        onClick={() => setNaiLibraryTab(key)}
                                        className={`ui-btn ui-btn-soft-action min-h-10 !px-2 !py-2 text-sm ${naiLibraryTab === key ? "opacity-100 ring-1 ring-[var(--c-card-border)]" : "opacity-60"}`}>
                                        {label}
                                    </button>
                                ))}
                            </div>

                            {naiLibraryTab === "artist" && (
                                <>
                                <div className="flex flex-col gap-3 rounded-xl border border-[var(--c-card-border)] bg-[var(--c-input)]/40 p-3">
                                    <div className="flex items-center gap-2">
                                        <div className="min-w-0 flex-1">
                                            <Select aria-label="当前画师串" value={naiSettings.activePresetId} onChange={event => {
                                                updateStylePreset({ presetId: event.target.value });
                                                setEditingNaiArtistPrompt(false);
                                            }}>
                                                {naiSettings.presets.map(p => <option key={p.id} value={p.id}>{p.name || "未命名画师串"}</option>)}
                                            </Select>
                                        </div>
                                        <button type="button" onClick={addPreset} className="ui-btn ui-btn-soft-action min-h-10 shrink-0 !px-3 text-xs"><Plus size={14} />新建</button>
                                        <button type="button" onClick={() => setEditingNaiArtistPrompt(value => !value)} className="ui-btn ui-btn-soft-action min-h-10 shrink-0 !px-3 text-xs">{editingNaiArtistPrompt ? "收起" : "编辑"}</button>
                                    </div>
                                    {editingNaiArtistPrompt && (
                                        <div className="flex flex-col gap-2 border-t border-[var(--c-card-border)] pt-3">
                                            <label className="menu-desc">画师串名称</label>
                                            <Input value={naiSettings.activePreset.name} onChange={event => updateActivePreset({ name: event.target.value })} placeholder="画师串名称" />
                                            <label className="menu-desc">正向画师串 / 质量词</label>
                                            <Textarea value={naiSettings.activePreset.positivePrompt} onChange={event => updateActivePreset({ positivePrompt: event.target.value })} placeholder="masterpiece, best quality, artist:..." rows={4} />
                                            <label className="menu-desc">负面提示词</label>
                                            <Textarea value={naiSettings.activePreset.negativePrompt} onChange={event => updateActivePreset({ negativePrompt: event.target.value })} placeholder="lowres, bad anatomy, bad hands..." rows={4} />
                                            <div className="flex justify-end">
                                                {naiSettings.presets.length > 1 && <button type="button" onClick={() => setPendingDeletePresetId(naiSettings.activePresetId)} className="ui-btn ui-btn-danger min-h-9 !px-3 text-xs"><Trash2 size={14} />删除当前画师串</button>}
                                            </div>
                                        </div>
                                    )}
                                </div>
                        {/* 预设详细参数 */}
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">模型 (Model)</label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Input
                                        type="text"
                                        value={naiSettings.activePreset.model}
                                        onChange={(event) => updateActivePreset({ model: event.target.value })}
                                        placeholder="nai-diffusion-4-curated-preview"
                                        className={naiModels.length > 0 ? "w-full pr-9" : "w-full"}
                                    />
                                    {naiModels.length > 0 && (
                                        <>
                                            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 opacity-60" />
                                            <select
                                                aria-label="选择常见 NAI 模型"
                                                value=""
                                                onChange={(event) => {
                                                    if (event.target.value) updateActivePreset({ model: event.target.value });
                                                }}
                                                className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
                                            >
                                                <option value="">快速选择模型...</option>
                                                {naiModels.map(m => (
                                                    <option key={m} value={m}>{m}</option>
                                                ))}
                                            </select>
                                        </>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={fetchNaiModels}
                                    disabled={isFetchingNaiModels}
                                    className="ui-btn ui-btn-soft-action min-h-11 shrink-0"
                                >
                                    <RefreshCw size={16} className={isFetchingNaiModels ? "animate-spin" : ""} />
                                    {isFetchingNaiModels ? "验证中" : "测试接口"}
                                </button>
                            </div>
                            <span className="menu-desc ml-1 opacity-70">模型下拉列表内置于应用；“验证 Token”只检查凭证，不会发起生图。</span>
                        </div>

                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">全局图片尺寸（不随画师串切换）</label>
                            <Select
                                value={naiSettings.resolution}
                                onChange={(event) => updateNovelAi({ resolution: event.target.value })}
                            >
                                {NOVELAI_RESOLUTION_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </Select>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">采样器 (Sampler)</label>
                                <Select
                                    value={naiSettings.activePreset.sampler}
                                    onChange={(event) => updateActivePreset({ sampler: event.target.value })}
                                >
                                    {NOVELAI_SAMPLER_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </Select>
                            </div>

                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">调度器 (Schedule)</label>
                                <Select
                                    value={naiSettings.activePreset.noiseSchedule || "karras"}
                                    onChange={(event) => updateActivePreset({ noiseSchedule: event.target.value })}
                                >
                                    {NOVELAI_NOISE_SCHEDULE_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </Select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">步数 (Steps: {naiSettings.activePreset.steps})</label>
                                <Input
                                    type="number"
                                    min={1}
                                    max={50}
                                    value={naiSettings.activePreset.steps}
                                    onChange={(event) => updateActivePreset({
                                        steps: Math.max(1, Math.min(50, parseInt(event.target.value, 10) || 28)),
                                    })}
                                />
                            </div>

                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">提示词相关度 (CFG Scale: {naiSettings.activePreset.scale})</label>
                                <Input
                                    type="number"
                                    min={1}
                                    max={30}
                                    step={0.1}
                                    value={naiSettings.activePreset.scale}
                                    onChange={(event) => updateActivePreset({
                                        scale: Math.max(1, Math.min(30, parseFloat(event.target.value) || 6.0)),
                                    })}
                                />
                            </div>
                        </div>

                        <div className="rounded-lg border border-[var(--c-card-border)] p-3">
                            <span className="menu-desc">模型、采样器、调度器、步数、CFG、正负提示词及质量选项都归属于当前画师串；只有画面尺寸为全局共享。</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={naiSettings.activePreset.qualityToggle !== false}
                                    onChange={(e) => updateActivePreset({ qualityToggle: e.target.checked })}
                                    className="rounded border-[var(--c-card-border)]"
                                />
                                <span className="text-xs font-medium">启用质量词 (Quality+)</span>
                            </label>
                            <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={naiSettings.activePreset.smea === true}
                                    onChange={(e) => updateActivePreset({ smea: e.target.checked })}
                                    className="rounded border-[var(--c-card-border)]"
                                />
                                <span className="text-xs font-medium">启用 SMEA</span>
                            </label>
                            <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={naiSettings.activePreset.smeaDyn === true}
                                    onChange={(e) => updateActivePreset({ smeaDyn: e.target.checked })}
                                    className="rounded border-[var(--c-card-border)]"
                                />
                                <span className="text-xs font-medium">启用 SMEA Dyn</span>
                            </label>
                        </div>
                                </>
                            )}

                            {naiLibraryTab === "vibe" && (
                                <div className="flex flex-col gap-3 rounded-xl border border-[var(--c-card-border)] bg-[var(--c-input)]/40 p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="menu-label text-sm font-semibold">Vibe 池与分组</label>
                                        <span className="menu-desc">{naiSettings.vibePool.length} 条 · {naiSettings.vibeGroups.length} 组</span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <label className="ui-btn ui-btn-soft-action min-h-10 cursor-pointer">
                                            <Upload size={15} />导入 Vibe / Vibe 组
                                            <input type="file" accept=".naiv4vibe,.naiv4vibeBundle,.json,.json5,.txt,.zip,application/json,text/plain,application/zip" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void importVibeFile(file); event.currentTarget.value = ""; }} />
                                        </label>
                                        <label className="ui-btn ui-btn-soft-action min-h-10 cursor-pointer">
                                            <Image size={15} />图片编码为 Vibe
                                            <input type="file" accept="image/*" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void encodeVibeFile(file); event.currentTarget.value = ""; }} />
                                        </label>
                                    </div>
                                    <label className="flex items-center gap-2 text-xs">
                                        <input type="checkbox" checked={settings.novelai?.normalizeVibeStrengths !== false} onChange={event => updateNovelAi({ normalizeVibeStrengths: event.target.checked })} />
                                        归一化 Vibe 强度
                                    </label>
                                    <div className="flex flex-col gap-2">
                                        <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={vibePoolExpanded} onClick={() => setVibePoolExpanded(value => !value)}>
                                            <ChevronDown size={16} className={"shrink-0 transition-transform " + (vibePoolExpanded ? "rotate-180" : "")} />
                                            <span className="menu-desc flex-1 font-semibold">独立 Vibe 池（可直接被预设引用）</span>
                                            <span className="menu-desc">{naiSettings.vibePool.length} 条</span>
                                        </button>
                                        {vibePoolExpanded && (naiSettings.vibePool.length ? naiSettings.vibePool.map(vibe => (
                                            <div key={vibe.id} className="flex flex-col gap-2 rounded-lg border border-[var(--c-card-border)] p-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <Input value={vibe.name} onChange={event => updateNovelAi({ vibePool: naiSettings.vibePool.map(item => item.id === vibe.id ? { ...item, name: event.target.value } : item) })} />
                                                    <button type="button" className="ui-link-btn" data-variant="danger" aria-label="删除 Vibe" onClick={() => updateNovelAi({
                                                        vibePool: naiSettings.vibePool.filter(item => item.id !== vibe.id),
                                                        vibeGroups: naiSettings.vibeGroups.map(group => ({ ...group, refs: group.refs.filter(ref => ref.poolId !== vibe.id) })),
                                                        stylePresets: naiSettings.stylePresets.map(preset => ({ ...preset, vibePoolRefs: preset.vibePoolRefs.filter(ref => ref.poolId !== vibe.id) })),
                                                    })}><Trash2 size={17} /></button>
                                                </div>
                                                <div className="grid grid-cols-2 gap-3">
                                                    <label className="flex flex-col gap-1 menu-desc">Strength: {vibe.strength.toFixed(2)}
                                                        <input type="range" min="0" max="1" step="0.01" value={vibe.strength} onChange={event => updateNovelAi({ vibePool: naiSettings.vibePool.map(item => item.id === vibe.id ? { ...item, strength: Number(event.target.value) } : item) })} />
                                                    </label>
                                                    <label className="flex flex-col gap-1 menu-desc">Information Extracted: {vibe.informationExtracted.toFixed(2)}
                                                        <input type="range" min="0" max="1" step="0.01" value={vibe.informationExtracted} onChange={event => updateNovelAi({ vibePool: naiSettings.vibePool.map(item => item.id === vibe.id ? { ...item, informationExtracted: Number(event.target.value) } : item) })} />
                                                    </label>
                                                </div>
                                                <span className="menu-desc opacity-70">编码模型：{vibe.model} · {vibe.encoding.length.toLocaleString()} 字符</span>
                                            </div>
                                        )) : <span className="menu-desc">池里还没有独立 Vibe。导入单条文件或编码图片即可添加。</span>)}
                                    </div>
                                    <div className="flex flex-col gap-2 border-t border-[var(--c-card-border)] pt-3">
                                        <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={vibeGroupsExpanded} onClick={() => setVibeGroupsExpanded(value => !value)}>
                                            <ChevronDown size={16} className={"shrink-0 transition-transform " + (vibeGroupsExpanded ? "rotate-180" : "")} />
                                            <span className="menu-desc flex-1 font-semibold">保留原始结构的 Vibe 组</span>
                                            <span className="menu-desc">{naiSettings.vibeGroups.length} 组</span>
                                        </button>
                                        {vibeGroupsExpanded && (naiSettings.vibeGroups.length ? naiSettings.vibeGroups.map(group => {
                                            const expanded = expandedVibeGroupIds.includes(group.id);
                                            return (
                                                <div key={group.id} className="flex flex-col gap-2 rounded-lg border border-[var(--c-card-border)] px-3 py-2">
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            className="ui-link-btn shrink-0"
                                                            aria-label={expanded ? "收起 Vibe 组成员" : "展开 Vibe 组成员"}
                                                            aria-expanded={expanded}
                                                            onClick={() => setExpandedVibeGroupIds(current => expanded
                                                                ? current.filter(id => id !== group.id)
                                                                : [...current, group.id])}
                                                        >
                                                            <ChevronDown size={16} className={expanded ? "rotate-180 transition-transform" : "transition-transform"} />
                                                        </button>
                                                        <div className="min-w-0 flex-1">
                                                            <Input
                                                                value={group.name}
                                                                aria-label="Vibe 组名称"
                                                                onChange={event => updateNovelAi({
                                                                    vibeGroups: naiSettings.vibeGroups.map(item => item.id === group.id ? { ...item, name: event.target.value } : item),
                                                                })}
                                                            />
                                                            <div className="menu-desc mt-1">{group.refs.length} 条成员 · 每条 Strength / Information Extracted 独立保存</div>
                                                        </div>
                                                        <button type="button" className="ui-link-btn shrink-0" data-variant="danger" aria-label="删除 Vibe 组" onClick={() => updateNovelAi({
                                                            vibeGroups: naiSettings.vibeGroups.filter(item => item.id !== group.id),
                                                            stylePresets: naiSettings.stylePresets.map(preset => ({ ...preset, vibeGroupIds: preset.vibeGroupIds.filter(id => id !== group.id) })),
                                                        })}><Trash2 size={17} /></button>
                                                    </div>
                                                    {expanded && (
                                                        <div className="flex flex-col gap-3 border-t border-[var(--c-card-border)] pt-3">
                                                            {group.refs.map((ref, index) => {
                                                                const poolItem = naiSettings.vibePool.find(item => item.id === ref.poolId);
                                                                const strength = Number(ref.strength ?? poolItem?.strength ?? 0.6);
                                                                const informationExtracted = Number(ref.informationExtracted ?? poolItem?.informationExtracted ?? 1);
                                                                return (
                                                                    <div key={group.id + ":" + index} className="flex flex-col gap-2">
                                                                        <span className="text-sm font-medium">{poolItem?.name || "缺失的 Vibe 编码"}</span>
                                                                        <div className="grid grid-cols-2 gap-3">
                                                                            <label className="flex flex-col gap-1 menu-desc">
                                                                                Strength: {strength.toFixed(2)}
                                                                                <input type="range" min="0" max="1" step="0.01" value={strength}
                                                                                    onChange={event => updateVibeGroupMember(group.id, index, { strength: Number(event.target.value) })} />
                                                                            </label>
                                                                            <label className="flex flex-col gap-1 menu-desc">
                                                                                Information Extracted: {informationExtracted.toFixed(2)}
                                                                                <input type="range" min="0" max="1" step="0.01" value={informationExtracted}
                                                                                    onChange={event => updateVibeGroupMember(group.id, index, { informationExtracted: Number(event.target.value) })} />
                                                                            </label>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                            {!group.refs.length && <span className="menu-desc">这个分组暂时没有成员。</span>}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        }) : <span className="menu-desc">导入包含分组结构的文件后，原分组会显示在这里。</span>)}
                                    </div>
                                    <span className="menu-desc opacity-70">组成员只引用池内编码，不重复保存编码数据；V3/V4/V4.5 按各自接口格式发送。</span>
                                </div>
                            )}

                            {naiLibraryTab === "preset" && (
                                <div className="flex flex-col gap-3 rounded-xl border border-[var(--c-card-border)] bg-[var(--c-input)]/40 p-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="menu-label text-sm font-semibold">画师串 + Vibe 组合预设</label>
                                        <div className="flex gap-2">
                                            <button type="button" onClick={addStylePreset} className="ui-btn ui-btn-soft-action min-h-10 !px-3 text-xs"><Plus size={14} />新建组合</button>
                                            {naiSettings.stylePresets.length > 1 && <button type="button" onClick={deleteStylePreset} className="ui-btn ui-btn-danger min-h-10 !px-3 text-xs"><Trash2 size={14} />删除组合</button>}
                                        </div>
                                    </div>
                                    <Select value={naiSettings.activeStylePresetId} onChange={event => updateNovelAi({ activeStylePresetId: event.target.value })}>
                                        {naiSettings.stylePresets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                                    </Select>
                                    <Input value={naiSettings.activeStylePreset.name} onChange={event => updateStylePreset({ name: event.target.value })} placeholder="组合预设名称" />
                                    <label className="menu-desc">绑定完整画师串 / 生图参数</label>
                                    <Select value={naiSettings.activeStylePreset.presetId} onChange={event => updateStylePreset({ presetId: event.target.value })}>
                                        {naiSettings.presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                                    </Select>
                                    <label className="menu-desc">引用 Vibe 组（保留组内成员关系）</label>
                                    {naiSettings.vibeGroups.length ? naiSettings.vibeGroups.map(group => (
                                        <label key={group.id} className="flex items-center gap-2 rounded-lg border border-[var(--c-card-border)] px-3 py-2 text-sm">
                                            <input type="checkbox" checked={naiSettings.activeStylePreset.vibeGroupIds.includes(group.id)}
                                                onChange={event => updateStylePreset({ vibeGroupIds: event.target.checked ? [...naiSettings.activeStylePreset.vibeGroupIds, group.id] : naiSettings.activeStylePreset.vibeGroupIds.filter(id => id !== group.id) })} />
                                            <span className="min-w-0 flex-1 truncate">{group.name}</span>
                                            <span className="menu-desc">{group.refs.length} 条</span>
                                        </label>
                                    )) : <span className="menu-desc">目前没有 Vibe 组。</span>}
                                    <label className="menu-desc pt-2">直接引用 Vibe 池中的单条编码</label>
                                    {naiSettings.vibePool.length ? naiSettings.vibePool.map(vibe => {
                                        const selectedRef = naiSettings.activeStylePreset.vibePoolRefs.find(ref => ref.poolId === vibe.id);
                                        const updateSingleRef = (patch: { strength?: number; informationExtracted?: number }) => {
                                            updateStylePreset({
                                                vibePoolRefs: naiSettings.activeStylePreset.vibePoolRefs.map(ref => ref.poolId === vibe.id ? { ...ref, ...patch } : ref),
                                            });
                                        };
                                        return (
                                            <div key={vibe.id} className="flex flex-col gap-2 rounded-lg border border-[var(--c-card-border)] px-3 py-2 text-sm">
                                                <label className="flex items-center gap-2">
                                                    <input type="checkbox" checked={!!selectedRef}
                                                        onChange={event => updateStylePreset({
                                                            vibePoolRefs: event.target.checked
                                                                ? [...naiSettings.activeStylePreset.vibePoolRefs, { poolId: vibe.id, strength: vibe.strength, informationExtracted: vibe.informationExtracted }]
                                                                : naiSettings.activeStylePreset.vibePoolRefs.filter(ref => ref.poolId !== vibe.id),
                                                        })} />
                                                    <span className="min-w-0 flex-1 truncate">{vibe.name}</span>
                                                    <span className="menu-desc">{vibe.model}</span>
                                                </label>
                                                {selectedRef && (
                                                    <div className="grid grid-cols-2 gap-3 pl-6">
                                                        <label className="flex flex-col gap-1 menu-desc">Strength: {Number(selectedRef.strength ?? vibe.strength).toFixed(2)}
                                                            <input type="range" min="0" max="1" step="0.01" value={selectedRef.strength ?? vibe.strength}
                                                                onChange={event => updateSingleRef({ strength: Number(event.target.value) })} />
                                                        </label>
                                                        <label className="flex flex-col gap-1 menu-desc">Information Extracted: {Number(selectedRef.informationExtracted ?? vibe.informationExtracted).toFixed(2)}
                                                            <input type="range" min="0" max="1" step="0.01" value={selectedRef.informationExtracted ?? vibe.informationExtracted}
                                                                onChange={event => updateSingleRef({ informationExtracted: Number(event.target.value) })} />
                                                        </label>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    }) : <span className="menu-desc">先在 Vibe 池导入或编码单条 Vibe。</span>}
                                    <div className="border-t border-[var(--c-card-border)] pt-3 flex flex-col gap-2">
                                        <label className="menu-label text-sm font-semibold">按角色绑定组合预设</label>
                                        <Select value={naiBindingCharacterId} onChange={event => setNaiBindingCharacterId(event.target.value)}>
                                            <option value="">选择角色</option>
                                            {characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
                                        </Select>
                                        {naiBindingCharacterId && (
                                            <Select value={naiSettings.characterStylePresetBindings[naiBindingCharacterId] || ""} onChange={event => bindStylePresetToCharacter(naiBindingCharacterId, event.target.value)}>
                                                <option value="">跟随通用组合</option>
                                                {naiSettings.stylePresets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                                            </Select>
                                        )}
                                        <span className="menu-desc">角色绑定优先于通用组合；未绑定角色继续使用当前通用组合。</span>
                                    </div>
                                </div>
                            )}
                        </div>

                    </>
                ) : (
                    /* --- OpenAI 模式配置面板 --- */
                    <>
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">请求方式</label>
                            <Select value={settings.requestMode} onChange={(event) => updateSettings({
                                requestMode: event.target.value as ImageGenerationSettingsType["requestMode"],
                            })}>
                                <option value="server">服务端转发（推荐，可避免跨域报错）</option>
                                <option value="direct">浏览器直连（需接口允许 CORS 跨域）</option>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-2 rounded-xl bg-[var(--c-input)]/40 p-3 border border-[var(--c-card-border)]">
                            <div className="flex items-center gap-2">
                                <div className="min-w-0 flex-1">
                                    <Select aria-label="当前 GPT 提示词" value={activeOpenAiPresetId} onChange={event => {
                                        selectOpenAiPreset(event.target.value);
                                        setEditingOpenAiPrompt(false);
                                    }}>
                                        {openaiPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.name.trim() || "未命名提示词"}</option>)}
                                    </Select>
                                </div>
                                <button type="button" onClick={addOpenAiPreset} className="ui-btn ui-btn-soft-action min-h-10 shrink-0 !px-3 text-xs"><Plus size={14} />新建</button>
                                <button type="button" onClick={() => setEditingOpenAiPrompt(value => !value)} className="ui-btn ui-btn-soft-action min-h-10 shrink-0 !px-3 text-xs">{editingOpenAiPrompt ? "收起" : "编辑"}</button>
                            </div>
                            {editingOpenAiPrompt && (
                                <div className="flex flex-col gap-2 border-t border-[var(--c-card-border)] pt-3">
                                    <label className="menu-desc">GPT 提示词名称</label>
                                    <Input type="text" value={activeOpenAiPreset.name} onChange={event => updateOpenAiPreset({ name: event.target.value })} placeholder="提示词名称" />
                                    {openaiPresets.length > 1 && <div className="flex justify-end"><button type="button" onClick={() => setPendingDeleteOpenAiPresetId(activeOpenAiPresetId)} className="ui-btn ui-btn-danger min-h-9 !px-3 text-xs"><Trash2 size={14} />删除当前提示词</button></div>}
                                </div>
                            )}
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">模型名</label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Input
                                        type="text"
                                        value={activeOpenAiPreset.model}
                                        onChange={(event) => updateOpenAiPreset({ model: event.target.value })}
                                        placeholder="gpt-image-2 / image2 / chatgpt-image-latest"
                                        className={likelyModels.length > 0 ? "w-full pr-9" : "w-full"}
                                    />
                                    {likelyModels.length > 0 && (
                                        <>
                                            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 opacity-60" />
                                            <select
                                                aria-label="选择拉取到的模型"
                                                value=""
                                                onChange={(event) => {
                                                    if (event.target.value) updateOpenAiPreset({ model: event.target.value });
                                                }}
                                                className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
                                            >
                                                <option value="">选择拉取到的模型...</option>
                                                {likelyModels.map(model => <option key={model} value={model}>{model}</option>)}
                                            </select>
                                        </>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={fetchModels}
                                    disabled={isFetchingModels}
                                    className="ui-btn ui-btn-soft-action shrink-0"
                                >
                                    <RefreshCw size={16} className={isFetchingModels ? "animate-spin" : ""} />
                                    {isFetchingModels ? "拉取中" : "拉取模型"}
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">尺寸</label>
                                <Select value={activeOpenAiPreset.size} onChange={(event) => {
                                        const size = event.target.value;
                                        updateOpenAiPreset({ size, extraPrompt: withRatioHint(activeOpenAiPreset.extraPrompt, size) });
                                    }}>
                                    {SIZE_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                                </Select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">质量</label>
                                <Select value={activeOpenAiPreset.quality} onChange={(event) => updateOpenAiPreset({ quality: event.target.value })}>
                                    {QUALITY_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                                </Select>
                            </div>
                        </div>

                        {editingOpenAiPrompt && (
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">补充提示词</label>
                                <Textarea
                                    value={activeOpenAiPreset.extraPrompt}
                                    onChange={(event) => updateOpenAiPreset({ extraPrompt: event.target.value })}
                                    placeholder="会和角色输出的图片描述一起发送给生图模型。"
                                    rows={4}
                                />
                                <p className="menu-desc ml-1 opacity-70">
                                    选择尺寸后会自动在末尾追加一句「{RATIO_HINT_MARKER}…」构图提示，用于纠正部分不认 size 参数的接口（如 gpt-image-2）。可手动修改或删除。
                                </p>
                            </div>
                        )}
                    </>
                )}

                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={testGeneration}
                        disabled={isTesting}
                        className="ui-btn ui-btn-success flex-1"
                    >
                        <Image size={16} />
                        {isTesting ? "测试中..." : "测试生图"}
                    </button>
                </div>

                {status && (
                    <div role={status.success ? "status" : "alert"}>
                        <Alert variant={status.success ? "success" : "danger"}>
                            <AlertCircle size={16} className="mt-[2px] shrink-0" />
                            <span className="break-all leading-[1.5]">{status.message}</span>
                        </Alert>
                    </div>
                )}
                {testPreviewUrl && (
                    <img
                        src={testPreviewUrl}
                        alt="测试生图结果"
                        className="max-h-[220px] max-w-full self-start rounded-xl border border-[var(--c-card-border)] object-contain"
                    />
                )}
            </div>

            <div className="flex flex-col gap-2">
                <p className="settings-menu-section-title">Image Hosting</p>
                <div className="menu-group">
                    <div className="menu-item">
                        <span className="card-icon" style={imageGenerationIconStyle}>
                            <Upload size={22} strokeWidth={1.75} />
                        </span>
                        <span className="settings-tools-menu-copy">
                            <span className="menu-label appearance-menu-item-label">允许小卷上传图床</span>
                            <span className="menu-desc settings-tools-menu-desc">开启后，小卷的图像处理套件可以把本地素材上传到公开图床并拿 URL 写 CSS。</span>
                        </span>
                        <span className="menu-right settings-tools-menu-toggle">
                            <Toggle
                                checked={settings.imageHosting.allowMascotUpload}
                                onChange={(allowMascotUpload) => updateImageHosting({ allowMascotUpload })}
                                className="settings-toggle-control"
                            />
                        </span>
                    </div>
                </div>

                <div className="menu-group p-4 flex flex-col gap-4">
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">图床提供方</label>
                        <Select
                            value={settings.imageHosting.provider}
                            onChange={(event) => updateImageHosting({
                                provider: event.target.value as ImageGenerationSettingsType["imageHosting"]["provider"],
                            })}
                        >
                            {IMAGE_HOSTING_PROVIDER_OPTIONS.map(option => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </Select>
                    </div>

                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">ImgBB API Key</label>
                        <Input
                            type="password"
                            value={settings.imageHosting.imgbbApiKey}
                            onChange={(event) => updateImageHosting({ imgbbApiKey: event.target.value })}
                            placeholder="从 imgbb.com/api/1 获取"
                            disabled={settings.imageHosting.provider !== "imgbb"}
                        />
                        <span className="menu-desc ml-1">Key 只保存在当前项目设置里；小卷工具结果不会显示它。</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">默认过期秒数</label>
                            <Input
                                type="number"
                                min={0}
                                max={15552000}
                                value={settings.imageHosting.defaultExpirationSeconds}
                                onChange={(event) => updateImageHosting({
                                    defaultExpirationSeconds: Math.max(0, Number.parseInt(event.target.value, 10) || 0),
                                })}
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                            <span className="menu-desc ml-1">0 表示不过期。</span>
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">上传上限 KB</label>
                            <Input
                                type="number"
                                min={64}
                                max={32768}
                                value={Math.round(settings.imageHosting.maxUploadBytes / 1024)}
                                onChange={(event) => updateImageHosting({
                                    maxUploadBytes: Math.max(64, Number.parseInt(event.target.value, 10) || 900) * 1024,
                                })}
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                            <span className="menu-desc ml-1">默认 900KB，适合 CSS 主题素材。</span>
                        </div>
                    </div>

                    <div className="menu-item !px-0 !py-0">
                        <span className="settings-tools-menu-copy">
                            <span className="menu-label appearance-menu-item-label">上传前自动转 WebP</span>
                            <span className="menu-desc settings-tools-menu-desc">减小 PNG/JPEG 体积；GIF 会保留原格式。</span>
                        </span>
                        <span className="menu-right settings-tools-menu-toggle">
                            <Toggle
                                checked={settings.imageHosting.autoConvertToWebp}
                                onChange={(autoConvertToWebp) => updateImageHosting({ autoConvertToWebp })}
                                className="settings-toggle-control"
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                        </span>
                    </div>
                </div>
            </div>

            {settings.provider === "novelai" ? (
                <div className="flex flex-col gap-2">
                    <p className="settings-menu-section-title">Character References</p>
                    <Alert variant="info">
                        <Info size={16} className="mt-[2px] shrink-0" />
                        <span className="leading-[1.5]">NovelAI 当前仅使用文字提示词生成图片，不会读取角色参考图。已有参考图会保留，切回 OpenAI 兼容引擎后仍可继续使用。</span>
                    </Alert>
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    <p className="settings-menu-section-title">Character References</p>
                    <div className="menu-group">
                        {characters.length === 0 ? (
                            <div className="ui-empty py-8">
                                <Camera size={22} />
                                <span className="menu-desc">暂无角色。</span>
                            </div>
                        ) : characters.map(character => {
                            const preview = referencePreviews[character.id];
                            return (
                                <div key={character.id} className="menu-item">
                                <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--c-input)]">
                                    {preview ? (
                                        <img src={preview} alt="" className="h-full w-full object-cover" />
                                    ) : character.avatar ? (
                                        <img src={character.avatar} alt="" className="h-full w-full object-cover" />
                                    ) : (
                                        <span className="flex h-full w-full items-center justify-center ts-13 font-semibold text-[var(--c-icon)]">
                                            {character.name.slice(0, 1)}
                                        </span>
                                    )}
                                </span>
                                <span className="min-w-0 flex flex-1 flex-col">
                                    <span className="menu-label truncate">{character.name}</span>
                                    <span className="menu-desc truncate">{preview ? "已上传参考图" : "未上传参考图"}</span>
                                </span>
                                <span className="menu-right flex gap-2">
                                    <button
                                        type="button"
                                        className="ui-link-btn"
                                        aria-label={`上传 ${character.name} 的参考图`}
                                        onClick={() => {
                                            const input = document.createElement("input");
                                            input.type = "file";
                                            input.accept = "image/*";
                                            input.onchange = async () => {
                                                const file = input.files?.[0];
                                                if (file) await uploadReference(character.id, file);
                                            };
                                            input.click();
                                        }}
                                    >
                                        <Upload size={18} />
                                    </button>
                                    {preview && (
                                        <button
                                            type="button"
                                            className="ui-link-btn"
                                            data-variant="danger"
                                            aria-label={`删除 ${character.name} 的参考图`}
                                            onClick={() => removeReference(character.id)}
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    )}
                                </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {pendingDeleteOpenAiPresetId && (
                <ConfirmDialog
                    title="确认删除预设？"
                    message={`预设“${openaiPresets.find(p => p.id === pendingDeleteOpenAiPresetId)?.name || "未命名预设"}”删除后无法恢复，其中的 API Key 也会一起删除。`}
                    icon={Trash2}
                    variant="danger"
                    confirmLabel="确认删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        deleteOpenAiPreset();
                        setPendingDeleteOpenAiPresetId(null);
                    }}
                    onCancel={() => setPendingDeleteOpenAiPresetId(null)}
                />
            )}
            {pendingDeletePresetId && (
                <ConfirmDialog
                    title="确认删除预设？"
                    message={`预设“${naiSettings.presets.find(p => p.id === pendingDeletePresetId)?.name || "未命名预设"}”删除后无法恢复。`}
                    icon={Trash2}
                    variant="danger"
                    confirmLabel="确认删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        deletePreset(pendingDeletePresetId);
                        setPendingDeletePresetId(null);
                    }}
                    onCancel={() => setPendingDeletePresetId(null)}
                />
            )}

        </div>
    );
}
