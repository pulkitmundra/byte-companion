export { ByteCompanion } from "./ByteCompanion";
export { ByteCompanion as default } from "./ByteCompanion";

export type {
  ByteAction,
  ByteCompanionProps,
  ByteContextMatch,
  ByteContextResolution,
  ByteContextRule,
  ByteControlCommand,
  ByteControlDetail,
  ByteConveyorState,
  ByteEventNames,
  ByteGuideConfig,
  ByteGuideLink,
  ByteGuideSummaryItem,
  ByteLandingPerchConfig,
  ByteLedgeEdge,
  ByteModalBackDismiss,
  BytePlantType,
  ByteReactionAction,
  ByteReactionDetail,
  ByteStorageKeys,
  ByteSystemMessages,
  ByteTourConfig,
  ByteTourStep,
  ByteTranslucencyDetail,
  ByteTrickSpec,
  ByteVisibilityDetail,
} from "./types";

export { createConveyorState } from "./conveyor";

export {
  DEFAULT_ATTRIBUTION_URL,
  DEFAULT_CONTEXT_RULES,
  DEFAULT_EXCLUDE_SELECTOR,
  DEFAULT_FALLBACK_RULE,
  DEFAULT_PLATFORM_SELECTOR,
  DEFAULT_SEMANTIC_PLATFORM_SELECTOR,
  DEFAULT_SYSTEM_MESSAGES,
  mergeSystemMessages,
} from "./defaults";

export {
  buildEffectivePlatformSelector,
  hasCardVisualStyle,
  isElementClippedOrHidden,
  isExplicitLedge,
  isLikelyFixedOrSticky,
  isValidLedgeElement,
  parseByteAction,
  resolvePlatformContext,
} from "./contextMatcher";

export {
  DEFAULT_EVENT_NAMES,
  DEFAULT_STORAGE_KEYS,
  emitByteControl,
  emitByteMounted,
  emitByteReaction,
  emitByteTranslucency,
  emitByteVisibility,
  getByteEnabled,
  isBytePersistedHidden,
  persistByteHidden,
  resolveEventNames,
  resolveStorageKeys,
} from "./events";

export {
  useByte,
  type UseByteOptions,
  type UseByteReturn,
  type UseByteSayOptions,
} from "./useByte";

export {
  BYTE_SOUND_MUTED_STORAGE_KEY,
  ByteSoundEngine,
  byteSound,
  createByteSoundEngine,
  isByteSoundMuted,
  persistByteSoundMuted,
  type BytePropSoundType,
  type ByteTapSoundKind,
} from "./sound";
