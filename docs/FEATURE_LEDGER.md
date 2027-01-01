# Float 项目功能总账

> 维护原则：只有完成实际入口、交互、保存/读取、实际调用和回归验收的功能，才标记为「已验收」。未验证的代码不等于功能可用。

## API 与模型配置（本轮开发）

| 功能 | 需求与行为 | 状态 | 关键实现位置 | 验收要求 |
|---|---|---|---|---|
| 语言模型库 | 管理多个 API 渠道及其可调用模型清单；拉取模型不自动设置默认模型；同一 API 接入可供线上/线下/MCP/记忆/Embedding/其他辅助用途分别绑定，不按旧 usageTypes 隐藏 | 开发中 | `components/settings/api-settings.tsx`、`components/settings/api-config-editor.tsx`、`lib/settings-types.ts` | 新增渠道、拉取模型、刷新后保留；不出现自动默认模型 |
| 模型配置 | 每种用途以单行「[API 配置名] 模型」选择具体模型；选择项同时写入对应 API ID 与模型 ID，线上/线下/MCP/记忆总结/Embedding 分用途独立绑定 | 开发中 | `components/settings/binding-manager.tsx`、`lib/settings-storage.ts`、`lib/chat-engine.ts` | 各用途独立保存、刷新后生效、实际请求使用对应渠道和模型；验证旧绑定显示及全局/角色覆盖 |
| 记忆 API | 全局及角色级独立绑定记忆总结 API，并可分别选择记忆总结与 Embedding 具体模型；保留其他辅助用途 | 开发中 | `components/settings/binding-manager.tsx`、`components/chat/role-api-settings-sheet.tsx`、`lib/settings-storage.ts`、`lib/memory-summarizer.ts` | 全局/角色覆盖分别生效，不串角色，切换 API 时清除不匹配的继承模型，旧辅助 API 配置兼容 |
| 生图 API 接入库 | 多条 OpenAI/NovelAI API 接入（URL、Token、请求方式），与提示词/参数预设分离 | 开发中 | `components/settings/image-generation-settings.tsx`、`lib/settings-types.ts`、`lib/settings-storage.ts`、`lib/image-generation-service.ts` | 多条接入可增删改选；凭证迁移不丢；预设切换不改变 API 接入 |
| 生图预设 | OpenAI 提示词预设、NovelAI 参数预设、画师串、Vibe 池/组保持独立且兼容旧数据 | 开发中 | `components/settings/image-generation-settings.tsx`、`lib/settings-storage.ts` | 旧预设、画师串、Vibe 编码和分组完整保留 |
| 生图绑定 | 全局及角色级分别绑定生图 API 和生图预设 | 开发中 | `components/settings/binding-manager.tsx`、`components/chat/role-api-settings-sheet.tsx`、`lib/image-generation-service.ts` | 实际生成按角色解析独立绑定；未覆盖时逐项继承全局 |
| 语音 API | 保留 TTS/STT 现有配置与角色语音绑定 | 待回归 | `components/settings/voice-settings.tsx`、`lib/settings-types.ts` | 原语音入口、配置、音色绑定和调用行为不回归 |

## 设置页面职责边界修正

| 页面 | 应显示内容 | 不应混入的内容 |
|---|---|---|
| 模型配置 | 线上/线下/MCP API 与模型、记忆/Embedding/其他辅助用途 API、生图 API 与生图预设；全局及角色级覆盖 | 角色预设、世界书、正则、用户身份、语音 API |
| 具体聊天设置 | 在聊天右上角设置中管理该角色的聊天世界书；预设选择与预设条目独立开关也归入此处 | 不新增设置首页的「角色绑定」一级模块；不影响其他角色及全局预设 |
| 语音模型 | 原有语音 API 与 TTS/STT 配置 | 不并入模型配置页面 |

模型配置使用独立路由 modelConfig 和 BindingManager modelOnly 展示。设置首页多余的「角色绑定」入口已移除；原有 BindingSlot 数据结构与角色绑定存储不删除、不迁移。聊天右上角现有「聊天世界书」入口保留。角色专属预设选择及预设条目开关应在同一聊天设置区域实现，目前尚未完成，不能标记为已验收。

## 本轮必须保护的既有功能

- NovelAI 参数预设、画师串、Vibe 池、Vibe 分组、角色风格预设绑定。
- OpenAI 生图提示词、尺寸、质量、扩展提示词及角色参考图。
- 原有 TTS/STT 设置与角色语音绑定。
- 原有聊天 API 配置、记忆总结、Embedding、思维链翻译、问答、小卷助手、独家特调等辅助用途。
- 旧版存储字段和已有用户数据；迁移必须保留旧数据并可继续读取。

## 当前验收记录

- 代码已进入 `main`；线上/线下/MCP 及记忆/Embedding 模型均有独立模型槽位。切换 API 来源时会清除来自上层、可能与新 API 不匹配的模型继承值。
- 生图 API 接入库已与 OpenAI/NovelAI 预设 UI 分离；旧 OpenAI 预设凭证和 NovelAI Token 会迁移到接入库，且迁移时优先保留旧激活预设对应的接入。
- GitHub Actions 的 Cloudflare Worker 构建通过；预览 Worker 已部署，地址为 https://ai-virtual-phone-preview.1614130601.workers.dev 。部署成功不等于交互验收完成。
- 尚未完成真实 API 凭证下的线上/线下/MCP/记忆/生图请求验证，也未完成人工逐项检查旧语音、画师串、Vibe、角色参考图等回归。
- 在验证通过前，本账本中的本轮功能均保持「开发中」或「待回归」。
- 后续代码检查补充：`resolveAuxiliaryApiConfig` 已优先采用全局/角色解析后的记忆与 Embedding API/模型槽位；清理失效 API 时会同时清理对应模型槽位。
- 后续代码检查补充：`generateImageFromConfiguredApi` 现在在有角色 ID 和无角色 ID 两种调用中都会解析绑定；无角色调用也会使用全局生图 API/预设，不再只依赖生图设置页的激活项。
- 角色 API 设置面板的模型下拉会读取当前 API 的 `selectedModels`；仅对旧配置在该字段为空时回退读取 `defaultModel`，用于兼容历史数据，不作为新模型库的默认选择。
- 生图实际调用现在无论是否携带角色 ID，都会解析全局生图 API/预设绑定；角色级配置仍覆盖全局配置。角色绑定统计也纳入记忆、Embedding、生图 API 与生图预设字段。
- 后续修正提交：`314af54`（全局生图绑定实际调用）、`251e9ce`（角色模型列表旧数据兼容）、`585db62`（角色绑定统计完整性）。
- 本轮相关提交：`d35a5ef`（辅助 API/模型解析）、`4ed93de`（失效绑定清理）、`314af54`（全局生图绑定实际调用）、`251e9ce`（角色模型列表旧数据兼容）。
- 最新代码 `251e9ce9582c7183dbba17536b2d834c3b115ed9` 的 Cloudflare Preview workflow 已触发；部署状态待最终检查。代码级审阅不替代 TypeScript/构建与真实接口验收。

- 2027-01-01 本轮修正：模型用途选择项改为「[API 配置名] 模型」，选择时成对保存 API ID 和模型 ID；生图设置页将 `persist` 定义移至引用它的回调之前，修复已定位的初始化时序崩溃。对应提交：`a17f65cd86f41e555c1f544520287d0b4729f39a`、`632f97633f17d2fa12edc95f26ed45d60639dfab`、`ce6d39782f1059b7314d455b4a04c2bb473e1316`。以上仅为代码修正，待构建、预览和页面交互验收。
- 2027-01-01 本轮修正：移除模型配置与辅助 API 选择器对旧 `usageTypes` 的筛选。此前新建 API 默认 `usageTypes: ["chat"]`，而记忆总结/Embedding/辅助用途严格按用途筛选，且 API 编辑页没有用途编辑入口，导致新建 API 无法被这些用途选中。现保留旧字段及存储数据，但不再用它限制 API/模型可见性；用途由独立绑定槽位决定。提交：`4420420fb507ddc75224cd57fbb7ebc94561daf7`、`c32322ad5644c98f349e2e7533ee1be393bc92b3`。待构建及实际页面交互验收。
- 2027-01-01 本轮补齐角色页模型选择器：线上/线下/MCP/记忆总结/Embedding 五项均改为单个 `[API 配置名] 模型` 下拉，选择时同时保存 API ID 与模型 ID；选择「继承通用」时同时清除角色级 API/模型覆盖，模型选项来自全部 API 配置，不再拆成两行。提交：`5877d43d66277c79d9402fd4cb884fca5b2bd0bf`。待构建及角色页实际交互验收。

- 2027-01-01 聊天头像交互与刷新修正：移除消息气泡两侧头像的点击上传入口及对应不完整裁剪弹窗流程；角色头像双击「拍一拍」保留。角色档案保存时广播 `characters-updated`，打开的聊天页重新读取角色资料；User 身份头像保存后通过既有 `user-identity-changed` / `user-identities-updated` 事件触发当前聊天身份资料刷新。保留 AI 回复触发的聊天内头像变更、头像引用持久化及头像框逻辑。相关文件：`components/chat/chat-room.tsx`、`lib/character-storage.ts`。提交：`d51059f77aa360fb0b32cfb1ca98659837d34118`、`897d6cb2312503c5ceea6df7372e57307b27c96d`、`b50614ce8edb5aa00f6816896caf58b784d5893b`。代码级检查已确认聊天消息头像不再有点击上传入口；待 CI 构建、预览部署及真实页面刷新验证。

- 2027-01-01 补充：身份设置页的头像裁剪保存路径原先只写入身份存储，没有通知已打开的聊天页；现于头像保存成功后派发 `user-identity-changed`，由聊天页重新解析当前绑定身份。相关文件增加 `components/settings/user-identity.tsx`。提交：`135131bd854f4cab89933dc8a1fb1756292da5dd`。待预览交互验证。
- 2027-01-01 聊天发送失败修正：普通聊天生成路径在调用 `buildChatPromptMessages` 后使用了未解构的 `mcpConfig`，触发运行时 `mcpConfig is not defined`；同时构建器返回类型未声明该字段。现将 `mcpConfig: ApiConfig | null` 纳入返回类型，并在 `generateChatCompletionCore` 中正确解构，供原生工具协议判断及 MCP 请求路径使用。未改变普通聊天 API 选择逻辑或 MCP 绑定规则。相关文件：`lib/chat-engine.ts`。提交：`6584e0e29845e07e0df46ebdbe880fe011bbc9d9`。待 CI 构建、预览部署及普通正文发送/MCP 工具调用实测。
- 2027-01-01 聊天标题输入状态与小号切换冲突修正：原身份切换入口和输入提示都使用标题下方同一绝对定位区域，且生成期间会隐藏发言身份切换入口。现将标题下方状态统一为并排子行，身份切换在生成期间仍可见，输入提示与切换入口不再重叠。覆盖角色账号切换、用户发言身份切换及线上/线下/番外生成状态展示。相关文件：`components/chat/chat-room.tsx`、`styles/chat.css`。提交：`265661a640a137e05938af080a00b1fea9f13149`、`68d242638006c45f2b0c16d031ba0a797af4f2f6`。待构建、预览及窄屏实际交互验收。

- 2027-01-01 聊天预设可见性与角色覆盖补充：聊天设置中增加线上/线下当前实际生效预设名称及来源提示，并允许为当前角色分别选择线上预设和线下预设；清空单独选择时继承上级。线上继续读取角色/全局 `presetId`，线下新增可选的角色级 `offlinePresetId`，未设置时保持原先线下预设库首项兜底。涉及 `components/chat/chat-settings-panel.tsx`、`lib/chat-engine.ts`、`lib/settings-types.ts`、`lib/settings-storage.ts`、`lib/app-api-binding.ts`。代码已提交，待构建、预览及线上/线下实际生成验收；预设条目独立开关尚未实现。

- 2027-01-01 辅助用途 API/模型选择统一：此前记忆总结、Embedding、小卷助手、思维链翻译、工坊、独家特调只选择 API 渠道，无法指定渠道内的具体模型。现改为统一显示「[API 配置名] 模型」，选项来自每条 API 已配置的模型列表，保存时同时写入 API ID 与模型 ID；旧顶层 API 字段继续兼容，并将具体模型写入全局绑定槽位。绑定解析支持六类辅助用途的 API/模型成对读取，角色/应用层覆盖切换 API 时清除不匹配的继承模型，避免旧顶层模型回退到另一渠道；旧版只绑定 API 的数据仍保留兼容读取。涉及 `components/settings/binding-manager.tsx`、`lib/settings-types.ts`、`lib/settings-storage.ts`。待构建、部署及各辅助用途实际调用验收。
- 2027-01-01 聊天角色贴表情独立开关：在具体聊天设置中增加「允许角色贴表情」，按会话保存，旧会话缺省为开启；关闭时不再向提示词提供角色可用回应表情，并在回复解析阶段拦截角色输出的 reaction 消息。用户给角色贴表情的入口、保存和展示逻辑保持不变。涉及 `lib/chat-storage.ts`、`lib/chat-reactions.ts`、`lib/chat-engine.ts`、`components/chat/chat-settings-panel.tsx`、`components/chat/chat-room.tsx`。代码已提交，待构建、预览及线上/线下实际聊天验收。
- 2027-01-01 默认头像框移除：`DEFAULT_AVATAR_FRAME` 从内置 cute 渐变环改为 `preset: "none"`，因此未单独配置头像框的用户与角色头像默认保持原样；头像框工坊重置也回到无头像框。读取旧存储时，仅将完全未调整过的历史自动默认 cute 配置迁移为无框，保留图片/CSS/参数已自定义的头像框，以及角色单独配置、聊天参与者单独配置和头像框预设库。涉及 `lib/avatar-frame-storage.ts`。已提交，待构建、预览和已有自定义头像框回归验收。
- 2027-01-01 修复预览构建失败：追溯到 `lib/settings-storage.ts` 的 `1b497239`，新增 `resolveAuxiliaryApiConfig` 时误将文件重复拼接，导致模块尾部出现 `}mport type {` 并重复整段源码。已保留首段现有 API/模型绑定实现及辅助解析函数，恢复原文件后半段（包括身份存储、聊天发送配置和旧绑定迁移），删除重复源码块。涉及 `lib/settings-storage.ts`。修复提交 `4882b400`，待 CI 构建与预览验收。
- 2027-01-01 辅助用途模型名称显示修复：`binding-manager.tsx` 已将选项名称组装为 `[API 名称] 模型`，但 `styles/components.css` 对当前值和弹窗选项设置了单行省略，导致窄屏下模型名被截断。现允许辅助模型当前值换行显示，并允许选择列表完整换行展示；API 与模型成对保存逻辑不变。涉及 `styles/components.css`。修复提交 `c65a8f88`，待构建及窄屏/长名称验收。
- 2027-01-01 补充清理 `settings-storage.ts`：首次恢复源码尾段后，CI 暴露尾段仍包含旧版 `resolveAuxiliaryApiConfig` 声明，与文件前部新版六用途解析器重名。已删除旧版重复声明，保留新版六用途 API/模型解析，并保留旧版迁移、身份存储与聊天发送配置代码。涉及 `lib/settings-storage.ts`。修复提交 `cefb0a48`，待最新预览构建验证。
- 2027-01-01 存档删除入口补全：原「存档」管理页只给非默认展示的存档渲染删除按钮，默认展示存档无法删除。现所有存档均可删除；删除默认展示存档时先将另一条存档设为默认展示，若没有其他存档则允许删除最后一条并在下次打开聊天时创建新存档。删除改用 `removeChatSessionCompletely`，同步清理线上消息、线下记录及会话级后台任务/装饰/状态配置；既有 `deleteChatSession` 的专属世界书清理继续生效。当前会话被删除后自动切换到剩余默认展示存档，或关闭管理页。涉及 `components/chat/chat-line-manager-sheet.tsx`。代码提交 `5c4ab30b7ce33c58ee157f0892cdd9624d3eca4b`，待预览构建和删除回归验收。
- 2027-01-01 存档删除确认文案换行修正：确认框中的多条提示使用真实换行符展示。涉及 `components/chat/chat-line-manager-sheet.tsx`。代码提交 `1cf281dd`。
- 2027-01-01 存档概念与首次聊天开场白修复：统一用户可见概念为「存档」，不再向用户呈现主线/支线分类；每个存档独立存在，是否显示在聊天首页仅由默认展示、主动展开/收纳状态决定。存储层保留旧 `lineName` / `isDefaultLine` 字段以兼容现有数据，但注释、默认名称和错误提示改用存档语义。另修复联系人列表首次点击角色时绕过开场白选择的问题：当该角色尚无任何聊天存档时，先弹出首次聊天设置，可选择默认开场、备用开场或空白聊天，并可选是否线上注入（默认仅本地）；确认后才创建存档并写入所选角色开场白，取消不会生成空存档。已有存档的打开路径不变；保留联系人关联的 User 身份与角色账号选择，避免串号。涉及 `components/chat/chat-contacts-list.tsx`、`components/chat/chat-line-manager-sheet.tsx`、`lib/chat-storage.ts`。相关代码提交：`0f8e156e`、`99fd9ab6`、`1fcc0f12`、`194056dd`、`0f0f2978`、`62bb8049`、`10cf3857`、`b7e62e4f`、`b091efb2`。待 CI 构建、预览部署及首次创建/取消/开场白线上线下行为实测；旧存档数据兼容性待回归。
- 2027-01-01 头像框默认值迁移补全：上一版只把 User 全局旧自动默认渐变框迁移为无框，角色/NPC/单聊天参与者范围内若曾保存了同一份自动默认值，仍会继续显示旧框。现对 `charById`、`npcDefault`、`npcById`、`sessionById` 执行同样的精确匹配迁移；只清理与旧自动默认配置完全一致的框，保留用户修改过尺寸、位置、透明度、层级、图片、CSS 或自选预设的配置。涉及 `lib/avatar-frame-storage.ts`，代码提交 `60fb74132b18e3fe0e61666f650c586781d11ad7`。待最新预览部署及用户/角色/存档头像框回归验收。
- 2027-01-01 存档术语全局检查补充：群聊邀请成员名称的展示逻辑仍把旧默认名称「主线」作为特殊值判断；现同时兼容隐藏旧历史默认名称与新默认名称「存档」，避免在群聊邀请提示中重新显示旧分类词。涉及 `components/chat/chat-message-list.tsx`。待预览及群聊邀请展示回归。

- 2027-01-01 绑定调用链重新收敛（待验收）：移除旧共享 `apiConfigId` 对线上/线下聊天的隐式继承及启动时自动选择第一条 API；聊天请求必须同时具有用途绑定的 API ID 与模型 ID，禁止回退 API 接入配置中的历史 `defaultModel`。MCP 工具请求必须具有独立且有效的 MCP API + 模型，不再回退聊天 API；记忆、Embedding、吉祥物、思维链翻译、问答、特调等辅助用途同样只读取解析后的成对绑定。保留旧字段数据但不再让它们参与新请求。涉及 `lib/settings-storage.ts`、`lib/chat-engine.ts`。相关提交：`42d8dc51`、`523bfa8e`、`714d1021`、`9beb21ab`、`76a158cb`。尚未完成真实请求与调用日志验收。
- 2027-01-01 聊天设置入口整理（待验收）：移除具体聊天设置中重复的「聊天 API」入口及其弹窗接线，保留工具栏/模型配置内的绑定入口；贴表情开关原有按会话保存逻辑保留，待最新预览验证入口可见及关闭后实际拦截。相关提交：`4c1ebf46`、`050f0466`。
- 2027-01-01 预设选择窄屏布局修正（待验收）：线上/线下生效预设选择器在窄屏下换行展示，选择框占满可用宽度，避免说明文字被压成逐字竖排。相关提交：`e45b28d6`、`f0b0b2ba`、`9e55e3c8`。
- 2027-01-01 首次聊天入口补齐（待验收）：联系人列表、好友申请、聊天页联系人选择器及搜索添加好友路径，均在首次产生聊天记录前提供开场白选择；空存档不再被误判为已经开始过聊天；默认开场白只写入本地，主动勾选后才允许线上注入。取消选择不创建新会话。相关提交：`d9b201f6`、`ed022eaf`、`6e62c23b`。待实际覆盖所有入口与好友申请流程。
- 2027-01-01 存档管理残留修正（待验收）：存档管理列表将历史名称「主线」「支线」显示为「存档」；删除默认展示存档时优先提升同角色的其他存档。删除入口和级联清理仍需在实际目标档案页面验证，不能据此标记删除功能已验收。相关提交：`35bd5a9f`。

- 2027-01-01 模型库默认模型彻底退出选择链（待验收）：全局/角色/辅助用途模型选择器只展示 API 的 `selectedModels` 清单；不再把旧 `defaultModel` 临时拼入候选项，也不再用它自动选择连接测试模型或把旧默认模型迁入新模型清单。新建 OpenAI API 配置不再预填 gpt-4o。Embedding 也只使用明确绑定的模型，不再按供应商猜测内置模型。旧字段保留以兼容历史存储，但不参与新绑定请求。相关提交：`a0d40de8`、`3a781886`、`41d2e051`、`d1dc13d3`、`ec9ede06`、`dab3ef11`。

- 2027-01-01 非聊天内容 APP 兼容性保护：严格移除普通聊天的旧共享 API 回退时，保留非聊天内容 APP 的历史 `apiConfigId` 专属入口，避免把聊天绑定规则误套到其他 APP。普通 `appId=chat` 仍只读线上/线下明确绑定；MCP 与辅助用途仍各自独立。相关提交：`babf1af8`、`02dfb8a1`。待各内容 APP 实际请求回归。

- 2027-01-01 API 模型候选与运行时校验收紧（待验收）：全局、角色、辅助用途选择器只提供 API 的 `selectedModels`；连接测试只测试已启用模型；普通聊天和 MCP 在实际请求前校验模型确实属于当前绑定 API 的可调用清单，缺失或不匹配时明确报错，不发起跨 API 拼接请求。非聊天内容 APP 的历史 `apiConfigId` 专属入口保留，避免本轮聊天规则误伤其他 APP。相关提交：`a0d40de8`、`3a781886`、`41d2e051`、`d1dc13d3`、`ec9ede06`、`babf1af8`、`02dfb8a1`、`3735147d`。

- 2027-01-01 全局气泡选择与独立聊天优先级修复（待验收）：全局「当前聊天外观」页在未传 sessionId 且 mode="session" 时，原先只读取/写入 session 配置，无法保存 shared 选择；现根据 sharedDecorKey 读取 shared 选择，并在非素材库的全局外观模式写入 setSharedDecor。具体聊天仍只写入 setSessionDecor；resolveDecor 保持当前聊天独立选择优先、缺省继承全局选择，DECOR_NONE 仍可明确恢复系统默认。涉及 components/chat/chat-decor-page.tsx。提交 6df12eda78d04f589206f9ad38092cbebd9167cf，待构建、全局/单聊天切换、不同角色/存档隔离和 CSS 覆盖实测。


- 2027-01-01 三项回归修复进行中：气泡编辑器九宫格滑块增加 iOS 触摸输入路径与统一滑块样式；角色卷宗画布增加按世界执行的一次性旧卡片碰撞迁移，检测到明显重叠时按卡片实际比例和窄屏宽度重新排布，保留卡片旋转、层级、关系和背景纸张；工坊问答与独家特调改为通过 `resolveAuxiliaryApiConfig` 读取各自明确绑定的 API + 模型，不再回退到全局旧聊天 API 或 API 列表第一项。历史特调单局 API 覆盖仅在与当前特调成对绑定 API 一致时继续生效，旧字段不删除。相关提交：`0f283797f4f8373ca290f827292512f6c9f915af`（气泡滑块）、`8422fdcee1911bcf00bcee443083258bbb532d41`（工坊 API）、`b1373a941538a48559d46363ffd6ab153087dad0`（特调 API）、`3e2e822bd6526da050b19ea4cd89777e58bb73af`（卷宗卡片布局）。以上尚待 CI 构建、预览部署和真实设备交互/实际 API 请求验收。

- 2027-01-01 回归修复的类型检查补充：预览工作流新增 `npx tsc --noEmit` 阻断式检查；修正辅助模型字段映射的字面量类型、剧情绑定字段索引范围，以及 NovelAI 预设合并时的必填字段类型。当前类型检查已通过，Cloudflare Worker 构建与预览部署已通过。相关提交：`a9f7b99a91596fb9059e7788fe1586a697593e59`（加入类型检查）、`e61ef341cf0129d428c653f9f42561ea1bbe51c7`、`3b8f7031bd44ce36d8296edc5bacadc29ae95360`、`8abe18d6b7923d5a4b67455d6fc26ca3e79d6c90`（类型修复）。实际页面触摸、存档布局和各模型的真实请求仍待用户端验收。

- 2027-01-01 三项回归修正续：撤销会重写卷宗角色卡坐标的自动碰撞迁移（该迁移未验证画布坐标与屏幕坐标换算，可能破坏用户布局）；气泡编辑器滑块新增独立命中区域样式，覆盖全局滑块负外边距造成的网格触摸区域冲突。涉及 `components/phone-character-app.tsx`、`styles/chat.css`。提交：`99fb50b6f5a07ca48277706d6188867be763000e`、`f623fcdbd9ef3db16a3269f81ac0118fc8df7d29`。当前仅完成代码层纠正，用户端滑块交互和卷宗卡片比例/坐标恢复仍待验收。
- 2027-01-01 非聊天内容 APP API 分流续：普通聊天之外的内容 APP 不再把线上聊天 API 当作隐式兜底；仍按其自身 app/角色/全局绑定解析 `apiConfigId`。涉及 `lib/chat-engine.ts`。提交：`a3c9a2fb14b3118c43d242e391c9dc2b24b3af11`。尚未逐项验证各 APP 实际请求的 API URL、密钥和模型，保持待验收。

- 2027-01-01 内容 APP API/模型独立配对补充（开发中，待验收）：为 `BindingSlot` 增加 `appModelId`，内容 APP 的 `apiConfigId` 与模型选择在应用绑定层成对保存；切换 APP API 时清除不匹配的模型覆盖，解析时按全局→角色→APP 继承，并在聊天引擎非 chat 路径使用该 APP 自己的模型，不再误用线上聊天模型。APP 绑定页增加内容 APP API 与内容 APP 模型选择入口，模型候选按 API+模型组合显示。旧版未设置 appModelId 的配置继续兼容 API 原有 defaultModel。涉及 `lib/settings-types.ts`、`lib/settings-storage.ts`、`components/settings/binding-manager.tsx`、`lib/chat-engine.ts`。另为卷宗照片墙卡片显式锁定图片容器比例，避免不同卡片比例被 grid 自动尺寸挤压成横条，涉及 `components/phone-character-app.tsx`、`styles/character.css`。相关提交：`dc250dde`、`192b1339`、`0d150491`、`bf1d8bea`；本轮新增提交待构建与预览验证。

- 2027-01-01 气泡编辑器触摸输入继续修正（开发中，待真机验收）：九宫格滑块此前覆盖全局滑块的 `touch-action:none` 为 `pan-y`，在部分移动浏览器上可能将拖动手势交给页面滚动层；现恢复原生滑块的禁用手势接管行为，并显式保持 pointer events 可用。文字留白/偏移样式由九宫格图片启用后写入气泡外层及内部文字 span；仍需在真实设备确认滑块拖动、实时预览和保存重进。

- 2027-01-01 内容 APP 模型绑定运行时校验：当内容 APP 已明确绑定 `appModelId` 时，请求前校验该模型仍存在于当前绑定 API 的 `selectedModels` 中；API 模型清单删除或变更后明确报错并要求重新选择，不会静默调用 API 默认模型。旧版未设置 appModelId 的历史配置仍保持兼容。提交 `568c7815d08f9a25170ec64165a3ad495738a6c5`，待 CI 与实际 API 请求验收。
