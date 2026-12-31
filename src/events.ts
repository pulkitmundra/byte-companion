import type {
  ByteControlCommand,
  ByteControlDetail,
  ByteEventNames,
  ByteReactionDetail,
  ByteStorageKeys,
  ByteTranslucencyDetail,
  ByteVisibilityDetail,
} from "./types";

export const DEFAULT_EVENT_NAMES: ByteEventNames = {
  reaction: "byte-companion:reaction",
  translucency: "byte-companion:translucency",
  visibility: "byte-companion:visibility",
  control: "byte-companion:control",
  introDone: "byte-companion:intro-done",
  mounted: "byte-companion:mounted",
  portraitDip: "byte-companion:portrait-dip",
};

export const DEFAULT_STORAGE_KEYS: ByteStorageKeys = {
  hidden: "byte-companion:hidden",
  muted: "byte-companion:muted",
  introSeen: "byte-companion:intro-seen",
};

let currentByteEnabled = true;

export function getByteEnabled(): boolean {
  return currentByteEnabled;
}

export function resolveEventNames(overrides?: Partial<ByteEventNames>): ByteEventNames {
  return {
    ...DEFAULT_EVENT_NAMES,
    ...overrides,
  };
}

export function resolveStorageKeys(overrides?: Partial<ByteStorageKeys>): ByteStorageKeys {
  return {
    ...DEFAULT_STORAGE_KEYS,
    ...overrides,
  };
}

export function isBytePersistedHidden(key: string = DEFAULT_STORAGE_KEYS.hidden): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function persistByteHidden(
  hidden: boolean,
  key: string = DEFAULT_STORAGE_KEYS.hidden
): void {
  if (typeof window === "undefined") return;
  try {
    if (hidden) {
      window.localStorage.setItem(key, "1");
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function emitByteReaction(
  detail: ByteReactionDetail,
  eventName: string = DEFAULT_EVENT_NAMES.reaction
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ByteReactionDetail>(eventName, { detail }));
}

export function emitByteTranslucency(
  detail: ByteTranslucencyDetail,
  eventName: string = DEFAULT_EVENT_NAMES.translucency
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ByteTranslucencyDetail>(eventName, { detail }));
}

export function emitByteVisibility(
  enabled: boolean,
  eventName: string = DEFAULT_EVENT_NAMES.visibility
): void {
  currentByteEnabled = enabled;
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ByteVisibilityDetail>(eventName, { detail: { enabled } })
  );
}

export function emitByteControl(
  command: ByteControlCommand,
  eventName: string = DEFAULT_EVENT_NAMES.control
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ByteControlDetail>(eventName, { detail: { command } })
  );
}

export function emitByteMounted(eventName: string = DEFAULT_EVENT_NAMES.mounted): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(eventName));
}
