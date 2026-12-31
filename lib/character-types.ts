export type CharacterAccount = {
  id: string;
  name: string;
  avatar: string | null;
  persona: string;
  personality?: string;
  /** 小号资料，仅作为该账号对外展示的身份信息。 */
  profile?: string;
  /** 是否主动展开到聊天主页；身份仍然是小号。 */
  isExpandedOnHome?: boolean;
  createdAt: string;
};

export type Character = {
  id: string;
  name: string;
  avatar: string | null; // data URL 或外部 URL
  persona: string;       // 人设
  briefPersona?: string; // 简量版人设：注入到同世界有关系角色的「角色关系」marker，供对方了解 TA（防 OOC）
  briefPersonaUpdatedAt?: string; // 简介生成时间；早于 updatedAt 时编辑器提示「设定已更新，建议重新生成」
  wechatID?: string;     // 手机号格式的微信号
  personality?: string;    // 角色性格
  /** 酒馆角色卡导入的全部开场白；第 0 条对应 first_mes，其余为 alternate_greetings。 */
  greetings?: string[];
  /** 角色关联的小号身份；主号仍使用 Character 本身。 */
  alternateAccounts?: CharacterAccount[];
  timeZone?: string;       // IANA 时区，例如 America/New_York；空值表示跟随系统时间
  tags?: string[];
  createdAt: string;
  updatedAt: string;

  // 画布坐标与渲染属性
  canvasX?: number;
  canvasY?: number;
  canvasRot?: number;
  canvasZIndex?: number;
  polaroidStyle?: number; // 用户选择的拍立得样式索引
  polaroidSize?: "random" | "small" | "medium" | "large";
  polaroidImageX?: number;
  polaroidImageY?: number;
  polaroidImageZoom?: number;
};

export type CanvasBgItem = {
  id: string;
  type: 'a4' | 'yellow-note' | 'blue-note' | 'torn' | 'grid' | 'scrap';
  x: number;
  y: number;
  rot: number;
  zIndex: number;
  worldId?: string; // 所属世界画布；缺省 = 默认世界（存量数据零迁移）
};
