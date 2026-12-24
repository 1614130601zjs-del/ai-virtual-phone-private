/**
 * Float × SillyTavern bridge protocol.
 *
 * The envelope deliberately keeps rawPayload and unknown extension fields.
 * Normalized fields are additive conveniences; they never replace source data.
 */

export const FLOAT_ST_BRIDGE_PROTOCOL = "float-sillytavern-bridge";
export const FLOAT_ST_BRIDGE_VERSION = 1 as const;

export type StBridgeCapability =
  | "characters.read"
  | "characters.watch"
  | "worldbooks.read"
  | "regex.read"
  | "variables.read"
  | "chat.read"
  | "chat.watch"
  | "assets.read";

export type StBridgeDevice = {
  id: string;
  name: string;
  sillyTavernVersion?: string;
  extensionVersion: string;
  capabilities: StBridgeCapability[];
};

export type StBridgePairRequest = {
  protocol: typeof FLOAT_ST_BRIDGE_PROTOCOL;
  protocolVersion: typeof FLOAT_ST_BRIDGE_VERSION;
  action: "pair.request";
  pairingCode: string;
  device: StBridgeDevice;
};

export type StBridgePairResponse = {
  ok: boolean;
  connectionId?: string;
  accessToken?: string;
  expiresAt?: string;
  grantedCapabilities?: StBridgeCapability[];
  error?: { code: string; message: string };
};

export type StBridgeSourceRef = {
  source: "sillytavern";
  sourceId: string;
  sourceUpdatedAt?: string;
  sourceHash?: string;
};

export type StBridgeRawRecord<TKind extends string = string> = {
  kind: TKind;
  sourceRef: StBridgeSourceRef;
  /** Original source object, preserved without lossy normalization. */
  rawPayload: Record<string, unknown>;
  /** Optional Float-friendly preview; rawPayload remains authoritative. */
  normalized?: Record<string, unknown>;
  /** Unknown extension namespaces and fields must survive round-trips. */
  extensions?: Record<string, unknown>;
  importedAt?: string;
};

export type StBridgeCharacter = StBridgeRawRecord<"character"> & {
  normalized?: {
    name?: string;
    description?: string;
    personality?: string;
    scenario?: string;
    firstMessage?: string;
    alternateGreetings?: string[];
    tags?: string[];
    avatar?: { mimeType?: string; data?: string; sourceUrl?: string };
  };
  relations?: {
    worldBookIds?: string[];
    regexIds?: string[];
    assetIds?: string[];
  };
};

export type StBridgeWorldBook = StBridgeRawRecord<"worldbook"> & {
  normalized?: {
    name?: string;
    entries?: Array<Record<string, unknown>>;
  };
};

export type StBridgeRegexSet = StBridgeRawRecord<"regex"> & {
  normalized?: {
    name?: string;
    scripts?: Array<Record<string, unknown>>;
  };
};

export type StBridgeVariableSnapshot = StBridgeRawRecord<"variables"> & {
  normalized?: {
    scope?: "global" | "character" | "chat" | "unknown";
    values?: Record<string, unknown>;
  };
};

export type StBridgeChatMessage = {
  sourceId: string;
  index: number;
  role: "user" | "assistant" | "system" | "unknown";
  name?: string;
  message: string;
  timestamp?: string;
  rawPayload: Record<string, unknown>;
  extensions?: Record<string, unknown>;
};

export type StBridgeChat = StBridgeRawRecord<"chat"> & {
  normalized?: {
    characterSourceId?: string;
    title?: string;
    messages?: StBridgeChatMessage[];
    messageCount?: number;
  };
  cursor?: string;
};

export type StBridgeSyncRequest = {
  protocol: typeof FLOAT_ST_BRIDGE_PROTOCOL;
  protocolVersion: typeof FLOAT_ST_BRIDGE_VERSION;
  action: "sync.push";
  connectionId: string;
  cursor?: string;
  records: Array<
    | StBridgeCharacter
    | StBridgeWorldBook
    | StBridgeRegexSet
    | StBridgeVariableSnapshot
    | StBridgeChat
  >;
};

export type StBridgeSyncResponse = {
  ok: boolean;
  accepted: number;
  rejected: Array<{ sourceId: string; code: string; message: string }>;
  nextCursor?: string;
  serverTime: string;
};

export type StBridgeImportStatus =
  | "raw_received"
  | "partially_adapted"
  | "adapted"
  | "needs_review"
  | "failed";

export type StBridgeCompatibilityReport = {
  sourceId: string;
  kind: StBridgeRawRecord["kind"];
  status: StBridgeImportStatus;
  supportedFeatures: string[];
  pendingFeatures: string[];
  warnings: string[];
};
