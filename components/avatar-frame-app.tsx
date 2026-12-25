"use client";

import { useEffect, useState } from "react";
import { AvatarFrameWorkshop } from "@/components/chat/avatar-frame-workshop";
import { loadChatSessions, type ChatSession } from "@/lib/chat-storage";

type Props = {
  initialSession?: ChatSession | null;
  onClose: () => void;
};

export function AvatarFrameApp({ initialSession, onClose }: Props) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState(initialSession?.id ?? "");

  useEffect(() => {
    const available = loadChatSessions();
    setSessions(available);
    setSessionId(current => {
      if (current && available.some(item => item.id === current)) return current;
      return initialSession?.id && available.some(item => item.id === initialSession.id)
        ? initialSession.id
        : available[0]?.id ?? "";
    });
  }, [initialSession?.id]);

  const session = sessions.find(item => item.id === sessionId) ?? null;

  if (!session) {
    return (
      <div className="absolute inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-[var(--c-page-bg)] px-6 text-center">
        <div className="text-base font-semibold text-[var(--c-text-primary)]">头像框工坊</div>
        <p className="text-sm text-[var(--c-text-secondary)]">先创建或打开一个聊天会话，再进入头像框工坊。</p>
        <button type="button" className="rounded-full px-5 py-2 text-sm" style={{ background: "var(--c-card-bg)", color: "var(--c-text-primary)" }} onClick={onClose}>返回桌面</button>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-[100] flex flex-col bg-[var(--c-page-bg)]">
      {sessions.length > 1 && (
        <div className="relative z-[120] flex shrink-0 justify-end px-4 pt-3 pointer-events-none">
          <select
            aria-label="选择聊天会话"
            value={sessionId}
            onChange={event => setSessionId(event.target.value)}
            className="pointer-events-auto max-w-[65%] rounded-full border px-3 py-1.5 text-xs"
            style={{ background: "var(--c-card-bg)", color: "var(--c-text-primary)", borderColor: "var(--c-border)" }}
          >
            {sessions.map(item => (
              <option key={item.id} value={item.id}>{item.isGroup ? item.groupName || "群聊" : item.alias || item.contactId}</option>
            ))}
          </select>
        </div>
      )}
      <AvatarFrameWorkshop key={session.id} session={session} onClose={onClose} embedded />
    </div>
  );
}
