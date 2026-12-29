import { getContext } from "../../extensions.js";

const ROOT_ID = "float-bridge-settings";
const FORMAT = "float-sillytavern-card-transfer";
const VERSION = 1;
const MAX_CARDS = 100;

function status(message, error = false) {
    const node = document.getElementById("float-bridge-status");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("error", error);
}

function cleanPayload(input) {
    const payload = JSON.parse(JSON.stringify(input));
    const clean = (record) => {
        if (!record || typeof record !== "object" || Array.isArray(record)) return;
        delete record.character_book;
        delete record.avatar;
        const extensions = record.extensions;
        if (extensions && typeof extensions === "object" && !Array.isArray(extensions)) {
            delete extensions.regex_scripts;
            delete extensions.regexScripts;
        } else if (typeof extensions === "string") {
            try {
                const parsed = JSON.parse(extensions);
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    delete parsed.regex_scripts;
                    delete parsed.regexScripts;
                    record.extensions = JSON.stringify(parsed);
                }
            } catch { /* 未知扩展字符串保持原样 */ }
        }
    };
    clean(payload);
    clean(payload.data);
    if (!payload.spec && !payload.data) {
        return { spec: "chara_card_v2", spec_version: "2.0", data: payload };
    }
    return payload;
}

function safeName(value) {
    return String(value || "角色").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
}

function bytesToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
}

async function avatarToDataUrl(avatar) {
    if (!avatar || avatar === "none") return null;
    try {
        const url = /^https?:|^data:/i.test(avatar)
            ? avatar
            : "/characters/" + encodeURIComponent(avatar);
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) return null;
        const bitmap = await createImageBitmap(await response.blob());
        const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        return canvas.toDataURL("image/jpeg", 0.84);
    } catch {
        return null;
    }
}

function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function makeTextChunk(keyword, text) {
    const encoder = new TextEncoder();
    const key = encoder.encode(keyword);
    const value = encoder.encode(text);
    const data = new Uint8Array(key.length + 1 + value.length);
    data.set(key);
    data[key.length] = 0;
    data.set(value, key.length + 1);
    const type = encoder.encode("tEXt");
    const crcInput = new Uint8Array(type.length + data.length);
    crcInput.set(type);
    crcInput.set(data, type.length);
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    chunk.set(type, 4);
    chunk.set(data, 8);
    view.setUint32(8 + data.length, crc32(crcInput));
    return chunk;
}

async function makePngCardFile(card) {
    const avatar = card.avatar;
    if (typeof avatar !== "string" || !avatar.trim()) return null;
    try {
        const response = await fetch(avatar, { cache: "no-store" });
        if (!response.ok) return null;
        const bitmap = await createImageBitmap(await response.blob());
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const pngBlob = await new Promise((resolve, reject) => {
            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG 编码失败")), "image/png");
        });
        const png = new Uint8Array(await pngBlob.arrayBuffer());
        const metadata = makeTextChunk("chara", bytesToBase64(new TextEncoder().encode(JSON.stringify(card.payload))));
        const result = new Uint8Array(png.length + metadata.length);
        result.set(png.subarray(0, 33), 0);
        result.set(metadata, 33);
        result.set(png.subarray(33), 33 + metadata.length);
        return new File([result], safeName(card.name) + ".png", { type: "image/png" });
    } catch {
        return null;
    }
}

function makeJsonCardFile(card) {
    return new File(
        [JSON.stringify(card.payload, null, 2)],
        safeName(card.name) + ".json",
        { type: "application/json" },
    );
}

function downloadBundle(bundle) {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "SillyTavern-Float角色卡-" + bundle.cards.length + "张.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function exportSelected() {
    const context = getContext();
    const characters = Array.isArray(context.characters) ? context.characters : [];
    const checked = [...document.querySelectorAll("#float-bridge-character-list input:checked")];
    const indexes = checked.map(input => Number(input.dataset.index)).filter(Number.isInteger);
    const selected = indexes.map(index => ({ character: characters[index], index })).filter(item => item.character);
    if (!selected.length) return status("先勾选要导出的角色卡。", true);
    status("正在整理角色卡与头像…");
    try {
        const cards = [];
        for (const { character, index } of selected) {
            const payload = cleanPayload(character);
            const avatar = await avatarToDataUrl(character.avatar);
            cards.push({
                source_character_id: String(character.avatar || character.name || "character-" + index),
                name: String(character.name || "未命名角色"),
                avatar,
                payload,
            });
        }
        downloadBundle({ format: FORMAT, version: VERSION, created_at: new Date().toISOString(), cards });
        const withoutAvatar = cards.filter(card => !card.avatar).length;
        status("已生成 " + cards.length + " 张角色卡推送包" + (withoutAvatar ? "；" + withoutAvatar + " 张未能读取头像" : "") + "。");
    } catch (error) {
        status(error instanceof Error ? error.message : "导出失败。", true);
    }
}

async function importBundle(file) {
    if (!file) return;
    status("正在读取 Float 推送包…");
    try {
        const bundle = JSON.parse(await file.text());
        if (bundle?.format !== FORMAT || bundle?.version !== VERSION || !Array.isArray(bundle.cards)) {
            throw new Error("不是受支持的 Float 角色卡推送包。");
        }
        if (!bundle.cards.length) throw new Error("推送包里没有角色卡。");
        if (bundle.cards.length > MAX_CARDS) throw new Error("单次最多导入 " + MAX_CARDS + " 张角色卡。");
        const files = [];
        const seen = new Set();
        let skipped = 0;
        for (const item of bundle.cards) {
            if (!item || typeof item !== "object" || !item.payload || typeof item.payload !== "object" || Array.isArray(item.payload)) {
                skipped++;
                continue;
            }
            const sourceId = String(item.source_character_id || "");
            if (sourceId && seen.has(sourceId)) { skipped++; continue; }
            if (sourceId) seen.add(sourceId);
            const card = { name: String(item.name || item.payload?.data?.name || item.payload?.name || "角色"), payload: cleanPayload(item.payload), avatar: item.avatar };
            const png = await makePngCardFile(card);
            files.push(png || makeJsonCardFile(card));
        }
        if (!files.length) throw new Error("推送包中没有可导入的有效角色卡。");
        const context = getContext();
        if (typeof context.characterCards?.import !== "function") throw new Error("当前 SillyTavern 版本未提供 characterCards.import 接口。");
        const imported = await context.characterCards.import(files);
        const count = Array.isArray(imported) ? imported.length : files.length;
        renderCharacterList();
        status("导入完成：" + count + " 张" + (skipped ? "；跳过 " + skipped + " 张无效或重复卡片" : "") + "。");
    } catch (error) {
        status(error instanceof Error ? error.message : "导入失败。", true);
    }
}

function renderCharacterList() {
    const target = document.getElementById("float-bridge-character-list");
    if (!target) return;
    const characters = Array.isArray(getContext().characters) ? getContext().characters : [];
    target.replaceChildren();
    if (!characters.length) {
        target.textContent = "酒馆尚未加载角色卡。";
        return;
    }
    characters.forEach((character, index) => {
        const label = document.createElement("label");
        label.className = "float-bridge-character";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.index = String(index);
        const name = document.createElement("span");
        name.textContent = character.name || "未命名角色";
        label.append(checkbox, name);
        target.append(label);
    });
}

function renderSettings() {
    if (document.getElementById(ROOT_ID)) return;
    const html = `
        <div id="${ROOT_ID}" class="extension_settings">
            <div class="inline-drawer">
                <div class="inline-drawer-header">
                    <b>Float · 角色卡互传</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down"></div>
                </div>
                <div class="inline-drawer-content">
                    <small>不使用云端配对或 Supabase。通过同一个 JSON 推送包在 Float 与酒馆之间传递角色卡。</small>
                    <div class="flex-container">
                        <button id="float-bridge-refresh" class="menu_button">刷新角色列表</button>
                        <button id="float-bridge-select-all" class="menu_button">全选</button>
                        <button id="float-bridge-export" class="menu_button">导出所选到 Float</button>
                    </div>
                    <div id="float-bridge-character-list"></div>
                    <input id="float-bridge-import-file" type="file" accept=".json,application/json" hidden />
                    <button id="float-bridge-import" class="menu_button">导入 Float 推送包</button>
                    <small id="float-bridge-status">等待操作。</small>
                </div>
            </div>
        </div>`;
    document.querySelector("#extensions_settings")?.insertAdjacentHTML("beforeend", html);
    document.getElementById("float-bridge-refresh").addEventListener("click", renderCharacterList);
    document.getElementById("float-bridge-select-all").addEventListener("click", () => {
        document.querySelectorAll("#float-bridge-character-list input[type=checkbox]").forEach(input => { input.checked = true; });
    });
    document.getElementById("float-bridge-export").addEventListener("click", exportSelected);
    const picker = document.getElementById("float-bridge-import-file");
    document.getElementById("float-bridge-import").addEventListener("click", () => picker.click());
    picker.addEventListener("change", async event => {
        await importBundle(event.target.files?.[0]);
        event.target.value = "";
    });
    renderCharacterList();
}

export async function init() {
    renderSettings();
}
