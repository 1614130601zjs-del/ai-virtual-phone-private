"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Github, Loader2, ShieldCheck } from "lucide-react";

const STORAGE_KEY = "float.github-backup.connection.v1";

type SavedConnection = {
    repository: string;
    branch: string;
    token: string;
};

type ConnectionStatus = {
    kind: "success" | "error";
    message: string;
    detail?: string;
};

function readSavedConnection(): SavedConnection {
    if (typeof window === "undefined") return { repository: "", branch: "main", token: "" };
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        if (!value) return { repository: "", branch: "main", token: "" };
        const parsed = JSON.parse(value) as Partial<SavedConnection>;
        return {
            repository: typeof parsed.repository === "string" ? parsed.repository : "",
            branch: typeof parsed.branch === "string" && parsed.branch ? parsed.branch : "main",
            token: typeof parsed.token === "string" ? parsed.token : "",
        };
    } catch {
        return { repository: "", branch: "main", token: "" };
    }
}

export function GithubBackupSettings() {
    const [repository, setRepository] = useState("");
    const [branch, setBranch] = useState("main");
    const [token, setToken] = useState("");
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<ConnectionStatus | null>(null);
    const [showToken, setShowToken] = useState(false);

    useEffect(() => {
        const saved = readSavedConnection();
        setRepository(saved.repository);
        setBranch(saved.branch);
        setToken(saved.token);
    }, []);

    const saveConnection = () => {
        const normalized = repository.trim().replace(/^https?:\\/\\/github\\.com\\//i, "").replace(/\\.git$/i, "").replace(/\\/$/, "");
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            repository: normalized,
            branch: branch.trim() || "main",
            token: token.trim(),
        } satisfies SavedConnection));
        setRepository(normalized);
        setStatus({ kind: "success", message: "连接配置已保存在当前设备。" });
    };

    const testConnection = async () => {
        const normalized = repository.trim().replace(/^https?:\\/\\/github\\.com\\//i, "").replace(/\\.git$/i, "").replace(/\\/$/, "");
        const [owner, name, ...extra] = normalized.split("/");
        const cleanToken = token.trim();
        const cleanBranch = branch.trim() || "main";
        if (!owner || !name || extra.length > 0) {
            setStatus({ kind: "error", message: "仓库地址格式不正确。", detail: "请填写 owner/repository，例如 username/float-backup。" });
            return;
        }
        if (!cleanToken) {
            setStatus({ kind: "error", message: "请先填写 GitHub Token。" });
            return;
        }

        setBusy(true);
        setStatus(null);
        try {
            const response = await fetch(`https://api.github.com/repos/${owner}/${name}`, {
                headers: {
                    Accept: "application/vnd.github+json",
                    Authorization: `Bearer ${cleanToken}`,
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                cache: "no-store",
            });
            const data = await response.json().catch(() => ({})) as {
                message?: string;
                full_name?: string;
                private?: boolean;
                default_branch?: string;
                permissions?: { pull?: boolean; push?: boolean; admin?: boolean };
            };
            if (!response.ok) {
                const reason = response.status === 401
                    ? "Token 无效或已过期。"
                    : response.status === 404
                        ? "仓库不存在，或 Token 没有读取该私有仓库的权限。"
                        : data.message || `GitHub 返回 HTTP ${response.status}。`;
                setStatus({ kind: "error", message: reason, detail: "请检查仓库地址，以及 Token 对该仓库的 Contents 读写权限。" });
                return;
            }
            if (data.permissions?.push !== true) {
                setStatus({
                    kind: "error",
                    message: "仓库读取成功，但当前 Token 没有写入权限。",
                    detail: "请给这个私有仓库授予 Contents: Read and write 权限后再测试。",
                });
                return;
            }

            const refResponse = await fetch(`https://api.github.com/repos/${owner}/${name}/branches/${encodeURIComponent(cleanBranch)}`, {
                headers: {
                    Accept: "application/vnd.github+json",
                    Authorization: `Bearer ${cleanToken}`,
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                cache: "no-store",
            });
            if (!refResponse.ok) {
                setStatus({
                    kind: "error",
                    message: `仓库可访问，但分支「${cleanBranch}」不存在或无法读取。`,
                    detail: "请填写仓库中已经存在的分支名称。",
                });
                return;
            }

            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                repository: data.full_name || normalized,
                branch: cleanBranch,
                token: cleanToken,
            } satisfies SavedConnection));
            setRepository(data.full_name || normalized);
            setBranch(cleanBranch);
            setStatus({
                kind: "success",
                message: "GitHub 连接成功，仓库与分支均可访问。",
                detail: `${data.full_name || normalized} · ${data.private ? "私有仓库" : "公开仓库"} · 已检测到写入权限`,
            });
        } catch (error) {
            setStatus({
                kind: "error",
                message: "连接 GitHub 失败。",
                detail: error instanceof Error ? error.message : "网络请求失败，请检查网络后重试。",
            });
        } finally {
            setBusy(false);
        }
    };

    const clearConnection = () => {
        localStorage.removeItem(STORAGE_KEY);
        setRepository("");
        setBranch("main");
        setToken("");
        setStatus({ kind: "success", message: "已清除本设备保存的 GitHub 连接配置。" });
    };

    return (
        <div className="flex flex-col gap-4 pb-6">
            <section className="app-card flex flex-col gap-3 p-4">
                <div className="flex items-center gap-3">
                    <span className="card-icon card-icon-glass"><Github size={22} /></span>
                    <div className="min-w-0 flex-1">
                        <h3 className="font-semibold">GitHub 私有仓库</h3>
                        <p className="ts-12 opacity-65">Float 云备份连接配置</p>
                    </div>
                </div>
                <label className="flex flex-col gap-1 ts-12">
                    <span>仓库地址</span>
                    <input className="ui-input" value={repository} onChange={event => setRepository(event.target.value)} placeholder="username/float-backup" autoCapitalize="none" autoCorrect="off" />
                </label>
                <label className="flex flex-col gap-1 ts-12">
                    <span>分支</span>
                    <input className="ui-input" value={branch} onChange={event => setBranch(event.target.value)} placeholder="main" autoCapitalize="none" autoCorrect="off" />
                </label>
                <label className="flex flex-col gap-1 ts-12">
                    <span>GitHub Token</span>
                    <div className="flex gap-2">
                        <input className="ui-input min-w-0 flex-1" type={showToken ? "text" : "password"} value={token} onChange={event => setToken(event.target.value)} placeholder="github_pat_..." autoComplete="off" autoCapitalize="none" />
                        <button type="button" className="ui-btn ui-btn-outline px-3" onClick={() => setShowToken(value => !value)}>{showToken ? "隐藏" : "显示"}</button>
                    </div>
                </label>
                <div className="rounded-xl p-3 text-xs" style={{ background: "var(--c-surface-2)", color: "var(--c-text-secondary, var(--c-text-muted))" }}>
                    建议使用 Fine-grained personal access token，仅授权目标私有仓库的 Contents: Read and write。Token 只保存在当前设备的浏览器本地，不会发送到 Float 服务器。
                </div>
                <div className="flex flex-wrap gap-2">
                    <button type="button" className="ui-btn ui-btn-primary flex-1" disabled={busy} onClick={() => void testConnection()}>
                        {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                        {busy ? "正在测试…" : "测试仓库连接"}
                    </button>
                    <button type="button" className="ui-btn ui-btn-outline" onClick={saveConnection} disabled={busy}>保存配置</button>
                </div>
                {status && (
                    <div className="flex items-start gap-2 rounded-xl p-3 text-xs" style={{ background: status.kind === "success" ? "color-mix(in srgb, var(--c-success, #16a34a) 10%, transparent)" : "color-mix(in srgb, var(--c-danger, #dc2626) 10%, transparent)" }}>
                        {status.kind === "success" ? <CheckCircle2 size={17} className="shrink-0" /> : <CircleAlert size={17} className="shrink-0" />}
                        <div className="min-w-0">
                            <div className="font-semibold">{status.message}</div>
                            {status.detail && <div className="mt-1 opacity-75">{status.detail}</div>}
                        </div>
                    </div>
                )}
                <button type="button" className="ui-btn ui-btn-ghost self-start" onClick={clearConnection}>清除本机配置</button>
            </section>
            <section className="app-card flex flex-col gap-2 p-4">
                <h3 className="font-semibold">备份功能状态</h3>
                <p className="ts-12 opacity-65">当前版本先提供仓库、Token、分支连通性验证。连接测试通过后，再启用测试备份推送、云端拉取和恢复，避免尚未验证连接就操作真实数据。</p>
                <p className="ts-12 opacity-65">Token 保存在当前浏览器本地存储中。请勿在公共设备上保存；清除网站数据也会清除连接配置。</p>
            </section>
        </div>
    );
}
