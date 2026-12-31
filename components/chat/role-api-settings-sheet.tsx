"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Check, AudioLines, Bot, Brain, Database } from "lucide-react";
import type { ApiConfig, VoiceApiConfig, BindingConfig, BindingSlot, ImageGenerationSettings } from "@/lib/settings-types";
import {
    getCharacterBinding,
    loadApiConfigs,
    loadBindingConfig,
    loadVoiceConfigs,
    resolveBinding,
    saveBindingConfig,
    setCharacterBinding,
    loadImageGenerationSettings,
} from "@/lib/settings-storage";

type Props = {
    characterId: string;
    characterName: string;
    onClose: () => void;
};

const INHERIT = "__inherit__";

export function RoleApiSettingsSheet({ characterId, characterName, onClose }: Props) {
    const [apiConfigs, setApiConfigs] = useState<ApiConfig[]>([]);
    const [voiceConfigs, setVoiceConfigs] = useState<VoiceApiConfig[]>([]);
    const [bindings, setBindings] = useState<BindingConfig | null>(null);
    const [imageSettings, setImageSettings] = useState<ImageGenerationSettings | null>(null);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        setApiConfigs(loadApiConfigs());
        setVoiceConfigs(loadVoiceConfigs());
        setBindings(loadBindingConfig());
        setImageSettings(loadImageGenerationSettings());
    }, []);

    const resolved = useMemo(
        () => bindings ? resolveBinding(bindings, characterId, "chat") : null,
        [bindings, characterId],
    );

    // selectedModels is the current callable-model catalogue; defaultModel is read
    // only for legacy configurations that predate the catalogue field.
    const getModelsForApi = (apiId?: string): string[] => {
        const api = apiConfigs.find(item => item.id === apiId);
        return api?.selectedModels?.length
            ? api.selectedModels
            : api?.defaultModel
                ? [api.defaultModel]
                : [];
    };

    const saveField = (field: "apiConfigId" | "onlineApiConfigId" | "offlineApiConfigId" | "mcpApiConfigId" | "onlineModelId" | "offlineModelId" | "mcpModelId" | "imageApiConfigId" | "imagePresetId" | "voiceConfigId" | "memorySummaryApiConfigId" | "embeddingApiConfigId" | "memorySummaryModelId" | "embeddingModelId", value: string) => {
        if (!bindings) return;
        const current = getCharacterBinding(bindings, characterId);
        const chatOverride: BindingSlot = { ...(current.appOverrides.chat ?? {}) };
        if (value === INHERIT) {
            delete chatOverride[field];
        } else {
            chatOverride[field] = value;
        }
        if (field === "onlineApiConfigId") delete chatOverride.onlineModelId;
        if (field === "offlineApiConfigId") delete chatOverride.offlineModelId;
        if (field === "mcpApiConfigId") delete chatOverride.mcpModelId;
        if (field === "memorySummaryApiConfigId") delete chatOverride.memorySummaryModelId;
        if (field === "embeddingApiConfigId") delete chatOverride.embeddingModelId;
        const nextOverrides = { ...current.appOverrides };
        if (Object.keys(chatOverride).length === 0) delete nextOverrides.chat;
        else nextOverrides.chat = chatOverride;
        const next = setCharacterBinding(bindings, { ...current, appOverrides: nextOverrides });
        saveBindingConfig(next);
        setBindings(next);
        setSaved(true);
        window.setTimeout(() => setSaved(false), 1400);
    };

    const chatOverride = bindings
        ? getCharacterBinding(bindings, characterId).appOverrides.chat
        : undefined;
    const selectedImageProvider = imageSettings?.imageApiConnections?.find(
        item => item.id === (chatOverride?.imageApiConfigId || resolved?.imageApiConfigId)
    )?.provider;

    return (
        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={onClose}>
            <section
                className="modal-sheet"
                data-ui="modal-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={`${characterName}的角色 API 设置`}
                onClick={(event) => event.stopPropagation()}
            >
                <header className="modal-header" data-ui="modal-header">
                    <button type="button" className="modal-header-btn modal-header-btn-muted" onClick={onClose} aria-label="关闭">
                        <X size={18} />
                    </button>
                    <span className="modal-header-title">角色 API 设置</span>
                    <span className="modal-header-btn modal-header-btn-action" aria-live="polite">
                        {saved ? <Check size={18} /> : null}
                    </span>
                </header>
                <div className="modal-body hide-scrollbar p-4 pb-10 flex flex-col gap-4" data-ui="modal-body">
                    <div>
                        <div className="text-sm font-semibold text-[var(--c-text)]">{characterName}</div>
                        <p className="menu-desc mt-1">每项可以单独指定配置；选择「继承通用」后，会跟随全局默认设置。</p>
                    </div>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Bot size={17} /> 线上聊天模型
                        </div>
                        <select
                            className="ui-select w-full"
                            value={chatOverride?.onlineApiConfigId || chatOverride?.apiConfigId || INHERIT}
                            onChange={(event) => saveField("onlineApiConfigId", event.target.value)}
                        >
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === (bindings?.globalDefaults.onlineApiConfigId || bindings?.globalDefaults.apiConfigId))?.name || "全局线上 API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("chat")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{apiConfigs.find(item => item.id === (resolved?.onlineApiConfigId || resolved?.apiConfigId))?.name || "尚未配置线上 API"}
                        </p>
                        <label className="menu-desc">线上具体模型</label>
                        <select className="ui-select w-full" value={chatOverride?.onlineModelId || INHERIT}
                            onChange={(event) => saveField("onlineModelId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{resolved?.onlineModelId || "未指定"}）</option>
                            {getModelsForApi(resolved?.onlineApiConfigId || resolved?.apiConfigId).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Bot size={17} /> 线下聊天模型
                        </div>
                        <select className="ui-select w-full" value={chatOverride?.offlineApiConfigId || INHERIT}
                            onChange={(event) => saveField("offlineApiConfigId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === (bindings?.globalDefaults.offlineApiConfigId || bindings?.globalDefaults.apiConfigId))?.name || "全局线下 API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("chat")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">当前生效：{apiConfigs.find(item => item.id === (resolved?.offlineApiConfigId || resolved?.apiConfigId))?.name || "尚未配置线下 API"}</p>
                        <label className="menu-desc">线下具体模型</label>
                        <select className="ui-select w-full" value={chatOverride?.offlineModelId || INHERIT}
                            onChange={(event) => saveField("offlineModelId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{resolved?.offlineModelId || "未指定"}）</option>
                            {getModelsForApi(resolved?.offlineApiConfigId || resolved?.apiConfigId).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Bot size={17} /> MCP 工具调用模型
                        </div>
                        <select className="ui-select w-full" value={chatOverride?.mcpApiConfigId || INHERIT}
                            onChange={(event) => saveField("mcpApiConfigId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === bindings?.globalDefaults.mcpApiConfigId)?.name || "全局 MCP API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("chat")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">当前生效：{apiConfigs.find(item => item.id === resolved?.mcpApiConfigId)?.name || "尚未配置独立 MCP API"}</p>
                        <label className="menu-desc">MCP 具体模型</label>
                        <select className="ui-select w-full" value={chatOverride?.mcpModelId || INHERIT}
                            onChange={(event) => saveField("mcpModelId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{resolved?.mcpModelId || "未指定"}）</option>
                            {getModelsForApi(resolved?.mcpApiConfigId).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Bot size={17} /> 生图 API
                        </div>
                        <select className="ui-select w-full" value={chatOverride?.imageApiConfigId || INHERIT}
                            onChange={(event) => saveField("imageApiConfigId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{imageSettings?.imageApiConnections?.find(item => item.id === bindings?.globalDefaults.imageApiConfigId)?.name || "全局生图 API"}）</option>
                            {(imageSettings?.imageApiConnections || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                        <p className="menu-desc !mt-0">当前生效：{imageSettings?.imageApiConnections?.find(item => item.id === (resolved?.imageApiConfigId || bindings?.globalDefaults.imageApiConfigId))?.name || "未绑定生图 API"}</p>
                        <label className="menu-desc">生图预设</label>
                        <select className="ui-select w-full" value={chatOverride?.imagePresetId || INHERIT}
                            onChange={(event) => saveField("imagePresetId", event.target.value)}>
                            <option value={INHERIT}>继承通用（未单独指定）</option>
                            {[...((!selectedImageProvider || selectedImageProvider === "openai") ? (imageSettings?.openaiPresets || []).map(item => ({ id: item.id, name: `OpenAI · ${item.name}` })) : []),
                              ...((!selectedImageProvider || selectedImageProvider === "novelai") ? (imageSettings?.novelai?.stylePresets || []).map(item => ({ id: item.id, name: `NovelAI · ${item.name}` })) : [])].map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Brain size={17} /> 记忆总结
                        </div>
                        <select
                            className="ui-select w-full"
                            value={chatOverride?.memorySummaryApiConfigId || INHERIT}
                            onChange={(event) => saveField("memorySummaryApiConfigId", event.target.value)}
                        >
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === (bindings?.globalDefaults.memorySummaryApiConfigId || bindings?.memorySummaryApiConfigId))?.name || "全局辅助 API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("memorySummary")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{apiConfigs.find(item => item.id === (resolved?.memorySummaryApiConfigId || bindings?.globalDefaults.memorySummaryApiConfigId || bindings?.memorySummaryApiConfigId || bindings?.globalDefaults.apiConfigId))?.name || "回退到全局聊天 API"}
                        </p>
                        <label className="menu-desc">记忆总结具体模型</label>
                        <select className="ui-select w-full" value={chatOverride?.memorySummaryModelId || INHERIT}
                            onChange={(event) => saveField("memorySummaryModelId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{resolved?.memorySummaryModelId || "按接口默认/旧配置"}）</option>
                            {getModelsForApi(resolved?.memorySummaryApiConfigId || bindings?.globalDefaults.memorySummaryApiConfigId || bindings?.memorySummaryApiConfigId).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <Database size={17} /> 向量检索 / Embedding
                        </div>
                        <select
                            className="ui-select w-full"
                            value={chatOverride?.embeddingApiConfigId || INHERIT}
                            onChange={(event) => saveField("embeddingApiConfigId", event.target.value)}
                        >
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === bindings?.embeddingApiConfigId)?.name || "全局辅助 API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("embedding")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{apiConfigs.find(item => item.id === (resolved?.embeddingApiConfigId || bindings?.embeddingApiConfigId || bindings?.globalDefaults.apiConfigId))?.name || "回退到全局聊天 API"}
                        </p>
                        <label className="menu-desc">Embedding 具体模型</label>
                        <select className="ui-select w-full" value={chatOverride?.embeddingModelId || INHERIT}
                            onChange={(event) => saveField("embeddingModelId", event.target.value)}>
                            <option value={INHERIT}>继承通用（{resolved?.embeddingModelId || "按接口默认/旧配置"}）</option>
                            {getModelsForApi(resolved?.embeddingApiConfigId || bindings?.globalDefaults.embeddingApiConfigId || bindings?.embeddingApiConfigId).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </section>

                    <section className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--c-text)]">
                            <AudioLines size={17} /> 语音合成
                        </div>
                        <select
                            className="ui-select w-full"
                            value={chatOverride?.voiceConfigId || INHERIT}
                            onChange={(event) => saveField("voiceConfigId", event.target.value)}
                        >
                            <option value={INHERIT}>继承通用（{voiceConfigs.find(item => item.id === bindings?.globalDefaults.voiceConfigId)?.name || "全局默认"}）</option>
                            {voiceConfigs.map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{voiceConfigs.find(item => item.id === resolved?.voiceConfigId)?.name || "未绑定语音配置"}
                        </p>
                    </section>

                    <p className="menu-desc !mt-0">设置会自动保存，只影响当前角色的聊天场景，不会修改其他角色或全局配置。</p>
                </div>
            </section>
        </div>
    );
}
