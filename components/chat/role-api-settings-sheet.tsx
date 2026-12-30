"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Check, AudioLines, Bot, Brain, Database } from "lucide-react";
import type { ApiConfig, VoiceApiConfig, BindingConfig, BindingSlot } from "@/lib/settings-types";
import {
    getCharacterBinding,
    loadApiConfigs,
    loadBindingConfig,
    loadVoiceConfigs,
    resolveBinding,
    saveBindingConfig,
    setCharacterBinding,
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
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        setApiConfigs(loadApiConfigs());
        setVoiceConfigs(loadVoiceConfigs());
        setBindings(loadBindingConfig());
    }, []);

    const resolved = useMemo(
        () => bindings ? resolveBinding(bindings, characterId, "chat") : null,
        [bindings, characterId],
    );

    const saveField = (field: "apiConfigId" | "voiceConfigId" | "memorySummaryApiConfigId" | "embeddingApiConfigId", value: string) => {
        if (!bindings) return;
        const current = getCharacterBinding(bindings, characterId);
        const chatOverride: BindingSlot = { ...(current.appOverrides.chat ?? {}) };
        if (value === INHERIT) {
            delete chatOverride[field];
        } else {
            chatOverride[field] = value;
        }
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
                            <Bot size={17} /> 聊天模型
                        </div>
                        <select
                            className="ui-select w-full"
                            value={chatOverride?.apiConfigId || INHERIT}
                            onChange={(event) => saveField("apiConfigId", event.target.value)}
                        >
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === bindings?.globalDefaults.apiConfigId)?.name || "全局默认"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("chat")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{apiConfigs.find(item => item.id === resolved?.apiConfigId)?.name || "尚未配置全局 API"}
                        </p>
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
                            <option value={INHERIT}>继承通用（{apiConfigs.find(item => item.id === bindings?.memorySummaryApiConfigId)?.name || "全局辅助 API"}）</option>
                            {apiConfigs.filter(config => !config.usageTypes || config.usageTypes.includes("memorySummary")).map(config => (
                                <option key={config.id} value={config.id}>{config.name || config.defaultModel || config.provider}</option>
                            ))}
                        </select>
                        <p className="menu-desc !mt-0">
                            当前生效：{apiConfigs.find(item => item.id === (resolved?.memorySummaryApiConfigId || bindings?.memorySummaryApiConfigId || bindings?.globalDefaults.apiConfigId))?.name || "回退到全局聊天 API"}
                        </p>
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
