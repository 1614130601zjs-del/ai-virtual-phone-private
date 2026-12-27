"use client";

import { AvatarFrameWorkshop } from "@/components/chat/avatar-frame-workshop";

type Props = {
  initialSession?: unknown;
  onClose: () => void;
};

/** 独立的头像框制作应用：只负责制作和收藏，不在工坊里绑定角色。 */
export function AvatarFrameApp({ onClose }: Props) {
  return (
    <div className="absolute inset-0 z-[100] flex flex-col bg-[var(--c-page-bg)]">
      <AvatarFrameWorkshop onClose={onClose} embedded />
    </div>
  );
}
