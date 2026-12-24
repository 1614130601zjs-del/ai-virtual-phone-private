import { getContext, extension_settings, saveSettingsDebounced } from "../../extensions.js";

const MODULE_NAME = "floatBridge";
const DEFAULT_FLOAT_URL = "https://ai-virtual-phone.1614130601.workers.dev";
const CAPABILITIES = ["characters.read"];

function settings() {
    extension_settings[MODULE_NAME] ??= {};
    const value = extension_settings[MODULE_NAME];
    value.floatUrl ||= DEFAULT_FLOAT_URL;
    value.deviceId ||= crypto.randomUUID();
    value.deviceName ||= "SillyTavern";
    value.accessToken ||= "";
    value.connectionId ||= "";
    return value;
}

function status(message, error = false) {
    const node = document.getElementById("float-bridge-status");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("error", error);
}

async function pair() {
    const value = settings();
    const pairingCode = document.getElementById("float-bridge-code")?.value.trim();
    const floatUrl = value.floatUrl.replace(/\/+$/, "");
    if (!pairingCode) return status("请先输入 Float 中生成的一次性配对码。", true);
    status("正在请求配对…");
    try {
        const response = await fetch(`${floatUrl}/api/sillytavern/connect`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                protocol: "float-sillytavern-bridge",
                protocolVersion: 1,
                action: "pair.request",
                pairingCode,
                device: {
                    id: value.deviceId,
                    name: value.deviceName,
                    extensionVersion: "0.1.0",
                    sillyTavernVersion: getContext().version || "",
                    capabilities: CAPABILITIES,
                },
            }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok || !result.accessToken) throw new Error(result.error?.message || "配对失败。");
        value.accessToken = result.accessToken;
        value.connectionId = result.connectionId;
        saveSettingsDebounced();
        status("已连接 Float。可以开始同步角色卡。");
    } catch (error) {
        status(error instanceof Error ? error.message : "配对失败。", true);
    }
}

function toCharacterRecord(character, index) {
    const raw = JSON.parse(JSON.stringify(character));
    const sourceId = String(character.avatar || character.name || `character-${index}`);
    return {
        kind: "character",
        sourceRef: { source: "sillytavern", sourceId },
        rawPayload: raw,
        normalized: {
            name: String(character.name || ""),
            description: String(character.description || ""),
            personality: String(character.personality || ""),
            scenario: String(character.scenario || ""),
            firstMessage: String(character.first_mes || ""),
            alternateGreetings: Array.isArray(character.alternate_greetings) ? character.alternate_greetings : [],
            tags: Array.isArray(character.tags) ? character.tags : [],
        },
        extensions: {},
    };
}

async function syncCharacters() {
    const value = settings();
    if (!value.accessToken) return status("请先完成配对。", true);
    const context = getContext();
    const characters = Array.isArray(context.characters) ? context.characters : [];
    if (!characters.length) return status("酒馆当前没有可读取的角色卡。", true);
    status(`正在同步 ${characters.length} 张角色卡…`);
    try {
        const records = characters.map(toCharacterRecord);
        const response = await fetch(`${value.floatUrl.replace(/\/+$/, "")}/api/sillytavern/sync`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${value.accessToken}`,
            },
            body: JSON.stringify({
                protocol: "float-sillytavern-bridge",
                protocolVersion: 1,
                action: "sync.push",
                connectionId: value.connectionId,
                records,
            }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "同步失败。");
        status(`同步完成：已接收 ${result.accepted} 张，拒绝 ${result.rejected?.length || 0} 张。`);
    } catch (error) {
        status(error instanceof Error ? error.message : "同步失败。", true);
    }
}


async function disconnect() {
    const value = settings();
    if (!value.accessToken) return status("当前没有已保存的连接。");
    try {
        const response = await fetch(`${value.floatUrl.replace(/\\/+$/, "")}/api/sillytavern/revoke`, {
            method: "POST",
            headers: { "Authorization": `Bearer ${value.accessToken}` },
        });
        if (!response.ok) throw new Error("服务器未能撤销连接。");
    } catch (error) {
        status(error instanceof Error ? error.message : "撤销失败。", true);
        return;
    }
    value.accessToken = "";
    value.connectionId = "";
    saveSettingsDebounced();
    status("连接凭据已清除，Float 端令牌已撤销。");
}

function renderSettings() {
    const value = settings();
    if (document.getElementById("float-bridge-settings")) return;
    const html = `
        <div id="float-bridge-settings" class="extension_settings">
            <div class="inline-drawer">
                <div class="inline-drawer-header">
                    <b>Float Bridge</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down"></div>
                </div>
                <div class="inline-drawer-content">
                    <label>Float 地址</label>
                    <input id="float-bridge-url" class="text_pole" type="url" />
                    <label>一次性配对码</label>
                    <input id="float-bridge-code" class="text_pole" type="text" maxlength="10" autocomplete="off" />
                    <div class="flex-container">
                        <button id="float-bridge-pair" class="menu_button">配对 Float</button>
                        <button id="float-bridge-sync" class="menu_button">同步角色卡</button>\n                        <button id="float-bridge-disconnect" class="menu_button">断开连接</button>
                    </div>
                    <small id="float-bridge-status">尚未连接。</small>
                </div>
            </div>
        </div>`;
    document.querySelector("#extensions_settings")?.insertAdjacentHTML("beforeend", html);
    document.getElementById("float-bridge-url").value = value.floatUrl;
    document.getElementById("float-bridge-pair").addEventListener("click", pair);
    document.getElementById("float-bridge-sync").addEventListener("click", syncCharacters);\n    document.getElementById("float-bridge-disconnect").addEventListener("click", disconnect);
    document.getElementById("float-bridge-url").addEventListener("change", event => {
        value.floatUrl = event.target.value.trim() || DEFAULT_FLOAT_URL;
        saveSettingsDebounced();
    });
    status(value.accessToken ? "已保存连接凭据。" : "尚未连接。");
}

export async function init() {
    settings();
    renderSettings();
}
