"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, Clock3, Github, Loader2, RefreshCw, ShieldCheck, UploadCloud } from "lucide-react";
import { listGithubBackups, restoreGithubBackup, runGithubBackup, type GithubBackupListItem, type GithubBackupProgress } from "@/lib/github-backup/engine";

const STORAGE_KEY = "float.github-backup.connection.v1";
const SCHEDULE_KEY = "float.github-backup.schedule.v1";
type SavedConnection = { repository: string; branch: string; token: string };
type Schedule = { enabled: boolean; intervalHours: number; lastSuccess?: string };
type Status = { kind: "success" | "error"; message: string; detail?: string };
const INTERVALS = [
    { value: 0, label: "手动备份" },
    { value: 1, label: "每小时" },
    { value: 6, label: "每 6 小时" },
    { value: 12, label: "每 12 小时" },
    { value: 24, label: "每天" },
    { value: 168, label: "每周" },
];
function readConnection(): SavedConnection {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") as Partial<SavedConnection>;
        return { repository: value.repository || "", branch: value.branch || "main", token: value.token || "" };
    } catch { return { repository: "", branch: "main", token: "" }; }
}
function readSchedule(): Schedule {
    try {
        const value = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || "{}") as Partial<Schedule>;
        return { enabled: Boolean(value.enabled), intervalHours: typeof value.intervalHours === "number" && Number.isFinite(value.intervalHours) ? value.intervalHours : 6, lastSuccess: value.lastSuccess };
    } catch { return { enabled: false, intervalHours: 6 }; }
}
function formatBytes(bytes: number): string {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes; let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
}
function formatDate(value?: string): string {
    if (!value) return "尚无成功备份";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "时间未知" : date.toLocaleString();
}

export function GithubBackupSettings() {
    const [repository, setRepository] = useState("");
    const [branch, setBranch] = useState("main");
    const [token, setToken] = useState("");
    const [encryptionPassword, setEncryptionPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<Status | null>(null);
    const [showToken, setShowToken] = useState(false);
    const [schedule, setSchedule] = useState<Schedule>({ enabled: false, intervalHours: 6 });
    const [progress, setProgress] = useState<GithubBackupProgress | null>(null);
    const [history, setHistory] = useState<GithubBackupListItem[]>([]);
    const [historyBusy, setHistoryBusy] = useState(false);
    const running = useRef(false);

    useEffect(() => {
        const saved = readConnection();
        setRepository(saved.repository); setBranch(saved.branch); setToken(saved.token);
        setSchedule(readSchedule());
    }, []);

    const currentConfig = useCallback(() => ({
        repository: repository.trim(),
        branch: branch.trim() || "main",
        token: token.trim(),
        encryptionPassword,
    }), [repository, branch, token, encryptionPassword]);

    const runBackup = useCallback(async (automatic = false) => {
        if (running.current) return;
        const config = currentConfig();
        if (!config.repository || !config.token) {
            if (!automatic) setStatus({ kind: "error", message: "请先完成 GitHub 连接测试。" });
            return;
        }
        if (!config.encryptionPassword) {
            if (!automatic) setStatus({ kind: "error", message: "请先输入备份加密密码。" });
            return;
        }
        running.current = true;
        setBusy(true); setProgress({ percent: 0, detail: "正在准备备份…", uploadedBytes: 0, totalBytes: 0 });
        setStatus(null);
        try {
            const manifest = await runGithubBackup(config, setProgress);
            const next = { ...schedule, lastSuccess: manifest.createdAt };
            setSchedule(next); localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next));
            setStatus({ kind: "success", message: "备份已完成。", detail: `${manifest.totalRecords.toLocaleString()} 条记录 · ${formatBytes(manifest.totalBytes)}${automatic ? " · 自动备份" : ""}` });
            void refreshHistory();
        } catch (error) {
            setStatus({ kind: "error", message: "备份失败。", detail: error instanceof Error ? error.message : String(error) });
        } finally {
            running.current = false; setBusy(false);
        }
    }, [currentConfig, schedule]);

    const refreshHistory = useCallback(async () => {
        const config = currentConfig();
        if (!config.repository || !config.token || !config.encryptionPassword) return;
        setHistoryBusy(true);
        try { setHistory(await listGithubBackups(config)); }
        catch (error) { setStatus({ kind: "error", message: "读取备份历史失败。", detail: error instanceof Error ? error.message : String(error) }); }
        finally { setHistoryBusy(false); }
    }, [currentConfig]);

    useEffect(() => {
        if (!schedule.enabled || schedule.intervalHours <= 0 || !encryptionPassword) return;
        const check = () => {
            const last = schedule.lastSuccess ? Date.parse(schedule.lastSuccess) : 0;
            if (Date.now() - last >= schedule.intervalHours * 60 * 60 * 1000) void runBackup(true);
        };
        const timer = window.setInterval(check, 60_000);
        const onVisible = () => { if (document.visibilityState === "visible") check(); };
        document.addEventListener("visibilitychange", onVisible);
        check();
        return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
    }, [schedule.enabled, schedule.intervalHours, schedule.lastSuccess, runBackup, encryptionPassword]);

    const testConnection = async () => {
        const normalized = repository.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/$/, "");
        const [owner, name, ...extra] = normalized.split("/");
        const cleanToken = token.trim(); const cleanBranch = branch.trim() || "main";
        if (!owner || !name || extra.length) { setStatus({ kind: "error", message: "仓库地址格式不正确。", detail: "请填写 owner/repository。" }); return; }
        if (!cleanToken) { setStatus({ kind: "error", message: "请先填写 GitHub Token。" }); return; }
        setBusy(true); setStatus(null);
        try {
            const common = { Accept: "application/vnd.github+json", Authorization: `Bearer ${cleanToken}`, "X-GitHub-Api-Version": "2022-11-28" };
            const response = await fetch(`https://api.github.com/repos/${owner}/${name}`, { headers: common, cache: "no-store" });
            const data = await response.json().catch(() => ({})) as { message?: string; full_name?: string; private?: boolean; permissions?: { push?: boolean } };
            if (!response.ok) throw new Error(response.status === 401 ? "Token 无效或已过期。" : response.status === 404 ? "仓库不存在，或 Token 没有读取权限。" : data.message || `GitHub HTTP ${response.status}`);
            if (data.permissions?.push !== true) throw new Error("当前 Token 没有仓库写入权限，请授予 Contents: Read and write。");
            const branchResponse = await fetch(`https://api.github.com/repos/${owner}/${name}/branches/${encodeURIComponent(cleanBranch)}`, { headers: common, cache: "no-store" });
            if (!branchResponse.ok) throw new Error(`分支「${cleanBranch}」不存在或无法读取。`);
            const normalizedName = data.full_name || normalized;
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ repository: normalizedName, branch: cleanBranch, token: cleanToken }));
            setRepository(normalizedName); setBranch(cleanBranch);
            setStatus({ kind: "success", message: "GitHub 连接成功，仓库与分支均可访问。", detail: `${normalizedName} · ${data.private ? "私有仓库" : "公开仓库"} · 已检测到写入权限` });
        } catch (error) {
            setStatus({ kind: "error", message: "连接 GitHub 失败。", detail: error instanceof Error ? error.message : String(error) });
        } finally { setBusy(false); }
    };

    const saveSchedule = (next: Schedule) => {
        setSchedule(next); localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next));
    };

    const restore = async (item: GithubBackupListItem) => {
        if (!encryptionPassword) { setStatus({ kind: "error", message: "请先输入备份加密密码。" }); return; }
        if (!window.confirm(`确定从 ${formatDate(item.manifest.createdAt)} 恢复吗？现有数据会保留，重复记录会跳过。`)) return;
        setBusy(true); setProgress({ percent: 0, detail: "准备恢复…", uploadedBytes: 0, totalBytes: 0 }); setStatus(null);
        try {
            const result = await restoreGithubBackup(currentConfig(), item, setProgress);
            setStatus({ kind: result.errors.length ? "error" : "success", message: result.errors.length ? "恢复完成，但有部分项目未能导入。" : "恢复完成。", detail: `新增 ${result.added} · 跳过 ${result.skipped} · 覆盖 ${result.overwritten}${result.errors.length ? ` · ${result.errors.slice(0, 3).join("；")}` : ""}` });
        } catch (error) { setStatus({ kind: "error", message: "恢复失败。", detail: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(false); }
    };

    const clearConnection = () => {
        localStorage.removeItem(STORAGE_KEY); setRepository(""); setBranch("main"); setToken("");
        setStatus({ kind: "success", message: "已清除本设备保存的 GitHub 连接配置。" });
    };

    return (
        <div className="flex flex-col gap-4 pb-6">
            <section className="app-card flex flex-col gap-3 p-4">
                <div className="flex items-center gap-3">
                    <span className="card-icon card-icon-glass"><Github size={22} /></span>
                    <div className="min-w-0 flex-1"><h3 className="font-semibold">GitHub 私有仓库</h3><p className="ts-12 opacity-65">Float 数据备份目标</p></div>
                </div>
                <label className="flex flex-col gap-1 ts-12"><span>仓库地址</span><input className="ui-input" value={repository} onChange={event => setRepository(event.target.value)} placeholder="username/float-backup" autoCapitalize="none" autoCorrect="off" /></label>
                <label className="flex flex-col gap-1 ts-12"><span>分支</span><input className="ui-input" value={branch} onChange={event => setBranch(event.target.value)} placeholder="main" autoCapitalize="none" autoCorrect="off" /></label>
                <label className="flex flex-col gap-1 ts-12"><span>GitHub Token</span><div className="flex gap-2"><input className="ui-input min-w-0 flex-1" type={showToken ? "text" : "password"} value={token} onChange={event => setToken(event.target.value)} placeholder="github_pat_..." autoComplete="off" autoCapitalize="none" /><button type="button" className="ui-btn ui-btn-outline px-3" onClick={() => setShowToken(value => !value)}>{showToken ? "隐藏" : "显示"}</button></div></label>
                <label className="flex flex-col gap-1 ts-12"><span>备份加密密码（至少 10 个字符）</span><input className="ui-input" type="password" value={encryptionPassword} onChange={event => setEncryptionPassword(event.target.value)} placeholder="只在当前页面内存中使用" autoComplete="new-password" /></label>
                <div className="rounded-xl p-3 text-xs" style={{ background: "var(--c-surface-2)", color: "var(--c-text-secondary, var(--c-text-muted))" }}>备份内容使用 AES-256-GCM 加密后才上传。密码不会保存或发送到服务器；刷新页面后需重新输入。忘记密码将无法恢复备份。</div>
                <div className="rounded-xl p-3 text-xs" style={{ background: "var(--c-surface-2)", color: "var(--c-text-secondary, var(--c-text-muted))" }}>Token 只保存在当前设备浏览器本地存储中，不会发送到 Float 服务器。请只授权目标私有仓库的 Contents: Read and write。</div>
                <div className="flex flex-wrap gap-2">
                    <button type="button" className="ui-btn ui-btn-primary flex-1" disabled={busy} onClick={() => void testConnection()}>{busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}{busy ? "处理中…" : "测试仓库连接"}</button>
                    <button type="button" className="ui-btn ui-btn-outline" disabled={busy} onClick={() => void refreshHistory()}><RefreshCw size={15} />历史</button>
                </div>
                <button type="button" className="ui-btn ui-btn-ghost self-start" onClick={clearConnection}>清除本机配置</button>
            </section>

            <section className="app-card flex flex-col gap-3 p-4">
                <div className="flex items-center gap-2"><Clock3 size={18} /><h3 className="font-semibold">自动备份计划</h3></div>
                <label className="flex items-center justify-between gap-3 ts-13"><span>启用自动备份</span><input type="checkbox" checked={schedule.enabled} disabled={busy || schedule.intervalHours === 0} onChange={event => saveSchedule({ ...schedule, enabled: event.target.checked })} /></label>
                <label className="flex flex-col gap-1 ts-12"><span>备份频率</span><select className="ui-input" value={schedule.intervalHours} onChange={event => saveSchedule({ ...schedule, intervalHours: Number(event.target.value), enabled: Number(event.target.value) > 0 && schedule.enabled })}>{INTERVALS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                <div className="text-xs opacity-65">上次成功备份：{formatDate(schedule.lastSuccess)}</div>
                <p className="text-xs opacity-60">自动备份在 Float 打开期间检查；关闭页面时不会后台运行，重新打开或切回页面后会检查是否逾期并补做。</p>
                <button type="button" className="ui-btn ui-btn-primary" disabled={busy} onClick={() => void runBackup(false)}><UploadCloud size={16} />{busy ? "备份处理中…" : "立即备份"}</button>
                {progress && <div className="flex flex-col gap-2"><div className="flex justify-between text-xs"><span>{progress.detail}</span><span>{Math.round(progress.percent)}%</span></div><div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--c-surface-2)" }}><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, progress.percent))}%`, background: "var(--c-accent)" }} /></div><div className="text-xs opacity-60">已上传 {formatBytes(progress.uploadedBytes)}{progress.totalBytes ? ` / 数据总量 ${formatBytes(progress.totalBytes)}` : ""}</div></div>}
                {status && <div className="flex items-start gap-2 rounded-xl p-3 text-xs" style={{ background: status.kind === "success" ? "color-mix(in srgb, var(--c-success, #16a34a) 10%, transparent)" : "color-mix(in srgb, var(--c-danger, #dc2626) 10%, transparent)" }}>{status.kind === "success" ? <CheckCircle2 size={17} className="shrink-0" /> : <CircleAlert size={17} className="shrink-0" />}<div className="min-w-0"><div className="font-semibold">{status.message}</div>{status.detail && <div className="mt-1 opacity-75">{status.detail}</div>}</div></div>}
            </section>

            <section className="app-card flex flex-col gap-3 p-4">
                <div className="flex items-center justify-between"><h3 className="font-semibold">云端备份历史</h3><button type="button" className="ui-btn ui-btn-outline" disabled={historyBusy || busy} onClick={() => void refreshHistory()}>{historyBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}刷新</button></div>
                {history.length === 0 ? <p className="ts-12 opacity-60">尚未读取备份记录。连接成功后点击刷新。</p> : history.map(item => <div key={item.path} className="flex items-center gap-3 border-t pt-3" style={{ borderColor: "var(--c-border)" }}><div className="min-w-0 flex-1"><div className="text-sm font-medium">{formatDate(item.manifest.createdAt)}</div><div className="ts-12 opacity-60">{item.manifest.totalRecords.toLocaleString()} 条记录 · {formatBytes(item.manifest.totalBytes)}</div></div><button type="button" className="ui-btn ui-btn-outline" disabled={busy} onClick={() => void restore(item)}>恢复</button></div>)}
            </section>
            <section className="app-card p-4"><p className="ts-12 opacity-65">备份内容会先压缩再加密，GitHub 仓库只保存密文。恢复时必须使用创建备份时的相同密码。旧版未加密备份不会显示在新历史列表中；确认新加密备份可正常恢复后，再清理旧文件。</p></section>
        </div>
    );
}
