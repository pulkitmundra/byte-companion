"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  emitByteControl,
  emitByteReaction,
  getByteEnabled,
  resolveEventNames,
  resolveStorageKeys,
} from "./events";
import { byteSound, persistByteSoundMuted } from "./sound";
import type {
  ByteEventNames,
  ByteReactionAction,
  ByteReactionDetail,
  ByteStorageKeys,
  ByteVisibilityDetail,
} from "./types";

export interface UseByteOptions {
  /** Must match custom eventNames passed to <ByteCompanion />, if overridden */
  eventNames?: Partial<ByteEventNames>;
  /** Must match custom storageKeys passed to <ByteCompanion />, if overridden */
  storageKeys?: Partial<ByteStorageKeys>;
}

export interface UseByteSayOptions {
  action?: ByteReactionAction;
  duration?: number;
  sourceEl?: Element | null;
}

export interface UseByteReturn {
  /** Current visibility state reported by ByteCompanion */
  enabled: boolean;
  /** Speak a message while Byte is awake (optional action and duration) */
  say: (bubble: string, opts?: UseByteSayOptions) => void;
  /** Perform a reaction action with an optional speech bubble */
  perform: (action: ByteReactionAction, bubble?: string, duration?: number) => void;
  /** Dispatch a raw ByteReactionDetail event */
  react: (detail: ByteReactionDetail) => void;
  /** Trigger a random interactive trick (also wakes Byte if sleeping) */
  trick: () => void;
  /** Put Byte into focus sleep on top of the dock */
  sleep: () => void;
  /** Wake Byte from sleep or hidden state */
  wake: () => void;
  /** Hide Byte and persist hidden state */
  hide: () => void;
  /** Restore Byte from hidden state and persist visibility */
  show: () => void;
  /** Explicitly mute or unmute synthesized SFX */
  setMuted: (muted: boolean) => void;
  /** Toggle synthesized SFX mute and return the new muted state */
  toggleMute: () => boolean;
}

/**
 * Ergonomic React hook for controlling a mounted <ByteCompanion /> from
 * anywhere in your app (form submits, copy buttons, 404 pages, theme toggles).
 */
export function useByte(options?: UseByteOptions): UseByteReturn {
  const eventOverrides = options?.eventNames;
  const storageOverrides = options?.storageKeys;
  const events = useMemo(() => resolveEventNames(eventOverrides), [eventOverrides]);
  const storage = useMemo(() => resolveStorageKeys(storageOverrides), [storageOverrides]);
  const [enabled, setEnabled] = useState<boolean>(() => getByteEnabled());

  useEffect(() => {
    if (typeof window === "undefined") return;
    setEnabled(getByteEnabled());
    const onVisibility = (evt: Event) => {
      const detail = (evt as CustomEvent<ByteVisibilityDetail>).detail;
      if (detail && typeof detail.enabled === "boolean") {
        setEnabled(detail.enabled);
      }
    };
    window.addEventListener(events.visibility, onVisibility);
    return () => window.removeEventListener(events.visibility, onVisibility);
  }, [events.visibility]);

  const react = useCallback(
    (detail: ByteReactionDetail) => emitByteReaction(detail, events.reaction),
    [events.reaction]
  );

  const say = useCallback(
    (bubble: string, opts?: UseByteSayOptions) =>
      emitByteReaction(
        {
          action: opts?.action ?? "wave",
          bubble,
          duration: opts?.duration,
          sourceEl: opts?.sourceEl,
        },
        events.reaction
      ),
    [events.reaction]
  );

  const perform = useCallback(
    (action: ByteReactionAction, bubble = "", duration?: number) =>
      emitByteReaction({ action, bubble, duration }, events.reaction),
    [events.reaction]
  );

  const trick = useCallback(() => emitByteControl("trick", events.control), [events.control]);
  const sleep = useCallback(() => emitByteControl("sleep", events.control), [events.control]);
  const wake = useCallback(() => emitByteControl("wake", events.control), [events.control]);
  const hide = useCallback(() => emitByteControl("hide", events.control), [events.control]);
  const show = useCallback(() => emitByteControl("show", events.control), [events.control]);

  const setMuted = useCallback(
    (muted: boolean) => {
      byteSound.configure({ mutedStorageKey: storage.muted });
      byteSound.setMuted(muted);
      persistByteSoundMuted(muted, storage.muted);
    },
    [storage.muted]
  );

  const toggleMute = useCallback((): boolean => {
    byteSound.configure({ mutedStorageKey: storage.muted });
    const next = !byteSound.getMuted();
    byteSound.setMuted(next);
    persistByteSoundMuted(next, storage.muted);
    return next;
  }, [storage.muted]);

  return {
    enabled,
    say,
    perform,
    react,
    trick,
    sleep,
    wake,
    hide,
    show,
    setMuted,
    toggleMute,
  };
}
