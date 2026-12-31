"use client";

import React, { useEffect, useId, useMemo, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Sparkles,
  EyeOff,
  Play,
  Moon,
  MessageSquare,
  FlaskConical,
  BookOpen,
  Send,
  X,
  Volume2,
  VolumeX,
} from "./icons";
import type {
  ByteAction as CompanionAction,
  ByteCompanionProps,
  ByteControlDetail,
  ByteConveyorState,
  ByteGuideLink,
  ByteLedgeEdge as LedgeEdge,
  BytePlantType as PlantType,
  ByteReactionDetail,
  ByteTourStep,
  ByteTranslucencyDetail,
} from "./types";
import {
  DEFAULT_ATTRIBUTION_URL,
  DEFAULT_CONTEXT_RULES,
  DEFAULT_EXCLUDE_SELECTOR,
  DEFAULT_FALLBACK_RULE,
  DEFAULT_SEMANTIC_PLATFORM_SELECTOR,
  mergeSystemMessages,
} from "./defaults";
import {
  buildEffectivePlatformSelector,
  hasCardVisualStyle,
  isElementClippedOrHidden,
  isExplicitLedge,
  isLikelyFixedOrSticky,
  isValidLedgeElement,
  resolvePlatformContext,
} from "./contextMatcher";
import {
  emitByteMounted as emitDefaultMounted,
  emitByteVisibility as emitDefaultVisibility,
  isBytePersistedHidden as readDefaultPersistedHidden,
  persistByteHidden,
  resolveEventNames,
  resolveStorageKeys,
} from "./events";
import {
  byteSound,
  isByteSoundMuted,
  persistByteSoundMuted,
} from "./sound";
import {
  isBotUserAgent,
  prefersReducedMotion,
  sanitizeSvgIdPrefix,
} from "./utils";

type BubbleTag = "belt_too_fast" | "belt_active" | null;

const EMPTY_CONVEYOR: ByteConveyorState = {
  element: null,
  beltVx: 0,
  screenTravelPx: 0,
  trackWidth: 0,
  isDragging: false,
  isInertia: false,
  pointerType: "mouse",
  lastUpdated: 0,
};

function renderGuideLinkIcon(icon: ByteGuideLink["icon"]) {
  if (!icon) return null;
  if (icon === "sparkles") return <Sparkles className="bc-ic-14 bc-ic-accent" aria-hidden="true" />;
  if (icon === "flask") return <FlaskConical className="bc-ic-14 bc-ic-emerald" aria-hidden="true" />;
  if (icon === "book") return <BookOpen className="bc-ic-14 bc-ic-sky" aria-hidden="true" />;
  if (icon === "send") return <Send className="bc-ic-14" aria-hidden="true" />;
  return icon;
}

interface PlantedProp {
  id: number;
  element: Element;
  edge: LedgeEdge;
  offsetRatio: number;
  type: PlantType;
  falling?: boolean;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  rot?: number;
  vrot?: number;
  originElement?: Element | null;
  bounceCount?: number;
  fetchable?: boolean;
  settledAt?: number;
}

interface PlatformInfo {
  element: Element;
  edge: LedgeEdge;
  left: number;
  right: number;
  top: number;
  context: string;
}

interface JetExhaustPuff {
  x: number;
  y: number;
  vy: number;
  age: number;
  maxAge: number;
}

interface DiscreteUIState {
  action: CompanionAction;
  focusSleep: boolean;
  isBatman: boolean;
  usingHoverboard: boolean;
  bubble: string | null;
  bubbleAlign: "center" | "left" | "right";
  bubbleBelow: boolean;
  isBlinking: boolean;
  plantedList: Array<{ id: number; type: PlantType; fetchable?: boolean }>;
}

const MAX_LADDER_RUNGS = 32;
const MAX_JET_PUFFS = 10;
const MAX_AIM_DOTS = 4;



function getSafeBounds(vh: number, isMobile: boolean) {
  const minSafeTopY = 104;
  const maxSafeBottomY = vh - (isMobile ? 42 : 28);
  return { minSafeTopY, maxSafeBottomY };
}

function resolveDockBottomOffsets(
  offset?: ByteCompanionProps["dockOffsetBottom"]
): { mobile: number; desktop: number } {
  if (typeof offset === "number" && Number.isFinite(offset)) {
    const px = Math.max(0, offset);
    return { mobile: px, desktop: px };
  }
  const obj = typeof offset === "object" && offset !== null ? offset : null;
  return {
    mobile:
      obj && typeof obj.mobile === "number" && Number.isFinite(obj.mobile)
        ? Math.max(0, obj.mobile)
        : 16,
    desktop:
      obj && typeof obj.desktop === "number" && Number.isFinite(obj.desktop)
        ? Math.max(0, obj.desktop)
        : 20,
  };
}

// Where Byte naps: right on top of the dock button/pill
function getSleepPerch(
  vw: number,
  vh: number,
  compact = true,
  dockPosition: "bottom-left" | "bottom-right" = "bottom-left",
  dockBottomPx?: number
) {
  const isMobile = vw < 640;
  const xOffset = compact ? (isMobile ? 36 : 40) : isMobile ? 36 : 56;
  const bottom =
    typeof dockBottomPx === "number" && Number.isFinite(dockBottomPx)
      ? dockBottomPx
      : isMobile
        ? 16
        : 20;
  const dockHeight = compact ? 40 : isMobile ? 40 : 32;
  const yOffset = bottom + dockHeight;
  return {
    x: dockPosition === "bottom-right" ? vw - xOffset : xOffset,
    y: vh - yOffset,
  };
}

function pickBestPlatform(
  platforms: PlatformInfo[],
  idealY: number,
  minY: number,
  maxY: number,
  excludeEl?: Element | null,
  excludeEdge?: LedgeEdge
): PlatformInfo | null {
  if (platforms.length === 0) return null;
  const withoutCurrentInBand = platforms.filter(
    (p) =>
      p.top >= minY &&
      p.top <= maxY &&
      (p.element !== excludeEl || p.edge !== excludeEdge)
  );
  const inBand =
    withoutCurrentInBand.length > 0
      ? withoutCurrentInBand
      : platforms.filter((p) => p.top >= minY && p.top <= maxY);
  const withoutCurrentAny = platforms.filter(
    (p) => p.element !== excludeEl || p.edge !== excludeEdge
  );
  const pool =
    inBand.length > 0
      ? inBand
      : withoutCurrentAny.length > 0
        ? withoutCurrentAny
        : platforms;

  let best = pool[0];
  let bestDist = Math.abs(best.top - idealY);
  for (let i = 1; i < pool.length; i++) {
    const dist = Math.abs(pool[i].top - idealY);
    if (dist < bestDist) {
      best = pool[i];
      bestDist = dist;
    }
  }
  return best;
}



function chooseUpwardClimbMode(
  canDropVerticalLadder: boolean,
  fastScroll: boolean
): "jetpack" | "ladder" | "batman_grapple" {
  const roll = Math.random();
  if (canDropVerticalLadder && roll < 0.28) {
    return "ladder";
  }
  if (fastScroll && roll > 0.62) {
    return "batman_grapple";
  }
  if (roll < 0.75) {
    return "jetpack";
  }
  return "batman_grapple";
}

export function ByteCompanion(props: ByteCompanionProps) {
  const {
    name = "Byte",
    pathname: pathnameProp,
    onNavigate,
    platformSelector: customPlatformSelector,
    excludeSelector: customExcludeSelector,
    conveyor: conveyorProp = null,
    quietRoutes,
    contexts: contextRules = DEFAULT_CONTEXT_RULES,
    fallbackMessages = DEFAULT_FALLBACK_RULE,
    tour,
    guide,
    messages: messageOverrides,
    landingPerch,
    eventNames: eventNameOverrides,
    storageKeys: storageKeyOverrides,
    dockPosition = "bottom-left",
    dockMode = "compact",
    autoDetectLedges = true,
    theme = "auto",
    accentColor,
    scale = 1,
    dockOffsetBottom,
    portal = false,
    showAttribution = true,
    attributionUrl = DEFAULT_ATTRIBUTION_URL,
    defaultMuted = false,
    skipOnBots = false,
    modalBackDismiss,
    onMounted,
    onVisibilityChange,
    onTourActiveChange,
    hasIntroPlayed,
    isIntroHandedOff,
    getPersistedHidden,
    className = "",
  } = props;

  const [browserPathname, setBrowserPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/"
  );
  useEffect(() => {
    if (pathnameProp !== undefined || typeof window === "undefined") return;
    const sync = () => setBrowserPathname(window.location.pathname);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [pathnameProp]);

  const pathname = pathnameProp ?? browserPathname;
  const effectivePlatformSelector = useMemo(
    () => buildEffectivePlatformSelector(customPlatformSelector),
    [customPlatformSelector]
  );
  const effectiveExcludeSelector = customExcludeSelector
    ? `${DEFAULT_EXCLUDE_SELECTOR}, ${customExcludeSelector}`
    : DEFAULT_EXCLUDE_SELECTOR;
  const resolvedEvents = useMemo(
    () => resolveEventNames(eventNameOverrides),
    [eventNameOverrides]
  );
  const resolvedStorage = useMemo(
    () => resolveStorageKeys(storageKeyOverrides),
    [storageKeyOverrides]
  );
  const msgs = useMemo(
    () => mergeSystemMessages(messageOverrides),
    [messageOverrides]
  );
  const tourSteps: ByteTourStep[] = tour?.steps ?? [];
  const tourDwellMs = tour?.dwellMs ?? 2750;
  const tourHomePath = tour?.homePath ?? "/";
  const hasGuideOrTour = Boolean(
    tourSteps.length > 0 ||
      guide?.summary ||
      (guide?.links && guide.links.length > 0)
  );
  const rawSvgId = useId();
  const svgPrefix = useMemo(() => sanitizeSvgIdPrefix(rawSvgId), [rawSvgId]);
  const gradId = (base: string) => `${svgPrefix}-${base}`;

  const marqueeConveyorState = conveyorProp ?? EMPTY_CONVEYOR;
  const hasConveyor = Boolean(conveyorProp);

  const navigate = useCallback(
    (href: string, opts?: { replace?: boolean }) => {
      if (onNavigate) {
        onNavigate(href, opts);
        return;
      }
      if (typeof window === "undefined") return;
      if (opts?.replace) {
        window.location.replace(href);
      } else {
        window.location.assign(href);
      }
    },
    [onNavigate]
  );

  const isQuietRoute = useCallback(
    (path: string): boolean => {
      if (!quietRoutes) return false;
      if (typeof quietRoutes === "function") return quietRoutes(path);
      return quietRoutes.some((entry) =>
        entry.endsWith("/") ? path.startsWith(entry) : path === entry || path.startsWith(`${entry}/`)
      );
    },
    [quietRoutes]
  );

  const propsRef = useRef({
    name,
    pathname,
    effectivePlatformSelector,
    effectiveExcludeSelector,
    contextRules,
    fallbackMessages,
    msgs,
    landingPerch,
    resolvedEvents,
    resolvedStorage,
    tour,
    tourSteps,
    tourDwellMs,
    tourHomePath,
    defaultMuted,
    skipOnBots,
    hasConveyor,
    dockPosition,
    dockMode,
    autoDetectLedges,
    dockBottomOffsets: resolveDockBottomOffsets(dockOffsetBottom),
    onMounted,
    onVisibilityChange,
    onTourActiveChange,
    hasIntroPlayed,
    isIntroHandedOff,
    getPersistedHidden,
    isQuietRoute,
  });
  const dockBottomOffsets = useMemo(
    () => resolveDockBottomOffsets(dockOffsetBottom),
    [dockOffsetBottom]
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  propsRef.current = {
    name,
    pathname,
    effectivePlatformSelector,
    effectiveExcludeSelector,
    contextRules,
    fallbackMessages,
    msgs,
    landingPerch,
    resolvedEvents,
    resolvedStorage,
    tour,
    tourSteps,
    tourDwellMs,
    tourHomePath,
    defaultMuted,
    skipOnBots,
    hasConveyor,
    dockPosition,
    dockMode,
    autoDetectLedges,
    dockBottomOffsets,
    onMounted,
    onVisibilityChange,
    onTourActiveChange,
    hasIntroPlayed,
    isIntroHandedOff,
    getPersistedHidden,
    isQuietRoute,
  };

  const computeSleepPerch = useCallback((vw: number, vh: number) => {
    const p = propsRef.current;
    const isMobile = vw < 640;
    const isCompact =
      p.dockMode === "compact" || (p.dockMode === "auto" && isMobile);
    const bottomPx = isMobile
      ? p.dockBottomOffsets.mobile
      : p.dockBottomOffsets.desktop;
    return getSleepPerch(vw, vh, isCompact, p.dockPosition, bottomPx);
  }, []);

  const notifyMounted = useCallback(() => {
    const p = propsRef.current;
    if (p.onMounted) p.onMounted();
    else emitDefaultMounted(p.resolvedEvents.mounted);
  }, []);

  const notifyVisibility = useCallback((nextEnabled: boolean) => {
    const p = propsRef.current;
    if (p.onVisibilityChange) p.onVisibilityChange(nextEnabled);
    else emitDefaultVisibility(nextEnabled, p.resolvedEvents.visibility);
  }, []);

  const detectPlatformContext = useCallback((el: Element): string => {
    const p = propsRef.current;
    return resolvePlatformContext(el, p.contextRules, p.pathname).contextId;
  }, []);

  const [enabled, setEnabled] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [stageVisible, setStageVisible] = useState<boolean>(() =>
    isIntroHandedOff ? isIntroHandedOff() : false
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [showPitch, setShowPitch] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [compactDock, setCompactDock] = useState(() => {
    if (dockMode === "compact") return true;
    if (dockMode === "expanded") return false;
    return (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 639px)").matches
    );
  });
  const [dockExpanded, setDockExpanded] = useState(false);
  const compactTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [soundMuted, setSoundMuted] = useState(false);

  const toggleByteSound = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      byteSound.configure({ mutedStorageKey: propsRef.current.resolvedStorage.muted });
      byteSound.setMuted(next);
      persistByteSoundMuted(next, propsRef.current.resolvedStorage.muted);
      if (!next) {
        byteSound.unlock();
        byteSound.playUnmuteConfirm();
      }
      return next;
    });
  }, []);
  const manualSleepRef = useRef(false);
  const autoReadingSleepRef = useRef(false);
  const tourActiveRef = useRef(false);
  const pendingTourRef = useRef(false);
  const tourInputGuardUntilRef = useRef(0);
  const tourChipRef = useRef<HTMLDivElement | null>(null);
  const tourNextBtnRef = useRef<HTMLButtonElement | null>(null);
  const focusTourHudOnStartRef = useRef(false);
  const flyToElementRef = useRef<
    | ((
        el: Element,
        bubble: string,
        landingAction?: CompanionAction,
        ratioOverride?: number
      ) => boolean)
    | null
  >(null);

  const [ui, setUi] = useState<DiscreteUIState>({
    action: "wave",
    focusSleep: false,
    isBatman: false,
    usingHoverboard: false,
    bubble: `Hey! I'm ${name} 👋`,
    bubbleAlign: "center",
    bubbleBelow: false,
    isBlinking: false,
    plantedList: [],
  });

  // Direct DOM refs for 60fps/120fps sub-pixel rendering
  const charWrapperRef = useRef<HTMLDivElement | null>(null);
  const charTransformGroupRef = useRef<SVGGElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const dustRef = useRef<HTMLDivElement | null>(null);
  const batarangRef = useRef<HTMLDivElement | null>(null);
  const planeRef = useRef<HTMLDivElement | null>(null);

  // 2.5D / 3D Parallax & Articulated Rig Refs
  const headGroupRef = useRef<SVGGElement | null>(null);
  const visorGroupRef = useRef<SVGGElement | null>(null);
  const eyesGroupRef = useRef<SVGGElement | null>(null);
  const torsoGroupRef = useRef<SVGGElement | null>(null);
  const capePathRef = useRef<SVGPathElement | null>(null);
  const leftFootRef = useRef<SVGRectElement | null>(null);
  const rightFootRef = useRef<SVGRectElement | null>(null);
  const leftHandRef = useRef<SVGCircleElement | null>(null);
  const rightHandRef = useRef<SVGCircleElement | null>(null);
  const ramenChopsticksRef = useRef<SVGGElement | null>(null);
  const ramenSteamRef = useRef<SVGPathElement | null>(null);
  const barbellGroupRef = useRef<SVGGElement | null>(null);
  const cameraGroupRef = useRef<SVGGElement | null>(null);
  const coffeeMugGroupRef = useRef<SVGGElement | null>(null);

  // Twin Plasma Jetpack Wing Thruster & World-Space Exhaust Trail Refs
  const jetFlameLeftRef = useRef<SVGGElement | null>(null);
  const jetFlameRightRef = useRef<SVGGElement | null>(null);
  const jetPuffRefs = useRef<Array<SVGCircleElement | null>>([]);

  // Grappling hook, ladder, & aim trajectory dots SVG refs
  const grappleGroupRef = useRef<SVGGElement | null>(null);
  const grappleLineRef = useRef<SVGLineElement | null>(null);
  const grappleHookPathRef = useRef<SVGPathElement | null>(null);
  const grappleSparkRef = useRef<SVGCircleElement | null>(null);
  const ladderGroupRef = useRef<SVGGElement | null>(null);
  const ladderRailLeftRef = useRef<SVGLineElement | null>(null);
  const ladderRailRightRef = useRef<SVGLineElement | null>(null);
  const ladderRungRefs = useRef<Array<SVGLineElement | null>>([]);
  const aimDotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const worldSvgRef = useRef<SVGSVGElement | null>(null);

  const plantedDomRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const cachedCardElementsRef = useRef<Element[]>([]);
  const lastCacheRefreshRef = useRef<number>(0);
  const ensureRafRef = useRef<(() => void) | null>(null);
  const invalidateRectCacheRef = useRef<(() => void) | null>(null);
  const pendingWakeRef = useRef<boolean>(false);
  const guidePopoverRef = useRef<HTMLDivElement | null>(null);
  const guideCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const guideTriggerRef = useRef<HTMLElement | null>(null);
  const controlPillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    notifyVisibility(enabled);
  }, [enabled, notifyVisibility]);

  // Smooth 180ms opacity fade-in when mounting without an active ByteIntroSplash handoff
  useEffect(() => {
    if (!enabled) {
      setStageVisible(false);
      return;
    }
    if (!mounted) return;
    const handedOff = propsRef.current.isIntroHandedOff
      ? propsRef.current.isIntroHandedOff()
      : false;
    if (handedOff || prefersReducedMotion()) {
      setStageVisible(true);
      return;
    }
    const raf = requestAnimationFrame(() => {
      setStageVisible(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [mounted, enabled]);

  // Signal active tour on <html> so BackToTop hides cleanly during guided tours
  useEffect(() => {
    const isTourRunning = enabled && tourStep !== null;
    if (isTourRunning) {
      document.documentElement.dataset.byteTour = "active";
    } else {
      delete document.documentElement.dataset.byteTour;
    }
    propsRef.current.onTourActiveChange?.(isTourRunning);
    return () => {
      delete document.documentElement.dataset.byteTour;
      propsRef.current.onTourActiveChange?.(false);
    };
  }, [enabled, tourStep]);

  const simRef = useRef<{
    x: number;
    y: number;
    ledgeY: number;
    vx: number;
    vy: number;
    skidVx: number;
    throwSpeed: number;
    bounceCount: number;
    dir: 1 | -1;
    facingScale: number;
    scaleX: number;
    scaleY: number;
    scaleYVel: number;
    tiltDeg: number;
    walkPhase: number;
    breathPhase: number;
    action: CompanionAction;
    focusSleep: boolean;
    usingHoverboard: boolean;
    justLanded: boolean;
    avoidHeaderAbove: boolean;
    lastMarqueeTravelPx: number | null;
    lastBeltVx: number;
    smoothBeltVx: number;
    beltWipeoutTimer: number;
    beltDropCooldown: number;
    beltStoppedNotified: boolean;
    nextJumpData: {
      el: Element;
      edge: LedgeEdge;
      ratio: number;
      tx: number;
      ty: number;
      mode: "jump" | "glide" | "jetpack" | "batman_grapple" | "ladder";
    } | null;
    actionTimer: number;
    actionDuration: number;
    isBatman: boolean;
    batmanTimer: number;
    bubble: string | null;
    bubbleTag: BubbleTag;
    bubbleTimer: number;
    blinkTimer: number;
    isBlinking: boolean;
    currentEl: Element | null;
    currentEdge: LedgeEdge;
    offsetRatio: number;
    targetEl: Element | null;
    targetEdge: LedgeEdge;
    targetRatio: number;
    startX: number;
    startY: number;
    targetX: number;
    targetY: number;
    lastScrollY: number;
    lastScrollTime: number;
    scrollDeltaAccum: number;
    mouseX: number;
    mouseY: number;
    lastMouseX: number;
    lastMouseY: number;
    pointerHistory: Array<{ x: number; y: number; t: number }>;
    pointerDown: boolean;
    activePointerId: number | null;
    pointerStartX: number;
    pointerStartY: number;
    lastUserActivity: number;
    plantCooldown: number;
    plantedProps: PlantedProp[];
    nextPlantId: number;
    dust: { x: number; y: number; timer: number; maxTimer: number } | null;
    jetPuffs: JetExhaustPuff[];
    jetPuffSpawnTimer: number;
    isTumbling: boolean;
    fetchingPropId: number | null;
    summonedFlight: boolean;
    tourLandingAction: CompanionAction | null;
    externalAlpha: number;
    externalAlphaSource: Element | null;
    airRescueNext: "grapple_hang" | "air_hover" | null;
    lastRescueMode: "grapple_hang" | "air_hover" | null;
    noLedgeElapsed: number;
    grappleAnchorX: number;
    grappleAnchorY: number;
    grappleRopeLen: number;
    grappleSwingAngle: number;
    grappleSwingVel: number;
    airHoverBaseY: number;
    airPlatformCheckTimer: number;
    interactionAudioUntil: number;
    propAudioUntil: number;
  }>({
    x: 240,
    y: 340,
    ledgeY: 340,
    vx: 0,
    vy: 0,
    skidVx: 0,
    throwSpeed: 0,
    bounceCount: 0,
    dir: 1,
    facingScale: 1,
    scaleX: 1,
    scaleY: 1,
    scaleYVel: 0,
    tiltDeg: 0,
    walkPhase: 0,
    breathPhase: 0,
    action: "wave",
    focusSleep: false,
    usingHoverboard: false,
    justLanded: true,
    avoidHeaderAbove: false,
    lastMarqueeTravelPx: null,
    lastBeltVx: 0,
    smoothBeltVx: 0,
    beltWipeoutTimer: 0,
    beltDropCooldown: 0,
    beltStoppedNotified: false,
    nextJumpData: null,
    actionTimer: 0,
    actionDuration: 2.4,
    isBatman: false,
    batmanTimer: 0,
    bubble: `Hey! I'm ${name} 👋`,
    bubbleTag: null,
    bubbleTimer: 3.5,
    blinkTimer: 2.8,
    isBlinking: false,
    currentEl: null,
    currentEdge: "top",
    offsetRatio: 0.52,
    targetEl: null,
    targetEdge: "top",
    targetRatio: 0.5,
    startX: 240,
    startY: 340,
    targetX: 240,
    targetY: 340,
    lastScrollY: 0,
    lastScrollTime: 0,
    scrollDeltaAccum: 0,
    mouseX: 500,
    mouseY: 300,
    lastMouseX: 500,
    lastMouseY: 300,
    pointerHistory: [],
    pointerDown: false,
    activePointerId: null,
    pointerStartX: 0,
    pointerStartY: 0,
    lastUserActivity: 0,
    plantCooldown: 6,
    plantedProps: [],
    nextPlantId: 1,
    dust: null,
    jetPuffs: [],
    jetPuffSpawnTimer: 0,
    isTumbling: false,
    fetchingPropId: null,
    summonedFlight: false,
    tourLandingAction: null as CompanionAction | null,
    externalAlpha: 1,
    externalAlphaSource: null,
    airRescueNext: null,
    lastRescueMode: null,
    noLedgeElapsed: 0,
    grappleAnchorX: 0,
    grappleAnchorY: 57,
    grappleRopeLen: 112,
    grappleSwingAngle: 0,
    grappleSwingVel: 0,
    airHoverBaseY: 280,
    airPlatformCheckTimer: 0,
    interactionAudioUntil: 0,
    propAudioUntil: 0,
  });

  const refreshCardCache = useCallback(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const p = propsRef.current;
    lastCacheRefreshRef.current = performance.now();

    const styleCache = new Map<Element, CSSStyleDeclaration>();
    const getStyle = (node: Element) => {
      let cached = styleCache.get(node);
      if (!cached) {
        cached = window.getComputedStyle(node);
        styleCache.set(node, cached);
      }
      return cached;
    };

    const rootEl = rootRef.current;
    const tier1 = Array.from(
      document.querySelectorAll(p.effectivePlatformSelector)
    ).filter(
      (el) =>
        (!rootEl || !rootEl.contains(el)) &&
        isValidLedgeElement(el, p.effectiveExcludeSelector)
    );

    const nonFooterTier1 = tier1.filter((el) => el.tagName !== "FOOTER").length;
    if (!p.autoDetectLedges || nonFooterTier1 >= 2) {
      cachedCardElementsRef.current = tier1;
      return;
    }

    const combined: Element[] = [...tier1];
    const seen = new Set<Element>(tier1);
    const tier1NonFooter = tier1.filter((el) => el.tagName !== "FOOTER");

    const addCandidate = (el: Element, allowCardLinks: boolean) => {
      if (seen.has(el)) return false;
      if (rootEl && rootEl.contains(el)) return false;
      if (tier1NonFooter.some((t1) => t1.contains(el))) return false;
      if (
        !isValidLedgeElement(el, p.effectiveExcludeSelector, {
          allowCardLinks,
        })
      ) {
        return false;
      }
      if (!isExplicitLedge(el) && isLikelyFixedOrSticky(el, getStyle, document.body)) {
        return false;
      }
      seen.add(el);
      combined.push(el);
      return true;
    };

    // Tier 2: Semantic fallback when explicit selectors find fewer than 2 non-footer ledges
    const vwTier2 = window.innerWidth;
    const minWidthTier2 = vwTier2 < 640 ? 110 : 140;
    const semanticEls = document.querySelectorAll(DEFAULT_SEMANTIC_PLATFORM_SELECTOR);
    for (const el of Array.from(semanticEls)) {
      const r = el.getBoundingClientRect();
      if (r.width < minWidthTier2 || r.height < 22) continue;
      if (isElementClippedOrHidden(el, r, getStyle, document.body)) continue;
      addCandidate(el, false);
    }

    const nonFooterAfterTier2 = combined.filter((el) => el.tagName !== "FOOTER").length;
    if (nonFooterAfterTier2 < 2) {
      // Tier 3: Bounded visual-card scan inside main (or body), capped for performance
      const scanRoot = document.querySelector("main") || document.body;
      const vw = window.innerWidth;
      const minWidth = vw < 640 ? 110 : 140;
      const skipTags = new Set([
        "SCRIPT",
        "STYLE",
        "SVG",
        "PATH",
        "NOSCRIPT",
        "IFRAME",
        "HEADER",
        "NAV",
        "FOOTER",
        "INPUT",
        "TEXTAREA",
        "SELECT",
        "LABEL",
        "BUTTON",
        "VIDEO",
        "AUDIO",
        "CANVAS",
      ]);

      const queue: Array<{ el: Element; depth: number; parentBg: string }> = [];
      const rootStyle = getStyle(scanRoot);
      const rootBg = rootStyle.backgroundColor || "transparent";
      for (const child of Array.from(scanRoot.children)) {
        queue.push({ el: child, depth: 1, parentBg: rootBg });
      }

      let scanned = 0;
      const MAX_NODES = 600;
      const MAX_DEPTH = 6;
      while (queue.length > 0 && scanned < MAX_NODES) {
        const item = queue.shift()!;
        const { el, depth, parentBg } = item;
        scanned += 1;
        if (rootEl && rootEl.contains(el)) continue;
        if (skipTags.has(el.tagName)) continue;
        if (
          el.matches?.("[data-no-byte], [role='dialog'], [aria-hidden='true']")
        ) {
          continue;
        }

        const r = el.getBoundingClientRect();
        if (r.width < minWidth || r.height < 40) continue;

        const st = getStyle(el);
        const display = (st.display || "").toLowerCase();
        const visibility = (st.visibility || "").toLowerCase();
        const opacity = st.opacity ? parseFloat(st.opacity) : 1;
        if (display === "none" || visibility === "hidden" || opacity === 0) continue;
        if ((st.pointerEvents || "").toLowerCase() === "none") continue;

        const pos = (st.position || "").toLowerCase();
        if (pos === "fixed" || pos === "sticky") continue;

        const isCardLink = el.tagName === "A" && r.width >= 120 && r.height >= 48;
        const canAcceptTag = el.tagName !== "A" || isCardLink;
        const nextBg =
          st.backgroundColor &&
          !/^(?:transparent|rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\))$/i.test(
            st.backgroundColor.trim()
          )
            ? st.backgroundColor
            : parentBg;

        let matchedCard = false;
        if (
          canAcceptTag &&
          r.width <= vw * 0.96 &&
          hasCardVisualStyle(st, parentBg) &&
          !isElementClippedOrHidden(el, r, getStyle, document.body)
        ) {
          matchedCard = addCandidate(el, isCardLink);
        }

        // Skip descending into accepted compact cards, but descend into wide layout containers
        if (depth < MAX_DEPTH && (!matchedCard || r.width > vw * 0.85)) {
          for (const child of Array.from(el.children)) {
            queue.push({ el: child, depth: depth + 1, parentBg: nextBg });
          }
        }
      }
    }

    cachedCardElementsRef.current = combined;
  }, []);

  const getVisiblePlatforms = useCallback((): PlatformInfo[] => {
    if (typeof window === "undefined") return [];
    const now = performance.now();
    if (
      cachedCardElementsRef.current.length === 0 ||
      now - lastCacheRefreshRef.current > 2500 ||
      cachedCardElementsRef.current.some((el) => !el.isConnected)
    ) {
      refreshCardCache();
    }
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const isMobile = vw < 640;
    const minWidth = isMobile ? 110 : 140;
    const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
    const padX = isMobile ? 16 : 22;
    const screenEdgePad = isMobile ? 28 : 24;

    const styleCache = new Map<Element, CSSStyleDeclaration>();
    const getStyle = (node: Element) => {
      let cached = styleCache.get(node);
      if (!cached) {
        cached = window.getComputedStyle(node);
        styleCache.set(node, cached);
      }
      return cached;
    };

    const collectInWindow = (topMin: number, topMax: number): PlatformInfo[] => {
      const list: PlatformInfo[] = [];
      for (const el of cachedCardElementsRef.current) {
        if (!el.isConnected) continue;
        const explicit = isExplicitLedge(el);
        const perchCfg = propsRef.current.landingPerch;
        const isDesktopSkip =
          Boolean(perchCfg?.desktopSkipSelector) &&
          el.matches(perchCfg!.desktopSkipSelector!);
        if (vw >= 1024 && isDesktopSkip) continue;
        const r = el.getBoundingClientRect();
        if (r.width < minWidth || r.height < 22 || r.right <= 32 || r.left >= vw - 32) continue;

        if (!explicit) {
          if (isLikelyFixedOrSticky(el, getStyle, document.body)) continue;
          if (isElementClippedOrHidden(el, r, getStyle, document.body)) continue;
        }

        let left = Math.max(screenEdgePad, r.left + padX);
        const isTabletAdjust =
          Boolean(perchCfg?.tabletAdjustSelector) &&
          el.matches(perchCfg!.tabletAdjustSelector!);
        if (vw >= 640 && vw < 1024 && isTabletAdjust) {
          left = Math.max(left, r.left + Math.min(168, r.width * 0.24));
        }
        const right = Math.min(vw - screenEdgePad, r.right - padX);
        if (right - left < 36) continue;

        if (r.top >= topMin && r.top <= topMax) {
          list.push({
            element: el,
            edge: "top",
            left,
            right,
            top: r.top,
            context: detectPlatformContext(el),
          });
        }
      }
      return list;
    };

    // Primary pass: real visible top borders strictly inside the comfortable viewport band
    let rawCandidates = collectInWindow(minSafeTopY, maxSafeBottomY);

    // Fallback pass: if a single ultra-tall expanded card spans the entire comfort band,
    // widen slightly so Byte still lands on a real visible card top border instead of empty air
    if (rawCandidates.length === 0) {
      rawCandidates = collectInWindow(96, vh - 16);
    }

    rawCandidates.sort((a, b) => a.top - b.top);

    // Deduplicate ledges that sit at nearly the same Y and overlap horizontally;
    // prefer inner auto-detected cards over slightly taller non-explicit wrapper containers.
    const deduped: PlatformInfo[] = [];
    for (const cand of rawCandidates) {
      const dupIdx = deduped.findIndex((existing) => {
        const horizOverlap =
          Math.min(existing.right, cand.right) - Math.max(existing.left, cand.left);
        if (horizOverlap <= 30) return false;
        const dy = Math.abs(existing.top - cand.top);
        if (dy < 18) return true;
        if (
          dy < 40 &&
          !isExplicitLedge(existing.element) &&
          existing.element.contains(cand.element)
        ) {
          return true;
        }
        return false;
      });
      if (dupIdx === -1) {
        deduped.push(cand);
      } else if (
        !isExplicitLedge(deduped[dupIdx].element) &&
        deduped[dupIdx].element.contains(cand.element)
      ) {
        deduped[dupIdx] = cand;
      }
    }

    return deduped;
  }, [refreshCardCache]);

  const syncDiscreteUi = useCallback(() => {
    const s = simRef.current;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const bubbleAlign: "center" | "left" | "right" =
      s.x < 105 ? "left" : s.x > vw - 105 ? "right" : "center";
    const bubbleBelow =
      s.y < 168 ||
      s.avoidHeaderAbove ||
      s.action === "grapple_hang" ||
      (s.action === "batman_grapple" && s.airRescueNext === "grapple_hang");

    setUi((prev) => {
      if (
        prev.action === s.action &&
        prev.focusSleep === s.focusSleep &&
        prev.isBatman === s.isBatman &&
        prev.usingHoverboard === s.usingHoverboard &&
        prev.bubble === s.bubble &&
        prev.bubbleAlign === bubbleAlign &&
        prev.bubbleBelow === bubbleBelow &&
        prev.isBlinking === s.isBlinking &&
        prev.plantedList.length === s.plantedProps.length &&
        prev.plantedList.every(
          (item, idx) =>
            item.id === s.plantedProps[idx]?.id &&
            Boolean(item.fetchable) ===
              Boolean(s.plantedProps[idx]?.fetchable && !s.plantedProps[idx]?.falling)
        )
      ) {
        return prev;
      }
      return {
        action: s.action,
        focusSleep: s.focusSleep,
        isBatman: s.isBatman,
        usingHoverboard: s.usingHoverboard,
        bubble: s.bubble,
        bubbleAlign,
        bubbleBelow,
        isBlinking: s.isBlinking,
        plantedList: s.plantedProps.map((p) => ({
          id: p.id,
          type: p.type,
          fetchable: Boolean(p.fetchable && !p.falling),
        })),
      };
    });
  }, []);

  // Prune detached DOM references on route navigation so unmounted <main> subtrees can be GC'd
  useEffect(() => {
    const s = simRef.current;
    if (s.currentEl && !s.currentEl.isConnected) s.currentEl = null;
    if (s.targetEl && !s.targetEl.isConnected) s.targetEl = null;
    if (s.nextJumpData && !s.nextJumpData.el.isConnected) s.nextJumpData = null;
    s.fetchingPropId = null;
    s.isTumbling = false;
    s.externalAlpha = 1;
    s.externalAlphaSource = null;
    s.lastMarqueeTravelPx = null;
    s.airRescueNext = null;
    s.noLedgeElapsed = 0;
    s.grappleSwingAngle = 0;
    s.grappleSwingVel = 0;
    if (
      s.action === "air_glide" ||
      s.action === "grapple_hang" ||
      s.action === "air_hover"
    ) {
      s.usingHoverboard = false;
      s.action = "idle";
      s.actionTimer = 0;
      s.actionDuration = 1.2;
      syncDiscreteUi();
    }
    cachedCardElementsRef.current = cachedCardElementsRef.current.filter((el) => el.isConnected);
    if (s.plantedProps.some((prop) => prop.falling || !prop.element.isConnected)) {
      for (const prop of s.plantedProps) {
        if (prop.falling || !prop.element.isConnected) {
          plantedDomRefs.current.delete(prop.id);
        }
      }
      s.plantedProps = s.plantedProps.filter((prop) => !prop.falling && prop.element.isConnected);
      syncDiscreteUi();
    }
    invalidateRectCacheRef.current?.();

    // Auto-dock Byte quietly on long-form engineering articles and resume on desktop when leaving
    if (propsRef.current.isQuietRoute(pathname)) {
      if (!s.focusSleep && !tourActiveRef.current) {
        autoReadingSleepRef.current = true;
        s.focusSleep = true;
        s.action = "sleep";
        s.usingHoverboard = false;
        s.vx = 0;
        s.vy = 0;
        s.skidVx = 0;
        const vh = typeof window !== "undefined" ? window.innerHeight : 800;
        const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
        const perch = computeSleepPerch(vw, vh);
        s.x = perch.x;
        s.y = perch.y;
        s.ledgeY = perch.y;
        s.bubble = null;
        s.bubbleTag = null;
        s.bubbleTimer = 0;
        syncDiscreteUi();
      }
    } else if (
      autoReadingSleepRef.current &&
      !manualSleepRef.current &&
      !prefersReducedMotion()
    ) {
      autoReadingSleepRef.current = false;
      if (s.focusSleep) {
        s.focusSleep = false;
        s.action = "idle";
        s.actionTimer = 0;
        s.actionDuration = 1.2;
        s.bubble = null;
        s.bubbleTag = null;
        s.bubbleTimer = 0;
        syncDiscreteUi();
        ensureRafRef.current?.();
      }
    }
    refreshCardCache();
  }, [pathname, syncDiscreteUi, computeSleepPerch, refreshCardCache]);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined") {
      const p = propsRef.current;
      if (p.skipOnBots && isBotUserAgent()) {
        setEnabled(false);
        notifyVisibility(false);
        return;
      }
      byteSound.configure({ mutedStorageKey: p.resolvedStorage.muted });
      const hasStoredMute = (() => {
        try {
          return window.localStorage.getItem(p.resolvedStorage.muted) !== null;
        } catch {
          return false;
        }
      })();
      const persistedMuted = hasStoredMute
        ? isByteSoundMuted(p.resolvedStorage.muted)
        : p.defaultMuted;
      setSoundMuted(persistedMuted);
      byteSound.setMuted(persistedMuted);
      const hidden = p.getPersistedHidden
        ? p.getPersistedHidden()
        : readDefaultPersistedHidden(p.resolvedStorage.hidden);
      if (hidden) {
        setEnabled(false);
        notifyVisibility(false);
        return;
      }
      refreshCardCache();
      const s = simRef.current;
      s.lastScrollY = window.scrollY;
      s.lastUserActivity = performance.now();
      const vh = window.innerHeight;
      const vw = window.innerWidth;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const onArticle = p.isQuietRoute(window.location.pathname);
      const shouldStartQuiet = reducedMotion || onArticle;

      if (shouldStartQuiet) {
        s.focusSleep = true;
        s.action = "sleep";
        const perch = computeSleepPerch(vw, vh);
        s.x = perch.x;
        s.y = perch.y;
        s.ledgeY = perch.y;
        s.bubble = null;
        s.bubbleTag = null;
        s.bubbleTimer = 0;
        if (onArticle && !reducedMotion) {
          autoReadingSleepRef.current = true;
        }
        syncDiscreteUi();
        notifyMounted();
        return;
      }

      const introAlreadyRan = p.hasIntroPlayed ? p.hasIntroPlayed() : false;
      if (introAlreadyRan) {
        s.action = "idle";
        s.actionTimer = 0;
        s.actionDuration = 2.4;
        s.bubble = null;
        s.bubbleTag = null;
        s.bubbleTimer = 0;
      }

      const finishInitialMount = () => {
        if (introAlreadyRan) {
          syncDiscreteUi();
        }
        notifyMounted();
      };

      const isMobile = vw < 640;
      const padX = isMobile ? 16 : 22;
      const screenEdgePad = isMobile ? 28 : 24;

      // On initial load near the top of the page:
      // Prefer the Hero Portrait card across all viewports (matches ByteIntroSplash landing cleanly
      // below the 57px sticky navbar), falling back to Hero Proof Ledger on mobile/tablet if scrolled.
      const perchCfg = propsRef.current.landingPerch;
      const preferredCandidates: Element[] = [];
      if (window.scrollY < 180) {
        const primarySel = perchCfg?.preferredSelector || '[data-byte-perch="primary"]';
        const portraitEl = document.querySelector(primarySel);
        if (portraitEl) preferredCandidates.push(portraitEl);
        if (vw < 1024 && perchCfg?.secondarySelector) {
          const ledgerEl = document.querySelector(perchCfg.secondarySelector);
          if (ledgerEl) preferredCandidates.push(ledgerEl);
        }
      }

      for (const preferredEl of preferredCandidates) {
        const r = preferredEl.getBoundingClientRect();
        const isSecondary =
          Boolean(perchCfg?.secondarySelector) &&
          preferredEl.matches(perchCfg!.secondarySelector!);
        let left = Math.max(screenEdgePad, r.left + padX);
        const isTabletAdjust =
          Boolean(perchCfg?.tabletAdjustSelector) &&
          preferredEl.matches(perchCfg!.tabletAdjustSelector!);
        if (vw >= 640 && vw < 1024 && isTabletAdjust) {
          left = Math.max(left, r.left + Math.min(168, r.width * 0.24));
        }
        const right = Math.min(vw - screenEdgePad, r.right - padX);
        const attrRatioRaw = preferredEl.getAttribute("data-byte-perch-ratio");
        const attrRatio = attrRatioRaw ? Number.parseFloat(attrRatioRaw) : NaN;
        const spawnRatio = Number.isFinite(attrRatio)
          ? Math.max(0.08, Math.min(0.92, attrRatio))
          : isSecondary
            ? (perchCfg?.secondaryRatio ?? 0.76)
            : (perchCfg?.preferredRatio ?? 0.52);
        const minTop = isSecondary ? 168 : 100;
        if (r.top >= minTop && r.top <= vh - 30 && right > left) {
          s.currentEl = preferredEl;
          s.currentEdge = "top";
          s.usingHoverboard = false;
          s.justLanded = true;
          s.offsetRatio = spawnRatio;
          s.x = left + (right - left) * spawnRatio;
          s.y = r.top;
          s.ledgeY = r.top;
          finishInitialMount();
          return;
        }
      }

      const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
      const initial = getVisiblePlatforms();
      const first = pickBestPlatform(
        initial,
        vh * 0.62,
        minSafeTopY,
        maxSafeBottomY
      );
      if (first) {
        const isSecondary =
          Boolean(perchCfg?.secondarySelector) &&
          first.element.matches(perchCfg!.secondarySelector!);
        const attrRatioRaw = first.element.getAttribute("data-byte-perch-ratio");
        const attrRatio = attrRatioRaw ? Number.parseFloat(attrRatioRaw) : NaN;
        const spawnRatio = Number.isFinite(attrRatio)
          ? Math.max(0.08, Math.min(0.92, attrRatio))
          : isSecondary
            ? (perchCfg?.secondaryRatio ?? 0.76)
            : (perchCfg?.preferredRatio ?? 0.52);
        s.currentEl = first.element;
        s.currentEdge = "top";
        s.usingHoverboard = false;
        s.justLanded = true;
        s.offsetRatio = spawnRatio;
        s.x = first.left + (first.right - first.left) * spawnRatio;
        s.y = first.top;
        s.ledgeY = first.top;
      } else {
        // No visible card ledge on initial paint: parachute-glide down the quiet right margin
        // until a ledge scrolls in or the bottom rescue engages Batman grapple / hoverboard
        const marginX = vw - (isMobile ? 42 : 56);
        const startY = minSafeTopY + 24;
        s.currentEl = null;
        s.targetEl = null;
        s.usingHoverboard = false;
        s.airRescueNext = null;
        s.noLedgeElapsed = 0;
        s.airPlatformCheckTimer = 0;
        s.action = "air_glide";
        s.actionTimer = 0;
        s.actionDuration = 10;
        s.dir = -1;
        s.x = marginX;
        s.y = startY;
        s.ledgeY = startY;
        syncDiscreteUi();
      }
      finishInitialMount();
    }
  }, [getVisiblePlatforms, refreshCardCache, syncDiscreteUi]);

  const hideByte = useCallback(() => {
    const s = simRef.current;
    s.pointerDown = false;
    s.activePointerId = null;
    s.isTumbling = false;
    s.fetchingPropId = null;
    s.summonedFlight = false;
    s.tourLandingAction = null;
    s.externalAlpha = 1;
    s.externalAlphaSource = null;
    s.airRescueNext = null;
    s.noLedgeElapsed = 0;
    s.grappleSwingAngle = 0;
    s.grappleSwingVel = 0;
    s.vx = 0;
    s.vy = 0;
    s.skidVx = 0;
    persistByteHidden(true, propsRef.current.resolvedStorage.hidden);
    setGuideOpen(false);
    setTourStep(null);
    setDockExpanded(false);
    setEnabled(false);
  }, []);

  const putByteToSleep = useCallback(() => {
    const s = simRef.current;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    manualSleepRef.current = true;
    autoReadingSleepRef.current = false;
    setTourStep(null);
    setDockExpanded(false);
    s.focusSleep = true;
    s.isTumbling = false;
    s.fetchingPropId = null;
    s.summonedFlight = false;
    s.tourLandingAction = null;
    s.externalAlpha = 1;
    s.externalAlphaSource = null;
    s.airRescueNext = null;
    s.noLedgeElapsed = 0;
    s.grappleSwingAngle = 0;
    s.grappleSwingVel = 0;
    s.action = "sleep";
    s.isBatman = false;
    s.batmanTimer = 0;
    s.usingHoverboard = false;
    s.vx = 0;
    s.vy = 0;
    s.skidVx = 0;
    s.throwSpeed = 0;
    s.tiltDeg = 0;
    s.jetPuffs = [];
    // Rest peacefully right on top of the dock button/pill, completely still
    const perch = computeSleepPerch(window.innerWidth, vh);
    s.x = perch.x;
    s.y = perch.y;
    s.ledgeY = perch.y;
    s.bubble = propsRef.current.msgs.sleepUntilWake;
    s.bubbleTag = null;
    s.bubbleTimer = 2.2;
    syncDiscreteUi();
    ensureRafRef.current?.();
  }, [syncDiscreteUi, computeSleepPerch]);

  const markByteExplicitlyAwake = useCallback(() => {
    manualSleepRef.current = false;
    autoReadingSleepRef.current = false;
  }, []);

  const wakeUpByte = useCallback(() => {
    persistByteHidden(false, propsRef.current.resolvedStorage.hidden);
    markByteExplicitlyAwake();
    const s = simRef.current;
    s.focusSleep = false;
    s.airRescueNext = null;
    s.noLedgeElapsed = 0;
    s.grappleSwingAngle = 0;
    s.grappleSwingVel = 0;
    s.lastUserActivity = performance.now();
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const isMobile = vw < 640;
    const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
    const platforms = getVisiblePlatforms();
    const comfortable = platforms.filter(
      (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
    );
    const best = pickBestPlatform(
      comfortable,
      vh * 0.54,
      minSafeTopY + 8,
      maxSafeBottomY - 8
    );
    if (best) {
      const clampedX = Math.max(
        best.left + 14,
        Math.min(best.right - 14, best.left + (best.right - best.left) * 0.5)
      );
      const ratio =
        (clampedX - best.left) / Math.max(40, best.right - best.left);
      s.startX = s.x;
      s.startY = s.y;
      s.targetEl = best.element;
      s.targetEdge = "top";
      s.targetRatio = ratio;
      s.targetX = clampedX;
      s.targetY = best.top;
      s.action = "jetpack";
      s.actionTimer = 0;
      s.actionDuration = 0.72;
      s.jetPuffs = [];
      s.jetPuffSpawnTimer = 0;
      s.bubble = propsRef.current.msgs.refreshedLedge;
      s.bubbleTag = null;
      s.bubbleTimer = 2.2;
    } else {
      const hoverX = vw - (isMobile ? 42 : 58);
      const hoverY = Math.max(
        minSafeTopY + 56,
        Math.min(vh * 0.42, maxSafeBottomY - 120)
      );
      s.currentEl = null;
      s.targetEl = null;
      s.isBatman = false;
      s.batmanTimer = 0;
      s.usingHoverboard = false;
      s.startX = s.x;
      s.startY = s.y;
      s.targetX = hoverX;
      s.targetY = hoverY;
      s.airHoverBaseY = hoverY;
      s.airRescueNext = "air_hover";
      s.lastRescueMode = "air_hover";
      s.action = "jetpack";
      s.actionTimer = 0;
      s.actionDuration = 0.78;
      s.jetPuffs = [];
      s.jetPuffSpawnTimer = 0;
      s.bubble = propsRef.current.msgs.refreshedHover;
      s.bubbleTag = null;
      s.bubbleTimer = 2.2;
    }
    syncDiscreteUi();
    ensureRafRef.current?.();
  }, [getVisiblePlatforms, markByteExplicitlyAwake, syncDiscreteUi]);

  const triggerInteractiveTrick = useCallback(() => {
    const s = simRef.current;
    byteSound.unlock();
    if (s.focusSleep) {
      byteSound.playTapTrick("normal");
      wakeUpByte();
      return;
    }
    s.lastUserActivity = performance.now();

    if (s.action === "grapple_hang") {
      s.isBatman = true;
      s.batmanTimer = Math.max(s.batmanTimer, 5.0);
      const kickSign = s.grappleSwingAngle > -0.05 ? -1 : 1;
      s.grappleSwingVel = Math.max(
        -2.5,
        Math.min(1.6, s.grappleSwingVel + kickSign * 2.1)
      );
      s.scaleY = 0.82;
      s.scaleYVel = 3.8;
      const hangQuotes = propsRef.current.msgs.grappleHang;
      s.bubble = hangQuotes[Math.floor(Math.random() * hangQuotes.length)];
      s.bubbleTimer = 2.5;
      byteSound.playTapTrick("grapple_hang");
      syncDiscreteUi();
      ensureRafRef.current?.();
      return;
    }

    if (s.action === "batman_grapple") {
      s.isBatman = true;
      s.batmanTimer = Math.max(s.batmanTimer, 5.0);
      s.bubble = propsRef.current.msgs.batHookLocked;
      s.bubbleTag = null;
      s.bubbleTimer = 2.0;
      byteSound.playTapTrick("batman");
      syncDiscreteUi();
      ensureRafRef.current?.();
      return;
    }

    if (s.action === "air_hover") {
      s.usingHoverboard = true;
      s.scaleY = 1.22;
      s.scaleYVel = -4.2;
      const hoverQuotes = propsRef.current.msgs.airHover;
      s.bubble = hoverQuotes[Math.floor(Math.random() * hoverQuotes.length)];
      s.bubbleTimer = 2.5;
      byteSound.playTapTrick("hoverboard");
      syncDiscreteUi();
      ensureRafRef.current?.();
      return;
    }

    if (s.action === "air_glide" || s.airRescueNext !== null) {
      if (s.action === "air_glide" && typeof window !== "undefined") {
        s.y = Math.min(window.innerHeight - 92, s.y + 56);
        s.scaleY = 0.86;
        s.scaleYVel = 3.2;
        s.bubble = propsRef.current.msgs.glideTurbo;
        s.bubbleTag = null;
        s.bubbleTimer = 1.9;
        byteSound.playTapTrick("glide");
      }
      syncDiscreteUi();
      ensureRafRef.current?.();
      return;
    }

    const tricks = propsRef.current.msgs.tricks;
    const pick = tricks[Math.floor(Math.random() * tricks.length)];
    s.action = pick.action;
    s.actionTimer = 0;
    s.actionDuration = pick.duration;
    s.bubble = pick.bubble;
    s.bubbleTag = null;
    s.bubbleTimer = 2.6;
    s.scaleY = 0.76;
    s.scaleYVel = 4.4;
    if (pick.batman) {
      s.isBatman = true;
      s.batmanTimer = 4.5;
    } else {
      s.isBatman = false;
      s.batmanTimer = 0;
    }
    byteSound.playTapTrick(pick.batman ? "batman" : "normal");
    syncDiscreteUi();
    ensureRafRef.current?.();
  }, [syncDiscreteUi, wakeUpByte]);

  const showByte = useCallback(() => {
    persistByteHidden(false, propsRef.current.resolvedStorage.hidden);
    if (typeof window !== "undefined") {
      refreshCardCache();
      const s = simRef.current;
      if (!s.currentEl) {
        const perch = computeSleepPerch(window.innerWidth, window.innerHeight);
        s.x = perch.x;
        s.y = perch.y;
        s.ledgeY = perch.y;
      }
      notifyMounted();
    }
    pendingWakeRef.current = true;
    setDockExpanded(false);
    setEnabled(true);
  }, [computeSleepPerch, notifyMounted, refreshCardCache]);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const controlEvt = resolvedEvents.control;
    const onControl = (evt: Event) => {
      const detail = (evt as CustomEvent<ByteControlDetail>).detail;
      if (!detail?.command) return;
      if (detail.command === "hide") {
        hideByte();
      } else if (detail.command === "show") {
        if (!enabledRef.current) showByte();
      } else if (detail.command === "sleep") {
        if (enabledRef.current) putByteToSleep();
      } else if (detail.command === "wake") {
        if (!enabledRef.current) showByte();
        else wakeUpByte();
      } else if (detail.command === "trick") {
        if (!enabledRef.current) showByte();
        else triggerInteractiveTrick();
      }
    };
    window.addEventListener(controlEvt, onControl);
    return () => window.removeEventListener(controlEvt, onControl);
  }, [resolvedEvents.control, hideByte, showByte, putByteToSleep, wakeUpByte, triggerInteractiveTrick]);

  const speakWithByte = useCallback(
    (action: CompanionAction, bubbleText: string, duration = 3.2) => {
      const s = simRef.current;
      const wasSleeping = s.focusSleep;
      if (s.focusSleep) {
        markByteExplicitlyAwake();
        s.focusSleep = false;
      }
      const isAirborneHold =
        s.action === "air_glide" ||
        s.action === "grapple_hang" ||
        s.action === "air_hover" ||
        s.airRescueNext !== null;
      let landedOnRealCard = Boolean(s.currentEl && s.currentEl.isConnected);
      if (typeof window !== "undefined") {
        const vh = window.innerHeight;
        const isMobile = window.innerWidth < 640;
        if (wasSleeping || isAirborneHold || (s.x < 350 && s.y > vh - 310)) {
          const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
          const allPlatforms = getVisiblePlatforms().filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const platforms = allPlatforms.filter(
            (p) => p.right > 360 || p.top < vh - 320
          );
          const best = pickBestPlatform(
            platforms.length ? platforms : allPlatforms,
            vh * 0.45,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (best) {
            const targetRatio = best.left < 340 && best.right > 380 ? 0.75 : 0.52;
            s.currentEl = best.element;
            s.currentEdge = "top";
            s.offsetRatio = targetRatio;
            s.airRescueNext = null;
            s.usingHoverboard = false;
            s.grappleSwingAngle = 0;
            s.grappleSwingVel = 0;
            s.x = best.left + (best.right - best.left) * targetRatio;
            s.y = best.top;
            s.ledgeY = best.top;
            landedOnRealCard = true;
          }
        }
      }
      s.lastUserActivity = performance.now();
      if (!isAirborneHold || landedOnRealCard) {
        s.action = action;
        s.actionTimer = 0;
        s.actionDuration = duration;
      }
      s.bubble = bubbleText;
      s.bubbleTag = null;
      s.bubbleTimer = 3.4;
      syncDiscreteUi();
      ensureRafRef.current?.();
    },
    [getVisiblePlatforms, markByteExplicitlyAwake, syncDiscreteUi]
  );

  const closeGuide = useCallback((restoreFocus = false) => {
    const trigger = guideTriggerRef.current;
    guideTriggerRef.current = null;
    setGuideOpen(false);
    if (restoreFocus && trigger?.isConnected) {
      requestAnimationFrame(() => {
        if (trigger.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      });
    }
  }, []);

  useEffect(() => {
    setGuideOpen(false);
  }, [pathname]);

  const externalUseDismiss = modalBackDismiss?.useDismiss;
  if (externalUseDismiss) {
    // Callers must keep modalBackDismiss presence stable across renders
    externalUseDismiss(enabled && guideOpen, () => closeGuide(true));
  }
  const consumeHistory = useCallback(() => {
    return modalBackDismiss ? modalBackDismiss.consumeHistoryEntry() : false;
  }, [modalBackDismiss]);

  useEffect(() => {
    if (!guideOpen) return;
    if (document.activeElement instanceof HTMLElement) {
      guideTriggerRef.current = document.activeElement;
    }
    const focusRaf = requestAnimationFrame(() => {
      guideCloseBtnRef.current?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeGuide(true);
        return;
      }
      if (e.key === "Tab") {
        const root = guidePopoverRef.current;
        if (!root) return;
        const focusables = Array.from(
          root.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !root.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !root.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onOutsidePointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (guidePopoverRef.current?.contains(target)) return;
      if (controlPillRef.current?.contains(target)) return;
      closeGuide(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onOutsidePointer);
    return () => {
      cancelAnimationFrame(focusRaf);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onOutsidePointer);
    };
  }, [guideOpen, closeGuide]);

  // Sync compact circular dock mode with dockMode prop
  useEffect(() => {
    if (dockMode === "compact") {
      setCompactDock(true);
      return;
    }
    if (dockMode === "expanded") {
      setCompactDock(false);
      setDockExpanded(false);
      return;
    }
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setCompactDock(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [dockMode]);

  const collapseDock = useCallback((restoreFocus = false) => {
    setDockExpanded(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        compactTriggerRef.current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    if (!compactDock || !dockExpanded || guideOpen) return;
    const collapseTimer = window.setTimeout(() => setDockExpanded(false), 6000);
    const onOutsidePointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (controlPillRef.current?.contains(target) ||
          guidePopoverRef.current?.contains(target))
      ) {
        return;
      }
      setDockExpanded(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        collapseDock(true);
      }
    };
    window.addEventListener("pointerdown", onOutsidePointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(collapseTimer);
      window.removeEventListener("pointerdown", onOutsidePointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [compactDock, dockExpanded, guideOpen, collapseDock]);

  const startTour = useCallback(() => {
    const p = propsRef.current;
    if (!p.tourSteps.length) return;
    const s = simRef.current;
    tourInputGuardUntilRef.current = performance.now() + 550;
    const willNavigateHome = p.pathname !== p.tourHomePath;
    const replaceModalEntry = willNavigateHome ? consumeHistory() : false;
    markByteExplicitlyAwake();
    guideTriggerRef.current = null;
    focusTourHudOnStartRef.current = true;
    setGuideOpen(false);
    setDockExpanded(false);
    if (s.focusSleep) {
      s.focusSleep = false;
      s.action = "wave";
      s.actionTimer = 0;
      s.actionDuration = 2.4;
      s.bubble = p.tour?.introMessage || "Quick tour. Let's go! 🚀";
      s.bubbleTag = null;
      s.bubbleTimer = 3.2;
      syncDiscreteUi();
      ensureRafRef.current?.();
    }
    if (willNavigateHome) {
      pendingTourRef.current = true;
      navigate(p.tourHomePath, { replace: replaceModalEntry });
      return;
    }
    setTourStep(0);
  }, [consumeHistory, markByteExplicitlyAwake, navigate, syncDiscreteUi]);

  // Focus Tour HUD Next/Done button when tour starts from Concierge
  useEffect(() => {
    if (tourStep === 0 && focusTourHudOnStartRef.current) {
      focusTourHudOnStartRef.current = false;
      const raf = requestAnimationFrame(() => {
        tourNextBtnRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [tourStep]);

  // Tours only run on the homepage. A tour requested from a subpage starts after navigation.
  useEffect(() => {
    if (pathname !== propsRef.current.tourHomePath) {
      setTourStep(null);
      return;
    }
    if (!pendingTourRef.current) return;
    pendingTourRef.current = false;
    tourInputGuardUntilRef.current = performance.now() + 950;
    const startTimer = window.setTimeout(() => setTourStep(0), 520);
    return () => window.clearTimeout(startTimer);
  }, [pathname]);

  // Guided tour driver: scroll to each section, wait for scroll to settle, fly Byte onto a ledge, then dwell
  useEffect(() => {
    tourActiveRef.current = tourStep !== null;
    if (tourStep === null) {
      simRef.current.tourLandingAction = null;
      return;
    }
    const activeSteps = propsRef.current.tourSteps;
    const step = activeSteps[tourStep];
    if (!step) {
      setTourStep(null);
      return;
    }

    tourInputGuardUntilRef.current = Math.max(
      tourInputGuardUntilRef.current,
      performance.now() + 450
    );

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduceMotion ? "instant" : "smooth";
    const sectionEl = document.querySelector(step.section);

    if (tourStep === 0) {
      if (window.innerWidth >= 1024) {
        window.scrollTo({ top: 0, behavior });
      } else {
        const vh = window.innerHeight;
        const ledgerSel = propsRef.current.tour?.mobileHeroLedgerSelector;
        const h1Sel = propsRef.current.tour?.mobileHeroHeadingSelector;
        const ledgerEl = ledgerSel ? document.querySelector(ledgerSel) : null;
        const h1El = h1Sel ? document.querySelector(h1Sel) : null;
        const ledgerDocTop = ledgerEl
          ? ledgerEl.getBoundingClientRect().top + window.scrollY
          : 0;
        const h1DocTop = h1El
          ? h1El.getBoundingClientRect().top + window.scrollY
          : 0;
        if (ledgerEl && ledgerDocTop <= vh - 90) {
          window.scrollTo({ top: 0, behavior });
        } else if (ledgerEl) {
          const targetScrollY = Math.max(
            0,
            h1DocTop - 82,
            ledgerDocTop - (vh - 140)
          );
          window.scrollTo({ top: targetScrollY, behavior });
        } else {
          window.scrollTo({ top: 0, behavior });
        }
      }
    } else {
      sectionEl?.scrollIntoView({ behavior, block: "start" });
    }

    let cancelled = false;
    let settleRaf = 0;
    let nextTimer = 0;

    const launchOnSectionLedge = () => {
      if (cancelled) return;
      invalidateRectCacheRef.current?.();
      refreshCardCache();

      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const minW = vw < 640 ? 110 : 140;
      const p = propsRef.current;
      const rawEls = sectionEl
        ? Array.from(sectionEl.querySelectorAll(p.effectivePlatformSelector))
        : [];
      const validCandidates = rawEls.filter((el) => {
        if (!isValidLedgeElement(el, p.effectiveExcludeSelector)) return false;
        const isDesktopSkip =
          Boolean(p.landingPerch?.desktopSkipSelector) &&
          el.matches(p.landingPerch!.desktopSkipSelector!);
        if (vw >= 1024 && isDesktopSkip) return false;
        const r = el.getBoundingClientRect();
        return r.width >= minW && r.height >= 22 && r.top >= 104 && r.top <= vh - 76;
      });

      let chosen: Element | undefined = validCandidates[0];
      let ratioOverride = 0.62;

      if (chosen) {
        const firstTop = chosen.getBoundingClientRect().top;
        const firstRow = validCandidates.filter(
          (el) => Math.abs(el.getBoundingClientRect().top - firstTop) < 22
        );
        if (vw >= 1024 && firstRow.length >= 2) {
          chosen = firstRow[1];
          ratioOverride = 0.5;
        } else if (typeof step.ratioOverride === "number") {
          ratioOverride = step.ratioOverride;
        } else if (
          propsRef.current.landingPerch?.secondarySelector &&
          chosen.matches(propsRef.current.landingPerch.secondarySelector)
        ) {
          ratioOverride = propsRef.current.landingPerch.secondaryRatio ?? 0.78;
        } else if (
          propsRef.current.landingPerch?.preferredSelector &&
          chosen.matches(propsRef.current.landingPerch.preferredSelector)
        ) {
          ratioOverride = propsRef.current.landingPerch.preferredRatio ?? 0.5;
        }
      }

      const flew = chosen
        ? flyToElementRef.current?.(chosen, step.bubble, step.action, ratioOverride)
        : false;
      if (!flew) {
        speakWithByte(step.action, step.bubble, 3.4);
      }

      nextTimer = window.setTimeout(() => {
        setTourStep((prev) =>
          prev === null || prev + 1 >= propsRef.current.tourSteps.length ? null : prev + 1
        );
      }, step.dwellMs ?? propsRef.current.tourDwellMs);
    };

    const kickTimer = window.setTimeout(
      () => {
        if (cancelled) return;
        if (reduceMotion) {
          launchOnSectionLedge();
          return;
        }
        let lastY = window.scrollY;
        let stableFrames = 0;
        const startedAt = performance.now();

        const checkScrollSettled = () => {
          if (cancelled) return;
          const curY = window.scrollY;
          if (Math.abs(curY - lastY) < 0.8) {
            stableFrames += 1;
          } else {
            stableFrames = 0;
          }
          lastY = curY;

          if (stableFrames >= 3 || performance.now() - startedAt >= 1450) {
            launchOnSectionLedge();
          } else {
            settleRaf = window.requestAnimationFrame(checkScrollSettled);
          }
        };

        settleRaf = window.requestAnimationFrame(checkScrollSettled);
      },
      reduceMotion ? 50 : 90
    );

    return () => {
      cancelled = true;
      window.clearTimeout(kickTimer);
      window.clearTimeout(nextTimer);
      if (settleRaf) window.cancelAnimationFrame(settleRaf);
    };
  }, [tourStep, refreshCardCache, speakWithByte]);

  // Any real user input (intentional scroll, tap outside tour bar, scroll keys) hands control back to the visitor
  const touring = tourStep !== null;
  useEffect(() => {
    if (!touring) return;
    let touchStartY: number | null = null;
    const stop = () => setTourStep(null);

    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (tourChipRef.current?.contains(target) ||
          controlPillRef.current?.contains(target))
      ) {
        return;
      }
      if (performance.now() < tourInputGuardUntilRef.current) return;
      stop();
    };

    const onWheel = (e: WheelEvent) => {
      if (performance.now() < tourInputGuardUntilRef.current) return;
      if (Math.abs(e.deltaY) < 6 && Math.abs(e.deltaX) < 6) return;
      stop();
    };

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (tourChipRef.current?.contains(target) ||
          controlPillRef.current?.contains(target))
      ) {
        touchStartY = null;
        return;
      }
      touchStartY = e.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (performance.now() < tourInputGuardUntilRef.current) return;
      if (touchStartY === null) return;
      const curY = e.touches[0]?.clientY ?? touchStartY;
      if (Math.abs(curY - touchStartY) > 14) {
        stop();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (
        e.key !== "Escape" &&
        tourChipRef.current?.contains(e.target as Node | null)
      ) {
        return;
      }
      if (
        ["Escape", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)
      ) {
        stop();
      }
    };

    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [touring]);

  const handleKickPlantedProp = (
    propId: number,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    const s = simRef.current;
    const prop = s.plantedProps.find((p) => p.id === propId);
    if (!prop || !prop.element.isConnected) return;

    const now = performance.now();
    s.lastUserActivity = now;
    s.propAudioUntil = now + 3200;
    byteSound.unlock();
    byteSound.playPropKick(prop.type);
    const r = prop.element.getBoundingClientRect();
    const px = prop.falling
      ? prop.x ?? e.clientX
      : r.left + 22 + (r.width - 44) * prop.offsetRatio;
    const py = prop.falling ? prop.y ?? e.clientY : r.top;

    const dx = px - e.clientX;
    const kickSign =
      Math.abs(dx) > 2 ? Math.sign(dx) : Math.random() < 0.5 ? 1 : -1;

    prop.falling = true;
    prop.originElement = null;
    prop.bounceCount = 0;
    prop.x = px;
    prop.y = py - 4;
    prop.vx = kickSign * (135 + Math.random() * 85);
    prop.vy = -235 - Math.random() * 45;
    prop.vrot = kickSign * 360;
    prop.settledAt = now;

    if (!s.focusSleep) {
      if (s.fetchingPropId === prop.id) {
        s.fetchingPropId = null;
      }
      s.bubble = propsRef.current.msgs.kickGear;
      s.bubbleTag = null;
      s.bubbleTimer = 2.1;
    }

    syncDiscreteUi();
    ensureRafRef.current?.();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    byteSound.unlock();
    const s = simRef.current;
    const now = performance.now();
    s.lastUserActivity = now;
    s.pointerDown = true;
    s.activePointerId = e.pointerId;
    s.pointerStartX = e.clientX;
    s.pointerStartY = e.clientY;
    s.mouseX = e.clientX;
    s.mouseY = e.clientY;
    s.lastMouseX = e.clientX;
    s.lastMouseY = e.clientY;
    s.pointerHistory = [{ x: e.clientX, y: e.clientY, t: now }];
    ensureRafRef.current?.();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic or unsupported
    }
  };

  useEffect(() => {
    if (!mounted || !enabled) return;

    const computeFlingVelocity = (
      s: typeof simRef.current,
      now: number
    ): { vx: number; vy: number } => {
      s.pointerHistory = s.pointerHistory.filter((p) => now - p.t <= 125);
      if (s.pointerHistory.length < 2) {
        return {
          vx: Math.max(-950, Math.min(950, s.vx * 0.45)),
          vy: Math.max(-950, Math.min(850, s.vy * 0.45)),
        };
      }
      const latest = s.pointerHistory[s.pointerHistory.length - 1];
      const idleMs = now - latest.t;
      if (idleMs > 110) return { vx: 0, vy: 0 };

      let anchor = s.pointerHistory[0];
      for (let i = s.pointerHistory.length - 2; i >= 0; i--) {
        const sample = s.pointerHistory[i];
        if (latest.t - sample.t >= 20 && latest.t - sample.t <= 95) {
          anchor = sample;
        }
      }

      const dtSec = Math.max(0.014, (latest.t - anchor.t) / 1000);
      const decay = idleMs > 45 ? Math.max(0.15, 1 - (idleMs - 45) / 70) : 1;
      const vx = Math.max(
        -1150,
        Math.min(1150, ((latest.x - anchor.x) / dtSec) * 0.86 * decay)
      );
      const vy = Math.max(
        -1150,
        Math.min(950, ((latest.y - anchor.y) / dtSec) * 0.86 * decay)
      );
      return { vx, vy };
    };

    const releasePointerAndDrop = () => {
      const s = simRef.current;
      if (!s.pointerDown && s.action !== "dragging") return;

      if (
        s.activePointerId !== null &&
        charWrapperRef.current &&
        charWrapperRef.current.hasPointerCapture?.(s.activePointerId)
      ) {
        try {
          charWrapperRef.current.releasePointerCapture(s.activePointerId);
        } catch {
          // Ignore
        }
      }

      const wasDragging = s.action === "dragging";
      s.pointerDown = false;
      s.activePointerId = null;

      if (wasDragging) {
        const now = performance.now();
        const fling = computeFlingVelocity(s, now);
        let launchVx = fling.vx;
        let launchVy = fling.vy;

        // Blend in spring velocity if the pointer history had only a short flick
        if (Math.hypot(launchVx, launchVy) < 90) {
          launchVx = Math.max(-750, Math.min(750, s.vx * 0.42));
          launchVy = Math.max(-750, Math.min(650, s.vy * 0.42));
        }

        // Give horizontal throws a clean upward parabolic loft
        if (Math.abs(launchVx) > 130 && launchVy > -110 && launchVy < 220) {
          launchVy = Math.min(launchVy - 115, -85);
        } else if (Math.hypot(launchVx, launchVy) < 60) {
          launchVy = -65;
        }

        s.action = "freefall";
        s.usingHoverboard = false;
        s.fetchingPropId = null;
        s.actionTimer = 0;
        s.vx = launchVx;
        s.vy = launchVy;
        s.skidVx = 0;
        s.bounceCount = 0;
        s.throwSpeed = Math.hypot(launchVx, launchVy);
        s.isTumbling = s.throwSpeed > 520;
        s.interactionAudioUntil = now + 4800;
        byteSound.playFling(s.throwSpeed);
        if (Math.abs(launchVx) > 20) {
          s.dir = launchVx >= 0 ? 1 : -1;
        }

        if (
          s.throwSpeed < 200 &&
          marqueeConveyorState.element &&
          marqueeConveyorState.element.isConnected
        ) {
          const mr = marqueeConveyorState.element.getBoundingClientRect();
          if (
            s.x >= mr.left &&
            s.x <= mr.right &&
            s.mouseY >= mr.top - 36 &&
            s.mouseY <= mr.bottom + 28 &&
            s.y > mr.top - 4
          ) {
            s.y = mr.top - 6;
            s.vy = -55;
          }
        }

        if (s.throwSpeed > 520) {
          const highQuotes = propsRef.current.msgs.flingHigh;
          s.bubble = highQuotes[Math.floor(Math.random() * highQuotes.length)];
          s.bubbleTag = null;
          s.bubbleTimer = 2.0;
        } else if (s.throwSpeed > 220) {
          const midQuotes = propsRef.current.msgs.flingMid;
          s.bubble = midQuotes[Math.floor(Math.random() * midQuotes.length)];
          s.bubbleTag = null;
          s.bubbleTimer = 1.8;
        } else {
          s.bubble = propsRef.current.msgs.flingLow;
          s.bubbleTag = null;
          s.bubbleTimer = 1.5;
        }
        s.pointerHistory = [];
        syncDiscreteUi();
      } else {
        s.pointerHistory = [];
        triggerInteractiveTrick();
      }
    };

    const recordPointerSample = (
      s: typeof simRef.current,
      clientX: number,
      clientY: number,
      now: number
    ) => {
      s.lastMouseX = s.mouseX;
      s.lastMouseY = s.mouseY;
      s.mouseX = clientX;
      s.mouseY = clientY;
      if (s.pointerDown) {
        s.pointerHistory.push({ x: clientX, y: clientY, t: now });
        if (s.pointerHistory.length > 16) {
          s.pointerHistory.shift();
        }
      }
    };

    let rectCache = new WeakMap<Element, DOMRect>();
    let lastRectSweepTime = performance.now();
    const invalidateRectCache = () => {
      rectCache = new WeakMap<Element, DOMRect>();
      lastRectSweepTime = performance.now();
    };
    invalidateRectCacheRef.current = invalidateRectCache;

    const getCachedRect = (el: Element): DOMRect => {
      let r = rectCache.get(el);
      if (!r) {
        r = el.getBoundingClientRect();
        rectCache.set(el, r);
      }
      return r;
    };

    let windowFocused =
      typeof document !== "undefined" ? document.hasFocus() : true;
    let lastFocusLostAt = windowFocused ? 0 : performance.now();

    const attrMemo = new WeakMap<Element, Record<string, string>>();
    const styleMemo = new WeakMap<Element, Record<string, string>>();

    const setAttr = (
      el: Element | null | undefined,
      name: string,
      val: string
    ) => {
      if (!el) return;
      let map = attrMemo.get(el);
      if (!map) {
        map = {};
        attrMemo.set(el, map);
      }
      if (map[name] === val) return;
      map[name] = val;
      el.setAttribute(name, val);
    };

    const setStyle = (
      el: (HTMLElement | SVGElement) | null | undefined,
      prop: "display" | "transform" | "opacity" | "width",
      val: string
    ) => {
      if (!el) return;
      let map = styleMemo.get(el);
      if (!map) {
        map = {};
        styleMemo.set(el, map);
      }
      if (map[prop] === val) return;
      map[prop] = val;
      el.style[prop] = val;
    };

    const fumbleHeldPropOnGrab = (
      s: typeof simRef.current,
      dragDx: number
    ) => {
      if (!s.currentEl || s.beltDropCooldown > 0) return;
      let fumbledType: PlantType | null = null;
      if (s.action === "coffee_sip") fumbledType = "coffee";
      else if (s.action === "ramen") fumbledType = "ramen_cup";
      else if (s.action === "coding") fumbledType = "duck";
      if (!fumbledType) return;

      const vwNow = window.innerWidth;
      const maxPlants = vwNow < 640 ? 4 : 7;
      const vxKick = Math.max(-130, Math.min(130, -dragDx * 2.4 + s.dir * 28));
      s.plantedProps.push({
        id: s.nextPlantId++,
        element: s.currentEl,
        originElement: s.currentEl,
        edge: "top",
        offsetRatio: s.offsetRatio,
        type: fumbledType,
        falling: true,
        fetchable: true,
        bounceCount: 0,
        x: Math.max(24, Math.min(vwNow - 24, s.x + s.dir * 8)),
        y: s.y - 24,
        vx: vxKick,
        vy: -110,
        rot: s.dir * 10,
        vrot: (vxKick >= 0 ? 1 : -1) * 260,
      });
      while (s.plantedProps.length > maxPlants) {
        const removed = s.plantedProps.shift();
        if (removed) plantedDomRefs.current.delete(removed.id);
      }
      s.beltDropCooldown = 2.2;
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = simRef.current;
      const now = performance.now();
      s.lastUserActivity = now;
      if (s.action === "sleep" && !s.focusSleep) {
        s.action = "walk";
        s.actionTimer = 0;
        s.actionDuration = 1.4;
        s.bubble = propsRef.current.msgs.wakeReady;
        s.bubbleTag = null;
        s.bubbleTimer = 1.8;
        syncDiscreteUi();
      }
      if (!s.focusSleep) {
        ensureRafRef.current?.();
      }

      recordPointerSample(s, e.clientX, e.clientY, now);

      if (s.pointerDown && s.action !== "dragging") {
        const dist = Math.hypot(
          e.clientX - s.pointerStartX,
          e.clientY - s.pointerStartY
        );
        if (dist > 7) {
          fumbleHeldPropOnGrab(s, e.clientX - s.pointerStartX);
          markByteExplicitlyAwake();
          s.focusSleep = false;
          s.isTumbling = false;
          s.fetchingPropId = null;
          s.airRescueNext = null;
          s.noLedgeElapsed = 0;
          s.grappleSwingAngle = 0;
          s.grappleSwingVel = 0;
          s.interactionAudioUntil = now + 5000;
          byteSound.unlock();
          byteSound.playGrab();
          s.action = "dragging";
          s.usingHoverboard = false;
          s.currentEl = null;
          s.skidVx = 0;
          s.bubble = propsRef.current.msgs.dragWaaah;
          s.bubbleTag = null;
          s.bubbleTimer = 4.0;
          syncDiscreteUi();
          ensureRafRef.current?.();
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const s = simRef.current;
      if (!s.pointerDown || e.touches.length === 0) return;
      const touch = e.touches[0];
      const now = performance.now();
      s.lastUserActivity = now;
      recordPointerSample(s, touch.clientX, touch.clientY, now);

      if (s.action !== "dragging") {
        const dist = Math.hypot(
          touch.clientX - s.pointerStartX,
          touch.clientY - s.pointerStartY
        );
        if (dist > 7) {
          fumbleHeldPropOnGrab(s, touch.clientX - s.pointerStartX);
          markByteExplicitlyAwake();
          s.focusSleep = false;
          s.isTumbling = false;
          s.fetchingPropId = null;
          s.airRescueNext = null;
          s.noLedgeElapsed = 0;
          s.grappleSwingAngle = 0;
          s.grappleSwingVel = 0;
          s.interactionAudioUntil = now + 5000;
          byteSound.unlock();
          byteSound.playGrab();
          s.action = "dragging";
          s.usingHoverboard = false;
          s.currentEl = null;
          s.skidVx = 0;
          s.bubble = propsRef.current.msgs.dragWaaah;
          s.bubbleTag = null;
          s.bubbleTimer = 4.0;
          syncDiscreteUi();
          ensureRafRef.current?.();
        }
      }
    };

    const onScroll = () => {
      const s = simRef.current;
      const now = performance.now();
      s.lastUserActivity = now;
      invalidateRectCache();

      // Guided tour drives Byte explicitly, so skip scroll-reactive repositioning
      if (tourActiveRef.current) {
        s.lastScrollY = window.scrollY;
        s.lastScrollTime = now;
        s.scrollDeltaAccum = 0;
        ensureRafRef.current?.();
        return;
      }

      // In Focus Sleep mode, stay completely stationary so the user can read/focus
      if (s.focusSleep) {
        s.lastScrollY = window.scrollY;
        s.lastScrollTime = now;
        if (s.plantedProps.length > 0) {
          ensureRafRef.current?.();
        }
        return;
      }

      if (s.action === "sleep") {
        s.action = "walk";
        s.actionTimer = 0;
        s.actionDuration = 1.2;
        syncDiscreteUi();
      }
      ensureRafRef.current?.();

      const curY = window.scrollY;
      const dy = curY - s.lastScrollY;
      const scrollDtMs = Math.max(4, now - (s.lastScrollTime || now - 16));
      const scrollSpeedPxPerSec = Math.abs(dy) / (scrollDtMs / 1000);
      s.lastScrollY = curY;
      s.lastScrollTime = now;

      // Accumulate scroll delta across 60Hz-120Hz mobile touch events
      if (dy * s.scrollDeltaAccum < 0) {
        s.scrollDeltaAccum = dy;
      } else {
        s.scrollDeltaAccum = Math.max(-240, Math.min(240, s.scrollDeltaAccum + dy));
      }

      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const isMobile = vw < 640;
      const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
      const mobileScale = isMobile ? 0.82 : 1;
      const padX = isMobile ? 16 : 22;
      const screenEdgePad = isMobile ? 28 : 24;

      const inAerialTransition =
        s.action === "jump" ||
        s.action === "glide" ||
        s.action === "jetpack" ||
        s.action === "batman_grapple" ||
        s.action === "ladder";

      const isAirborneHold =
        s.action === "air_glide" ||
        s.action === "grapple_hang" ||
        s.action === "air_hover";

      // While dangling from the sticky navbar Bat-line, inject subtle scroll-momentum sway
      if (s.action === "grapple_hang") {
        const kick = Math.max(-1.2, Math.min(1.2, dy * 0.011));
        s.grappleSwingVel = Math.max(
          -2.6,
          Math.min(2.6, s.grappleSwingVel + kick)
        );
      }

      if (inAerialTransition && s.airRescueNext === null) {
        s.startY = Math.max(
          minSafeTopY - 24,
          Math.min(maxSafeBottomY + 20, s.startY - dy)
        );
        s.y = Math.max(
          minSafeTopY - 24,
          Math.min(maxSafeBottomY + 20, s.y - dy)
        );
        s.ledgeY = Math.max(
          minSafeTopY - 24,
          Math.min(maxSafeBottomY + 20, s.ledgeY - dy)
        );
        for (const puff of s.jetPuffs) {
          puff.y -= dy;
        }
      }

      let cardStillComfortable = false;

      if (
        s.currentEl &&
        s.currentEl.isConnected &&
        !s.usingHoverboard &&
        !inAerialTransition &&
        !isAirborneHold &&
        s.action !== "freefall" &&
        s.action !== "dragging"
      ) {
        const r = getCachedRect(s.currentEl);
        const edgeY = r.top;

        if (edgeY >= minSafeTopY && edgeY <= maxSafeBottomY) {
          const left = Math.max(screenEdgePad, r.left + padX);
          const right = Math.min(vw - screenEdgePad, r.right - padX);
          s.x = left + (right - left) * s.offsetRatio;
          s.y = edgeY;
          s.ledgeY = edgeY;

          setStyle(
            charWrapperRef.current,
            "transform",
            `translate3d(${(s.x - 26).toFixed(2)}px, ${(s.y - 50).toFixed(
              2
            )}px, 0) scale(${mobileScale})`
          );
          cardStillComfortable = true;
        }
      }

      if (cardStillComfortable) return;

      const platforms = getVisiblePlatforms();
      if (!platforms.length) return;

      // If Byte is gliding, hanging on the Bat-line, or hovering with no ledge,
      // smoothly detach and land as soon as a real card enters the hysteresis comfort band
      if (isAirborneHold) {
        const comfortable = platforms.filter(
          (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
        );
        if (comfortable.length > 0) {
          const landingTarget = pickBestPlatform(
            comfortable,
            vh * 0.52,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (landingTarget) {
            s.scrollDeltaAccum = 0;
            startTransitionToPlatform(s, landingTarget, s.x, true);
          }
        }
        return;
      }

      if (s.airRescueNext !== null) return;

      const isFastScroll =
        Math.abs(dy) > 60 ||
        Math.abs(s.scrollDeltaAccum) > 110 ||
        scrollSpeedPxPerSec > 1200;

      // Scrolling UP and current ledge dropped near/off bottom of screen
      if (
        (s.scrollDeltaAccum < -8 || s.y > maxSafeBottomY - 10) &&
        dy < 0 &&
        s.action !== "jetpack" &&
        s.action !== "batman_grapple" &&
        s.action !== "ladder" &&
        s.action !== "dragging"
      ) {
        const upper = pickBestPlatform(
          platforms,
          vh * 0.44,
          minSafeTopY,
          vh * 0.65,
          s.currentEl,
          s.currentEdge
        );
        if (upper) {
          s.scrollDeltaAccum = 0;
          s.usingHoverboard = false;
          s.airRescueNext = null;
          const ty = upper.top;
          const canDropVerticalLadder =
            !isFastScroll &&
            s.x >= upper.left + 14 &&
            s.x <= upper.right - 14;
          const upMode = chooseUpwardClimbMode(
            canDropVerticalLadder,
            isFastScroll || dy < -38
          );

          if (upMode === "ladder" && canDropVerticalLadder) {
            const ratio =
              (s.x - upper.left) / Math.max(40, upper.right - upper.left);
            s.action = "ladder";
            s.isBatman = false;
            s.batmanTimer = 0;
            s.actionTimer = 0;
            s.actionDuration = 0.85;
            s.startX = s.x;
            s.startY = Math.min(vh - 36, Math.max(s.y, ty + 110));
            s.targetEl = upper.element;
            s.targetEdge = upper.edge;
            s.targetRatio = ratio;
            s.targetX = s.x;
            s.targetY = ty;
            s.bubble = propsRef.current.msgs.climbingLadder;
            s.bubbleTag = null;
            s.bubbleTimer = 2.0;
            syncDiscreteUi();
          } else {
            const clampedX = Math.max(
              upper.left + 14,
              Math.min(upper.right - 14, s.x + (Math.random() - 0.5) * 90)
            );
            const ratio =
              (clampedX - upper.left) /
              Math.max(40, upper.right - upper.left);

            if (upMode === "jetpack") {
              s.action = "jetpack";
              s.isBatman = false;
              s.batmanTimer = 0;
              s.actionTimer = 0;
              s.actionDuration = isFastScroll ? 0.56 : 0.92;
              s.startX = s.x;
              s.startY = Math.min(vh - 36, Math.max(s.y, ty + 135));
              s.targetEl = upper.element;
              s.targetEdge = upper.edge;
              s.targetRatio = ratio;
              s.targetX = clampedX;
              s.targetY = ty;
              s.jetPuffs = [];
              s.jetPuffSpawnTimer = 0;
              const jetQuotes = [
                "Jetpack ignited! 🚀",
                "Plasma thrusters! 🔥",
                "Vectored boost! ⚡",
              ];
              s.bubble =
                jetQuotes[Math.floor(Math.random() * jetQuotes.length)];
              s.bubbleTimer = 2.1;
              syncDiscreteUi();
            } else {
              s.action = "batman_grapple";
              s.isBatman = true;
              s.batmanTimer = 4.5;
              s.actionTimer = 0;
              s.actionDuration = isFastScroll ? 0.52 : 0.76;
              s.startX = s.x;
              s.startY = Math.min(vh - 36, Math.max(s.y, ty + 135));
              s.targetEl = upper.element;
              s.targetEdge = upper.edge;
              s.targetRatio = ratio;
              s.targetX = clampedX;
              s.targetY = ty;
              const batQuotes = [
                "I'm Batman. 🦇",
                "Grappling up!",
                "Bat-hook latched!",
              ];
              s.bubble =
                batQuotes[Math.floor(Math.random() * batQuotes.length)];
              s.bubbleTimer = 2.0;
              syncDiscreteUi();
            }
          }
        }
      } else if (
        (s.scrollDeltaAccum > 8 || s.y < minSafeTopY + 8) &&
        dy >= 0 &&
        s.action !== "glide" &&
        s.action !== "jetpack" &&
        s.action !== "batman_grapple" &&
        s.action !== "jump" &&
        s.action !== "freefall" &&
        s.action !== "dragging"
      ) {
        // Scrolling DOWN and current ledge rose into top zone -> Glide down to lower-middle comfort zone!
        const lower = pickBestPlatform(
          platforms,
          vh * 0.58,
          minSafeTopY + 24,
          maxSafeBottomY,
          s.currentEl,
          s.currentEdge
        );
        if (lower) {
          s.scrollDeltaAccum = 0;
          s.usingHoverboard = false;
          s.airRescueNext = null;
          const clampedX = Math.max(
            lower.left + 14,
            Math.min(lower.right - 14, s.x + (Math.random() - 0.5) * 110)
          );
          const ratio =
            (clampedX - lower.left) /
            Math.max(40, lower.right - lower.left);
          s.action = "glide";
          s.actionTimer = 0;
          s.actionDuration = isFastScroll ? 0.52 : 0.78;
          s.startX = s.x;
          s.startY = Math.max(minSafeTopY, Math.min(s.y, lower.top - 90));
          s.targetEl = lower.element;
          s.targetEdge = lower.edge;
          s.targetRatio = ratio;
          s.targetX = clampedX;
          s.targetY = lower.top;
          s.bubble = s.isBatman ? propsRef.current.msgs.batGlide : propsRef.current.msgs.glideDown;
          s.bubbleTag = null;
          s.bubbleTimer = 1.9;
          syncDiscreteUi();
        }
      }
    };

    const onResize = () => {
      invalidateRectCache();
      refreshCardCache();
      ensureRafRef.current?.();
    };

    const onWindowFocus = () => {
      const s = simRef.current;
      windowFocused = true;
      s.lastUserActivity = performance.now();
      if (!s.focusSleep) {
        if (s.action === "sleep") {
          s.action = "walk";
          s.actionTimer = 0;
          s.actionDuration = 1.3;
          syncDiscreteUi();
        }
        ensureRafRef.current?.();
      }
    };

    const onWindowBlur = () => {
      windowFocused = false;
      lastFocusLostAt = performance.now();
      releasePointerAndDrop();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", releasePointerAndDrop, { passive: true });
    window.addEventListener("pointercancel", releasePointerAndDrop, {
      passive: true,
    });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", releasePointerAndDrop, { passive: true });
    window.addEventListener("touchcancel", releasePointerAndDrop, {
      passive: true,
    });
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    let lastTime = performance.now();
    let lastRenderTime = 0;
    let rafId = 0;
    let bodyScrollLocked = document.body.style.overflow === "hidden";

    const getHeaderAnchorY = (): number => {
      const hdr = document.querySelector("header");
      if (hdr) {
        const b = getCachedRect(hdr).bottom;
        if (b >= 40 && b <= 92) return b;
      }
      return 57;
    };

    const startAirborneGlide = (
      s: typeof simRef.current,
      vw: number,
      vh: number,
      isMobile: boolean
    ) => {
      const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
      const screenEdgePad = isMobile ? 28 : 24;
      s.currentEl = null;
      s.targetEl = null;
      s.nextJumpData = null;
      s.usingHoverboard = false;
      s.airRescueNext = null;
      s.noLedgeElapsed = 0;
      s.airPlatformCheckTimer = 0;
      s.grappleSwingAngle = 0;
      s.grappleSwingVel = 0;
      s.isTumbling = false;
      s.throwSpeed = 0;
      s.bounceCount = 0;
      s.vx = 0;
      s.vy = 0;
      s.skidVx = 0;
      s.x = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
      s.y = Math.max(minSafeTopY + 12, Math.min(maxSafeBottomY - 40, s.y));
      s.ledgeY = s.y;
      s.dir = s.x > vw * 0.55 ? -1 : 1;
      s.action = "air_glide";
      s.actionTimer = 0;
      s.actionDuration = 12;
      if (!s.bubble) {
        s.bubble = s.isBatman ? propsRef.current.msgs.batGlideForLedge : propsRef.current.msgs.glideForLedge;
        s.bubbleTag = null;
        s.bubbleTimer = 2.0;
      }
      syncDiscreteUi();
    };

    const triggerBottomRescue = (
      s: typeof simRef.current,
      vw: number,
      vh: number,
      isMobile: boolean
    ) => {
      const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
      const screenEdgePad = isMobile ? 28 : 24;
      s.currentEl = null;
      s.targetEl = null;
      s.nextJumpData = null;
      s.usingHoverboard = false;
      s.noLedgeElapsed = 0;
      s.airPlatformCheckTimer = 0;
      s.isTumbling = false;
      s.throwSpeed = 0;
      s.bounceCount = 0;
      s.vx = 0;
      s.vy = 0;
      s.skidVx = 0;
      s.startX = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
      s.startY = Math.min(vh - (isMobile ? 74 : 68), Math.max(minSafeTopY, s.y));

      // Concept C weighted rescue: Batman Grapple Dangle (~60%) vs Jetpack -> Hoverboard (~40%)
      let useGrapple: boolean;
      if (s.lastRescueMode === null) {
        useGrapple = true;
      } else if (s.lastRescueMode === "air_hover") {
        useGrapple = Math.random() < 0.78;
      } else {
        useGrapple = Math.random() < 0.42;
      }

      if (useGrapple) {
        const anchorY = getHeaderAnchorY();
        const anchorX = vw - (isMobile ? 46 : 58);
        const ropeLen = isMobile
          ? Math.min(110, Math.max(72, vh * 0.13))
          : Math.min(130, Math.max(88, vh * 0.145));
        const mobileScaleNow = isMobile ? 0.82 : 1;
        const hangY = anchorY + ropeLen + 30 * mobileScaleNow;

        s.lastRescueMode = "grapple_hang";
        s.airRescueNext = "grapple_hang";
        s.grappleAnchorX = anchorX;
        s.grappleAnchorY = anchorY;
        s.grappleRopeLen = ropeLen;
        s.grappleSwingAngle = 0;
        s.grappleSwingVel = 0;
        s.isBatman = true;
        s.batmanTimer = 8.0;
        s.targetX = anchorX;
        s.targetY = hangY;
        s.dir = -1;
        s.action = "batman_grapple";
        s.actionTimer = 0;
        s.actionDuration = 0.78;
        const batRescueQuotes = [
          "Bat-hook deployed! 🦇",
          "I am the night! 🦇",
          "Grappling the navbar! 🦇",
        ];
        s.bubble =
          batRescueQuotes[Math.floor(Math.random() * batRescueQuotes.length)];
        s.bubbleTimer = 2.4;
        if (performance.now() <= s.interactionAudioUntil) {
          byteSound.playTapTrick("batman");
        }
      } else {
        const hoverX = vw - (isMobile ? 42 : 58);
        const hoverY = Math.max(
          minSafeTopY + 56,
          Math.min(vh * 0.42, maxSafeBottomY - 120)
        );
        s.lastRescueMode = "air_hover";
        s.airRescueNext = "air_hover";
        s.airHoverBaseY = hoverY;
        s.isBatman = false;
        s.batmanTimer = 0;
        s.targetX = hoverX;
        s.targetY = hoverY;
        s.dir = -1;
        s.action = "jetpack";
        s.actionTimer = 0;
        s.actionDuration = 0.82;
        s.jetPuffs = [];
        s.jetPuffSpawnTimer = 0;
        const jetRescueQuotes = [
          "No ledge? Thrusters ON! 🚀",
          "Going anti-grav! ⚡",
          "Hovering till the next card! 🛹",
        ];
        s.bubble =
          jetRescueQuotes[Math.floor(Math.random() * jetRescueQuotes.length)];
        s.bubbleTimer = 2.4;
        if (performance.now() <= s.interactionAudioUntil) {
          byteSound.playFling(480);
        }
      }
      syncDiscreteUi();
    };

    const startTransitionToPlatform = (
      s: typeof simRef.current,
      target: PlatformInfo,
      targetXCoord?: number,
      immediate = false
    ) => {
      const wasGrappleHang = s.action === "grapple_hang";
      s.usingHoverboard = false;
      s.airRescueNext = null;
      s.noLedgeElapsed = 0;
      s.grappleSwingAngle = 0;
      s.grappleSwingVel = 0;
      const canDropVerticalLadder =
        s.x >= target.left + 14 && s.x <= target.right - 14;

      let tx =
        targetXCoord !== undefined
          ? Math.max(target.left + 14, Math.min(target.right - 14, targetXCoord))
          : target.left +
            (target.right - target.left) * (0.2 + Math.random() * 0.6);
      const ty = target.top;

      let mode: "jump" | "glide" | "jetpack" | "batman_grapple" | "ladder" =
        "jump";
      if (ty < s.y - 115) {
        mode = chooseUpwardClimbMode(canDropVerticalLadder, false);
        if (mode === "ladder") {
          tx = s.x;
        }
      } else if (ty > s.y + 130) {
        mode = "glide";
      }

      const ratio =
        (tx - target.left) / Math.max(40, target.right - target.left);
      s.dir = tx >= s.x ? 1 : -1;

      if (immediate) {
        s.nextJumpData = null;
        s.startX = s.x;
        s.startY = Math.max(96, Math.min(window.innerHeight - 36, s.y));
        s.targetEl = target.element;
        s.targetEdge = "top";
        s.targetRatio = ratio;
        s.targetX = tx;
        s.targetY = ty;
        s.action = mode;
        s.actionTimer = 0;
        if (mode === "jetpack") {
          s.isBatman = false;
          s.batmanTimer = 0;
          s.actionDuration = 0.78;
          s.jetPuffs = [];
          s.jetPuffSpawnTimer = 0;
        } else if (mode === "batman_grapple") {
          s.isBatman = true;
          s.batmanTimer = 4.5;
          s.actionDuration = 0.68;
        } else if (mode === "ladder") {
          s.isBatman = false;
          s.startX = s.x;
          s.targetX = s.x;
          s.actionDuration = 0.82;
        } else if (mode === "glide") {
          s.actionDuration = 0.68;
          if (wasGrappleHang) {
            s.isBatman = true;
            s.batmanTimer = Math.max(s.batmanTimer, 2.8);
            if (!s.summonedFlight) {
              s.bubble = propsRef.current.msgs.batGlide;
              s.bubbleTag = null;
              s.bubbleTimer = 1.9;
            }
          }
        } else {
          s.actionDuration = 0.48;
          s.scaleY = 1.18;
          s.scaleYVel = 2.0;
          if (wasGrappleHang) {
            s.isBatman = true;
            s.batmanTimer = Math.max(s.batmanTimer, 2.6);
          }
        }
        syncDiscreteUi();
        return;
      }

      s.action = "jump_prep";
      s.actionTimer = 0;
      s.actionDuration = 0.11;
      s.scaleY = 0.74;
      s.scaleYVel = -2.2;
      s.nextJumpData = {
        el: target.element,
        edge: target.edge,
        ratio,
        tx,
        ty,
        mode,
      };
      syncDiscreteUi();
    };

    flyToElementRef.current = (
      el: Element,
      bubble: string,
      landingAction?: CompanionAction,
      ratioOverride?: number
    ) => {
      if (!el.isConnected) return false;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isMobile = vw < 640;
      const padX = isMobile ? 16 : 22;
      const screenEdgePad = isMobile ? 28 : 24;
      const r = el.getBoundingClientRect();
      let left = Math.max(screenEdgePad, r.left + padX);
      const perchCfg = propsRef.current.landingPerch;
      if (
        vw >= 640 &&
        vw < 1024 &&
        perchCfg?.tabletAdjustSelector &&
        el.matches(perchCfg.tabletAdjustSelector)
      ) {
        left = Math.max(left, r.left + Math.min(168, r.width * 0.24));
      }
      const right = Math.min(vw - screenEdgePad, r.right - padX);
      if (right - left < 36 || r.top < 84 || r.top > vh - 24) return false;

      const ratio = Math.max(0.08, Math.min(0.92, ratioOverride ?? 0.5));
      const tx = left + (right - left) * ratio;

      let avoidAbove = false;
      const parentSec = el.closest("section[id]");
      const secHeader = parentSec?.firstElementChild;
      if (secHeader) {
        const hdrRect = secHeader.getBoundingClientRect();
        if (r.top >= hdrRect.bottom - 8 && r.top - hdrRect.bottom < 94) {
          avoidAbove = true;
        }
      }
      const isSecondaryMob =
        Boolean(perchCfg?.secondarySelector) &&
        el.matches(perchCfg!.secondarySelector!);
      if (
        isMobile &&
        isSecondaryMob &&
        tx < r.left + r.width * (perchCfg?.mobileSecondaryRatio ?? 0.68)
      ) {
        avoidAbove = true;
      }

      const s = simRef.current;
      s.focusSleep = false;
      s.isTumbling = false;
      s.fetchingPropId = null;
      s.pointerDown = false;
      s.activePointerId = null;
      s.airRescueNext = null;
      s.noLedgeElapsed = 0;
      s.grappleSwingAngle = 0;
      s.grappleSwingVel = 0;
      s.vx = 0;
      s.skidVx = 0;
      s.avoidHeaderAbove = avoidAbove;
      s.tourLandingAction = landingAction ?? null;
      s.lastUserActivity = performance.now();
      s.bubble = bubble;
      s.bubbleTag = null;
      s.bubbleTimer = 4.5;

      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (
        reduceMotion ||
        (s.currentEl === el && s.action !== "freefall" && s.action !== "dragging")
      ) {
        s.currentEl = el;
        s.currentEdge = "top";
        s.usingHoverboard = false;
        s.summonedFlight = false;
        s.tourLandingAction = null;
        s.offsetRatio = ratio;
        s.x = tx;
        s.y = r.top;
        s.ledgeY = r.top;
        s.tiltDeg = 0;
        s.action = landingAction || "wave";
        s.actionTimer = 0;
        s.actionDuration = 4.2;
        syncDiscreteUi();
        ensureRafRef.current?.();
        return true;
      }

      s.summonedFlight = true;
      startTransitionToPlatform(
        s,
        {
          element: el,
          edge: "top",
          left,
          right,
          top: r.top,
          context: detectPlatformContext(el),
        },
        tx,
        true
      );
      ensureRafRef.current?.();
      return true;
    };

    const onDoubleClickSummon = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (
        guidePopoverRef.current?.contains(target) ||
        controlPillRef.current?.contains(target) ||
        tourChipRef.current?.contains(target)
      ) {
        return;
      }

      const p = propsRef.current;
      const marqueeEl = target.closest('[data-byte-ledge="marquee"]');
      if (
        !marqueeEl &&
        target.closest(
          `button, a, input, textarea, select, label, summary, video, audio, canvas, [contenteditable='true'], [role='button'], [role='tab'], [role='slider'], nav, ${p.effectiveExcludeSelector}`
        )
      ) {
        return;
      }

      let ledgeEl: Element | null =
        marqueeEl || target.closest(p.effectivePlatformSelector);
      if (!ledgeEl && p.autoDetectLedges) {
        let bestDepth = -1;
        for (const cand of cachedCardElementsRef.current) {
          if (!cand.isConnected || !cand.contains(target)) continue;
          let depth = 0;
          let cur: Element | null = cand;
          while (cur) {
            depth += 1;
            cur = cur.parentElement;
          }
          if (depth > bestDepth) {
            bestDepth = depth;
            ledgeEl = cand;
          }
        }
      }
      if (
        !ledgeEl ||
        !isValidLedgeElement(ledgeEl, p.effectiveExcludeSelector, {
          allowCardLinks: false,
        })
      ) {
        return;
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isMobile = vw < 640;
      const padX = isMobile ? 16 : 22;
      const screenEdgePad = isMobile ? 28 : 24;
      const r = ledgeEl.getBoundingClientRect();
      const left = Math.max(screenEdgePad, r.left + padX);
      const right = Math.min(vw - screenEdgePad, r.right - padX);

      if (r.top < 84 || r.top > vh - 24 || right - left < 36) return;
      const allowFullZone =
        ledgeEl.hasAttribute("data-byte-ledge") ||
        ledgeEl.getAttribute("data-byte-summon-zone") === "full";
      if (!allowFullZone && e.clientY > r.top + 130) {
        return;
      }

      if (marqueeEl) {
        window.getSelection()?.removeAllRanges();
      }

      const s = simRef.current;
      markByteExplicitlyAwake();
      s.focusSleep = false;
      s.isTumbling = false;
      s.fetchingPropId = null;
      s.tourLandingAction = null;
      s.summonedFlight = true;
      s.lastUserActivity = performance.now();
      byteSound.unlock();
      byteSound.playFling(360);
      s.bubble = marqueeEl
        ? propsRef.current.msgs.summonBelt
        : propsRef.current.msgs.summonDefault;
      s.bubbleTag = null;
      s.bubbleTimer = 2.5;

      startTransitionToPlatform(
        s,
        {
          element: ledgeEl,
          edge: "top",
          left,
          right,
          top: r.top,
          context: detectPlatformContext(ledgeEl),
        },
        e.clientX,
        true
      );
      ensureRafRef.current?.();
    };

    const onExternalTranslucency = (evt: Event) => {
      const detail = (evt as CustomEvent<ByteTranslucencyDetail>).detail;
      if (!detail) return;
      const s = simRef.current;
      if (!detail.active || detail.alpha >= 0.999) {
        s.externalAlpha = 1;
        s.externalAlphaSource = null;
      } else {
        s.externalAlpha = Math.max(0.22, Math.min(1, detail.alpha));
        s.externalAlphaSource = detail.sourceEl ?? null;
      }
      s.lastUserActivity = performance.now();
      ensureRafRef.current?.();
    };

    const onExternalReaction = (evt: Event) => {
      const detail = (evt as CustomEvent<ByteReactionDetail>).detail;
      if (!detail) return;
      const s = simRef.current;
      if (
        tourActiveRef.current ||
        s.focusSleep ||
        s.pointerDown ||
        s.action === "dragging" ||
        s.isTumbling
      ) {
        return;
      }

      s.lastUserActivity = performance.now();
      s.fetchingPropId = null;

      if (detail.sourceEl && detail.sourceEl.isConnected) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const isMobile = vw < 640;
        const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
        const padX = isMobile ? 16 : 22;
        const screenEdgePad = isMobile ? 28 : 24;

        let candidateLedge: Element | null = detail.sourceEl;
        let lr = candidateLedge.getBoundingClientRect();
        if (lr.top < minSafeTopY) {
          const innerLedge = detail.sourceEl.querySelector(
            '[data-byte-ledge="true"]'
          );
          if (innerLedge) {
            const ir = innerLedge.getBoundingClientRect();
            if (ir.top >= minSafeTopY && ir.top <= maxSafeBottomY) {
              candidateLedge = innerLedge;
              lr = ir;
            }
          }
        }

        const lLeft = Math.max(screenEdgePad, lr.left + padX);
        const lRight = Math.min(vw - screenEdgePad, lr.right - padX);
        if (s.x !== undefined) {
          s.dir = (lr.left + lr.right) * 0.5 >= s.x ? 1 : -1;
        }

        const canHopToSim =
          candidateLedge &&
          s.currentEl !== candidateLedge &&
          lr.top >= minSafeTopY &&
          lr.top <= maxSafeBottomY &&
          lRight - lLeft >= 36 &&
          Math.abs(s.y - lr.top) > 190 &&
          (s.action === "walk" ||
            s.action === "idle" ||
            s.action === "sleep" ||
            s.action === "air_glide" ||
            s.action === "grapple_hang" ||
            s.action === "air_hover");

        if (canHopToSim && candidateLedge) {
          s.summonedFlight = true;
          s.bubble = detail.bubble;
      s.bubbleTag = null;
          s.bubbleTimer = 3.0;
          startTransitionToPlatform(
            s,
            {
              element: candidateLedge,
              edge: "top",
              left: lLeft,
              right: lRight,
              top: lr.top,
              context: detectPlatformContext(candidateLedge),
            },
            undefined,
            true
          );
          ensureRafRef.current?.();
          return;
        }
      }

      if (
        s.action !== "jump" &&
        s.action !== "glide" &&
        s.action !== "air_glide" &&
        s.action !== "jetpack" &&
        s.action !== "batman_grapple" &&
        s.action !== "grapple_hang" &&
        s.action !== "air_hover" &&
        s.action !== "ladder" &&
        s.action !== "freefall"
      ) {
        s.action = detail.action;
        s.actionTimer = 0;
        s.actionDuration =
          detail.duration ?? (detail.action === "backflip" ? 0.75 : 2.9);
        s.scaleY = 0.8;
        s.scaleYVel = 3.6;
      }
      s.bubble = detail.bubble;
      s.bubbleTag = null;
      s.bubbleTimer = 3.0;
      syncDiscreteUi();
      ensureRafRef.current?.();
    };

    const reactEvt = propsRef.current.resolvedEvents.reaction;
    const transEvt = propsRef.current.resolvedEvents.translucency;
    window.addEventListener("dblclick", onDoubleClickSummon);
    window.addEventListener(reactEvt, onExternalReaction);
    window.addEventListener(transEvt, onExternalTranslucency);

    const pickContextualIdleAction = (
      context: string,
      s: typeof simRef.current,
      now: number
    ) => {
      const unfocusedIdle = !windowFocused && now - lastFocusLostAt > 8000;
      if (unfocusedIdle || now - s.lastUserActivity > 25000) {
        s.action = "sleep";
        s.actionTimer = 0;
        s.actionDuration = 5.0;
        s.bubble = unfocusedIdle ? null : propsRef.current.msgs.powerNap;
        s.bubbleTag = null;
        s.bubbleTimer = unfocusedIdle ? 0 : 2.6;
        syncDiscreteUi();
        return;
      }

      const roll = Math.random();
      const p = propsRef.current;
      const m = p.msgs;
      if (context === "marquee") {
        if (roll < 0.44) {
          s.action = Math.random() < 0.55 ? "coffee_sip" : "ramen";
          s.actionTimer = 0;
          s.actionDuration = 2.8;
          s.bubble = m.beltRide[Math.floor(Math.random() * m.beltRide.length)];
          s.bubbleTag = null;
          s.bubbleTimer = 2.4;
          syncDiscreteUi();
          return;
        }
        s.action = "walk";
        s.actionTimer = 0;
        s.actionDuration = 2.6 + Math.random() * 1.4;
        s.bubble = m.beltCardio[Math.floor(Math.random() * m.beltCardio.length)];
        s.bubbleTag = null;
        s.bubbleTimer = 2.3;
        syncDiscreteUi();
        return;
      }

      if (
        s.plantCooldown <= 0 &&
        roll < 0.26 &&
        s.currentEl &&
        s.currentEl !== marqueeConveyorState.element
      ) {
        s.action = "planting";
        s.actionTimer = 0;
        s.actionDuration = 1.2;
        s.plantCooldown = 14 + Math.random() * 6;
        s.bubble = m.plantingGift;
        s.bubbleTag = null;
        s.bubbleTimer = 2.0;
        syncDiscreteUi();
        return;
      }

      if (s.currentEl) {
        const res = resolvePlatformContext(s.currentEl, p.contextRules, p.pathname);
        if (res.source === "inline" && res.inlineMessage) {
          s.action = res.inlineAction ?? "wave";
          s.actionTimer = 0;
          s.actionDuration = s.action === "backflip" ? 0.75 : 3.2;
          s.bubble = res.inlineMessage;
          s.bubbleTag = null;
          s.bubbleTimer = 2.9;
          syncDiscreteUi();
          return;
        }
        if (res.rule && roll < (res.rule.chance ?? 0.8)) {
          const rule = res.rule;
          let chosenAction: CompanionAction = "coding";
          if (typeof rule.backflipChance === "number" && rule.actions.includes("backflip")) {
            if (Math.random() < rule.backflipChance) {
              chosenAction = "backflip";
            } else {
              const others = rule.actions.filter((a) => a !== "backflip");
              chosenAction = others.length
                ? others[Math.floor(Math.random() * others.length)]
                : "backflip";
            }
          } else if (rule.actions.length) {
            chosenAction = rule.actions[Math.floor(Math.random() * rule.actions.length)];
          }
          s.action = chosenAction;
          s.actionTimer = 0;
          s.actionDuration =
            rule.actionDurations?.[chosenAction] ??
            rule.actionDuration ??
            (chosenAction === "backflip" ? 0.75 : 3.2);
          if (rule.messages.length) {
            s.bubble = rule.messages[Math.floor(Math.random() * rule.messages.length)];
            s.bubbleTag = null;
            s.bubbleTimer = rule.bubbleDuration ?? 2.7;
          }
          syncDiscreteUi();
          return;
        }
        if (res.source === "fallback") {
          const fb = p.fallbackMessages;
          if (roll < (fb.chance ?? 0.72)) {
            let chosenAction: CompanionAction = "coding";
            if (typeof fb.backflipChance === "number" && fb.actions.includes("backflip")) {
              if (Math.random() < fb.backflipChance) {
                chosenAction = "backflip";
              } else {
                const others = fb.actions.filter((a) => a !== "backflip");
                chosenAction = others.length
                  ? others[Math.floor(Math.random() * others.length)]
                  : "backflip";
              }
            } else if (fb.actions.length) {
              chosenAction = fb.actions[Math.floor(Math.random() * fb.actions.length)];
            }
            s.action = chosenAction;
            s.actionTimer = 0;
            s.actionDuration =
              fb.actionDurations?.[chosenAction] ??
              fb.actionDuration ??
              (chosenAction === "backflip" ? 0.75 : 3.2);
            if (fb.messages.length) {
              s.bubble = fb.messages[Math.floor(Math.random() * fb.messages.length)];
              s.bubbleTag = null;
              s.bubbleTimer = fb.bubbleDuration ?? 2.5;
            }
            syncDiscreteUi();
            return;
          }
        }
      }

      if (roll < 0.2) {
        s.action = "ramen";
        s.actionTimer = 0;
        s.actionDuration = 3.2;
        s.bubble = propsRef.current.msgs.idleRamen;
        s.bubbleTag = null;
        s.bubbleTimer = 2.4;
      } else if (roll < 0.38) {
        s.action = "music";
        s.actionTimer = 0;
        s.actionDuration = 3.2;
        s.bubble = propsRef.current.msgs.idleMusic;
        s.bubbleTag = null;
        s.bubbleTimer = 2.4;
      } else if (roll < 0.52) {
        s.action = "coffee_sip";
        s.actionTimer = 0;
        s.actionDuration = 3.0;
        s.bubble = propsRef.current.msgs.idleCoffee;
        s.bubbleTag = null;
        s.bubbleTimer = 2.2;
      } else {
        s.action = "idle";
        s.actionTimer = 0;
        s.actionDuration = 1.4 + Math.random() * 1.2;
      }
      syncDiscreteUi();
    };

    const dropItemFromByte = (
      beltElement: Element,
      vxHint: number,
      vyHint: number,
      isMob: boolean,
      forceWipeout = false
    ): PlantType | null => {
      const s = simRef.current;
      if (!forceWipeout && s.beltDropCooldown > 0) return null;

      let droppedType: PlantType;
      if (s.action === "coffee_sip") {
        droppedType = "coffee";
      } else if (s.action === "ramen") {
        droppedType = "ramen_cup";
      } else if (s.action === "coding") {
        droppedType = "duck";
      } else if (s.action === "camera") {
        droppedType = "ai_core";
      } else {
        const pocketItems: PlantType[] = ["coffee", "duck", "ramen_cup"];
        droppedType = pocketItems[Math.floor(Math.random() * pocketItems.length)];
      }

      const maxPlants = isMob ? 4 : 7;
      const vwNow = typeof window !== "undefined" ? window.innerWidth : 1200;
      const clampedVx = Math.max(-165, Math.min(165, vxHint));
      const spinDir = clampedVx >= 0 ? 1 : -1;

      s.plantedProps.push({
        id: s.nextPlantId++,
        element: beltElement,
        originElement: beltElement,
        edge: "top",
        offsetRatio: 0.5,
        type: droppedType,
        falling: true,
        fetchable: true,
        bounceCount: 0,
        // Eject directly from Byte's hands / backpack at Byte's exact screen coordinates
        x: Math.max(24, Math.min(vwNow - 24, s.x + s.dir * 8)),
        y: s.y - 26,
        vx: clampedVx,
        vy: vyHint,
        rot: s.dir * 12,
        vrot: spinDir * (230 + Math.random() * 140),
      });

      while (s.plantedProps.length > maxPlants) {
        const removed = s.plantedProps.shift();
        if (removed) plantedDomRefs.current.delete(removed.id);
      }

      s.beltDropCooldown = forceWipeout ? 1.6 : 2.6;
      syncDiscreteUi();
      return droppedType;
    };

    const plantedSnapshots: Array<{
      node: HTMLDivElement;
      visible: boolean;
      tx: number;
      ty: number;
      rot: number;
    }> = [];

    let lastTrackedBubble: string | null = null;

    const tick = (now: number) => {
      if (document.hidden || bodyScrollLocked) {
        rafId = 0;
        return;
      }

      const s = simRef.current;
      const beltEl =
        marqueeConveyorState.element && marqueeConveyorState.element.isConnected
          ? marqueeConveyorState.element
          : null;
      const hasBeltActivity =
        beltEl !== null &&
        (s.currentEl === beltEl || s.plantedProps.some((p) => p.falling));

      const needsHighFps =
        lastRenderTime === 0 ||
        hasBeltActivity ||
        s.isTumbling ||
        s.fetchingPropId !== null ||
        s.plantedProps.some((p) => p.falling) ||
        s.pointerDown ||
        s.noLedgeElapsed > 0 ||
        s.action === "dragging" ||
        s.action === "freefall" ||
        s.action === "jump" ||
        s.action === "jump_prep" ||
        s.action === "glide" ||
        s.action === "air_glide" ||
        s.action === "jetpack" ||
        s.action === "batman_grapple" ||
        (s.action === "grapple_hang" && Math.abs(s.grappleSwingVel) > 0.08) ||
        s.action === "ladder" ||
        s.action === "backflip" ||
        s.action === "batarang" ||
        s.action === "paper_plane" ||
        s.action === "walk" ||
        Math.abs(s.vx) > 6 ||
        Math.abs(s.skidVx) > 6 ||
        Math.abs(s.scaleY - 1) > 0.012 ||
        s.dust !== null ||
        s.jetPuffs.length > 0 ||
        now - s.lastUserActivity < 350;

      if (!needsHighFps && now - lastRenderTime < 31) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (now - lastRectSweepTime > 1800) {
        invalidateRectCache();
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      lastRenderTime = now;

      let rawBeltDeltaX = 0;
      const beltVx = beltEl ? marqueeConveyorState.beltVx : 0;
      if (beltEl) {
        if (s.lastMarqueeTravelPx !== null) {
          rawBeltDeltaX = Math.max(
            -140,
            Math.min(140, marqueeConveyorState.screenTravelPx - s.lastMarqueeTravelPx)
          );
        }
        s.lastMarqueeTravelPx = marqueeConveyorState.screenTravelPx;
      } else {
        s.lastMarqueeTravelPx = null;
      }

      s.actionTimer += dt;
      s.breathPhase += dt * 3.2;
      s.plantCooldown = Math.max(0, s.plantCooldown - dt);
      s.beltDropCooldown = Math.max(0, s.beltDropCooldown - dt);

      if (s.action === "dragging" && !s.pointerDown) {
        s.action = "freefall";
        s.actionTimer = 0;
        s.vy = -30;
        syncDiscreteUi();
      }

      // Eye blink timer (pause blinking while asleep so React state stays completely still)
      if (s.action !== "sleep") {
        s.blinkTimer -= dt;
        if (s.blinkTimer <= 0) {
          if (!s.isBlinking) {
            s.isBlinking = true;
            s.blinkTimer = 0.13;
            syncDiscreteUi();
          } else {
            s.isBlinking = false;
            s.blinkTimer = 2.6 + Math.random() * 2.8;
            syncDiscreteUi();
          }
        }
      } else if (s.isBlinking) {
        s.isBlinking = false;
        syncDiscreteUi();
      }

      if (s.bubble !== lastTrackedBubble) {
        lastTrackedBubble = s.bubble;
        if (s.bubble && s.bubbleTimer > 0) {
          const minReadableSec = Math.min(
            6.8,
            Math.max(4.4, 3.6 + s.bubble.length * 0.055)
          );
          if (s.bubbleTimer < minReadableSec) {
            s.bubbleTimer = minReadableSec;
          }
        }
      }

      if (s.bubbleTimer > 0) {
        s.bubbleTimer -= dt;
        if (s.bubbleTimer <= 0) {
          s.bubble = null;
        s.bubbleTag = null;
          lastTrackedBubble = null;
          syncDiscreteUi();
        }
      }

      // Hard invariant: whenever Byte is grappling or hanging on the Bat-line, stay in Batman state
      if (s.action === "batman_grapple" || s.action === "grapple_hang") {
        if (!s.isBatman) {
          s.isBatman = true;
          syncDiscreteUi();
        }
        s.batmanTimer = Math.max(s.batmanTimer, 3.0);
      } else if (s.batmanTimer > 0) {
        s.batmanTimer -= dt;
        if (s.batmanTimer <= 0) {
          s.isBatman = false;
          syncDiscreteUi();
        }
      }

      if (s.dust) {
        s.dust.timer -= dt;
        if (s.dust.timer <= 0) s.dust = null;
      }

      // Update world-space Jetpack exhaust smoke/plasma puffs
      if (s.jetPuffs.length > 0) {
        for (let i = s.jetPuffs.length - 1; i >= 0; i--) {
          const p = s.jetPuffs[i];
          p.age += dt;
          p.y += p.vy * dt;
          if (p.age >= p.maxAge) {
            s.jetPuffs.splice(i, 1);
          }
        }
      }

      // Damped harmonic spring for Squash & Stretch
      const springForce = (1.0 - s.scaleY) * 195;
      s.scaleYVel += springForce * dt;
      s.scaleYVel *= Math.pow(0.0008, dt);
      s.scaleY += s.scaleYVel * dt;
      s.scaleY = Math.max(0.66, Math.min(1.3, s.scaleY));
      s.scaleX = 1 / Math.sqrt(s.scaleY);

      s.facingScale += (s.dir - s.facingScale) * Math.min(1, dt * 16);
      s.scrollDeltaAccum *= Math.pow(0.05, dt);

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isMobile = vw < 640;
      const { minSafeTopY, maxSafeBottomY } = getSafeBounds(vh, isMobile);
      const padX = isMobile ? 16 : 22;
      const screenEdgePad = isMobile ? 28 : 24;

      const isGroundedAction =
        s.action === "walk" ||
        s.action === "idle" ||
        s.action === "ramen" ||
        s.action === "music" ||
        s.action === "coding" ||
        s.action === "camera" ||
        s.action === "workout" ||
        s.action === "coffee_sip" ||
        s.action === "wave" ||
        s.action === "backflip" ||
        s.action === "sleep" ||
        s.action === "planting" ||
        s.action === "heart" ||
        s.action === "paper_plane" ||
        s.action === "batarang";

      // === PHASE 1: ALL DOM GEOMETRY READS (STRICTLY BEFORE ANY STYLE/ATTR WRITES) ===
      let framePlatforms: PlatformInfo[] | null = null;
      const getFramePlatforms = (): PlatformInfo[] => {
        if (!framePlatforms) {
          framePlatforms = getVisiblePlatforms();
        }
        return framePlatforms;
      };

      // Auto-restore external translucency if the source element unmounted or scrolled out of view
      if (s.externalAlpha < 0.999 && s.externalAlphaSource) {
        if (!s.externalAlphaSource.isConnected) {
          s.externalAlpha = 1;
          s.externalAlphaSource = null;
        } else {
          const sr = getCachedRect(s.externalAlphaSource);
          if (sr.bottom < 64 || sr.top > vh - 36) {
            s.externalAlpha = 1;
            s.externalAlphaSource = null;
          }
        }
      }

      let propsPruned = false;
      if (s.plantedProps.some((prop) => !prop.falling && !prop.element.isConnected)) {
        for (const prop of s.plantedProps) {
          if (!prop.falling && !prop.element.isConnected) {
            plantedDomRefs.current.delete(prop.id);
          }
        }
        s.plantedProps = s.plantedProps.filter(
          (prop) => prop.falling || prop.element.isConnected
        );
        propsPruned = true;
      }

      plantedSnapshots.length = 0;
      for (let i = s.plantedProps.length - 1; i >= 0; i--) {
        const prop = s.plantedProps[i];
        const node = plantedDomRefs.current.get(prop.id);

        // Airborne tumbling prop under gravity + diminishing bounce & upright catch on lower cards
        if (prop.falling) {
          const prevPropY = prop.y ?? 0;
          prop.vy = (prop.vy ?? 0) + 980 * dt;
          prop.vx = (prop.vx ?? 0) * Math.pow(0.92, dt);
          prop.x = (prop.x ?? 0) + prop.vx * dt;
          prop.y = prevPropY + prop.vy * dt;
          prop.rot = ((prop.rot ?? 0) + (prop.vrot ?? 240) * dt) % 360;

          if (prop.x < 18) {
            const wallSpeed = Math.abs(prop.vx ?? 0);
            prop.x = 18;
            prop.vx = Math.abs(prop.vx) * 0.6;
            if (now <= s.propAudioUntil && wallSpeed > 50) {
              byteSound.playPropBounce(prop.type, wallSpeed);
            }
          } else if (prop.x > vw - 18) {
            const wallSpeed = Math.abs(prop.vx ?? 0);
            prop.x = vw - 18;
            prop.vx = -Math.abs(prop.vx) * 0.6;
            if (now <= s.propAudioUntil && wallSpeed > 50) {
              byteSound.playPropBounce(prop.type, wallSpeed);
            }
          }

          if (prop.vy > 0) {
            const landedPlat = getFramePlatforms().find(
              (p) =>
                p.element !== prop.originElement &&
                prop.x! >= p.left - 8 &&
                prop.x! <= p.right + 8 &&
                prevPropY <= p.top + 14 &&
                prop.y! >= p.top - 8
            );
            if (landedPlat) {
              const propImpactVy = Math.abs(prop.vy ?? 0);
              if (now <= s.propAudioUntil && propImpactVy > 45) {
                byteSound.playPropBounce(prop.type, propImpactVy);
              }
              if ((prop.vy ?? 0) > 145 && (prop.bounceCount ?? 0) < 2) {
                prop.y = landedPlat.top - 2;
                prop.vy = -(prop.vy ?? 0) * 0.46;
                prop.vx = (prop.vx ?? 0) * 0.68;
                prop.vrot = (prop.vrot ?? 180) * 0.58;
                prop.bounceCount = (prop.bounceCount ?? 0) + 1;
                prop.originElement = null;
              } else {
                const pr = getCachedRect(landedPlat.element);
                const pUsable = Math.max(80, pr.width - 44);
                prop.falling = false;
                prop.originElement = null;
                prop.element = landedPlat.element;
                prop.edge = "top";
                prop.offsetRatio = Math.max(
                  0.04,
                  Math.min(0.96, (prop.x! - (pr.left + 22)) / pUsable)
                );
                prop.vx = 0;
                prop.vy = 0;
                prop.rot = 0;
                prop.vrot = 0;
                prop.settledAt = now;
                propsPruned = true;
              }
            }
          }

          if (prop.falling && (prop.y ?? 0) > vh + 48) {
            plantedDomRefs.current.delete(prop.id);
            s.plantedProps.splice(i, 1);
            propsPruned = true;
            continue;
          }

          if (node && prop.falling) {
            plantedSnapshots.push({
              node,
              visible: true,
              tx: (prop.x ?? 0) - 10,
              ty: (prop.y ?? 0) - 20,
              rot: prop.rot ?? 0,
            });
            continue;
          }
        }

        if (!node) continue;
        const r = getCachedRect(prop.element);
        const edgeY = prop.edge === "bottom" ? r.bottom : r.top;
        if (edgeY >= 64 && edgeY <= vh - 12 && r.width > 80) {
          const px = r.left + 22 + (r.width - 44) * prop.offsetRatio;
          plantedSnapshots.push({
            node,
            visible: true,
            tx: px - 10,
            ty: edgeY - 20,
            rot: prop.rot || 0,
          });
        } else {
          plantedSnapshots.push({ node, visible: false, tx: 0, ty: 0, rot: 0 });
        }
      }

      if (propsPruned) {
        syncDiscreteUi();
      }

      let hasValidLedge = false;
      let activeLeft = screenEdgePad;
      let activeRight = vw - screenEdgePad;
      let activeTop = vh - 88;
      let nextAvoidHeaderAbove = false;

      if (!s.focusSleep && s.currentEl && s.currentEl.isConnected) {
        const r = getCachedRect(s.currentEl);
        const edgeY = r.top;
        const minW = isMobile ? 110 : 120;
        const topBound = tourActiveRef.current ? 78 : minSafeTopY - 12;
        const bottomBound = tourActiveRef.current ? vh - 22 : maxSafeBottomY + 12;
        if (
          edgeY >= topBound &&
          edgeY <= bottomBound &&
          r.width >= minW
        ) {
          hasValidLedge = true;
          s.noLedgeElapsed = 0;
          activeLeft = Math.max(screenEdgePad, r.left + padX);
          if (
            vw >= 640 &&
            vw < 1024 &&
            (Boolean(propsRef.current.landingPerch?.tabletAdjustSelector) && s.currentEl.matches(propsRef.current.landingPerch!.tabletAdjustSelector!))
          ) {
            activeLeft = Math.max(
              activeLeft,
              r.left + Math.min(168, r.width * 0.24)
            );
          }
          activeRight = Math.min(vw - screenEdgePad, r.right - padX);
          activeTop = edgeY;
          if (s.usingHoverboard) {
            s.usingHoverboard = false;
            syncDiscreteUi();
          }
        }
        const parentSec = s.currentEl.closest("section[id]");
        const secHeader = parentSec?.firstElementChild;
        if (secHeader) {
          const hdrRect = getCachedRect(secHeader);
          if (edgeY >= hdrRect.bottom - 8 && edgeY - hdrRect.bottom < 94) {
            nextAvoidHeaderAbove = true;
          }
        }
        const perchCfg = propsRef.current.landingPerch;
        if (
          isMobile &&
          perchCfg?.secondarySelector &&
          s.currentEl.matches(perchCfg.secondarySelector) &&
          s.x < r.left + r.width * (perchCfg.mobileSecondaryRatio ?? 0.68)
        ) {
          nextAvoidHeaderAbove = true;
        }
      }

      if (s.avoidHeaderAbove !== nextAvoidHeaderAbove) {
        s.avoidHeaderAbove = nextAvoidHeaderAbove;
        if (s.bubble) {
          syncDiscreteUi();
        }
      }

      if (!s.focusSleep && isGroundedAction && !hasValidLedge) {
        if (tourActiveRef.current) {
          // Hold calm hoverboard surf while smooth-scrolling to the next tour stop
          hasValidLedge = true;
          s.noLedgeElapsed = 0;
          activeLeft = screenEdgePad;
          activeRight = vw - screenEdgePad;
          activeTop = Math.max(
            minSafeTopY + 24,
            Math.min(maxSafeBottomY - 36, s.y)
          );
          s.offsetRatio = Math.max(
            0.06,
            Math.min(
              0.94,
              (s.x - activeLeft) / Math.max(40, activeRight - activeLeft)
            )
          );
          if (!s.usingHoverboard) {
            s.usingHoverboard = true;
            syncDiscreteUi();
          }
        } else {
          const platforms = getFramePlatforms();
          const comfortable = platforms.filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const best = pickBestPlatform(
            comfortable,
            vh * 0.56,
            minSafeTopY + 8,
            maxSafeBottomY - 8,
            s.currentEl,
            s.currentEdge
          );
          if (best) {
            s.noLedgeElapsed = 0;
            startTransitionToPlatform(s, best, s.x, true);
          } else if (s.currentEl && s.currentEl.isConnected) {
            const r = getCachedRect(s.currentEl);
            if (r.top >= 72 && r.top <= vh - 20) {
              hasValidLedge = true;
              s.noLedgeElapsed = 0;
              activeLeft = Math.max(screenEdgePad, r.left + padX);
              activeRight = Math.min(vw - screenEdgePad, r.right - padX);
              activeTop = r.top;
            } else {
              s.currentEl = null;
              s.noLedgeElapsed += dt;
              if (s.noLedgeElapsed >= 0.22) {
                startAirborneGlide(s, vw, vh, isMobile);
              } else {
                s.vx = 0;
                s.skidVx = 0;
                s.x = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
                s.y = Math.max(minSafeTopY, Math.min(maxSafeBottomY - 32, s.y));
                s.ledgeY = s.y;
              }
            }
          } else {
            s.noLedgeElapsed += dt;
            if (s.noLedgeElapsed >= 0.22) {
              startAirborneGlide(s, vw, vh, isMobile);
            } else {
              s.vx = 0;
              s.skidVx = 0;
              s.x = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
              s.y = Math.max(minSafeTopY, Math.min(maxSafeBottomY - 32, s.y));
              s.ledgeY = s.y;
            }
          }
        }
      }

      // Autonomous "Fetch Dropped Item" Quest (all DOM rect reads kept strictly inside Phase 1)
      let fetchTargetScreenX: number | null = null;
      if (
        tourActiveRef.current ||
        s.focusSleep ||
        s.action === "dragging" ||
        s.action === "freefall"
      ) {
        s.fetchingPropId = null;
      } else if (s.fetchingPropId !== null) {
        const targetIdx = s.plantedProps.findIndex(
          (p) => p.id === s.fetchingPropId
        );
        if (targetIdx === -1) {
          s.fetchingPropId = null;
        } else {
          const targetProp = s.plantedProps[targetIdx];
          if (targetProp.falling || !targetProp.element.isConnected) {
            s.fetchingPropId = null;
          } else {
            const pr = getCachedRect(targetProp.element);
            const propScreenX =
              pr.left + 22 + (pr.width - 44) * targetProp.offsetRatio;
            const propScreenY = pr.top;
            const pLeft = Math.max(screenEdgePad, pr.left + padX);
            const pRight = Math.min(vw - screenEdgePad, pr.right - padX);

            if (
              propScreenY < minSafeTopY - 14 ||
              propScreenY > maxSafeBottomY + 14 ||
              pRight - pLeft < 36
            ) {
              s.fetchingPropId = null;
            } else if (
              s.currentEl === targetProp.element &&
              isGroundedAction &&
              s.action !== "jump_prep"
            ) {
              if (Math.abs(propScreenX - s.x) <= 24) {
                plantedDomRefs.current.delete(targetProp.id);
                s.plantedProps.splice(targetIdx, 1);
                s.fetchingPropId = null;
                s.dust = {
                  x: propScreenX,
                  y: propScreenY,
                  timer: 0.32,
                  maxTimer: 0.32,
                };
                s.scaleY = 0.72;
                s.scaleYVel = 4.6;
                s.vx = 0;
                s.skidVx = 0;
                if (targetProp.type === "coffee") {
                  s.action = "coffee_sip";
                  s.actionDuration = 2.8;
                  s.bubble = propsRef.current.msgs.recoveredCoffee;
                  s.bubbleTag = null;
                } else if (targetProp.type === "ramen_cup") {
                  s.action = "ramen";
                  s.actionDuration = 2.8;
                  s.bubble = propsRef.current.msgs.recoveredRamen;
                  s.bubbleTag = null;
                } else if (targetProp.type === "duck") {
                  s.action = "backflip";
                  s.actionDuration = 0.75;
                  s.bubble = propsRef.current.msgs.recoveredDuck;
                  s.bubbleTag = null;
                } else {
                  s.action = "coding";
                  s.actionDuration = 2.6;
                  s.bubble = propsRef.current.msgs.recoveredCore;
                  s.bubbleTag = null;
                }
                s.actionTimer = 0;
                s.bubbleTimer = 2.5;
                syncDiscreteUi();
              } else {
                fetchTargetScreenX = propScreenX;
                if (s.action !== "walk") {
                  s.action = "walk";
                  s.actionTimer = 0;
                  s.actionDuration = 4.0;
                  s.dir = propScreenX >= s.x ? 1 : -1;
                  syncDiscreteUi();
                }
              }
            } else if (
              isGroundedAction &&
              s.action !== "jump_prep" &&
              s.currentEl !== targetProp.element
            ) {
              startTransitionToPlatform(
                s,
                {
                  element: targetProp.element,
                  edge: "top",
                  left: pLeft,
                  right: pRight,
                  top: propScreenY,
                  context: detectPlatformContext(targetProp.element),
                },
                propScreenX,
                false
              );
            }
          }
        }
      } else if (
        !tourActiveRef.current &&
        !s.focusSleep &&
        isGroundedAction &&
        hasValidLedge &&
        s.action !== "sleep" &&
        s.action !== "planting" &&
        s.action !== "jump_prep" &&
        !marqueeConveyorState.isDragging &&
        !marqueeConveyorState.isInertia
      ) {
        const fetchCandidate = s.plantedProps.find((prop) => {
          if (prop.falling || !prop.fetchable || !prop.element.isConnected) {
            return false;
          }
          if (now - (prop.settledAt ?? 0) < 1850) return false;
          const pr = getCachedRect(prop.element);
          const pLeft = Math.max(screenEdgePad, pr.left + padX);
          const pRight = Math.min(vw - screenEdgePad, pr.right - padX);
          return (
            pr.top >= minSafeTopY - 8 &&
            pr.top <= maxSafeBottomY + 8 &&
            pRight - pLeft >= 36
          );
        });

        if (fetchCandidate) {
          const pr = getCachedRect(fetchCandidate.element);
          const pLeft = Math.max(screenEdgePad, pr.left + padX);
          const pRight = Math.min(vw - screenEdgePad, pr.right - padX);
          const candScreenX =
            pr.left + 22 + (pr.width - 44) * fetchCandidate.offsetRatio;
          s.fetchingPropId = fetchCandidate.id;
          s.bubble =
            fetchCandidate.type === "coffee"
              ? "Wait, my espresso!! 5-sec rule! ☕"
              : fetchCandidate.type === "duck"
                ? "Wait, my debugging duck!! 🦆"
                : fetchCandidate.type === "ramen_cup"
                  ? "My ramen cup!! Hold on! 🍜"
                  : "Wait, dropped my AI core!! ⚡";
          s.bubbleTimer = 2.8;

          if (s.currentEl === fetchCandidate.element) {
            fetchTargetScreenX = candScreenX;
            s.action = "walk";
            s.actionTimer = 0;
            s.actionDuration = 4.0;
            s.dir = candScreenX >= s.x ? 1 : -1;
            syncDiscreteUi();
          } else {
            startTransitionToPlatform(
              s,
              {
                element: fetchCandidate.element,
                edge: "top",
                left: pLeft,
                right: pRight,
                top: pr.top,
                context: detectPlatformContext(fetchCandidate.element),
              },
              candScreenX,
              false
            );
          }
        }
      }

      // Auto-rest on unfocused window so background tabs drop to 0% CPU
      if (
        !tourActiveRef.current &&
        !s.focusSleep &&
        !windowFocused &&
        now - lastFocusLostAt > 8000 &&
        isGroundedAction &&
        s.action !== "sleep"
      ) {
        s.action = "sleep";
        s.vx = 0;
        s.skidVx = 0;
        s.tiltDeg = 0;
        s.bubble = null;
        s.bubbleTag = null;
        s.bubbleTimer = 0;
        syncDiscreteUi();
      }

      // === STATE MACHINE ===
      if (s.focusSleep && s.action !== "dragging") {
        s.action = "sleep";
        s.vx = 0;
        s.vy = 0;
        s.skidVx = 0;
        s.tiltDeg = 0;
        const perch = computeSleepPerch(window.innerWidth, vh);
        s.x = perch.x;
        s.y = perch.y;
        s.ledgeY = perch.y;
      } else if (s.action === "dragging") {
        const dx = s.mouseX - s.x;
        const dy = s.mouseY + 18 - s.y;
        s.vx = dx * 18;
        s.vy = dy * 18;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.ledgeY = vh - 20;
        if (Math.abs(dx) > 2) s.dir = dx >= 0 ? 1 : -1;
        s.tiltDeg = Math.max(-28, Math.min(28, -s.vx * 0.055));
        s.walkPhase += dt * 24;
      } else if (s.action === "freefall") {
        const prevY = s.y;
        const isTouchBelt =
          isMobile || marqueeConveyorState.pointerType === "touch";
        s.vy += 1150 * dt;
        s.vx *= Math.pow(0.86, dt);
        s.x += s.vx * dt;
        s.y += s.vy * dt;

        // Real Browser Viewport Wall & Ceiling Ricochet Physics (zero fake mid-air rails on desktop)
        if (s.x < screenEdgePad) {
          const wallImpact = Math.hypot(s.vx, s.vy * 0.35);
          s.x = screenEdgePad;
          s.vx = Math.abs(s.vx) * 0.74;
          s.dir = 1;
          s.scaleY = 1.24;
          s.scaleYVel = 3.5;
          s.bounceCount++;
          if (now <= s.interactionAudioUntil) {
            s.interactionAudioUntil = Math.max(s.interactionAudioUntil, now + 2600);
            byteSound.playWallBounce(wallImpact, s.bounceCount);
          }
          if (s.isTumbling) s.actionTimer = Math.min(s.actionTimer, 0.35);
          s.dust = { x: s.x, y: s.y - 20, timer: 0.28, maxTimer: 0.28 };
          if (s.vx > 140) {
            s.bubble = propsRef.current.msgs.boing;
            s.bubbleTag = null;
            s.bubbleTimer = 1.5;
            syncDiscreteUi();
          }
        } else if (s.x > vw - screenEdgePad) {
          const wallImpact = Math.hypot(s.vx, s.vy * 0.35);
          s.x = vw - screenEdgePad;
          s.vx = -Math.abs(s.vx) * 0.74;
          s.dir = -1;
          s.scaleY = 1.24;
          s.scaleYVel = 3.5;
          s.bounceCount++;
          if (now <= s.interactionAudioUntil) {
            s.interactionAudioUntil = Math.max(s.interactionAudioUntil, now + 2600);
            byteSound.playWallBounce(wallImpact, s.bounceCount);
          }
          if (s.isTumbling) s.actionTimer = Math.min(s.actionTimer, 0.35);
          s.dust = { x: s.x, y: s.y - 20, timer: 0.28, maxTimer: 0.28 };
          if (Math.abs(s.vx) > 140) {
            s.bubble = propsRef.current.msgs.wallRicochet;
            s.bubbleTag = null;
            s.bubbleTimer = 1.5;
            syncDiscreteUi();
          }
        }

        if (s.y < 76 && s.vy < 0) {
          const ceilImpact = Math.abs(s.vy);
          s.y = 76;
          s.vy = Math.abs(s.vy) * 0.58;
          s.scaleY = 0.72;
          s.scaleYVel = -3.4;
          s.bounceCount++;
          if (now <= s.interactionAudioUntil) {
            s.interactionAudioUntil = Math.max(s.interactionAudioUntil, now + 2600);
            byteSound.playCeilingBounce(ceilImpact, s.bounceCount);
          }
          if (s.isTumbling) s.actionTimer = Math.min(s.actionTimer, 0.35);
          s.dust = { x: s.x, y: 76, timer: 0.28, maxTimer: 0.28 };
        }

        if (Math.abs(s.vx) > 25) {
          s.dir = s.vx >= 0 ? 1 : -1;
        }

        // High-speed throw or toppled tumble spin & motion trail puffs
        if (s.isTumbling || s.throwSpeed > 420) {
          const spinSpeed = Math.max(
            360,
            Math.min(720, Math.abs(s.vx) * 1.15 + 260)
          );
          s.tiltDeg = (s.tiltDeg + s.dir * dt * spinSpeed) % 360;
          s.jetPuffSpawnTimer -= dt;
          if (s.jetPuffSpawnTimer <= 0) {
            s.jetPuffSpawnTimer = 0.055;
            s.jetPuffs.push({
              x: s.x + (Math.random() - 0.5) * 6,
              y: s.y - 22 + (Math.random() - 0.5) * 6,
              vy: 12,
              age: 0,
              maxAge: 0.34,
            });
            while (s.jetPuffs.length > MAX_JET_PUFFS) {
              s.jetPuffs.shift();
            }
          }
        } else {
          s.tiltDeg = Math.max(-28, Math.min(28, s.vx * 0.045));
        }

        const platforms = getFramePlatforms();
        const crossedCard =
          s.vy > 0
            ? platforms.find(
                (p) =>
                  s.x >= p.left - 18 &&
                  s.x <= p.right + 18 &&
                  prevY <= p.top + 16 &&
                  s.y >= p.top - 12
              )
            : undefined;

        if (crossedCard) {
          const onBelt = Boolean(beltEl && crossedCard.element === beltEl);
          const absBeltVxNow = Math.abs(beltVx);
          const onBeltMoving =
            onBelt &&
            (absBeltVxNow > (isTouchBelt ? 95 : 165) ||
              (marqueeConveyorState.isDragging && absBeltVxNow > 50));
          const impactVy = Math.abs(s.vy);
          const bounceVy = onBeltMoving
            ? Math.max(
                impactVy * 0.62,
                Math.min(
                  260,
                  132 + absBeltVxNow * (isTouchBelt ? 0.33 : 0.19)
                )
              )
            : impactVy * 0.54;
          const keepTumbleBouncing =
            s.isTumbling &&
            (onBeltMoving || (bounceVy >= 88 && s.bounceCount < 6));

          if (keepTumbleBouncing) {
            // Multi-hop restitution bounce! Do not clamp X inward so open desktop edges fall naturally.
            s.y = crossedCard.top - 2;
            s.ledgeY = crossedCard.top;
            s.vy = -bounceVy;
            s.vx = onBelt
              ? Math.max(-680, Math.min(680, s.vx * 0.48 + beltVx * 0.5))
              : s.vx * 0.62;
            if (Math.abs(s.vx) > 20) {
              s.dir = s.vx >= 0 ? 1 : -1;
            }
            s.bounceCount += 1;
            if (now <= s.interactionAudioUntil) {
              s.interactionAudioUntil = Math.max(s.interactionAudioUntil, now + 2600);
              byteSound.playSurfaceBounce(impactVy, s.bounceCount, onBelt);
            }
            s.actionTimer = 0;
            s.scaleY = 0.7;
            s.scaleYVel = -4.8;
            s.dust = { x: s.x, y: crossedCard.top, timer: 0.26, maxTimer: 0.26 };
            if (onBeltMoving && s.bounceCount === 2) {
              s.bubble = propsRef.current.msgs.beltBoing;
              s.bubbleTag = null;
              s.bubbleTimer = 1.6;
              syncDiscreteUi();
            }
          } else {
            const wasTumbling = s.isTumbling && s.bounceCount >= 1;
            if (now <= s.interactionAudioUntil) {
              byteSound.playLand(impactVy);
            }
            s.isTumbling = false;
            s.currentEl = crossedCard.element;
            s.currentEdge = "top";
            s.usingHoverboard = false;
            s.x = Math.max(
              crossedCard.left + 12,
              Math.min(crossedCard.right - 12, s.x)
            );
            s.y = crossedCard.top;
            s.ledgeY = crossedCard.top;
            s.offsetRatio =
              (s.x - crossedCard.left) /
              Math.max(40, crossedCard.right - crossedCard.left);
            s.skidVx = s.vx * (wasTumbling ? 0.44 : 0.65);
            s.scaleY = Math.max(0.64, 0.8 - Math.min(0.16, s.vy / 4500));
            s.scaleYVel = -5.0;
            s.tiltDeg = 0;
            s.dust = { x: s.x, y: s.y, timer: 0.38, maxTimer: 0.38 };

            if (wasTumbling) {
              if (onBelt) {
                s.beltWipeoutTimer = 0;
                s.beltStoppedNotified = false;
                s.smoothBeltVx = beltVx;
              }
              s.bubble = onBelt
                ? "Whoa... room's spinning!! 😵‍💫"
                : "Oof! Stuck the landing!! 😵‍💫";
              s.bubbleTimer = 2.3;
            } else if (onBelt) {
              s.beltWipeoutTimer = 0;
              s.beltStoppedNotified = false;
              s.smoothBeltVx = beltVx;
              s.bubble = propsRef.current.msgs.beltWhoa;
              s.bubbleTag = "belt_active";
              s.bubbleTimer = 2.4;
            } else if (s.throwSpeed > 380 || s.bounceCount > 0) {
              s.bubble =
                s.bounceCount > 0
                  ? "Trick shot! 10/10 🏅"
                  : "Stuck the landing! 10/10 🏅";
              s.bubbleTimer = 2.2;
            }
            s.throwSpeed = 0;
            s.bounceCount = 0;
            s.action = "walk";
            s.justLanded = true;
            s.actionTimer = 0;
            s.actionDuration = onBelt
              ? 2.8 + Math.random() * 1.2
              : 0.65 + Math.random() * 0.4;
            syncDiscreteUi();
          }
        } else if (
          (s.y > maxSafeBottomY + 12 && s.vy > 0) ||
          s.actionTimer > 1.85
        ) {
          // Safety catch only when Byte falls below the bottom comfort zone
          const comfortable = platforms.filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const target = pickBestPlatform(
            comfortable,
            vh * 0.56,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (target) {
            const clampedX = Math.max(
              target.left + 14,
              Math.min(target.right - 14, s.x)
            );
            const ratio =
              (clampedX - target.left) /
              Math.max(40, target.right - target.left);
            s.isTumbling = false;
            s.throwSpeed = 0;
            s.bounceCount = 0;
            s.airRescueNext = null;
            s.startX = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
            s.startY = Math.min(vh - 32, Math.max(minSafeTopY, s.y));
            s.targetEl = target.element;
            s.targetEdge = "top";
            s.targetRatio = ratio;
            s.targetX = clampedX;
            s.targetY = target.top;
            s.actionTimer = 0;

            if (target.top < s.startY - 45) {
              if (s.isBatman) {
                s.action = "batman_grapple";
                s.isBatman = true;
                s.batmanTimer = Math.max(s.batmanTimer, 4.5);
                s.actionDuration = 0.82;
                s.bubble = propsRef.current.msgs.grapplingBackUp;
                s.bubbleTag = null;
                if (now <= s.interactionAudioUntil) {
                  byteSound.playTapTrick("batman");
                }
              } else {
                s.action = "jetpack";
                s.actionDuration = 1.12;
                s.jetPuffs = [];
                s.jetPuffSpawnTimer = 0;
                s.bubble = propsRef.current.msgs.thrusterRecovery;
                s.bubbleTag = null;
                if (now <= s.interactionAudioUntil) {
                  byteSound.playFling(480);
                }
              }
              s.bubbleTimer = 2.0;
            } else {
              s.action = "glide";
              s.actionDuration = 0.76;
              s.bubble = propsRef.current.msgs.parachuteDeployed;
              s.bubbleTag = null;
              s.bubbleTimer = 1.8;
              if (now <= s.interactionAudioUntil) {
                byteSound.playTapTrick("glide");
              }
            }
            syncDiscreteUi();
          } else {
            triggerBottomRescue(s, vw, vh, isMobile);
          }
        }
      } else if (s.action === "jump_prep") {
        if (hasValidLedge) {
          if (beltEl && s.currentEl === beltEl) {
            s.x = Math.max(
              activeLeft + 10,
              Math.min(activeRight - 10, s.x + rawBeltDeltaX)
            );
            s.offsetRatio =
              (s.x - activeLeft) / Math.max(40, activeRight - activeLeft);
          } else {
            s.x = activeLeft + (activeRight - activeLeft) * s.offsetRatio;
          }
          s.y = activeTop;
          s.ledgeY = activeTop;
        }
        s.scaleY = 0.74;
        if (s.actionTimer >= s.actionDuration && s.nextJumpData) {
          const jd = s.nextJumpData;
          const keepCustomBubble =
            s.fetchingPropId !== null || s.summonedFlight;
          s.nextJumpData = null;
          s.startX = s.x;
          s.startY = s.y;
          s.targetEl = jd.el;
          s.targetEdge = "top";
          s.targetRatio = jd.ratio;
          s.targetX = jd.tx;
          s.targetY = jd.ty;
          s.action = jd.mode;
          s.actionTimer = 0;

          if (jd.mode === "jetpack") {
            s.isBatman = false;
            s.batmanTimer = 0;
            s.actionDuration = 0.96;
            s.jetPuffs = [];
            s.jetPuffSpawnTimer = 0;
            if (!keepCustomBubble) {
              s.bubble = propsRef.current.msgs.jetpackIgnited;
              s.bubbleTag = null;
              s.bubbleTimer = 2.2;
            }
          } else if (jd.mode === "batman_grapple") {
            s.isBatman = true;
            s.batmanTimer = 4.5;
            s.actionDuration = 0.78;
            if (!keepCustomBubble) {
              s.bubble = propsRef.current.msgs.grappling;
              s.bubbleTag = null;
              s.bubbleTimer = 2.0;
            }
          } else if (jd.mode === "ladder") {
            s.isBatman = false;
            s.startX = s.x;
            s.targetX = s.x;
            s.actionDuration = 0.92;
            if (!keepCustomBubble) {
              s.bubble = propsRef.current.msgs.ladderUp;
              s.bubbleTag = null;
              s.bubbleTimer = 1.9;
            }
          } else if (jd.mode === "glide") {
            s.actionDuration = 0.78;
          } else {
            s.actionDuration = 0.5;
            s.scaleY = 1.22;
            s.scaleYVel = 2.4;
          }
          syncDiscreteUi();
        }
      } else if (isGroundedAction && hasValidLedge && beltEl && s.currentEl === beltEl) {
        const width = Math.max(40, activeRight - activeLeft);
        const isTouchBelt =
          isMobile || marqueeConveyorState.pointerType === "touch";
        const maxRunCapacity = isTouchBelt ? 340 : 680;
        const wobbleThreshold = isTouchBelt ? 355 : 700;
        const fastWobbleThreshold = isTouchBelt ? 460 : 940;
        const instantWipeoutSpeed = isTouchBelt ? 540 : 1120;
        const toppleHoldSec = isTouchBelt ? 0.22 : 0.34;
        const whipJerkThreshold = isTouchBelt ? 420 : 720;
        const whipMinSpeed = isTouchBelt ? 175 : 270;
        const stumbleJerkThreshold = isTouchBelt ? 175 : 310;
        const brakeMinSmooth = isTouchBelt ? 105 : 145;

        const absBeltVx = Math.abs(beltVx);
        const beltJerk = beltVx - s.smoothBeltVx;
        const whipWipeout =
          Math.abs(beltJerk) > whipJerkThreshold && absBeltVx > whipMinSpeed;
        s.y = activeTop;
        s.ledgeY = activeTop;

        const userDrivingBelt =
          marqueeConveyorState.isDragging || marqueeConveyorState.isInertia;

        // 1. Sudden brake inertia: grabbing/stopping a fast-moving belt carries Byte forward & fumbles his pocket/mug!
        if (
          Math.abs(s.smoothBeltVx) > brakeMinSmooth &&
          absBeltVx < 26 &&
          Math.abs(s.skidVx) < 60
        ) {
          const runSign = s.smoothBeltVx < 0 ? 1 : -1;
          s.skidVx = Math.max(
            -320,
            Math.min(320, runSign * Math.min(280, Math.abs(s.smoothBeltVx) * 0.62))
          );
          s.smoothBeltVx = beltVx;
          dropItemFromByte(
            beltEl,
            s.skidVx * 0.42 + runSign * 26,
            -135 - Math.random() * 30,
            isMobile
          );
          if (userDrivingBelt) {
            s.interactionAudioUntil = now + 3600;
            s.propAudioUntil = now + 2600;
            byteSound.unlock();
            byteSound.playSkid();
          }
          s.scaleY = 0.75;
          s.scaleYVel = -4.2;
          s.dust = { x: s.x, y: activeTop, timer: 0.34, maxTimer: 0.34 };
          s.action = "walk";
          s.actionTimer = 0;
          s.actionDuration = 2.2;
          s.bubble = propsRef.current.msgs.beltBrakes;
          s.bubbleTag = null;
          s.bubbleTimer = 1.9;
          syncDiscreteUi();
        } else if (
          !whipWipeout &&
          Math.abs(beltJerk) > stumbleJerkThreshold &&
          absBeltVx >= 38 &&
          absBeltVx <= wobbleThreshold
        ) {
          // 2. Mid-speed belt yank: Byte stumbles & drops whatever he was holding without immediately flying off!
          const wasCoffee = s.action === "coffee_sip";
          const wasRamen = s.action === "ramen";
          const dropped = dropItemFromByte(
            beltEl,
            beltVx * 0.22 - Math.sign(beltJerk) * 38,
            -142 - Math.random() * 32,
            isMobile
          );
          if (userDrivingBelt) {
            s.interactionAudioUntil = now + 3600;
            if (dropped) s.propAudioUntil = now + 2600;
            byteSound.unlock();
            byteSound.playSkid();
          }
          s.smoothBeltVx = beltVx;
          s.skidVx = Math.max(-210, Math.min(210, beltJerk * 0.28));
          s.scaleY = 0.77;
          s.scaleYVel = -3.8;
          s.dust = { x: s.x, y: activeTop, timer: 0.28, maxTimer: 0.28 };
          s.beltStoppedNotified = false;
          s.action = "walk";
          s.dir = beltVx < 0 ? 1 : -1;
          s.actionTimer = 0;
          s.actionDuration = 2.4;
          if (dropped) {
            s.bubble = wasCoffee
              ? propsRef.current.msgs.beltWipeoutCoffee
              : wasRamen
                ? propsRef.current.msgs.beltWipeoutRamen
                : propsRef.current.msgs.beltWipeout;
            s.bubbleTag = null;
            s.bubbleTimer = 2.0;
          }
          syncDiscreteUi();
        }

        // 3. Speed-wobble & wipeout (scaled separately for Desktop Mouse vs Mobile Touch + sharp left-right whips)
        if (absBeltVx > wobbleThreshold || whipWipeout) {
          s.beltWipeoutTimer += dt;
          s.beltStoppedNotified = false;
          s.action = "walk";
          s.dir = beltVx < 0 ? 1 : -1;
          s.x += beltVx * (isTouchBelt ? 0.72 : 0.46) * dt;
          s.walkPhase += absBeltVx * dt * 0.24;
          s.tiltDeg = (beltVx < 0 ? -1 : 1) * 20;
          if (!s.dust) {
            s.dust = { x: s.x, y: activeTop, timer: 0.22, maxTimer: 0.22 };
          }
          if (s.bubbleTag !== "belt_too_fast") {
            s.bubble = propsRef.current.msgs.beltTooFast;
            s.bubbleTag = "belt_too_fast";
            s.bubbleTimer = 1.6;
            syncDiscreteUi();
          }

          if (
            whipWipeout ||
            absBeltVx > instantWipeoutSpeed ||
            (absBeltVx > fastWobbleThreshold && s.beltWipeoutTimer > 0.12) ||
            s.beltWipeoutTimer > toppleHoldSec ||
            s.x <= activeLeft + 18 ||
            s.x >= activeRight - 18
          ) {
            const sign = beltVx >= 0 ? 1 : -1;
            dropItemFromByte(
              beltEl,
              beltVx * 0.2 - sign * 36,
              -158 - Math.random() * 42,
              isMobile,
              true
            );
            if (userDrivingBelt) {
              s.interactionAudioUntil = now + 4500;
              s.propAudioUntil = now + 2600;
              byteSound.unlock();
              byteSound.playSkid();
              byteSound.playFling(Math.max(480, absBeltVx));
            }

            s.currentEl = null;
            s.fetchingPropId = null;
            s.isTumbling = true;
            s.action = "freefall";
            s.actionTimer = 0;
            s.vx = Math.max(
              -660,
              Math.min(660, beltVx * (isTouchBelt ? 0.76 : 0.56))
            );
            s.vy = -185 - Math.min(135, absBeltVx * (isTouchBelt ? 0.14 : 0.1));
            s.skidVx = 0;
            s.throwSpeed = Math.max(480, absBeltVx);
            s.bounceCount = 0;
            s.beltWipeoutTimer = 0;
            s.smoothBeltVx = beltVx;
            s.dust = { x: s.x, y: activeTop, timer: 0.36, maxTimer: 0.36 };
            s.bubble = whipWipeout
              ? "WHIPLASH WIPEOUT!! 🌀"
              : "TREADMILL WIPEOUT!! 🚀";
            s.bubbleTimer = 2.2;
            syncDiscreteUi();
          } else {
            s.offsetRatio = Math.max(
              0.02,
              Math.min(0.98, (s.x - activeLeft) / width)
            );
          }
        } else if (s.action === "walk") {
          s.beltWipeoutTimer = Math.max(0, s.beltWipeoutTimer - dt * 2.4);

          if (Math.abs(s.skidVx) > 8) {
            s.x += s.skidVx * dt;
            s.skidVx *= Math.pow(0.014, dt);
          } else {
            s.skidVx = 0;
          }

          if (marqueeConveyorState.isDragging && absBeltVx < 6) {
            // User grabbed and paused the conveyor belt!
            s.vx *= Math.pow(0.005, dt);
            s.tiltDeg *= Math.pow(0.02, dt);
            if (!s.beltStoppedNotified) {
              s.beltStoppedNotified = true;
              s.action = "idle";
              s.actionTimer = 0;
              s.actionDuration = 1.8;
              s.bubble = propsRef.current.msgs.beltPaused;
              s.bubbleTag = null;
              s.bubbleTimer = 2.1;
              syncDiscreteUi();
            }
          } else if (absBeltVx >= 6) {
            // Active Treadmill Run: matches belt velocity across the full jog + turbo sprint range!
            s.beltStoppedNotified = false;
            s.dir = beltVx < 0 ? 1 : -1;
            const edgeSafetyPull =
              s.offsetRatio < 0.16
                ? (0.16 - s.offsetRatio) * 145
                : s.offsetRatio > 0.84
                  ? -(s.offsetRatio - 0.84) * 145
                  : 0;
            const counterRunVx =
              s.dir * Math.min(maxRunCapacity, absBeltVx) +
              (absBeltVx < (isTouchBelt ? 115 : 240) ? edgeSafetyPull : 0);
            const netScreenVx = beltVx + counterRunVx;
            s.vx = counterRunVx;
            s.x += netScreenVx * dt;

            const runRatio = Math.min(1, absBeltVx / maxRunCapacity);
            const legCadence = 64 + runRatio * 295;
            s.walkPhase += legCadence * dt * 0.18;
            s.tiltDeg =
              s.dir * Math.min(18.5, 2.8 + runRatio * 15.7) - s.skidVx * 0.02;

            if (absBeltVx > (isTouchBelt ? 145 : 220) && !s.dust) {
              s.dust = {
                x: s.x - s.dir * 6,
                y: activeTop,
                timer: 0.17,
                maxTimer: 0.17,
              };
            }

            if (
              absBeltVx > (isTouchBelt ? 200 : 340) &&
              (!s.bubble || s.bubbleTag === "belt_active")
            ) {
              s.bubble =
                absBeltVx > (isTouchBelt ? 275 : 500)
                  ? "TURBO CARDIO!! 🏃💨"
                  : "Treadmill sprint!! ⚡";
              s.bubbleTimer = 1.9;
              syncDiscreteUi();
            }
          } else {
            // Normal gentle walk if reduced-motion or 0 auto-scroll speed
            const targetVx = s.dir * 52;
            s.vx += (targetVx - s.vx) * Math.min(1, dt * 10);
            s.x += s.vx * dt;
            s.walkPhase += Math.abs(s.vx) * dt * 0.17;
            s.tiltDeg = s.vx * 0.035;
          }

          let fellOffEnd = false;
          if (s.x <= activeLeft + 12 || s.x >= activeRight - 12) {
            if (
              absBeltVx > (isTouchBelt ? 95 : 190) ||
              Math.abs(s.skidVx) > 155
            ) {
              fellOffEnd = true;
              const edgeSign = s.x <= activeLeft + 16 ? -1 : 1;
              dropItemFromByte(
                beltEl,
                -edgeSign * 34,
                -122 - Math.random() * 28,
                isMobile
              );
              s.currentEl = null;
              s.fetchingPropId = null;
              s.isTumbling = absBeltVx > (isTouchBelt ? 220 : 420);
              s.action = "freefall";
              s.actionTimer = 0;
              s.vx =
                Math.abs(beltVx) > 40 ? beltVx * 0.68 : edgeSign * 140;
              s.vy = -85;
              s.skidVx = 0;
              s.throwSpeed = 280;
              s.dust = { x: s.x, y: activeTop, timer: 0.3, maxTimer: 0.3 };
              s.bubble = propsRef.current.msgs.beltRanOut;
              s.bubbleTag = null;
              s.bubbleTimer = 2.0;
              syncDiscreteUi();
            } else {
              s.x = Math.max(activeLeft + 12, Math.min(activeRight - 12, s.x));
              s.skidVx *= -0.35;
            }
          }

          if (!fellOffEnd) {
            s.offsetRatio = Math.max(
              0.03,
              Math.min(0.97, (s.x - activeLeft) / width)
            );
            if (
              s.actionTimer >= s.actionDuration &&
              !marqueeConveyorState.isDragging &&
              !marqueeConveyorState.isInertia
            ) {
              const platforms = getFramePlatforms();
              const others = platforms.filter(
                (p) =>
                  p.element !== s.currentEl &&
                  p.top >= minSafeTopY + 14 &&
                  p.top <= maxSafeBottomY - 10
              );
              const jumpChance = s.justLanded ? 0.0 : 0.1;
              s.justLanded = false;
              if (others.length > 0 && !tourActiveRef.current && Math.random() < jumpChance) {
                const target =
                  others[Math.floor(Math.random() * others.length)];
                startTransitionToPlatform(s, target);
              } else {
                pickContextualIdleAction("marquee", s, now);
              }
            }
          }
        } else {
          // Grounded idle action on conveyor (sipping coffee, eating ramen, paused idle)
          s.vx *= Math.pow(0.01, dt);
          s.x += rawBeltDeltaX;

          if (s.action === "backflip") {
            const ft = Math.min(1, s.actionTimer / s.actionDuration);
            s.y = activeTop - Math.sin(ft * Math.PI) * 36;
            s.tiltDeg = ft * 360;
          } else {
            s.tiltDeg *= Math.pow(0.02, dt);
          }

          if (s.action === "idle" || s.action === "wave") {
            s.dir = s.mouseX >= s.x ? 1 : -1;
          }

          // Resume treadmill running immediately if the user drags the belt!
          if (
            (s.beltStoppedNotified && absBeltVx >= 14) ||
            (marqueeConveyorState.isDragging && absBeltVx >= 45) ||
            absBeltVx >= 95
          ) {
            s.beltStoppedNotified = false;
            s.action = "walk";
            s.dir = beltVx < 0 ? 1 : -1;
            s.actionTimer = 0;
            s.actionDuration = 2.6;
            s.bubble = propsRef.current.msgs.beltBackOn;
            s.bubbleTag = "belt_active";
            s.bubbleTimer = 1.9;
            syncDiscreteUi();
          } else if (s.x <= activeLeft + 14 || s.x >= activeRight - 14) {
            // Byte rode the moving belt all the way to the edge!
            if (Math.random() < 0.58 || marqueeConveyorState.isInertia) {
              const edgeSign = s.x <= activeLeft + 18 ? -1 : 1;
              dropItemFromByte(
                beltEl,
                -edgeSign * 30,
                -115 - Math.random() * 25,
                isMobile
              );
              s.currentEl = null;
              s.fetchingPropId = null;
              s.action = "freefall";
              s.actionTimer = 0;
              s.vx = beltVx * 0.72 + edgeSign * 42;
              s.vy = -55;
              s.throwSpeed = 220;
              s.bubble = propsRef.current.msgs.floorGone;
              s.bubbleTag = null;
              s.bubbleTimer = 2.1;
              syncDiscreteUi();
            } else {
              s.x = Math.max(activeLeft + 18, Math.min(activeRight - 18, s.x));
              s.offsetRatio = (s.x - activeLeft) / width;
              s.action = "walk";
              s.dir = s.x <= activeLeft + 24 ? 1 : -1;
              s.actionTimer = 0;
              s.actionDuration = 2.5;
              s.bubble = propsRef.current.msgs.beltEdgeSave;
              s.bubbleTag = null;
              s.bubbleTimer = 1.9;
              syncDiscreteUi();
            }
          } else {
            s.offsetRatio = Math.max(
              0.03,
              Math.min(0.97, (s.x - activeLeft) / width)
            );
            if (s.actionTimer >= s.actionDuration) {
              s.tiltDeg = 0;
              s.action = "walk";
              s.actionTimer = 0;
              s.actionDuration = 2.6 + Math.random() * 1.4;
              s.dir = beltVx < 0 ? 1 : -1;
              syncDiscreteUi();
            }
          }
        }
      } else if (s.action === "walk" && hasValidLedge) {
        const width = Math.max(40, activeRight - activeLeft);
        if (fetchTargetScreenX !== null) {
          s.dir = fetchTargetScreenX >= s.x ? 1 : -1;
        }
        const distToEdge =
          s.dir === 1 ? activeRight - 12 - s.x : s.x - (activeLeft + 12);
        const maxSpeed =
          fetchTargetScreenX !== null
            ? Math.min(108, Math.max(48, Math.abs(fetchTargetScreenX - s.x) * 1.6))
            : distToEdge < 26
              ? 36
              : 70;
        const targetVx = s.dir * maxSpeed;
        s.vx += (targetVx - s.vx) * Math.min(1, dt * 11);

        // Apply landing momentum skid with friction
        if (Math.abs(s.skidVx) > 8) {
          s.x += s.skidVx * dt;
          s.skidVx *= Math.pow(0.012, dt);
          if (Math.abs(s.skidVx) > 150 && !s.dust) {
            s.dust = { x: s.x, y: activeTop, timer: 0.24, maxTimer: 0.24 };
          }
        } else {
          s.skidVx = 0;
        }

        s.x += s.vx * dt;
        s.y = activeTop;
        s.ledgeY = activeTop;
        s.tiltDeg = (s.vx - s.skidVx * 0.45) * 0.035;
        s.walkPhase += Math.abs(s.vx) * dt * 0.17;

        let hoppedAdjacent = false;
        if (s.x >= activeRight - 10) {
          if (fetchTargetScreenX === null && Math.abs(s.skidVx) > 130) {
            const platforms = getFramePlatforms();
            const adj = platforms.find(
              (p) =>
                p.element !== s.currentEl &&
                p.left > activeLeft + 20 &&
                Math.abs(p.top - activeTop) < 170
            );
            if (adj) {
              s.skidVx = 0;
              startTransitionToPlatform(s, adj);
              hoppedAdjacent = true;
            }
          }
          if (!hoppedAdjacent) {
            s.x = activeRight - 10;
            s.dir = -1;
            s.vx *= -0.4;
            s.skidVx *= -0.45;
          }
        } else if (s.x <= activeLeft + 10) {
          if (fetchTargetScreenX === null && Math.abs(s.skidVx) > 130) {
            const platforms = getFramePlatforms();
            const adj = platforms.find(
              (p) =>
                p.element !== s.currentEl &&
                p.right < activeRight - 20 &&
                Math.abs(p.top - activeTop) < 170
            );
            if (adj) {
              s.skidVx = 0;
              startTransitionToPlatform(s, adj);
              hoppedAdjacent = true;
            }
          }
          if (!hoppedAdjacent) {
            s.x = activeLeft + 10;
            s.dir = 1;
            s.vx *= -0.4;
            s.skidVx *= -0.45;
          }
        }
        s.offsetRatio = Math.max(
          0.04,
          Math.min(0.96, (s.x - activeLeft) / width)
        );

        if (
          fetchTargetScreenX === null &&
          !hoppedAdjacent &&
          s.actionTimer >= s.actionDuration
        ) {
          const platforms = getFramePlatforms();
          const others = platforms.filter(
            (p) =>
              p.element !== s.currentEl &&
              p.top >= minSafeTopY + 14 &&
              p.top <= maxSafeBottomY - 10
          );
          const jumpChance = s.justLanded ? 0.12 : 0.44;
          s.justLanded = false;

          if (others.length > 0 && !tourActiveRef.current && Math.random() < jumpChance) {
            const target = others[Math.floor(Math.random() * others.length)];
            startTransitionToPlatform(s, target);
          } else if (tourActiveRef.current) {
            s.action = "wave";
            s.actionTimer = 0;
            s.actionDuration = 3.5;
            s.vx = 0;
            syncDiscreteUi();
          } else {
            pickContextualIdleAction(
              s.currentEl ? detectPlatformContext(s.currentEl) : "hero",
              s,
              now
            );
          }
        }
      } else if (isGroundedAction && hasValidLedge) {
        s.vx *= Math.pow(0.01, dt);
        s.x = activeLeft + (activeRight - activeLeft) * s.offsetRatio;
        s.ledgeY = activeTop;

        if (s.action === "backflip") {
          const ft = Math.min(1, s.actionTimer / s.actionDuration);
          s.y = activeTop - Math.sin(ft * Math.PI) * 36;
          s.tiltDeg = ft * 360;
        } else {
          s.y = activeTop;
          s.tiltDeg *= Math.pow(0.02, dt);
        }

        if (s.action === "idle" || s.action === "wave") {
          s.dir = s.mouseX >= s.x ? 1 : -1;
        }

        if (s.actionTimer >= s.actionDuration) {
          if (tourActiveRef.current) {
            s.tiltDeg = 0;
            s.action = "wave";
            s.actionTimer = 0;
            s.actionDuration = 3.5;
            syncDiscreteUi();
          } else {
            if (s.action === "planting" && s.currentEl) {
              const ctx = detectPlatformContext(s.currentEl);
              const types: PlantType[] = [
                "sprout",
                "duck",
                "ramen_cup",
                "coffee",
                "ai_core",
              ];
              let chosenType: PlantType =
                types[Math.floor(Math.random() * types.length)];
              const plantRule = propsRef.current.contextRules.find((r) => r.id === ctx);
              if (
                plantRule?.plantTypes?.length &&
                Math.random() < (plantRule.plantChance ?? 0.62)
              ) {
                chosenType =
                  plantRule.plantTypes[
                    Math.floor(Math.random() * plantRule.plantTypes.length)
                  ];
              }

              const maxPlants = isMobile ? 4 : 8;
              s.plantedProps.push({
                id: s.nextPlantId++,
                element: s.currentEl,
                edge: "top",
                offsetRatio: s.offsetRatio,
                type: chosenType,
              });
              while (s.plantedProps.length > maxPlants) {
                const removed = s.plantedProps.shift();
                if (removed) plantedDomRefs.current.delete(removed.id);
              }
            }
            const stayAsleep =
              s.action === "sleep" &&
              (s.focusSleep ||
                (!windowFocused && now - lastFocusLostAt > 8000) ||
                now - s.lastUserActivity > 25000);
            if (!stayAsleep) {
              s.tiltDeg = 0;
              s.action = "walk";
              s.actionTimer = 0;
              s.actionDuration = 1.5 + Math.random() * 1.5;
              s.dir = Math.random() < 0.5 ? 1 : -1;
              syncDiscreteUi();
            }
          }
        }
      } else if (
        s.action === "jump" ||
        s.action === "glide" ||
        s.action === "jetpack" ||
        s.action === "batman_grapple" ||
        s.action === "ladder"
      ) {
        let targetInBounds = false;
        if (s.targetEl && s.targetEl.isConnected) {
          const r = getCachedRect(s.targetEl);
          let left = Math.max(screenEdgePad, r.left + padX);
          if (
            vw >= 640 &&
            vw < 1024 &&
            (Boolean(propsRef.current.landingPerch?.tabletAdjustSelector) && s.targetEl.matches(propsRef.current.landingPerch!.tabletAdjustSelector!))
          ) {
            left = Math.max(left, r.left + Math.min(168, r.width * 0.24));
          }
          const right = Math.min(vw - screenEdgePad, r.right - padX);
          const rawEdgeY = r.top;

          if (
            !tourActiveRef.current &&
            (rawEdgeY < minSafeTopY - 14 || rawEdgeY > maxSafeBottomY + 14)
          ) {
            const platforms = getFramePlatforms();
            const replacement = pickBestPlatform(
              platforms,
              vh * 0.56,
              minSafeTopY + 14,
              maxSafeBottomY
            );
            if (replacement) {
              if (replacement.element !== s.targetEl) {
                s.startX = s.x;
                s.startY = s.y;
                s.actionTimer = Math.min(
                  s.actionTimer,
                  s.actionDuration * 0.35
                );
              }
              s.targetEl = replacement.element;
              s.targetEdge = "top";
              s.targetX = Math.max(
                replacement.left + 12,
                Math.min(replacement.right - 12, s.targetX)
              );
              s.targetRatio =
                (s.targetX - replacement.left) /
                Math.max(40, replacement.right - replacement.left);
              s.targetY = replacement.top;
              targetInBounds = true;
            } else {
              s.targetY = Math.max(
                minSafeTopY + 18,
                Math.min(maxSafeBottomY - 18, rawEdgeY)
              );
            }
          } else if (rawEdgeY >= 72 && rawEdgeY <= vh - 20) {
            targetInBounds = true;
            if (s.action === "ladder") {
              s.targetX = Math.max(left, Math.min(right, s.startX));
              s.targetRatio =
                (s.targetX - left) / Math.max(40, right - left);
            } else {
              s.targetX = left + (right - left) * s.targetRatio;
            }
            s.targetY = rawEdgeY;
          } else {
            s.targetY = Math.max(
              minSafeTopY + 18,
              Math.min(maxSafeBottomY - 18, rawEdgeY)
            );
          }
        }

        const t = Math.min(1, s.actionTimer / s.actionDuration);

        if (s.action === "jump") {
          const arcHeight = Math.max(
            52,
            Math.abs(s.targetX - s.startX) * 0.24 + 38
          );
          s.x = s.startX + (s.targetX - s.startX) * t;
          s.y =
            s.startY +
            (s.targetY - s.startY) * t -
            4 * arcHeight * t * (1 - t);
          s.ledgeY = s.startY + (s.targetY - s.startY) * t;
          s.dir = s.targetX >= s.startX ? 1 : -1;
          s.tiltDeg = (0.5 - t) * 22 * s.dir;
        } else if (s.action === "glide") {
          const sway = Math.sin(t * Math.PI * 2.5) * 12 * (1 - t);
          s.x = s.startX + (s.targetX - s.startX) * t + sway;
          s.y = s.startY + (s.targetY - s.startY) * t;
          s.ledgeY = s.targetY;
          s.dir = s.targetX >= s.startX ? 1 : -1;
          s.tiltDeg = Math.cos(t * Math.PI * 2.5) * 7;
        } else if (s.action === "jetpack") {
          const hoverY = s.targetY - 18;
          const liftoffY = s.startY - 22;
          const vib = Math.sin(now * 0.055) * 1.1;

          if (t < 0.18) {
            const p = t / 0.18;
            const easeOut = 1 - Math.pow(1 - p, 2);
            s.x = s.startX;
            s.y = s.startY + (liftoffY - s.startY) * easeOut + vib;
            s.tiltDeg = p * 8;
          } else if (t < 0.82) {
            const p = (t - 0.18) / 0.64;
            const smoothP = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            s.x = s.startX + (s.targetX - s.startX) * smoothP;
            s.y = liftoffY + (hoverY - liftoffY) * smoothP + vib;
            const bankAngle =
              Math.min(18, Math.abs(s.targetX - s.startX) * 0.09) *
              Math.sin(p * Math.PI);
            s.tiltDeg = bankAngle;
          } else {
            const p = (t - 0.82) / 0.18;
            const easeIn = p * p;
            s.x = s.targetX;
            s.y = hoverY + (s.targetY - hoverY) * easeIn;
            s.tiltDeg = (1 - p) * 4;
          }
          s.ledgeY = s.targetY;
          if (Math.abs(s.targetX - s.startX) > 6) {
            s.dir = s.targetX >= s.startX ? 1 : -1;
          }

          s.jetPuffSpawnTimer -= dt;
          if (s.jetPuffSpawnTimer <= 0 && t < 0.92) {
            s.jetPuffSpawnTimer = 0.055;
            s.jetPuffs.push(
              {
                x: s.x - 10 + (Math.random() - 0.5) * 3,
                y: s.y - 4,
                vy: 42 + Math.random() * 18,
                age: 0,
                maxAge: 0.42,
              },
              {
                x: s.x + 10 + (Math.random() - 0.5) * 3,
                y: s.y - 4,
                vy: 42 + Math.random() * 18,
                age: 0,
                maxAge: 0.42,
              }
            );
            while (s.jetPuffs.length > MAX_JET_PUFFS) {
              s.jetPuffs.shift();
            }
          }
        } else if (s.action === "batman_grapple") {
          const isNavbarRescue = s.airRescueNext === "grapple_hang";
          if (t < 0.22) {
            s.x = s.startX;
            s.y = s.startY;
            s.ledgeY = s.startY;
            s.scaleY = 0.85;
            s.tiltDeg = -8 * s.dir;
          } else {
            const reelT = (t - 0.22) / 0.78;
            const easeReel = 1 - Math.pow(1 - reelT, 2.2);
            const pendulum =
              Math.sin(reelT * Math.PI) * (isNavbarRescue ? 12 : 16) * s.dir;
            const vaultArc =
              !isNavbarRescue && reelT > 0.8
                ? Math.sin(((reelT - 0.8) / 0.2) * Math.PI) * -20
                : 0;
            s.x = s.startX + (s.targetX - s.startX) * easeReel + pendulum;
            s.y = s.startY + (s.targetY - s.startY) * easeReel + vaultArc;
            s.ledgeY = s.targetY;
            if (isNavbarRescue) {
              s.dir = -1;
            } else {
              s.dir = s.targetX >= s.startX ? 1 : -1;
            }
            const aimX = isNavbarRescue ? s.grappleAnchorX : s.targetX;
            const aimY = isNavbarRescue ? s.grappleAnchorY + 5 : s.targetY;
            s.tiltDeg =
              Math.atan2(aimX - s.x, Math.max(12, s.y - aimY)) *
              (180 / Math.PI) *
              0.32;
          }
        } else if (s.action === "ladder") {
          const bottomStartY = Math.max(s.startY, s.targetY + 80);
          s.x = s.targetX;
          if (t < 0.12) {
            s.y = bottomStartY;
            s.tiltDeg = 0;
          } else if (t < 0.9) {
            const climbT = (t - 0.12) / 0.78;
            s.y = bottomStartY + (s.targetY - bottomStartY) * climbT;
            s.walkPhase += dt * 18;
            s.tiltDeg = Math.sin(s.walkPhase) * 2.5;
          } else {
            const hopT = (t - 0.9) / 0.1;
            s.y = s.targetY - Math.sin(hopT * Math.PI) * 9;
            s.tiltDeg = 0;
          }
          s.ledgeY = s.targetY;
        }

        if (t >= 1) {
          if (
            s.airRescueNext === "grapple_hang" &&
            s.action === "batman_grapple"
          ) {
            s.airRescueNext = null;
            s.currentEl = null;
            s.targetEl = null;
            s.usingHoverboard = false;
            s.isBatman = true;
            s.batmanTimer = Math.max(s.batmanTimer, 6.0);
            s.action = "grapple_hang";
            s.actionTimer = 0;
            s.actionDuration = 999;
            s.grappleSwingAngle = 0;
            s.grappleSwingVel = -1.65;
            s.airPlatformCheckTimer = 0.15;
            s.x = s.grappleAnchorX;
            s.y = s.targetY;
            s.ledgeY = s.targetY;
            s.dir = -1;
            s.tiltDeg = 0;
            syncDiscreteUi();
          } else if (
            s.airRescueNext === "air_hover" &&
            s.action === "jetpack"
          ) {
            s.airRescueNext = null;
            s.currentEl = null;
            s.targetEl = null;
            s.usingHoverboard = true;
            s.action = "air_hover";
            s.actionTimer = 0;
            s.actionDuration = 999;
            s.airPlatformCheckTimer = 0.15;
            s.x = s.targetX;
            s.y = s.airHoverBaseY;
            s.ledgeY = s.airHoverBaseY;
            s.dir = -1;
            s.tiltDeg = 0;
            s.scaleY = 0.88;
            s.scaleYVel = 2.4;
            syncDiscreteUi();
          } else if (!targetInBounds) {
            const platforms = getFramePlatforms();
            const comfortable = platforms.filter(
              (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
            );
            const fallback = pickBestPlatform(
              comfortable,
              vh * 0.56,
              minSafeTopY + 8,
              maxSafeBottomY - 8
            );
            if (fallback) {
              s.airRescueNext = null;
              s.startX = s.x;
              s.startY = s.y;
              s.targetEl = fallback.element;
              s.targetEdge = "top";
              s.targetX = Math.max(
                fallback.left + 12,
                Math.min(fallback.right - 12, s.x)
              );
              s.targetRatio =
                (s.targetX - fallback.left) /
                Math.max(40, fallback.right - fallback.left);
              s.targetY = fallback.top;
              s.action = fallback.top < s.y - 60 ? "jetpack" : "glide";
              s.actionTimer = 0;
              s.actionDuration = 0.45;
              syncDiscreteUi();
            } else {
              startAirborneGlide(s, vw, vh, isMobile);
            }
          } else {
            s.currentEl = s.targetEl;
            s.currentEdge = s.targetEdge;
            s.offsetRatio = s.targetRatio;
            s.x = s.targetX;
            s.y = s.targetY;
            s.ledgeY = s.targetY;
            s.tiltDeg = 0;
            s.scaleY = 0.72;
            s.scaleYVel = -4.6;
            s.dust = { x: s.x, y: s.y, timer: 0.35, maxTimer: 0.35 };
            s.summonedFlight = false;
            s.usingHoverboard = false;
            s.airRescueNext = null;
            if (beltEl && s.currentEl === beltEl) {
              s.beltWipeoutTimer = 0;
              s.beltStoppedNotified = false;
              s.smoothBeltVx = beltVx;
              if (
                s.fetchingPropId === null &&
                !tourActiveRef.current &&
                !s.tourLandingAction
              ) {
                s.bubble = propsRef.current.msgs.beltLanded;
                s.bubbleTag = "belt_active";
                s.bubbleTimer = 2.3;
              }
            }
            if (tourActiveRef.current || s.tourLandingAction) {
              s.action = s.tourLandingAction || "wave";
              s.tourLandingAction = null;
              s.vx = 0;
              s.skidVx = 0;
              s.justLanded = true;
              s.actionTimer = 0;
              s.actionDuration = 4.5;
              if (s.bubble) {
                s.bubbleTimer = Math.max(s.bubbleTimer, 3.6);
              }
            } else {
              s.action = "walk";
              s.justLanded = true;
              s.actionTimer = 0;
              s.actionDuration =
                beltEl && s.currentEl === beltEl
                  ? 2.8 + Math.random() * 1.2
                  : 0.75 + Math.random() * 0.45;
            }
            syncDiscreteUi();
          }
        }
      } else if (s.action === "air_glide") {
        const marginX = vw - (isMobile ? 46 : 58);
        const catchY = Math.min(vh - (isMobile ? 86 : 78), maxSafeBottomY - 26);
        const glideSpeed = isMobile ? 148 : 165;
        s.x +=
          (marginX - s.x) * Math.min(1, dt * 3.0) +
          Math.sin(s.actionTimer * 3.1) * 16 * dt;
        s.x = Math.max(screenEdgePad, Math.min(vw - screenEdgePad, s.x));
        s.y += glideSpeed * dt;
        s.ledgeY = s.y;
        s.tiltDeg = Math.cos(s.actionTimer * 3.1) * 8.5;
        s.dir = s.x > vw * 0.55 ? -1 : 1;
        if (s.bubble && (s.x > vw - 105 || s.y >= 168)) {
          syncDiscreteUi();
        }

        let foundLedge = false;
        s.airPlatformCheckTimer -= dt;
        if (s.airPlatformCheckTimer <= 0) {
          s.airPlatformCheckTimer = 0.22;
          const platforms = getFramePlatforms();
          const comfortable = platforms.filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const best = pickBestPlatform(
            comfortable,
            vh * 0.54,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (best) {
            foundLedge = true;
            startTransitionToPlatform(s, best, s.x, true);
          }
        }

        if (!foundLedge && s.y >= catchY) {
          s.y = catchY;
          triggerBottomRescue(s, vw, vh, isMobile);
        }
      } else if (s.action === "grapple_hang") {
        const mobileScaleNow = isMobile ? 0.82 : 1;
        s.grappleAnchorX = vw - (isMobile ? 46 : 58);
        s.grappleRopeLen = isMobile
          ? Math.min(110, Math.max(72, vh * 0.13))
          : Math.min(130, Math.max(88, vh * 0.145));
        const bodyHangLen = s.grappleRopeLen + 30 * mobileScaleNow;
        const maxRightOffset = Math.max(
          8,
          vw - (isMobile ? 30 : 36) - s.grappleAnchorX
        );
        const maxRightAngle = Math.min(
          0.22,
          Math.asin(Math.min(0.95, maxRightOffset / bodyHangLen))
        );

        const angularAccel = -14.5 * Math.sin(s.grappleSwingAngle);
        s.grappleSwingVel += angularAccel * dt;
        s.grappleSwingVel *= Math.pow(0.28, dt);
        s.grappleSwingAngle += s.grappleSwingVel * dt;
        if (s.grappleSwingAngle > maxRightAngle) {
          s.grappleSwingAngle = maxRightAngle;
          if (s.grappleSwingVel > 0) {
            s.grappleSwingVel = -s.grappleSwingVel * 0.45;
          }
        } else if (s.grappleSwingAngle < -0.44) {
          s.grappleSwingAngle = -0.44;
          if (s.grappleSwingVel < 0) {
            s.grappleSwingVel = -s.grappleSwingVel * 0.45;
          }
        }
        const visualAngle = Math.min(
          maxRightAngle,
          s.grappleSwingAngle + Math.sin(s.breathPhase * 0.65) * 0.028
        );
        s.x = s.grappleAnchorX + Math.sin(visualAngle) * bodyHangLen;
        s.y = s.grappleAnchorY + Math.cos(visualAngle) * bodyHangLen;
        s.ledgeY = s.y;
        s.dir = -1;
        s.tiltDeg = ((-visualAngle * 180) / Math.PI) * 0.72;

        s.airPlatformCheckTimer -= dt;
        if (s.airPlatformCheckTimer <= 0) {
          s.airPlatformCheckTimer = 0.22;
          s.grappleAnchorY = getHeaderAnchorY();
          const platforms = getFramePlatforms();
          const comfortable = platforms.filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const best = pickBestPlatform(
            comfortable,
            vh * 0.54,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (best) {
            startTransitionToPlatform(s, best, s.x, true);
          }
        }
      } else if (s.action === "air_hover") {
        const targetHoverX = vw - (isMobile ? 42 : 58);
        const targetBaseY = Math.max(
          minSafeTopY + 56,
          Math.min(vh * 0.42, maxSafeBottomY - 120)
        );
        s.x += (targetHoverX - s.x) * Math.min(1, dt * 4.0);
        s.airHoverBaseY += (targetBaseY - s.airHoverBaseY) * Math.min(1, dt * 4.0);
        s.y = s.airHoverBaseY + Math.sin(s.breathPhase * 0.95) * 4.5;
        s.ledgeY = s.y;
        s.tiltDeg = Math.cos(s.breathPhase * 0.95) * 2.5;
        s.dir = -1;
        if (!s.usingHoverboard) {
          s.usingHoverboard = true;
          syncDiscreteUi();
        }

        s.airPlatformCheckTimer -= dt;
        if (s.airPlatformCheckTimer <= 0) {
          s.airPlatformCheckTimer = 0.22;
          const platforms = getFramePlatforms();
          const comfortable = platforms.filter(
            (p) => p.top >= minSafeTopY + 8 && p.top <= maxSafeBottomY - 8
          );
          const best = pickBestPlatform(
            comfortable,
            vh * 0.54,
            minSafeTopY + 8,
            maxSafeBottomY - 8
          );
          if (best) {
            startTransitionToPlatform(s, best, s.x, true);
          }
        }
      }

      // === PHASE 2: DIRTY-CHECKED DOM & SVG WRITES (ZERO LAYOUT READS BELOW) ===
      const mobileScale = isMobile ? 0.82 : 1;
      setStyle(
        charWrapperRef.current,
        "transform",
        `translate3d(${(s.x - 26).toFixed(2)}px, ${(s.y - 50).toFixed(
          2
        )}px, 0) scale(${mobileScale})`
      );
      setStyle(
        charWrapperRef.current,
        "opacity",
        s.externalAlpha < 0.999 ? s.externalAlpha.toFixed(2) : "1"
      );

      if (charTransformGroupRef.current) {
        const flipX = (s.facingScale * s.scaleX).toFixed(3);
        const sy = s.scaleY.toFixed(3);
        const rot = s.tiltDeg.toFixed(2);
        const pivotY = s.action === "backflip" ? 28 : 50;
        setAttr(
          charTransformGroupRef.current,
          "transform",
          `translate(28, ${pivotY}) rotate(${rot}) scale(${flipX}, ${sy}) translate(-28, -${pivotY})`
        );
      }

      if (shadowRef.current) {
        const hideAirborneShadow =
          s.action === "air_glide" ||
          s.action === "grapple_hang" ||
          s.action === "air_hover" ||
          (s.airRescueNext !== null &&
            (s.action === "batman_grapple" || s.action === "jetpack"));
        if (hideAirborneShadow) {
          setStyle(shadowRef.current, "opacity", "0");
        } else {
          const heightAboveLedge = Math.max(0, s.ledgeY - s.y);
          const shadowScale =
            Math.max(0.25, 1 - heightAboveLedge / 160) * mobileScale;
          const shadowOpacity = Math.max(0.08, 0.42 * shadowScale);
          setStyle(
            shadowRef.current,
            "transform",
            `translate3d(${(s.x - 14).toFixed(2)}px, ${(s.ledgeY - 3).toFixed(
              2
            )}px, 0) scale(${shadowScale.toFixed(2)})`
          );
          setStyle(shadowRef.current, "opacity", shadowOpacity.toFixed(2));
        }
      }

      // Chibi Bean Feet & Always-Visible 3D Pill Hands
      const isMoving =
        s.action === "walk" || s.action === "ladder" || s.action === "dragging";
      const stride = isMoving ? Math.sin(s.walkPhase) : 0;
      const strideOpp = isMoving ? Math.sin(s.walkPhase + Math.PI) : 0;
      const liftL = isMoving ? Math.max(0, -Math.cos(s.walkPhase)) * 3.8 : 0;
      const liftR = isMoving
        ? Math.max(0, -Math.cos(s.walkPhase + Math.PI)) * 3.8
        : 0;

      if (leftFootRef.current && rightFootRef.current) {
        if (s.action === "ladder") {
          setAttr(leftFootRef.current, "x", "21.0");
          setAttr(
            leftFootRef.current,
            "y",
            (45.0 - Math.max(0, stride) * 4.2).toFixed(1)
          );
          setAttr(rightFootRef.current, "x", "28.5");
          setAttr(
            rightFootRef.current,
            "y",
            (45.0 - Math.max(0, strideOpp) * 4.2).toFixed(1)
          );
        } else if (s.action === "grapple_hang") {
          const dangleKick = Math.sin(s.breathPhase * 1.35) * 1.9;
          setAttr(leftFootRef.current, "x", (20.2 + dangleKick).toFixed(1));
          setAttr(
            leftFootRef.current,
            "y",
            (46.2 + Math.abs(dangleKick) * 0.35).toFixed(1)
          );
          setAttr(rightFootRef.current, "x", (28.8 - dangleKick).toFixed(1));
          setAttr(
            rightFootRef.current,
            "y",
            (46.2 + Math.abs(dangleKick) * 0.35).toFixed(1)
          );
        } else if (
          s.action === "jetpack" ||
          s.action === "air_glide" ||
          s.usingHoverboard
        ) {
          setAttr(leftFootRef.current, "x", "20.5");
          setAttr(leftFootRef.current, "y", "45.5");
          setAttr(rightFootRef.current, "x", "28.5");
          setAttr(rightFootRef.current, "y", "45.5");
        } else {
          setAttr(leftFootRef.current, "x", (20.5 + stride * 4.2).toFixed(1));
          setAttr(leftFootRef.current, "y", (45.5 - liftL).toFixed(1));
          setAttr(
            rightFootRef.current,
            "x",
            (28.5 + strideOpp * 4.2).toFixed(1)
          );
          setAttr(rightFootRef.current, "y", (45.5 - liftR).toFixed(1));
        }
      }

      if (leftHandRef.current && rightHandRef.current) {
        const handSwing = stride * 4.5;
        let lx = 15.5 - handSwing;
        let ly = 39.5 - Math.abs(stride) * 1.5;
        let rx = 40.5 + handSwing;
        let ry = 39.5 - Math.abs(strideOpp) * 1.5;

        if (s.action === "ladder") {
          lx = 22.0;
          ly = 23.0 - stride * 4.8;
          rx = 34.0;
          ry = 23.0 - strideOpp * 4.8;
        } else if (
          s.action === "batman_grapple" ||
          s.action === "grapple_hang"
        ) {
          lx = 16.5;
          ly = 39.5;
          rx = 35.0;
          ry = 19.0;
        } else if (s.action === "air_glide") {
          lx = 19.5;
          ly = 26.5;
          rx = 36.5;
          ry = 26.5;
        } else if (s.action === "ramen") {
          const noodleLift = Math.sin(s.breathPhase * 2.5) * 2.4;
          lx = 24.5;
          ly = 39.5;
          rx = 39.0;
          ry = 34.0 + noodleLift;
        } else if (s.action === "coding") {
          lx = 24.5;
          ly = 39.5 + Math.sin(s.breathPhase * 7) * 1.4;
          rx = 38.5;
          ry = 39.5 + Math.cos(s.breathPhase * 7) * 1.4;
        } else if (s.action === "camera") {
          const scanShift = Math.sin(s.breathPhase * 1.5) * 1.8;
          lx = 25.0 + scanShift;
          ly = 35.5;
          rx = 40.5 + scanShift;
          ry = 35.5;
        } else if (s.action === "workout") {
          const pumpY = 8 + Math.sin(s.breathPhase * 3.2) * 4.5;
          lx = 18.0;
          ly = pumpY;
          rx = 38.0;
          ry = pumpY;
        } else if (s.action === "coffee_sip") {
          const sipLift = Math.max(0, Math.sin(s.breathPhase * 1.8)) * 3.2;
          lx = 25.0;
          ly = 37.5 - sipLift;
          rx = 36.5;
          ry = 37.5 - sipLift;
        } else if (s.action === "wave") {
          lx = 15.5;
          ly = 39.5;
          rx = 43.0 + Math.sin(s.breathPhase * 4.5) * 3.2;
          ry = 23.0 - Math.abs(Math.cos(s.breathPhase * 4.5)) * 2.0;
        } else if (s.action === "jetpack" || s.action === "air_hover") {
          lx = 15.0;
          ly = 37.5;
          rx = 41.0;
          ry = 37.5;
        } else if (s.action === "sleep") {
          lx = 22.0;
          ly = 41.0;
          rx = 34.0;
          ry = 41.0;
        }

        setAttr(leftHandRef.current, "cx", lx.toFixed(1));
        setAttr(leftHandRef.current, "cy", ly.toFixed(1));
        setAttr(rightHandRef.current, "cx", rx.toFixed(1));
        setAttr(rightHandRef.current, "cy", ry.toFixed(1));
      }

      // Twin Plasma Jetpack Thruster Afterburner Flicker
      if (s.action === "jetpack") {
        const t = Math.min(1, s.actionTimer / s.actionDuration);
        const thrustPower = t > 0.86 ? (1 - t) / 0.14 : 1.0;
        const flickerL = (0.85 + Math.sin(now * 0.06) * 0.25) * thrustPower;
        const flickerR = (0.85 + Math.cos(now * 0.06) * 0.25) * thrustPower;
        setAttr(
          jetFlameLeftRef.current,
          "transform",
          `translate(14.5, 42.5) scale(1, ${Math.max(0.2, flickerL).toFixed(2)})`
        );
        setAttr(
          jetFlameRightRef.current,
          "transform",
          `translate(41.5, 42.5) scale(1, ${Math.max(0.2, flickerR).toFixed(2)})`
        );
      }

      // 2.5D Head Rotation Parallax
      const breathBob =
        s.action === "music"
          ? Math.abs(Math.sin(s.breathPhase * 2.2)) * 2.4
          : s.action === "sleep"
            ? 2.2
            : Math.sin(s.breathPhase) * 0.85;
      const relX = (s.mouseX - s.x) * s.dir;
      const relY = s.mouseY - (s.y - 28);
      const dist = Math.hypot(relX, relY) || 1;
      const lookX =
        s.action === "sleep" ? 0 : (relX / dist) * Math.min(1, dist / 180);
      const lookY =
        s.action === "sleep" ? 0.5 : (relY / dist) * Math.min(1, dist / 180);

      setAttr(
        headGroupRef.current,
        "transform",
        `translate(${(lookX * 0.8).toFixed(2)}, ${breathBob.toFixed(2)})`
      );
      setAttr(
        visorGroupRef.current,
        "transform",
        `translate(${(lookX * 1.6).toFixed(2)}, ${(lookY * 0.9).toFixed(2)})`
      );
      setAttr(
        eyesGroupRef.current,
        "transform",
        `translate(${(lookX * 2.8).toFixed(2)}, ${(lookY * 1.6).toFixed(2)})`
      );
      setAttr(
        torsoGroupRef.current,
        "transform",
        `translate(0, ${(breathBob * 0.45).toFixed(2)})`
      );

      // Billowing 3D Batman Cape
      if (capePathRef.current && s.isBatman) {
        const speedFactor =
          s.action === "batman_grapple" ||
          s.action === "grapple_hang" ||
          s.action === "glide" ||
          s.action === "air_glide" ||
          s.action === "jump"
            ? 1.85
            : 0.85;
        const w1 = Math.sin(s.breathPhase * 3.6) * 3.8 * speedFactor;
        const w2 = Math.cos(s.breathPhase * 3.6) * 3.5 * speedFactor;
        const tailX = (8 - speedFactor * 3.5 + w1).toFixed(1);
        const midX = (14 - speedFactor * 2 + w2).toFixed(1);
        setAttr(
          capePathRef.current,
          "d",
          `M 20 31 Q ${midX} 38 ${tailX} 47 L 15 45 L 19 48 L 24 44 Z`
        );
      }

      if (ramenChopsticksRef.current && s.action === "ramen") {
        const noodleLift = Math.sin(s.breathPhase * 2.5) * 2.4;
        setAttr(
          ramenChopsticksRef.current,
          "transform",
          `translate(0, ${noodleLift.toFixed(2)})`
        );
      }
      if (ramenSteamRef.current && s.action === "ramen") {
        const steamShift = Math.sin(s.breathPhase * 2) * 1.5;
        setAttr(
          ramenSteamRef.current,
          "transform",
          `translate(${steamShift.toFixed(2)}, 0)`
        );
      }
      if (barbellGroupRef.current && s.action === "workout") {
        const pumpY = 8 + Math.sin(s.breathPhase * 3.2) * 4.5;
        setAttr(
          barbellGroupRef.current,
          "transform",
          `translate(0, ${pumpY.toFixed(2)})`
        );
      }
      if (cameraGroupRef.current && s.action === "camera") {
        const scanShift = Math.sin(s.breathPhase * 1.5) * 1.8;
        setAttr(
          cameraGroupRef.current,
          "transform",
          `translate(${(24 + scanShift).toFixed(2)}, 30)`
        );
      }
      if (coffeeMugGroupRef.current && s.action === "coffee_sip") {
        const sipLift = Math.max(0, Math.sin(s.breathPhase * 1.8)) * 3.2;
        setAttr(
          coffeeMugGroupRef.current,
          "transform",
          `translate(26, ${(33 - sipLift).toFixed(2)})`
        );
      }

      // Full-Viewport World SVG Overlay (only active during grapple, grapple_hang, ladder, jetpack puffs, or drag aim)
      const worldSvgActive =
        s.jetPuffs.length > 0 ||
        s.action === "batman_grapple" ||
        s.action === "grapple_hang" ||
        s.action === "ladder" ||
        s.action === "dragging";

      if (worldSvgActive) {
        setStyle(worldSvgRef.current, "display", "block");

        for (let i = 0; i < MAX_JET_PUFFS; i++) {
          const puffEl = jetPuffRefs.current[i];
          if (!puffEl) continue;
          const puff = s.jetPuffs[i];
          if (puff) {
            const p = puff.age / puff.maxAge;
            setStyle(puffEl, "display", "block");
            setAttr(puffEl, "cx", puff.x.toFixed(1));
            setAttr(puffEl, "cy", puff.y.toFixed(1));
            setAttr(puffEl, "r", (3.2 + p * 8.5).toFixed(1));
            setAttr(puffEl, "opacity", (0.75 * (1 - p)).toFixed(2));
          } else {
            setStyle(puffEl, "display", "none");
          }
        }

        // Two-Stage Batman Grappling Hook & Taut Navbar Dangle Bat-Line
        if (s.action === "batman_grapple" || s.action === "grapple_hang") {
          setStyle(grappleGroupRef.current, "display", "block");
          const dx0 = (35 - 28) * (52 / 56) * s.facingScale * mobileScale;
          const dy0 = (19 - 50) * mobileScale;
          const rotRad = (s.tiltDeg * Math.PI) / 180;
          const cosR = Math.cos(rotRad);
          const sinR = Math.sin(rotRad);
          const handX = s.x + (dx0 * cosR - dy0 * sinR);
          const handY = s.y + (dx0 * sinR + dy0 * cosR);

          if (s.action === "grapple_hang") {
            const anchorX = s.grappleAnchorX;
            const anchorY = s.grappleAnchorY + 5;
            setAttr(grappleLineRef.current, "x1", handX.toFixed(1));
            setAttr(grappleLineRef.current, "y1", handY.toFixed(1));
            setAttr(grappleLineRef.current, "x2", anchorX.toFixed(1));
            setAttr(grappleLineRef.current, "y2", anchorY.toFixed(1));
            setAttr(
              grappleHookPathRef.current,
              "transform",
              `translate(${anchorX.toFixed(1)}, ${anchorY.toFixed(1)})`
            );
            setStyle(grappleSparkRef.current, "display", "none");
          } else {
            const t = Math.min(1, s.actionTimer / s.actionDuration);
            const shootProgress = Math.min(1, t / 0.22);
            const isNavbarRescue = s.airRescueNext === "grapple_hang";
            const destX = isNavbarRescue ? s.grappleAnchorX : s.targetX;
            const destY = isNavbarRescue ? s.grappleAnchorY + 5 : s.targetY;
            const hookX = handX + (destX - handX) * shootProgress;
            const hookY = handY + (destY - handY) * shootProgress;

            setAttr(grappleLineRef.current, "x1", handX.toFixed(1));
            setAttr(grappleLineRef.current, "y1", handY.toFixed(1));
            setAttr(grappleLineRef.current, "x2", hookX.toFixed(1));
            setAttr(grappleLineRef.current, "y2", hookY.toFixed(1));
            setAttr(
              grappleHookPathRef.current,
              "transform",
              `translate(${hookX.toFixed(1)}, ${hookY.toFixed(1)})`
            );

            const showSpark = t >= 0.2 && t <= 0.38;
            setStyle(
              grappleSparkRef.current,
              "display",
              showSpark ? "block" : "none"
            );
            if (showSpark) {
              setAttr(grappleSparkRef.current, "cx", destX.toFixed(1));
              setAttr(grappleSparkRef.current, "cy", destY.toFixed(1));
              setAttr(
                grappleSparkRef.current,
                "r",
                ((t - 0.2) * 45).toFixed(1)
              );
            }
          }
        } else {
          setStyle(grappleGroupRef.current, "display", "none");
        }

        // Pre-allocated SVG Ladder with Progressive Deploy & Full-Span Rungs
        if (s.action === "ladder") {
          setStyle(ladderGroupRef.current, "display", "block");
          const t = Math.min(1, s.actionTimer / s.actionDuration);
          const deployP = Math.min(1, t / 0.12);
          const fadeOut = t > 0.9 ? Math.max(0, (1 - t) / 0.1) : 1;
          setAttr(ladderGroupRef.current, "opacity", fadeOut.toFixed(2));

          const fullTopY = Math.min(s.startY, s.targetY);
          const bottomY = Math.max(s.startY, s.targetY + 80);
          const currentTopY = bottomY - (bottomY - fullTopY) * deployP;
          const lx = s.targetX;

          setAttr(ladderRailLeftRef.current, "x1", (lx - 7.5).toFixed(1));
          setAttr(ladderRailLeftRef.current, "y1", currentTopY.toFixed(1));
          setAttr(ladderRailLeftRef.current, "x2", (lx - 7.5).toFixed(1));
          setAttr(ladderRailLeftRef.current, "y2", bottomY.toFixed(1));

          setAttr(ladderRailRightRef.current, "x1", (lx + 7.5).toFixed(1));
          setAttr(ladderRailRightRef.current, "y1", currentTopY.toFixed(1));
          setAttr(ladderRailRightRef.current, "x2", (lx + 7.5).toFixed(1));
          setAttr(ladderRailRightRef.current, "y2", bottomY.toFixed(1));

          const totalSpan = Math.max(24, bottomY - currentTopY);
          const rungSpacing = Math.max(
            13,
            Math.ceil(totalSpan / MAX_LADDER_RUNGS)
          );
          const numRungs = Math.min(
            MAX_LADDER_RUNGS,
            Math.max(2, Math.floor((totalSpan - 8) / rungSpacing))
          );

          for (let i = 0; i < MAX_LADDER_RUNGS; i++) {
            const rungEl = ladderRungRefs.current[i];
            if (!rungEl) continue;
            if (i < numRungs) {
              const ry = bottomY - 8 - i * rungSpacing;
              if (ry >= currentTopY + 4) {
                setStyle(rungEl, "display", "block");
                setAttr(rungEl, "x1", (lx - 7.5).toFixed(1));
                setAttr(rungEl, "y1", ry.toFixed(1));
                setAttr(rungEl, "x2", (lx + 7.5).toFixed(1));
                setAttr(rungEl, "y2", ry.toFixed(1));
              } else {
                setStyle(rungEl, "display", "none");
              }
            } else {
              setStyle(rungEl, "display", "none");
            }
          }
        } else {
          setStyle(ladderGroupRef.current, "display", "none");
        }

        // Dotted Ballistic Trajectory Aim Preview while Dragging
        if (s.action === "dragging") {
          const fling = computeFlingVelocity(s, now);
          let pvx = fling.vx;
          let pvy = fling.vy;
          if (Math.hypot(pvx, pvy) < 90) {
            pvx = Math.max(-750, Math.min(750, s.vx * 0.42));
            pvy = Math.max(-750, Math.min(650, s.vy * 0.42));
          }
          const speed = Math.hypot(pvx, pvy);
          if (speed > 105) {
            if (Math.abs(pvx) > 130 && pvy > -110 && pvy < 220) {
              pvy = Math.min(pvy - 115, -85);
            }
            for (let i = 0; i < MAX_AIM_DOTS; i++) {
              const dotEl = aimDotRefs.current[i];
              if (!dotEl) continue;
              const tStep = (i + 1) * 0.055;
              const ax = s.x + pvx * tStep;
              const ay = s.y - 20 + pvy * tStep + 0.5 * 1150 * tStep * tStep;
              setStyle(dotEl, "display", "block");
              setAttr(dotEl, "cx", ax.toFixed(1));
              setAttr(dotEl, "cy", ay.toFixed(1));
              setAttr(dotEl, "r", (4.0 - i * 0.65).toFixed(1));
              setAttr(dotEl, "opacity", (0.78 - i * 0.16).toFixed(2));
            }
          } else {
            for (let i = 0; i < MAX_AIM_DOTS; i++) {
              setStyle(aimDotRefs.current[i], "display", "none");
            }
          }
        } else {
          for (let i = 0; i < MAX_AIM_DOTS; i++) {
            setStyle(aimDotRefs.current[i], "display", "none");
          }
        }
      } else {
        setStyle(worldSvgRef.current, "display", "none");
      }

      // Scroll-locked Batarang Projectile
      if (s.action === "batarang") {
        setStyle(batarangRef.current, "display", "block");
        const bt = Math.min(1, s.actionTimer / s.actionDuration);
        const reach = 165 * s.dir;
        const bx = s.x + Math.sin(bt * Math.PI) * reach;
        const by = s.y - 26 - Math.sin(bt * Math.PI * 2) * 30;
        setStyle(
          batarangRef.current,
          "transform",
          `translate3d(${(bx - 12).toFixed(1)}px, ${(by - 12).toFixed(
            1
          )}px, 0) rotate(${(bt * 1080).toFixed(0)}deg)`
        );
      } else {
        setStyle(batarangRef.current, "display", "none");
      }

      // Scroll-locked Paper Airplane Projectile
      if (s.action === "paper_plane") {
        setStyle(planeRef.current, "display", "block");
        const pt = Math.min(1, s.actionTimer / s.actionDuration);
        const px = s.x + s.dir * pt * 150;
        const py = s.y - 24 - Math.sin(pt * Math.PI) * 26;
        setStyle(
          planeRef.current,
          "transform",
          `translate3d(${(px - 10).toFixed(1)}px, ${(py - 10).toFixed(
            1
          )}px, 0) scaleX(${s.dir})`
        );
      } else {
        setStyle(planeRef.current, "display", "none");
      }

      // Landing Dust Puff
      if (s.dust) {
        setStyle(dustRef.current, "display", "flex");
        const progress = 1 - s.dust.timer / s.dust.maxTimer;
        const spread = 10 + progress * 26;
        setStyle(
          dustRef.current,
          "transform",
          `translate3d(${(s.dust.x - spread / 2).toFixed(1)}px, ${(
            s.dust.y - 6
          ).toFixed(1)}px, 0)`
        );
        setStyle(dustRef.current, "width", `${spread.toFixed(1)}px`);
        setStyle(dustRef.current, "opacity", (1 - progress).toFixed(2));
      } else {
        setStyle(dustRef.current, "display", "none");
      }

      // Apply pre-computed Planted Card-Border Prop transforms (read in Phase 1)
      for (const snap of plantedSnapshots) {
        if (snap.visible) {
          const rotSuffix =
            Math.abs(snap.rot) > 0.4 ? ` rotate(${snap.rot.toFixed(1)}deg)` : "";
          setStyle(snap.node, "display", "block");
          setStyle(
            snap.node,
            "transform",
            `translate3d(${snap.tx.toFixed(1)}px, ${snap.ty.toFixed(1)}px, 0)${rotSuffix}`
          );
        } else {
          setStyle(snap.node, "display", "none");
        }
      }

      s.lastBeltVx = beltVx;
      s.smoothBeltVx += (beltVx - s.smoothBeltVx) * Math.min(1, dt * 9);

      const settledSleep =
        !hasBeltActivity &&
        s.action === "sleep" &&
        !s.bubble &&
        s.bubbleTimer <= 0 &&
        !s.dust &&
        s.jetPuffs.length === 0 &&
        Math.abs(s.scaleY - 1) < 0.01 &&
        (s.focusSleep ||
          (!windowFocused && now - lastFocusLostAt > 8000) ||
          now - s.lastUserActivity > 25000);

      rafId =
        document.hidden || bodyScrollLocked || settledSleep
          ? 0
          : requestAnimationFrame(tick);
    };

    ensureRafRef.current = () => {
      if (!document.hidden && !bodyScrollLocked && !rafId) {
        lastTime = performance.now();
        lastRenderTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncBodyScrollLock = () => {
      const locked = document.body.style.overflow === "hidden";
      if (locked === bodyScrollLocked) return;
      bodyScrollLocked = locked;
      if (locked) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (tourActiveRef.current) {
          setTourStep(null);
        }
        if (simRef.current.pointerDown) {
          releasePointerAndDrop();
        }
      } else {
        ensureRafRef.current?.();
      }
    };

    const bodyLockObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(syncBodyScrollLock)
        : null;
    bodyLockObserver?.observe(document.body, {
      attributes: true,
      attributeFilter: ["style"],
    });

    let domRefreshTimer = 0;
    const domObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver((records) => {
            const rootEl = rootRef.current;
            const hasExternal = records.some(
              (rec) => !rootEl || !rootEl.contains(rec.target)
            );
            if (!hasExternal) return;
            if (domRefreshTimer) window.clearTimeout(domRefreshTimer);
            domRefreshTimer = window.setTimeout(() => {
              domRefreshTimer = 0;
              refreshCardCache();
              ensureRafRef.current?.();
            }, 250);
          })
        : null;
    domObserver?.observe(document.body, {
      childList: true,
      subtree: true,
    });

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        releasePointerAndDrop();
      } else if (!bodyScrollLocked && !rafId) {
        lastTime = performance.now();
        lastRenderTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!document.hidden && !bodyScrollLocked) {
      rafId = requestAnimationFrame(tick);
    }
    if (pendingWakeRef.current) {
      pendingWakeRef.current = false;
      wakeUpByte();
    }
    return () => {
      ensureRafRef.current = null;
      invalidateRectCacheRef.current = null;
      flyToElementRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      if (domRefreshTimer) window.clearTimeout(domRefreshTimer);
      bodyLockObserver?.disconnect();
      domObserver?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", releasePointerAndDrop);
      window.removeEventListener("pointercancel", releasePointerAndDrop);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", releasePointerAndDrop);
      window.removeEventListener("touchcancel", releasePointerAndDrop);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("dblclick", onDoubleClickSummon);
      window.removeEventListener(reactEvt, onExternalReaction);
      window.removeEventListener(transEvt, onExternalTranslucency);
    };
  }, [
    mounted,
    enabled,
    computeSleepPerch,
    getVisiblePlatforms,
    markByteExplicitlyAwake,
    refreshCardCache,
    syncDiscreteUi,
    triggerInteractiveTrick,
    wakeUpByte,
  ]);

  if (!mounted) return null;

  const showHappyEyes =
    ui.action === "ramen" ||
    ui.action === "music" ||
    ui.action === "heart" ||
    ui.action === "wave" ||
    ui.action === "workout" ||
    ui.action === "coffee_sip" ||
    ui.action === "backflip";

  const hasOverheadProp =
    ui.action === "workout" || ui.action === "glide" || ui.action === "air_glide";
  const bubbleTopClass = ui.bubbleBelow ? "bc-bubble-below" : "bc-bubble-above";
  const bubbleOffsetStyle: React.CSSProperties = ui.bubbleBelow
    ? { top: 56 }
    : { bottom: hasOverheadProp ? 74 : 62 };

  const bubblePositionClass = `${bubbleTopClass} ${
    ui.bubbleAlign === "left"
      ? "bc-bubble-left"
      : ui.bubbleAlign === "right"
        ? "bc-bubble-right"
        : "bc-bubble-center"
  }`;
  const posClass = dockPosition === "bottom-right" ? "bc-pos-right" : "bc-pos-left";

  const clampedScale = Number.isFinite(scale) ? Math.max(0.5, Math.min(2, scale)) : 1;
  const trimmedAccent = accentColor?.trim();
  const rootStyle = {
    "--bc-dock-bottom": `${dockBottomOffsets.mobile}px`,
    "--bc-dock-bottom-desktop": `${dockBottomOffsets.desktop}px`,
    "--bc-scale": String(clampedScale),
    ...(trimmedAccent
      ? {
          "--bc-accent": trimmedAccent,
          "--bc-accent-hover": `color-mix(in srgb, ${trimmedAccent} 84%, white)`,
          "--bc-accent-soft": `color-mix(in srgb, ${trimmedAccent} 14%, transparent)`,
          "--bc-accent-soft-hover": `color-mix(in srgb, ${trimmedAccent} 22%, transparent)`,
          "--bc-accent-border": `color-mix(in srgb, ${trimmedAccent} 46%, transparent)`,
          "--bc-accent-text": trimmedAccent,
        }
      : {}),
  } as React.CSSProperties;

  const tree = (
    <div
      ref={rootRef}
      className={className}
      data-bc-theme={theme === "auto" ? undefined : theme}
      style={rootStyle}
    >
      {enabled && (
        <div
          style={{
            contain: "layout style paint",
            opacity: stageVisible ? 1 : 0,
            transition: prefersReducedMotion() ? "none" : "opacity 180ms ease",
          }}
          className="bc-stage"
          aria-hidden="true"
        >
          {/* SVG Layer for World-Space Jetpack Exhaust Trail, Aim Dots, Batman Grapple, & Ladder */}
          <svg
            ref={worldSvgRef}
            style={{ display: "none" }}
            className="bc-rope-svg bc-svg-overflow"
          >
            {/* Pre-allocated Ballistic Aim Trajectory Dots */}
            <g>
              {Array.from({ length: MAX_AIM_DOTS }).map((_, idx) => (
                <circle
                  key={`aim-${idx}`}
                  ref={(el) => {
                    aimDotRefs.current[idx] = el;
                  }}
                  fill="#38bdf8"
                  stroke="#e0f2fe"
                  strokeWidth="1"
                  style={{ display: "none" }}
                />
              ))}
            </g>

            {/* Pre-allocated World-Space Jetpack Plasma/Smoke Exhaust Puffs */}
            <g>
              {Array.from({ length: MAX_JET_PUFFS }).map((_, idx) => (
                <circle
                  key={idx}
                  ref={(el) => {
                    jetPuffRefs.current[idx] = el;
                  }}
                  fill="none"
                  stroke={idx % 2 === 0 ? "#38bdf8" : "#f97316"}
                  strokeWidth="2"
                  style={{ display: "none" }}
                />
              ))}
            </g>

            {/* Two-Stage Batman Grappling Hook */}
            <g ref={grappleGroupRef} style={{ display: "none" }}>
              <line
                ref={grappleLineRef}
                stroke="#fbbf24"
                strokeWidth="2"
                strokeDasharray="5 2"
              />
              <path
                ref={grappleHookPathRef}
                d="M -9 -3 L 0 -9 L 9 -3 L 4 1 L 0 -2 L -4 1 Z"
                fill="#fbbf24"
                stroke="#18181b"
                strokeWidth="1"
              />
              <circle
                ref={grappleSparkRef}
                fill="none"
                stroke="#fde047"
                strokeWidth="1.5"
                opacity="0.75"
              />
            </g>

            {/* Progressive Full-Span Golden Ladder */}
            <g ref={ladderGroupRef} style={{ display: "none" }}>
              <line
                ref={ladderRailLeftRef}
                stroke="#d97706"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <line
                ref={ladderRailRightRef}
                stroke="#d97706"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              {Array.from({ length: MAX_LADDER_RUNGS }).map((_, idx) => (
                <line
                  key={idx}
                  ref={(el) => {
                    ladderRungRefs.current[idx] = el;
                  }}
                  stroke="#fbbf24"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  style={{ display: "none" }}
                />
              ))}
            </g>
          </svg>

          {/* Persistent Planted Card-Border Props (Fetchable dropped items are interactive & kickable!) */}
          {ui.plantedList.map((item) => (
            <div
              key={item.id}
              ref={(el) => {
                if (el) plantedDomRefs.current.set(item.id, el);
                else plantedDomRefs.current.delete(item.id);
              }}
              onPointerDown={
                item.fetchable
                  ? (e) => handleKickPlantedProp(item.id, e)
                  : undefined
              }
              title={
                item.fetchable
                  ? `Click to kick! (${name} will come fetch dropped gear)`
                  : undefined
              }
              style={{
                transformOrigin: "10px 18px",
                transform: "translate3d(-9999px, -9999px, 0)",
              }}
              className={`bc-prop-layer ${item.fetchable ? "bc-prop-layer-interactive" : ""}`}
            >
              {item.type === "sprout" && (
                <svg viewBox="0 0 20 20" className="bc-prop-icon bc-svg-overflow">
                  <polygon
                    points="6,13 14,13 12.8,19.5 7.2,19.5"
                    fill="#ea580c"
                  />
                  <rect
                    x="5.2"
                    y="11.5"
                    width="9.6"
                    height="2.2"
                    rx="0.9"
                    fill="#f97316"
                  />
                  <path
                    d="M10 11.5 L10 6.5"
                    stroke="#10b981"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M10 8 C6 7.5 5 4 8.5 4.5 C9.8 4.8 10 6.8 10 8 Z"
                    fill="#34d399"
                  />
                  <path
                    d="M10 7.5 C14 7 15 3.5 11.5 4 C10.2 4.3 10 6.3 10 7.5 Z"
                    fill="#10b981"
                  />
                </svg>
              )}
              {item.type === "duck" && (
                <svg viewBox="0 0 20 20" className="bc-prop-icon bc-svg-overflow">
                  <path
                    d="M4 14 C3.5 17.5 7 19 11.5 19 C15.5 19 17.5 16.8 17 13.5 C16.5 11.5 14 11.5 12.5 12 C12.8 10.5 13 8.5 11 7 C9 5.8 6.5 6.8 6.2 9.2 C6 11 7 12 5.5 12.5 C4.5 12.8 4.2 13.2 4 14 Z"
                    fill="#facc15"
                    stroke="#eab308"
                    strokeWidth="0.8"
                  />
                  <path d="M6.2 9.2 L3.2 10 L6.4 11 Z" fill="#f97316" />
                  <circle cx="8.2" cy="9" r="1.1" fill="#18181b" />
                  <circle cx="7.9" cy="8.7" r="0.4" fill="#ffffff" />
                  <path
                    d="M9.5 14.5 Q12 16 14.2 14.2"
                    stroke="#ca8a04"
                    strokeWidth="1.2"
                    fill="none"
                    strokeLinecap="round"
                  />
                </svg>
              )}
              {item.type === "ramen_cup" && (
                <svg viewBox="0 0 20 20" className="bc-prop-icon bc-svg-overflow">
                  <path
                    d="M8 5.5 Q7.2 3.5 8.8 2 M12 5.5 Q11.2 3.5 12.8 2"
                    stroke="#d4d4d8"
                    strokeWidth="1.1"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <polygon
                    points="5.5,7.5 14.5,7.5 13.2,19.2 6.8,19.2"
                    fill="#ef4444"
                    stroke="#fca5a5"
                    strokeWidth="0.7"
                  />
                  <rect
                    x="4.8"
                    y="6.5"
                    width="10.4"
                    height="1.6"
                    rx="0.7"
                    fill="#fef08a"
                  />
                  <line
                    x1="6.4"
                    y1="11.5"
                    x2="13.6"
                    y2="11.5"
                    stroke="#fde047"
                    strokeWidth="1.4"
                  />
                </svg>
              )}
              {item.type === "coffee" && (
                <svg viewBox="0 0 20 20" className="bc-prop-icon">
                  <path
                    d="M8 6 Q7 4 9 2 M12 6 Q11 4 13 2"
                    stroke="#a1a1aa"
                    strokeWidth="1.2"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <rect
                    x="5"
                    y="8"
                    width="9"
                    height="10"
                    rx="2"
                    fill="#f59e0b"
                  />
                  <path
                    d="M14 10 H16 A2 2 0 0 1 16 15 H14"
                    stroke="#f59e0b"
                    strokeWidth="1.8"
                    fill="none"
                  />
                </svg>
              )}
              {item.type === "ai_core" && (
                <svg viewBox="0 0 20 20" className="bc-prop-icon bc-svg-overflow">
                  <polygon
                    points="10,2.5 16.5,6.5 16.5,14.5 10,18.5 3.5,14.5 3.5,6.5"
                    fill="#4f46e5"
                    stroke="#38bdf8"
                    strokeWidth="1.1"
                  />
                  <polyline
                    points="3.5,6.5 10,10.5 16.5,6.5"
                    fill="none"
                    stroke="#7dd3fc"
                    strokeWidth="1"
                  />
                  <line
                    x1="10"
                    y1="10.5"
                    x2="10"
                    y2="18.5"
                    stroke="#7dd3fc"
                    strokeWidth="1"
                  />
                  <circle cx="10" cy="10.5" r="1.8" fill="#e0f2fe" />
                </svg>
              )}
            </div>
          ))}

          {/* Ground Contact Shadow on the Card Ledge */}
          <div
            ref={shadowRef}
            style={{ transform: "translate3d(-9999px, -9999px, 0)" }}
            className="bc-shadow"
          />

          {/* Landing Impact Dust Puff */}
          <div
            ref={dustRef}
            style={{ display: "none" }}
            className="bc-jet-puff"
          >
            <span className="bc-jet-puff-dot" />
            <span className="bc-jet-puff-dot" />
          </div>

          {/* Boomerang Batarang Projectile */}
          <div
            ref={batarangRef}
            style={{ display: "none" }}
            className="bc-fx-batarang"
          >
            <svg viewBox="0 0 24 24" className="bc-fx-batarang-svg">
              <path
                d="M2 14 L8 6 L12 10 L16 6 L22 14 L16 12 L12 16 L8 12 Z"
                fill="#fbbf24"
                stroke="#18181b"
                strokeWidth="1.5"
              />
            </svg>
          </div>

          {/* Paper Airplane Projectile */}
          <div
            ref={planeRef}
            style={{ display: "none" }}
            className="bc-fx-plane"
          >
            <svg viewBox="0 0 24 24" className="bc-prop-icon">
              <polygon
                points="2,12 22,4 15,20 11,14"
                fill="#38bdf8"
                stroke="#0284c7"
                strokeWidth="1.2"
              />
            </svg>
          </div>

          {/* Main 2.5D / 3D-Shaded Chibi Character Wrapper */}
          <div
            ref={charWrapperRef}
            onPointerDown={handlePointerDown}
            style={{
              touchAction: "none",
              transformOrigin: "26px 50px",
              transform: "translate3d(-9999px, -9999px, 0)",
            }}
            className="bc-char-wrap"
            title={`Tap ${name} for a trick, or drag & drop onto any card!`}
          >
            {/* Clamped Speech Bubble */}
            {ui.bubble && (
              <div
                style={bubbleOffsetStyle}
                className={`bc-bubble ${bubblePositionClass}`}
              >
                {ui.bubble}
              </div>
            )}

            {/* Floating Music Notes */}
            {ui.action === "music" && (
              <div className="bc-float-music">
                ♪ ♫
              </div>
            )}

            {/* Floating Heart */}
            {ui.action === "heart" && (
              <div className="bc-float-heart">
                ♥
              </div>
            )}

            {/* Floating Zzz Bubbles in Sleep Mode */}
            {ui.action === "sleep" && (
              <div className="bc-float-zzz">
                Zzz
              </div>
            )}

            {/* 2.5D / 3D-Shaded Chibi Character SVG */}
            <svg
              viewBox="0 0 56 52"
              className="bc-sprite-svg"
            >
              <defs>
                {/* 3D Spherical Shading for Normal Plush Indigo/Violet Hood */}
                <radialGradient id={gradId("chibiHoodNormal")} cx="32%" cy="25%" r="72%">
                  <stop offset="0%" stopColor="#a5b4fc" />
                  <stop offset="35%" stopColor="#6366f1" />
                  <stop offset="75%" stopColor="#4338ca" />
                  <stop offset="100%" stopColor="#1e1b4b" />
                </radialGradient>

                {/* 3D Spherical Shading for Normal Torso */}
                <radialGradient id={gradId("chibiTorsoNormal")} cx="35%" cy="25%" r="75%">
                  <stop offset="0%" stopColor="#818cf8" />
                  <stop offset="55%" stopColor="#4f46e5" />
                  <stop offset="100%" stopColor="#312e81" />
                </radialGradient>

                {/* 3D Spherical Shading for Batman Cowl & Armor */}
                <radialGradient id={gradId("chibiHoodBatman")} cx="30%" cy="22%" r="72%">
                  <stop offset="0%" stopColor="#52525b" />
                  <stop offset="38%" stopColor="#27272a" />
                  <stop offset="78%" stopColor="#18181b" />
                  <stop offset="100%" stopColor="#09090b" />
                </radialGradient>

                {/* Recessed 3D Glossy Visor Face Gradient */}
                <linearGradient id={gradId("visorDepth")} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#09090b" />
                  <stop offset="60%" stopColor="#18181b" />
                  <stop offset="100%" stopColor="#27272a" />
                </linearGradient>

                {/* Soft Pink Kawaii Cheek Blush Glow */}
                <radialGradient id={gradId("cheekBlush")} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity="0.7" />
                  <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
                </radialGradient>

                {/* Glowing Cyan-White Eye Gradient */}
                <linearGradient id={gradId("eyeGlowGrad")} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="65%" stopColor="#e0f2fe" />
                  <stop offset="100%" stopColor="#7dd3fc" />
                </linearGradient>

                {/* Outer Orange-Gold Afterburner Flame Gradient */}
                <linearGradient id={gradId("afterburnerOuter")} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fde047" />
                  <stop offset="45%" stopColor="#f97316" />
                  <stop offset="85%" stopColor="#ef4444" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
                </linearGradient>

                {/* Inner Cyan-White Plasma Core Flame Gradient */}
                <linearGradient id={gradId("afterburnerCore")} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="55%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
                </linearGradient>
              </defs>

              <g ref={charTransformGroupRef}>
                {/* Glider / Parachute Canopy */}
                {(ui.action === "glide" || ui.action === "air_glide") && (
                  <g transform="translate(0, -14)">
                    {ui.isBatman ? (
                      <path
                        d="M5 18 Q28 1 51 18 L42 14 L35 18 L28 13 L21 18 L14 14 Z"
                        fill={`url(#${gradId("chibiHoodBatman")})`}
                        stroke="#fbbf24"
                        strokeWidth="1.3"
                      />
                    ) : (
                      <>
                        <path
                          d="M9 17 C9 4, 47 4, 47 17 Z"
                          fill={`url(#${gradId("chibiHoodNormal")})`}
                          stroke="#c7d2fe"
                          strokeWidth="1.2"
                        />
                        <line
                          x1="28"
                          y1="17"
                          x2="28"
                          y2="29"
                          stroke="#e0e7ff"
                          strokeWidth="1.5"
                        />
                      </>
                    )}
                  </g>
                )}

                {/* Winged Twin-Nozzle Rocket Jetpack & Dual Multi-Layered Afterburner Plumes */}
                {ui.action === "jetpack" && (
                  <g>
                    <polygon
                      points="18,32 5,27 8,37 18,39"
                      fill="#1e293b"
                      stroke="#38bdf8"
                      strokeWidth="1.1"
                    />
                    <polygon
                      points="38,32 51,27 48,37 38,39"
                      fill="#1e293b"
                      stroke="#38bdf8"
                      strokeWidth="1.1"
                    />
                    <rect
                      x="11"
                      y="30"
                      width="6.5"
                      height="12.5"
                      rx="2.5"
                      fill="#334155"
                      stroke="#7dd3fc"
                      strokeWidth="1.1"
                    />
                    <rect
                      x="38.5"
                      y="30"
                      width="6.5"
                      height="12.5"
                      rx="2.5"
                      fill="#334155"
                      stroke="#7dd3fc"
                      strokeWidth="1.1"
                    />
                    <ellipse
                      cx="14.2"
                      cy="42.5"
                      rx="3.2"
                      ry="1.2"
                      fill="#e0f2fe"
                    />
                    <ellipse
                      cx="41.8"
                      cy="42.5"
                      rx="3.2"
                      ry="1.2"
                      fill="#e0f2fe"
                    />

                    <g ref={jetFlameLeftRef} transform="translate(14.5, 42.5)">
                      <path
                        d="M -4.2 0 Q -5 12 0 26 Q 5 12 4.2 0 Z"
                        fill={`url(#${gradId("afterburnerOuter")})`}
                      />
                      <path
                        d="M -2.6 0 Q -3 9 0 18 Q 3 9 2.6 0 Z"
                        fill={`url(#${gradId("afterburnerCore")})`}
                      />
                      <ellipse cx="0" cy="3" rx="1.6" ry="3.5" fill="#ffffff" />
                    </g>

                    <g ref={jetFlameRightRef} transform="translate(41.5, 42.5)">
                      <path
                        d="M -4.2 0 Q -5 12 0 26 Q 5 12 4.2 0 Z"
                        fill={`url(#${gradId("afterburnerOuter")})`}
                      />
                      <path
                        d="M -2.6 0 Q -3 9 0 18 Q 3 9 2.6 0 Z"
                        fill={`url(#${gradId("afterburnerCore")})`}
                      />
                      <ellipse cx="0" cy="3" rx="1.6" ry="3.5" fill="#ffffff" />
                    </g>
                  </g>
                )}

                {/* Cyber Anti-Gravity Hover-Board (When cruising between distant cards on mobile!) */}
                {ui.usingHoverboard && (
                  <g transform="translate(0, 0)">
                    <ellipse
                      cx="20"
                      cy="52.5"
                      rx="4.5"
                      ry="1.8"
                      fill="#38bdf8"
                      opacity="0.7"
                    />
                    <ellipse
                      cx="36"
                      cy="52.5"
                      rx="4.5"
                      ry="1.8"
                      fill="#38bdf8"
                      opacity="0.7"
                    />
                    <rect
                      x="11"
                      y="48.5"
                      width="34"
                      height="3.5"
                      rx="1.8"
                      fill="#1e1b4b"
                      stroke="#38bdf8"
                      strokeWidth="1.2"
                    />
                    <line
                      x1="16"
                      y1="50.2"
                      x2="40"
                      y2="50.2"
                      stroke="#e0f2fe"
                      strokeWidth="1"
                    />
                  </g>
                )}

                {/* Dynamic 3D Billowing Batman Cape */}
                {ui.isBatman && (
                  <path
                    ref={capePathRef}
                    d="M 20 31 Q 12 38 9 47 L 15 45 L 19 48 L 24 44 Z"
                    fill="#09090b"
                    stroke="#3f3f46"
                    strokeWidth="1"
                  />
                )}

                {/* Stubby 3D Chibi Pill Feet */}
                <rect
                  ref={leftFootRef}
                  x="20.5"
                  y="45.5"
                  width="6.5"
                  height="4.5"
                  rx="2.2"
                  fill={
                    ui.isBatman
                      ? `url(#${gradId("chibiHoodBatman")})`
                      : `url(#${gradId("chibiTorsoNormal")})`
                  }
                  stroke={ui.isBatman ? "#52525b" : "#a5b4fc"}
                  strokeWidth="0.9"
                />
                <rect
                  ref={rightFootRef}
                  x="28.5"
                  y="45.5"
                  width="6.5"
                  height="4.5"
                  rx="2.2"
                  fill={
                    ui.isBatman
                      ? `url(#${gradId("chibiHoodBatman")})`
                      : `url(#${gradId("chibiTorsoNormal")})`
                  }
                  stroke={ui.isBatman ? "#52525b" : "#a5b4fc"}
                  strokeWidth="0.9"
                />

                {/* Plush Chibi Bean Torso */}
                <g ref={torsoGroupRef}>
                  <path
                    d="M 20 32 C 18 32, 17 45, 21 46.5 L 35 46.5 C 39 45, 38 32, 36 32 Z"
                    fill={
                      ui.isBatman
                        ? `url(#${gradId("chibiHoodBatman")})`
                        : `url(#${gradId("chibiTorsoNormal")})`
                    }
                    stroke={ui.isBatman ? "#fbbf24" : "#818cf8"}
                    strokeWidth="1.1"
                  />

                  {ui.isBatman ? (
                    <>
                      <ellipse
                        cx="28"
                        cy="37.5"
                        rx="4.8"
                        ry="2.3"
                        fill="#fbbf24"
                      />
                      <path
                        d="M25 37.5 L26.5 36.3 L28 37 L29.5 36.3 L31 37.5 L29.5 38.4 L28 37.9 L26.5 38.4 Z"
                        fill="#18181b"
                      />
                      <rect
                        x="18.5"
                        y="42.2"
                        width="19"
                        height="2.6"
                        rx="1.2"
                        fill="#fbbf24"
                      />
                      <rect
                        x="26.2"
                        y="41.7"
                        width="3.6"
                        height="3.6"
                        rx="0.8"
                        fill="#f59e0b"
                      />
                    </>
                  ) : (
                    <>
                      <path
                        d="M 22 39.5 C 22 38, 34 38, 34 39.5 L 33 44.5 L 23 44.5 Z"
                        fill="#312e81"
                        opacity="0.7"
                      />
                      <line
                        x1="25.5"
                        y1="33.5"
                        x2="25.5"
                        y2="37.5"
                        stroke="#e0e7ff"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <line
                        x1="30.5"
                        y1="33.5"
                        x2="30.5"
                        y2="37.5"
                        stroke="#e0e7ff"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    </>
                  )}

                  {/* Contextual Props */}
                  {ui.action === "ramen" && (
                    <g transform="translate(25, 32)">
                      <path
                        d="M0 5 C0 13, 15 13, 15 5 Z"
                        fill="#ef4444"
                        stroke="#fca5a5"
                        strokeWidth="0.9"
                      />
                      <line
                        x1="1.5"
                        y1="5"
                        x2="13.5"
                        y2="5"
                        stroke="#fde047"
                        strokeWidth="1.6"
                      />
                      <g ref={ramenChopsticksRef}>
                        <line
                          x1="-1"
                          y1="1.5"
                          x2="14"
                          y2="2.5"
                          stroke="#d97706"
                          strokeWidth="1.4"
                        />
                        <path
                          d="M5 2 Q5 5 6 5 M8 2 Q8 5 9 5"
                          stroke="#fde047"
                          strokeWidth="1.3"
                          fill="none"
                        />
                      </g>
                      <path
                        ref={ramenSteamRef}
                        d="M4 1 Q3 -2 5 -4 M9 1 Q8 -2 10 -4"
                        stroke="#e4e4e7"
                        strokeWidth="1.2"
                        fill="none"
                        opacity="0.85"
                      />
                    </g>
                  )}

                  {ui.action === "coding" && (
                    <g transform="translate(24, 34)">
                      <polygon
                        points="2,8 14,8 16,1 4,1"
                        fill="#1e293b"
                        stroke="#38bdf8"
                        strokeWidth="1"
                      />
                      <circle cx="9.5" cy="4.5" r="1.3" fill="#38bdf8" />
                      <rect
                        x="0"
                        y="8"
                        width="15"
                        height="2.2"
                        rx="1"
                        fill="#94a3b8"
                      />
                    </g>
                  )}

                  {ui.action === "camera" && (
                    <g ref={cameraGroupRef} transform="translate(24, 30)">
                      <rect
                        x="0"
                        y="2"
                        width="14"
                        height="9.5"
                        rx="2"
                        fill="#18181b"
                        stroke="#71717a"
                        strokeWidth="0.9"
                      />
                      <circle
                        cx="9.5"
                        cy="6.8"
                        r="3.2"
                        fill="#0284c7"
                        stroke="#e0f2fe"
                        strokeWidth="0.9"
                      />
                      <circle cx="10.2" cy="6" r="1" fill="#ffffff" />
                      <circle
                        cx="3"
                        cy="4.5"
                        r="2.1"
                        fill="#ef4444"
                        opacity="0.38"
                      />
                      <circle cx="3" cy="4.5" r="1.3" fill="#ef4444" />
                    </g>
                  )}

                  {ui.action === "coffee_sip" && (
                    <g ref={coffeeMugGroupRef} transform="translate(26, 33)">
                      <path
                        d="M3 0 Q2 -2 3.8 -4 M7 0 Q6 -2 7.8 -4"
                        stroke="#e4e4e7"
                        strokeWidth="1.1"
                        fill="none"
                        strokeLinecap="round"
                      />
                      <rect
                        x="1"
                        y="1.5"
                        width="8.5"
                        height="9.5"
                        rx="2"
                        fill="#f59e0b"
                        stroke="#fde68a"
                        strokeWidth="0.8"
                      />
                      <path
                        d="M9.5 3.5 H11.5 A1.8 1.8 0 0 1 11.5 8 H9.5"
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                        fill="none"
                      />
                    </g>
                  )}

                  {ui.action === "workout" && (
                    <g ref={barbellGroupRef} transform="translate(0, 8)">
                      <line
                        x1="8"
                        y1="0"
                        x2="48"
                        y2="0"
                        stroke="#e4e4e7"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <rect
                        x="9"
                        y="-5"
                        width="3.2"
                        height="10"
                        rx="1"
                        fill="#ef4444"
                        stroke="#fca5a5"
                        strokeWidth="0.6"
                      />
                      <rect
                        x="6.2"
                        y="-3.5"
                        width="2.4"
                        height="7"
                        rx="0.8"
                        fill="#3f3f46"
                      />
                      <rect
                        x="43.8"
                        y="-5"
                        width="3.2"
                        height="10"
                        rx="1"
                        fill="#ef4444"
                        stroke="#fca5a5"
                        strokeWidth="0.6"
                      />
                      <rect
                        x="47.4"
                        y="-3.5"
                        width="2.4"
                        height="7"
                        rx="0.8"
                        fill="#3f3f46"
                      />
                    </g>
                  )}

                  {/* Always-Visible 3D Chibi Floating Pill Hands */}
                  <circle
                    ref={leftHandRef}
                    cx="15.5"
                    cy="39.5"
                    r="3.1"
                    fill={
                      ui.isBatman
                        ? `url(#${gradId("chibiHoodBatman")})`
                        : `url(#${gradId("chibiHoodNormal")})`
                    }
                    stroke={ui.isBatman ? "#52525b" : "#a5b4fc"}
                    strokeWidth="0.9"
                  />
                  <circle
                    ref={rightHandRef}
                    cx="40.5"
                    cy="39.5"
                    r="3.1"
                    fill={
                      ui.isBatman
                        ? `url(#${gradId("chibiHoodBatman")})`
                        : `url(#${gradId("chibiHoodNormal")})`
                    }
                    stroke={ui.isBatman ? "#52525b" : "#a5b4fc"}
                    strokeWidth="0.9"
                  />
                </g>

                {/* Oversized 2.5D / 3D Chibi Head Group */}
                <g ref={headGroupRef}>
                  {ui.isBatman ? (
                    <>
                      <path
                        d="M 13 15 L 14 2 L 22 11 Z"
                        fill={`url(#${gradId("chibiHoodBatman")})`}
                        stroke="#52525b"
                        strokeWidth="1"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M 34 11 L 42 2 L 43 15 Z"
                        fill={`url(#${gradId("chibiHoodBatman")})`}
                        stroke="#52525b"
                        strokeWidth="1"
                        strokeLinejoin="round"
                      />
                    </>
                  ) : (
                    <>
                      <path
                        d="M 12 17 C 10 8, 16 6, 21 11 Z"
                        fill={`url(#${gradId("chibiHoodNormal")})`}
                        stroke="#a5b4fc"
                        strokeWidth="1"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M 14 14 C 13 10, 16 9, 19 12 Z"
                        fill="#818cf8"
                        opacity="0.7"
                      />
                      <path
                        d="M 35 11 C 40 6, 46 8, 44 17 Z"
                        fill={`url(#${gradId("chibiHoodNormal")})`}
                        stroke="#a5b4fc"
                        strokeWidth="1"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M 37 12 C 40 9, 43 10, 42 14 Z"
                        fill="#818cf8"
                        opacity="0.7"
                      />
                    </>
                  )}

                  {/* Main 3D Spherical Plush Hood / Head Squircle */}
                  <rect
                    x="10"
                    y="9"
                    width="36"
                    height="26"
                    rx="13"
                    fill={
                      ui.isBatman
                        ? `url(#${gradId("chibiHoodBatman")})`
                        : `url(#${gradId("chibiHoodNormal")})`
                    }
                    stroke={ui.isBatman ? "#52525b" : "#a5b4fc"}
                    strokeWidth="1.2"
                  />

                  {/* Top 3D Specular Rim-Light Sheen on Hood */}
                  <path
                    d="M 17 12.5 Q 28 9.5 39 12.5"
                    stroke="#ffffff"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    fill="none"
                    opacity={ui.isBatman ? "0.22" : "0.42"}
                  />

                  {/* Recessed 3D Glossy Visor Face */}
                  <g ref={visorGroupRef}>
                    <rect
                      x="14.5"
                      y="13.5"
                      width="27"
                      height="18.5"
                      rx="9.2"
                      fill={`url(#${gradId("visorDepth")})`}
                      stroke={ui.isBatman ? "#3f3f46" : "#312e81"}
                      strokeWidth="1.3"
                    />

                    <path
                      d="M 18 16 Q 24 14.5 30 16"
                      stroke="#ffffff"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      fill="none"
                      opacity="0.2"
                    />

                    {ui.isBatman && (
                      <path
                        d="M 15 16 Q 21.5 19.5 28 20.5 Q 34.5 19.5 41 16"
                        stroke="#27272a"
                        strokeWidth="1.8"
                        fill="none"
                      />
                    )}

                    {/* Expressive Glowing Eyes + Rosy Cheek Blushes */}
                    <g ref={eyesGroupRef}>
                      {!ui.isBatman && (
                        <>
                          <ellipse
                            cx="18.5"
                            cy="26.5"
                            rx="3.2"
                            ry="1.8"
                            fill={`url(#${gradId("cheekBlush")})`}
                          />
                          <ellipse
                            cx="37.5"
                            cy="26.5"
                            rx="3.2"
                            ry="1.8"
                            fill={`url(#${gradId("cheekBlush")})`}
                          />
                        </>
                      )}

                      {ui.isBlinking || ui.action === "sleep" ? (
                        <>
                          <path
                            d="M 19.5 23.5 Q 22.5 25.5 25.5 23.5"
                            stroke="#ffffff"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            fill="none"
                          />
                          <path
                            d="M 30.5 23.5 Q 33.5 25.5 36.5 23.5"
                            stroke="#ffffff"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            fill="none"
                          />
                        </>
                      ) : ui.isBatman ? (
                        <>
                          <polygon
                            points="19,21.5 26,23.5 19.5,25"
                            fill="#ffffff"
                          />
                          <polygon
                            points="37,21.5 30,23.5 36.5,25"
                            fill="#ffffff"
                          />
                        </>
                      ) : showHappyEyes ? (
                        <>
                          <path
                            d="M 19.5 24.5 Q 22.5 19.5 25.5 24.5"
                            stroke="#ffffff"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            fill="none"
                          />
                          <path
                            d="M 30.5 24.5 Q 33.5 19.5 36.5 24.5"
                            stroke="#ffffff"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            fill="none"
                          />
                          <path
                            d="M 26.2 26.5 Q 27.1 27.8 28 26.8 Q 28.9 27.8 29.8 26.5"
                            stroke="#fda4af"
                            strokeWidth="1.2"
                            strokeLinecap="round"
                            fill="none"
                          />
                        </>
                      ) : (
                        <>
                          <ellipse
                            cx="22.5"
                            cy="23"
                            rx="3.1"
                            ry="3.9"
                            fill={`url(#${gradId("eyeGlowGrad")})`}
                          />
                          <circle
                            cx="21.3"
                            cy="21.4"
                            r="1.25"
                            fill="#ffffff"
                          />
                          <circle
                            cx="23.7"
                            cy="24.6"
                            r="0.65"
                            fill="#ffffff"
                          />

                          <ellipse
                            cx="33.5"
                            cy="23"
                            rx="3.1"
                            ry="3.9"
                            fill={`url(#${gradId("eyeGlowGrad")})`}
                          />
                          <circle
                            cx="32.3"
                            cy="21.4"
                            r="1.25"
                            fill="#ffffff"
                          />
                          <circle
                            cx="34.7"
                            cy="24.6"
                            r="0.65"
                            fill="#ffffff"
                          />

                          {ui.action === "dragging" ? (
                            <circle
                              cx="28"
                              cy="27"
                              r="1.5"
                              fill="#fda4af"
                            />
                          ) : (
                            <path
                              d="M 26.5 26.8 Q 28 28.1 29.5 26.8"
                              stroke="#e0f2fe"
                              strokeWidth="1.2"
                              strokeLinecap="round"
                              fill="none"
                              opacity="0.85"
                            />
                          )}
                        </>
                      )}
                    </g>
                  </g>

                  {/* 3D Galaxy Buds / Over-Ear Headphones in 'music' mode */}
                  {ui.action === "music" && (
                    <g>
                      <path
                        d="M 9 22 C 9 4, 47 4, 47 22"
                        stroke="#38bdf8"
                        strokeWidth="2.5"
                        fill="none"
                      />
                      <rect
                        x="6.5"
                        y="18"
                        width="4.5"
                        height="9"
                        rx="2.2"
                        fill="#0284c7"
                        stroke="#7dd3fc"
                        strokeWidth="0.8"
                      />
                      <rect
                        x="45"
                        y="18"
                        width="4.5"
                        height="9"
                        rx="2.2"
                        fill="#0284c7"
                        stroke="#7dd3fc"
                        strokeWidth="0.8"
                      />
                    </g>
                  )}
                </g>
              </g>
            </svg>
          </div>
        </div>
      )}

      {/* Guide Popover (only shown when guide or tour is configured) */}
      {enabled && guideOpen && hasGuideOrTour ? (
        <div
          ref={guidePopoverRef}
          role="dialog"
          aria-modal="true"
          aria-label={`${name} Quick Guide`}
          className={`bc-popover ${posClass}`}
        >
          <div className="bc-popover-header">
            <div>
              <div className="bc-popover-kicker">
                {guide?.kicker ?? `${name} / Quick Guide`}
              </div>
              <div className="bc-popover-title">
                {guide?.title ?? "How can I help you explore?"}
              </div>
            </div>
            <button
              ref={guideCloseBtnRef}
              type="button"
              onClick={() => closeGuide(true)}
              className="bc-icon-btn bc-close-btn"
              aria-label={`Close ${name} guide`}
            >
              <X className="bc-ic-14" aria-hidden="true" />
            </button>
          </div>

          {showPitch && guide?.summary ? (
            <div className="bc-summary-box">
              <div className="bc-summary-title">{guide.summary.title}</div>
              <ul className="bc-summary-list">
                {guide.summary.items.map((item) => (
                  <li key={item.label}>
                    <strong>{item.label}:</strong> {item.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="bc-guide-grid">
            {tourSteps.length > 0 ? (
              <button
                type="button"
                onClick={startTour}
                className="bc-guide-btn bc-guide-btn-tour"
              >
                <span className="bc-guide-btn-inner">
                  <Play className="bc-ic-14 bc-fill-current" aria-hidden="true" />
                  <span>{tour?.buttonLabel ?? "Take the guided tour"}</span>
                </span>
                <span className="bc-guide-meta">
                  {tour?.buttonMeta ?? `${tourSteps.length} stops`}
                </span>
              </button>
            ) : null}

            {guide?.summary ? (
              <button
                type="button"
                onClick={() => {
                  setShowPitch((prev) => !prev);
                  if (guide.summary?.byteMessage) {
                    speakWithByte(
                      guide.summary.byteAction ?? "wave",
                      guide.summary.byteMessage
                    );
                  }
                }}
                className="bc-guide-btn"
              >
                <span className="bc-guide-btn-inner">
                  <Sparkles className="bc-ic-14 bc-ic-accent" aria-hidden="true" />
                  <span>
                    {showPitch
                      ? (guide.summary.buttonHideLabel ?? "Hide Summary")
                      : guide.summary.buttonLabel}
                  </span>
                </span>
                {guide.summary.buttonMeta ? (
                  <span className="bc-guide-meta">{guide.summary.buttonMeta}</span>
                ) : null}
              </button>
            ) : null}

            {(guide?.links ?? []).map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => {
                  if (link.onClick) {
                    link.onClick({
                      pathname,
                      closeGuide,
                      speak: speakWithByte,
                      navigate,
                    });
                    return;
                  }
                  if (link.scrollToId) {
                    const targetEl = document.getElementById(link.scrollToId);
                    const staysHere = Boolean(targetEl) && (!link.href || pathname === tourHomePath);
                    const replaceEntry = staysHere ? false : consumeHistory();
                    closeGuide(false);
                    if (link.byteMessage) {
                      speakWithByte(link.byteAction ?? "coding", link.byteMessage);
                    }
                    if (staysHere && targetEl) {
                      targetEl.scrollIntoView({
                        behavior: prefersReducedMotion() ? "auto" : "smooth",
                        block: "start",
                      });
                    } else if (link.href) {
                      navigate(link.href, { replace: replaceEntry });
                    }
                    return;
                  }
                  if (link.href) {
                    if (link.external && typeof window !== "undefined") {
                      closeGuide(false);
                      if (link.byteMessage) {
                        speakWithByte(link.byteAction ?? "wave", link.byteMessage);
                      }
                      window.open(link.href, "_blank", "noopener,noreferrer");
                      return;
                    }
                    const willNavigate = pathname !== link.href;
                    const replaceEntry = willNavigate ? consumeHistory() : false;
                    closeGuide(false);
                    if (link.byteMessage) {
                      speakWithByte(link.byteAction ?? "coffee_sip", link.byteMessage);
                    }
                    if (willNavigate) {
                      navigate(link.href, { replace: replaceEntry });
                    }
                  }
                }}
                className={`bc-guide-btn ${link.variant === "primary" ? "bc-guide-btn-primary" : ""}`}
              >
                <span className="bc-guide-btn-inner">
                  {renderGuideLinkIcon(link.icon)}
                  <span>{link.label}</span>
                </span>
                {link.meta ? <span className="bc-guide-meta">{link.meta}</span> : null}
              </button>
            ))}
          </div>

          {showAttribution ? (
            <div className="bc-attribution">
              <a
                href={attributionUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Byte by Pulkit Mundra
              </a>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Unified Guided Tour HUD Pill */}
      {enabled && tourStep !== null && tourSteps.length > 0 ? (
        <div
          ref={tourChipRef}
          role="region"
          aria-label={`${name} guided tour controls`}
          className={`bc-tour-hud ${posClass}`}
        >
          <span aria-live="polite" className="bc-tour-label">
            {tourStep + 1}/{tourSteps.length} / {tourSteps[tourStep]?.label}
          </span>
          <span className="bc-tour-dots">
            {tourSteps.map((st, idx) => (
              <button
                key={`${st.section}-${idx}`}
                type="button"
                onClick={() => {
                  tourInputGuardUntilRef.current = performance.now() + 450;
                  setTourStep(idx);
                }}
                aria-label={`Tour stop ${idx + 1}: ${st.label}`}
                title={`${idx + 1}. ${st.label}`}
                className="bc-tour-dot-btn"
              >
                <span
                  className={`bc-tour-dot ${
                    idx === tourStep
                      ? "bc-tour-dot-active"
                      : idx < tourStep
                        ? "bc-tour-dot-done"
                        : ""
                  }`}
                />
              </button>
            ))}
          </span>
          <span className="bc-dock-divider" aria-hidden="true" />
          <button
            ref={tourNextBtnRef}
            type="button"
            onClick={() => {
              tourInputGuardUntilRef.current = performance.now() + 450;
              if (tourStep + 1 < tourSteps.length) {
                setTourStep(tourStep + 1);
              } else {
                setTourStep(null);
                speakWithByte(
                  "wave",
                  tour?.completeMessage ?? "Tour complete! Explore freely"
                );
              }
            }}
            className="bc-tour-action-btn bc-tour-next-btn"
            aria-label={
              tourStep + 1 < tourSteps.length
                ? "Next tour stop"
                : "Done - finish guided tour"
            }
          >
            {tourStep + 1 < tourSteps.length ? "Next" : "Done"}
          </button>
          <button
            type="button"
            onClick={() => setTourStep(null)}
            className="bc-tour-action-btn bc-tour-exit-btn"
            aria-label="Exit guided tour"
          >
            Exit
          </button>
        </div>
      ) : null}

      {/* Subtle Bottom Control Pill */}
      <div
        ref={controlPillRef}
        className={
          enabled && tourStep !== null
            ? "bc-hidden"
            : compactDock && !dockExpanded && !guideOpen
              ? `bc-dock bc-dock-compact ${posClass}`
              : `bc-dock ${posClass}`
        }
      >
        {compactDock && !dockExpanded && !guideOpen ? (
          <button
            ref={compactTriggerRef}
            type="button"
            onClick={() => setDockExpanded(true)}
            className="bc-dock-btn bc-dock-btn-compact-trigger"
            aria-label={`Open ${name} controls`}
            title={`Open ${name} controls`}
            aria-expanded={false}
          >
            {!enabled ? (
              <Play className="bc-ic-16 bc-ic-accent" aria-hidden="true" />
            ) : ui.focusSleep ? (
              <Moon className="bc-ic-16 bc-ic-accent" aria-hidden="true" />
            ) : (
              <Sparkles className="bc-ic-16 bc-ic-accent" aria-hidden="true" />
            )}
          </button>
        ) : enabled ? (
          ui.focusSleep ? (
            <>
              <button
                type="button"
                onClick={wakeUpByte}
                className="bc-dock-btn bc-dock-btn-accent"
                aria-label={`Wake ${name} from focus sleep`}
                title={`Wake up ${name} to start exploring again`}
              >
                <Play className="bc-ic-12 bc-fill-current" aria-hidden="true" />
                <span>Wake {name}</span>
              </button>
              {hasGuideOrTour ? (
                <>
                  <span className="bc-dock-divider" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => (guideOpen ? closeGuide(true) : setGuideOpen(true))}
                    aria-expanded={guideOpen}
                    aria-label={`Ask ${name} - open quick guide`}
                    title={guide?.askTitle ?? "Open quick guide"}
                    className={`bc-dock-btn bc-dock-btn-ask ${guideOpen ? "bc-dock-btn-ask-active" : ""}`}
                  >
                    <MessageSquare className="bc-ic-14 bc-ic-emerald" aria-hidden="true" />
                    <span>{guide?.askLabel ?? "Ask"}</span>
                  </button>
                </>
              ) : null}
              <span className="bc-dock-divider" aria-hidden="true" />
              <button
                type="button"
                onClick={hideByte}
                className="bc-icon-btn"
                aria-label={`Hide ${name} companion`}
                title={`Hide ${name} completely`}
              >
                <EyeOff className="bc-ic-14" aria-hidden="true" />
              </button>
              {compactDock ? (
                <>
                  <span className="bc-dock-divider" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => {
                      closeGuide(false);
                      collapseDock(true);
                    }}
                    className="bc-icon-btn"
                    aria-label={`Collapse ${name} controls`}
                    title={`Collapse ${name} controls`}
                  >
                    <X className="bc-ic-14" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={triggerInteractiveTrick}
                className="bc-dock-btn"
                aria-label={`${name} - trigger companion trick`}
                title={`Trigger a random trick (or drag & drop ${name} on the page!)`}
              >
                <Sparkles className="bc-ic-14 bc-ic-accent" aria-hidden="true" />
                <span className="bc-dock-label-desktop">{name}</span>
              </button>
              {hasGuideOrTour ? (
                <>
                  <span className="bc-dock-divider" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => (guideOpen ? closeGuide(true) : setGuideOpen(true))}
                    aria-expanded={guideOpen}
                    aria-label={`Ask ${name} - open quick guide`}
                    title={guide?.askTitle ?? "Open quick guide"}
                    className={`bc-dock-btn bc-dock-btn-ask ${guideOpen ? "bc-dock-btn-ask-active" : ""}`}
                  >
                    <MessageSquare className="bc-ic-14 bc-ic-emerald" aria-hidden="true" />
                    <span>{guide?.askLabel ?? "Ask"}</span>
                  </button>
                </>
              ) : null}
              <span className="bc-dock-divider" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  closeGuide(false);
                  putByteToSleep();
                }}
                className="bc-dock-btn"
                aria-label={`Sleep - pause ${name} for focus mode`}
                title={`Put ${name} to sleep until woken (Focus Mode)`}
              >
                <Moon className="bc-ic-14" aria-hidden="true" />
                <span className="bc-dock-label-desktop">Sleep</span>
              </button>
              <span className="bc-dock-divider" aria-hidden="true" />
              <button
                type="button"
                onClick={toggleByteSound}
                className={`bc-icon-btn ${soundMuted ? "bc-dock-btn-muted" : ""}`}
                aria-label={
                  soundMuted
                    ? `Unmute ${name} interaction sounds`
                    : `Mute ${name} interaction sounds`
                }
                aria-pressed={!soundMuted}
                title={
                  soundMuted
                    ? `${name} SFX muted - click to unmute`
                    : `${name} SFX on (interactions only) - click to mute`
                }
              >
                {soundMuted ? (
                  <VolumeX className="bc-ic-14" aria-hidden="true" />
                ) : (
                  <Volume2 className="bc-ic-14" aria-hidden="true" />
                )}
              </button>
              <span className="bc-dock-divider" aria-hidden="true" />
              <button
                type="button"
                onClick={hideByte}
                className="bc-icon-btn"
                aria-label={`Hide ${name} companion`}
                title={`Hide ${name} completely`}
              >
                <EyeOff className="bc-ic-14" aria-hidden="true" />
              </button>
              {compactDock ? (
                <>
                  <span className="bc-dock-divider" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => {
                      closeGuide(false);
                      collapseDock(true);
                    }}
                    className="bc-icon-btn"
                    aria-label={`Collapse ${name} controls`}
                    title={`Collapse ${name} controls`}
                  >
                    <X className="bc-ic-14" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </>
          )
        ) : (
          <>
            <button
              type="button"
              onClick={showByte}
              className="bc-dock-btn"
              aria-label={`Wake ${name} companion`}
              title={`Wake up ${name} companion`}
            >
              <Play className="bc-ic-12 bc-ic-accent" aria-hidden="true" />
              <span>Wake {name}</span>
            </button>
            {compactDock ? (
              <>
                <span className="bc-dock-divider" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => collapseDock(true)}
                  className="bc-icon-btn"
                  aria-label={`Collapse ${name} controls`}
                  title={`Collapse ${name} controls`}
                >
                  <X className="bc-ic-14" aria-hidden="true" />
                </button>
              </>
            ) : null}
          </>
        )}
      </div>
    </div>
  );

  return portal && typeof document !== "undefined"
    ? createPortal(tree, document.body)
    : tree;
}

export default ByteCompanion;
