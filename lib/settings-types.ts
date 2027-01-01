export type SettingItemMeta = {
    id: string;
    name: string;
    description?: string;
    createdAt: number;
    updatedAt: number;
    /** 置顶：排在所有地方的最前面（在文件夹里的只在那个文件夹里排前面） */
    pinned?: boolean;
    /** 设置页里拖出来的位置；IndexedDB 读回来是按 id 排的，靠它还原顺序（lib/list-order） */
    sortIndex?: number;
};

// --- WorldBook ---
export type WorldBookEntry = {
    uid: string;
    key: string;
    content: string;
    comment: string;
    use_regex: boolean;
    disable: boolean;
    constant: boolean;
    position: "before_char" | "after_char" | "before_em" | "after_em" | "before_an" | "after_an" | number;
    depth?: number;
    probability?: number;
    useProbability?: boolean;
    role?: number;
    insertion_order: number;
    /** 保留酒馆选择性关键词、扩展字段等暂未参与运行时激活的原始元数据。 */
    [key: string]: unknown;
};

export type WorldBookConfig = SettingItemMeta & {
    entries: WorldBookEntry[];
    /** 酒馆角色卡导入资源的归属角色；删除角色时用于安全级联清理。 */
    sourceCharacterId?: string;
    sourceType?: "sillytavern";
    /** 所在文件夹（lib/worldbook-folders）；没有或文件夹已删就是未分类 */
    folderId?: string;
    /** 保留酒馆世界书的扫描配置及扩展元数据。 */
    [key: string]: unknown;
};

// --- Preset ---
export type PromptOrderEntry = {
    identifier: string;
    enabled: boolean;
};

export type GenerationParameterKey =
    | "temperature"
    | "top_p"
    | "top_k"
    | "min_p"
    | "top_a"
    | "repetition_penalty"
    | "frequency_penalty"
    | "presence_penalty"
    | "max_tokens";

export type Prompt = {
    identifier: string;
    name: string;
    role: "system" | "user" | "assistant" | string;
    content: string;
    injection_depth: number;
    /** @deprecated Prompt order is determined by prompt_order / array order when depth matches. */
    injection_order?: number;
    enabled: boolean;
    system_prompt?: boolean;
    marker?: boolean;
    forbid_overrides?: boolean;
    injection_position?: number;
    /** @deprecated Use `tags` instead. */
    featureTag?: string;
    /** @deprecated Use `tags: [..., "followup"]` instead. */
    followUpOnly?: boolean;
    /** SillyTavern native source group metadata; kept separate from Float's smartGroup classification. */
    group?: string | null;
    /** Float's import-time semantic category, independent from SillyTavern's native group metadata. */
    smartGroup?: string;
    /** Multi-tag filtering. Entry is included only when ALL its tags are present in the active appTags. Empty/undefined = universal. */
    tags?: string[];
};

export type PresetConfig = SettingItemMeta & {
    builtIn?: boolean;
    builtInVersion?: number;
    /** 内置预设打过的一次性补丁（只加条目、不整份重写），见 settings-storage 的 applyBuiltinPresetPatches */
    builtInPatches?: string[];
    temperature: number;
    top_p: number;
    top_k: number;
    frequency_penalty: number;
    presence_penalty: number;
    repetition_penalty: number;
    openai_max_tokens: number;
    openai_max_context: number;
    /**
     * Explicit allow-list of generation parameters sent to model providers.
     * Undefined keeps legacy behavior so existing/imported presets remain compatible.
     */
    enabled_generation_parameters?: GenerationParameterKey[];
    top_a?: number;
    min_p?: number;
    wrap_in_quotes?: boolean;
    names_behavior?: number;
    send_if_empty?: string;
    impersonation_prompt?: string;
    new_chat_prompt?: string;
    new_group_chat_prompt?: string;
    new_example_chat_prompt?: string;
    continue_nudge_prompt?: string;
    group_nudge_prompt?: string;
    bias_preset_selected?: string;
    max_context_unlocked?: boolean;
    wi_format?: string;
    scenario_format?: string;
    personality_format?: string;
    story_summary_tag?: string;
    /** 线下/剧情模式的思维链标签名：从模型输出的 XML 里提取思考过程（默认 thinking，兼容 thought）。
     *  仅当 offline_thinking_enabled 开启时才启用标签解析；关闭时走模型原生 reasoning。 */
    thinking_tag?: string;
    /** 线上模式的思维链标签名：从模型输出的 XML 里提取思考过程（默认 thinking）。
     *  仅当 online_thinking_enabled 开启时才启用标签解析；关闭时走模型原生 reasoning。 */
    online_thinking_tag?: string;
    /** 线上模式是否启用思维链标签解析（默认关；关 = 走模型原生 reasoning） */
    online_thinking_enabled?: boolean;
    /** 线下模式是否启用思维链标签解析（默认关；关 = 走模型原生 reasoning） */
    offline_thinking_enabled?: boolean;
    /** 模型回复中直接剔除的文本片段列表（字面量删除，不走正则）：如 <思考结束> 等残留标签，
     *  生成时即删除，不进入消息、不进入发给模型的记录。 */
    strip_texts?: string[];
    prompt_order?: PromptOrderEntry[];
    /** Per-smart-group snapshot of enabled prompt identifiers, used to restore individual switches after disabling a whole group. */
    smartGroupEnableSnapshots?: Record<string, string[]>;
    prompts: Prompt[];
};

// --- Regex ---
// Regex rule config.
export type RegexRule = {
    id: string;
    scriptName: string;
    findRegex: string;
    replaceString: string;
    /** Multi-tag filtering. Rule is included only when ALL its tags are present in the active appTags. Empty/undefined = universal. */
    tags?: string[];
    /** 适用范围多选：满足其中任意一组就生效（组内还是全部满足）。有它就以它为准，tags 留着第一组给旧版本看 */
    tagSets?: string[][];
    trimStrings?: string[];       // Strings to remove from each capture-group match before replacement
    disabled: boolean;
    placement: number[];          // 1=USER_INPUT, 2=AI_OUTPUT, 3=SLASH_COMMAND, 5=WORLD_INFO, 6=REASONING
    markdownOnly?: boolean;       // true → only apply during display rendering (non-destructive)
    promptOnly?: boolean;         // true → only apply during prompt assembly (non-destructive)
    runOnEdit?: boolean;          // true → also apply when user edits an existing message
    historyOnly?: boolean;        // true → only apply to chat history message blocks, never to system prompts/preset/world book
    substituteRegex?: number;     // 0=NONE, 1=RAW macro substitution in findRegex, 2=ESCAPED
    minDepth?: number;            // Minimum message depth (-1 = unlimited)
    maxDepth?: number;            // Maximum message depth
};

export type RegexConfig = SettingItemMeta & {
    builtIn?: boolean;
    /** 酒馆角色卡导入资源的归属角色；删除角色时用于安全级联清理。 */
    sourceCharacterId?: string;
    sourceType?: "sillytavern";
    rules: RegexRule[];
    /** 所在文件夹（lib/regex-folders）；没有或文件夹已删就是未分类 */
    folderId?: string;
};

// --- ApiConfig (migrated from api-settings.tsx) ---
export type ApiConfig = {
    id: string;
    name?: string;
    provider: string;
    apiKey: string;
    baseUrl?: string;
    defaultModel: string;
    /** 同一渠道下允许启用的多个模型；defaultModel 保留为当前默认模型。 */
    selectedModels?: string[];
    /** 语言模型用途；旧配置未设置时兼容为全部用途 */
    usageTypes?: Array<"chat" | "memorySummary" | "embedding" | "mascot" | "reasoningTranslate" | "qa" | "mixology">;
    enableNativeTools?: boolean;
    enableImageRecognition: boolean;
    enableImageGeneration: boolean;
    preventEmptyGenerateRambling?: boolean;
    /** 置顶：排在所有地方的最前面（在文件夹里的只在那个文件夹里排前面） */
    pinned?: boolean;
    /** 所在文件夹（lib/api-config-folders）；没有或文件夹已删就是未分类 */
    folderId?: string;
};

// --- VoiceApiConfig (migrated from voice-settings.tsx) ---
export type VoiceApiConfig = {
    id: string;
    name?: string;
    provider: string;
    apiKey: string;
    baseUrl?: string;
    region?: string;
    model?: string;
    sttModel?: string;
    sttBaseUrl?: string;
    sttApiKey?: string;
    sttLanguage?: string;
    defaultVoice: string;
    languageBoost?: string;
    /** Minimax voice_setting.speed. Missing values keep the legacy 1.0x behavior. */
    speechSpeed?: number;
    /** Minimax voice_setting.pitch（半音，±12）。缺省保持旧行为（0，原声）。 */
    speechPitch?: number;
    customVoices?: { id: string; name: string; createdAt?: number }[];
    enableSTT: boolean;
    enableTTS: boolean;
};

// --- Image Generation ---
export type ImageGenerationProvider = "openai" | "novelai";

export type ImageGenerationRequestMode = "server" | "direct";

export type OpenAiImagePreset = {
    id: string;
    name: string;
    requestMode: ImageGenerationRequestMode;
    apiKey: string;
    baseUrl: string;
    model: string;
    size: string;
    quality: string;
    extraPrompt: string;
};

/** 生图 API 接入信息；与提示词/参数预设完全独立，可被多个预设复用。 */
export type ImageApiConnection = {
    id: string;
    name: string;
    provider: ImageGenerationProvider;
    requestMode: ImageGenerationRequestMode;
    apiKey: string;
    baseUrl: string;
};

export type ImageHostingProvider = "none" | "imgbb";

export type ImageHostingSettings = {
    provider: ImageHostingProvider;
    imgbbApiKey: string;
    defaultExpirationSeconds: number;
    maxUploadBytes: number;
    autoConvertToWebp: boolean;
    allowMascotUpload: boolean;
};

export type NovelAiPreset = {
    id: string;
    name: string;
    model: string;
    /** @deprecated Kept only for old stored presets; generation always uses NovelAiSettings.resolution. */
    resolution: string;
    steps: number;
    scale: number;
    sampler: string; // e.g. "k_euler", "k_dpmpp_2m", "k_euler_ancestral"
    noiseSchedule?: string; // e.g. "karras", "native", "exponential"
    positivePrompt: string; // 画师串 / 风格 / 质量正向词
    negativePrompt: string; // 负面提示词 / undesired content
    qualityToggle?: boolean;
    smea?: boolean;
    smeaDyn?: boolean;
};

export type NovelAiVibeReference = {
    id: string;
    name: string;
    model: string;
    encoding: string;
    informationExtracted: number;
    strength: number;
};

export type NovelAiVibeGroup = {
    id: string;
    name: string;
    refs: Array<{ poolId: string; strength?: number; informationExtracted?: number }>;
};

/** 可复用的画师串素材；不再和采样参数预设混在一起。 */
export type NovelAiArtistString = {
    id: string;
    name: string;
    positivePrompt: string;
    negativePrompt: string;
};

/** 完整画师串/生图参数预设与 Vibe 组、单条 Vibe 的组合。 */
export type NovelAiStylePreset = {
    id: string;
    name: string;
    presetId: string;
    vibeGroupIds: string[];
    vibePoolRefs: Array<{ poolId: string; strength?: number; informationExtracted?: number }>;
    /** @deprecated Migrated into vibePoolRefs. */
    vibeReferenceIds?: string[];
    /** @deprecated Migrated into presetId. */
    artistStringId?: string;
};

export type NovelAiSettings = {
    apiKey: string;
    /** NAI 官方 Token 或第三方接口凭证的接入方式。 */
    connectionMode?: "official" | "thirdParty";
    /** 留空使用官方地址；填写时按第三方 NAI 兼容接口处理。 */
    baseUrl?: string;
    activePresetId: string;
    presets: NovelAiPreset[];
    /** Shared canvas dimensions; the only generation setting outside artist presets. */
    resolution?: string;
    vibePool?: NovelAiVibeReference[];
    vibeGroups?: NovelAiVibeGroup[];
    /** @deprecated Migrated into vibePool. */
    vibeReferences?: NovelAiVibeReference[];
    /** @deprecated Migrated into presets. */
    artistStrings?: NovelAiArtistString[];
    stylePresets?: NovelAiStylePreset[];
    activeStylePresetId?: string;
    /** 角色 ID -> NAI 画师串/Vibe 组合预设 ID；未绑定时继承当前通用预设。 */
    characterStylePresetBindings?: Record<string, string>;
    normalizeVibeStrengths?: boolean;
};

export type ImageGenerationSettings = {
    enabled: boolean;
    provider?: ImageGenerationProvider;
    requestMode: ImageGenerationRequestMode;
    // OpenAI 模式配置（旧字段保留用于兼容迁移）
    apiKey: string;
    baseUrl: string;
    model: string;
    size: string;
    quality: string;
    extraPrompt: string;
    openaiPresets?: OpenAiImagePreset[];
    activeOpenAiPresetId?: string;
    /** API credentials are stored here, not inside image presets. */
    imageApiConnections?: ImageApiConnection[];
    activeImageApiConnectionId?: string;
    // NovelAI 模式配置
    novelai?: NovelAiSettings;
    characterReferences: Record<string, {
        assetId: string;
        updatedAt: number;
    }>;
    imageHosting: ImageHostingSettings;
};

// --- Configuration Binding System ---

// Content apps that can have per-character bindings.
export type ContentAppId =
    | "chat" | "diary" | "music" | "reading"
    | "forum" | "cocreate" | "story" | "game" | "xiaohongshu" | "dwelling"
    | "checkphone" | "shopping" | "calendar" | "interview_magazine"
    | "moments" | "group_chat" | "vn" | "adventure";

export const CONTENT_APP_IDS: ContentAppId[] = [
    "chat", "diary", "music", "reading",
    "cocreate", "story", "game", "xiaohongshu", "dwelling",
    "checkphone", "shopping", "calendar", "interview_magazine",
    "moments", "group_chat", "vn", "adventure"
];

export const CONTENT_APP_LABELS: Record<ContentAppId, string> = {
    chat: "聊天",
    diary: "手记",
    music: "音乐",
    reading: "阅读",
    forum: "论坛（旧）",
    cocreate: "共创",
    story: "剧情",
    game: "游戏",
    xiaohongshu: "小红书",
    dwelling: "栖所",
    checkphone: "查手机",
    shopping: "购物",
    calendar: "日历",
    interview_magazine: "在场",
    moments: "朋友圈",
    group_chat: "群聊",
    vn: "漫卷",
    adventure: "冒险",
};

// Binding slot — config selections for a given scope
export type BindingSlot = {
    /** Legacy shared API connection; used by non-chat content apps. */
    apiConfigId?: string;
    /** Concrete model paired with apiConfigId for this content app. */
    appModelId?: string;
    /** Independent chat API connections for online and offline sessions. */
    onlineApiConfigId?: string;
    offlineApiConfigId?: string;
    mcpApiConfigId?: string;
    /** Concrete callable model selected from each bound API source. */
    onlineModelId?: string;
    offlineModelId?: string;
    mcpModelId?: string;
    memorySummaryModelId?: string;
    embeddingModelId?: string;
    mascotApiConfigId?: string;
    mascotModelId?: string;
    reasoningTranslateApiConfigId?: string;
    reasoningTranslateModelId?: string;
    qaApiConfigId?: string;
    qaModelId?: string;
    mixologyApiConfigId?: string;
    mixologyModelId?: string;
    /** Image-generation connection and style preset are selected independently. */
    imageApiConfigId?: string;
    imagePresetId?: string;
    voiceConfigId?: string;
    /** 角色专属辅助模型；未设置时继承全局辅助 API */
    memorySummaryApiConfigId?: string;
    embeddingApiConfigId?: string;
    presetId?: string;
    /** 角色专属线下预设；未设置时继承线下预设库首项。 */
    offlinePresetId?: string;
    userIdentityId?: string;
    /** 角色 / 应用层可以绑好几个身份（我一个人演几个人）：按选的顺序，第一个同 userIdentityId；只有一个时不存 */
    userIdentityIds?: string[];
    worldBookIds?: string[];
    regexIds?: string[];
};

// Character binding: character defaults + per-app overrides
export type CharacterBinding = {
    characterId: string;
    defaults: BindingSlot;
    appOverrides: Partial<Record<string, BindingSlot>>;
};

// Overall binding configuration
export type BindingConfig = {
    globalDefaults: BindingSlot;
    /** App-level defaults shared by every character; character app overrides still win. */
    appDefaults?: Partial<Record<string, BindingSlot>>;
    characterBindings: CharacterBinding[];
    /** Auxiliary API: used for memory summarization (global, not per-character) */
    memorySummaryApiConfigId?: string;
    /** Auxiliary API: used for embedding/vector recall (global, not per-character) */
    embeddingApiConfigId?: string;
    /** Auxiliary API: used by the mascot assistant (global, not per-character) */
    mascotApiConfigId?: string;
    /** Auxiliary API: used by the QA workshop agent (global, not per-character) */
    qaApiConfigId?: string;
    /** Auxiliary API: used to translate reasoning/chain-of-thought text (global, not per-character) */
    reasoningTranslateApiConfigId?: string;
    /** 独家特调 API：没单独选 API 的对局都用它；不填就跟全局默认（独家特调「设置」里改的也是这一格） */
    mixologyApiConfigId?: string;
    /** Concrete models paired with legacy top-level auxiliary API bindings. */
    memorySummaryModelId?: string;
    embeddingModelId?: string;
    mascotModelId?: string;
    qaModelId?: string;
    reasoningTranslateModelId?: string;
    mixologyModelId?: string;
};

// --- Chat Toolbox ---
export type RestToolPackageConfig = {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    builtIn?: boolean;
    createdBy?: "user" | "ai";
    createdAt: number;
    updatedAt: number;
};

export type RestToolConfig = {
    id: string;
    packageId?: string;
    name: string;
    description: string;
    endpoint: string;
    method: "GET" | "POST";
    headers?: Record<string, string>;
    bodyTemplate?: string;        // Optional JSON body template with {{param}} placeholders
    parameterSchema: string;       // JSON Schema for LLM-visible params only
    fixedParams?: Record<string, string>;  // auto-injected params (api_key etc), hidden from LLM
    enabled: boolean;
    builtIn?: boolean;
    directFetch?: boolean;         // true = browser direct fetch, false = server proxy
    createdBy?: "user" | "ai";
    createdAt: number;
    updatedAt: number;
};

export type CompositeToolStep = {
    id: string;
    name?: string;
    toolType?: "auto" | "rest" | "internal" | "mcp" | "composite" | "script";
    toolId?: string;
    serverId?: string;
    toolName?: string;
    argsTemplate?: string;        // JSON object template. Supports {{input.xxx}}, {{steps.key.data}}, {{last.data}}
    script?: string;              // Arbitrary async JS for script steps. Receives input, steps, last, args, context.
    saveAs?: string;
};

export type CompositeToolPackageConfig = {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    builtIn?: boolean;
    createdBy?: "user" | "ai";
    createdAt: number;
    updatedAt: number;
};

export type CompositeToolConfig = {
    id: string;
    packageId?: string;
    name: string;
    description: string;
    parameterSchema: string;
    steps: CompositeToolStep[];
    outputTemplate?: string;
    enabled: boolean;
    builtIn?: boolean;
    createdBy?: "user" | "ai";
    createdAt: number;
    updatedAt: number;
};

export type McpDiscoveredTool = {
    name: string;
    description: string;
    inputSchema: object;
    /** Per-tool switch. Missing means enabled for backward compatibility. */
    enabled?: boolean;
};

export type McpServerConfig = {
    id: string;
    name: string;
    description?: string;
    url: string;
    enabled: boolean;
    /** 直连模式：浏览器直接请求（本机/内网 MCP 用），不走服务端代理 */
    directFetch?: boolean;
    headers?: Record<string, string>;
    discoveredTools?: McpDiscoveredTool[];
    /** Result of the most recent initialize + tools/list check. */
    connectionStatus?: "connected" | "disconnected";
    connectionCheckedAt?: number;
    connectionError?: string;
    // Session state (runtime, not persisted across page refresh)
    sessionId?: string;
    // OAuth tokens (persisted)
    accessToken?: string;
    refreshToken?: string;
    tokenExpiresAt?: number;
    oauthClientId?: string;
    oauthClientSecret?: string;
    oauthTokenEndpoint?: string;
    oauthAuthorizationEndpoint?: string;
    oauthRegistrationEndpoint?: string;
    oauthAuthorizationServer?: string;
    oauthProtectedResourceMetadataUrl?: string;
    createdAt: number;
    updatedAt: number;
};

// --- Internal Capabilities ---
export type InternalCapabilityMode = "off" | "confirm" | "auto";

export type InternalCapabilityConfig = {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    mode: InternalCapabilityMode;
    createdAt: number;
    updatedAt: number;
};
