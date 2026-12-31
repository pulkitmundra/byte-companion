import type { ReactNode } from "react";

export type ByteAction =
  | "walk"
  | "idle"
  | "jump_prep"
  | "jump"
  | "freefall"
  | "glide"
  | "air_glide"
  | "jetpack"
  | "batman_grapple"
  | "grapple_hang"
  | "air_hover"
  | "ladder"
  | "dragging"
  | "ramen"
  | "music"
  | "coding"
  | "camera"
  | "workout"
  | "coffee_sip"
  | "wave"
  | "backflip"
  | "sleep"
  | "planting"
  | "heart"
  | "paper_plane"
  | "batarang";

export type ByteReactionAction =
  | "coding"
  | "camera"
  | "music"
  | "ramen"
  | "workout"
  | "coffee_sip"
  | "wave"
  | "backflip"
  | "heart";

export type BytePlantType = "sprout" | "duck" | "ramen_cup" | "coffee" | "ai_core";
export type ByteLedgeEdge = "top" | "bottom";

export interface ByteReactionDetail {
  action: ByteReactionAction;
  bubble: string;
  duration?: number;
  sourceEl?: Element | null;
}

export interface ByteTranslucencyDetail {
  alpha: number;
  active: boolean;
  sourceEl?: Element | null;
}

export interface ByteVisibilityDetail {
  enabled: boolean;
}

export type ByteControlCommand = "sleep" | "wake" | "hide" | "show" | "trick";

export interface ByteControlDetail {
  command: ByteControlCommand;
}

export interface ByteConveyorState {
  element: HTMLElement | null;
  /** Instantaneous belt velocity in screen px/s (negative = left, positive = right) */
  beltVx: number;
  /** Unwrapped cumulative belt position in screen px */
  screenTravelPx: number;
  trackWidth: number;
  isDragging: boolean;
  isInertia: boolean;
  pointerType: "mouse" | "touch" | "pen";
  lastUpdated: number;
}

export interface ByteEventNames {
  reaction: string;
  translucency: string;
  visibility: string;
  control: string;
  introDone: string;
  mounted: string;
  portraitDip: string;
}

export interface ByteStorageKeys {
  hidden: string;
  muted: string;
  introSeen: string;
}

export interface ByteContextMatch {
  selector?: string;
  sectionId?: string;
  pathnamePrefix?: string;
  textIncludes?: string[];
}

export interface ByteContextRule {
  id: string;
  match?: ByteContextMatch;
  actions: ByteAction[];
  messages: string[];
  chance?: number;
  actionDuration?: number;
  bubbleDuration?: number;
  /** Optional probability of triggering a backflip vs primary action */
  backflipChance?: number;
  /** Optional per-action duration map (e.g. { backflip: 0.75, coding: 3.3 }) */
  actionDurations?: Partial<Record<ByteAction, number>>;
  /** Optional preferred planted props when Byte plants a gift on this block */
  plantTypes?: BytePlantType[];
  /** Optional probability of choosing from plantTypes instead of random pool (default: 0.62) */
  plantChance?: number;
}

export interface ByteContextResolution {
  source: "inline" | "rule" | "fallback";
  contextId: string;
  inlineMessage?: string;
  inlineAction?: ByteAction;
  rule?: ByteContextRule;
}

export interface ByteTourStep {
  label: string;
  section: string;
  bubble: string;
  action: ByteAction;
  dwellMs?: number;
  ratioOverride?: number;
}

export interface ByteTourConfig {
  steps: ByteTourStep[];
  dwellMs?: number;
  homePath?: string;
  buttonLabel?: string;
  buttonMeta?: string;
  introMessage?: string;
  completeMessage?: string;
  /** Optional mobile hero adjustment for step 0 */
  mobileHeroLedgerSelector?: string;
  mobileHeroHeadingSelector?: string;
}

export interface ByteGuideSummaryItem {
  label: string;
  text: string;
}

export interface ByteGuideLink {
  id: string;
  label: string;
  meta?: string;
  icon?: ReactNode | "sparkles" | "flask" | "book" | "send";
  href?: string;
  external?: boolean;
  variant?: "default" | "primary";
  byteAction?: ByteAction;
  byteMessage?: string;
  scrollToId?: string;
  onClick?: (helpers: {
    pathname: string;
    closeGuide: (restoreFocus?: boolean) => void;
    speak: (action: ByteAction, message: string, duration?: number) => void;
    navigate: (href: string, opts?: { replace?: boolean }) => void;
  }) => void;
}

export interface ByteGuideConfig {
  kicker?: string;
  title?: string;
  askLabel?: string;
  askTitle?: string;
  summary?: {
    buttonLabel: string;
    buttonHideLabel?: string;
    buttonMeta?: string;
    title: string;
    items: ByteGuideSummaryItem[];
    byteAction?: ByteAction;
    byteMessage?: string;
  };
  links?: ByteGuideLink[];
}

export interface ByteTrickSpec {
  action: ByteAction;
  bubble: string;
  batman?: boolean;
  duration: number;
}

export interface ByteSystemMessages {
  sleepUntilWake: string;
  powerNap: string;
  refreshedLedge: string;
  refreshedHover: string;
  wakeReady: string;
  grappleHang: string[];
  batHookLocked: string;
  airHover: string[];
  glideTurbo: string;
  glideDown: string;
  batGlide: string;
  glideForLedge: string;
  batGlideForLedge: string;
  dragWaaah: string;
  kickGear: string;
  summonDefault: string;
  summonBelt: string;
  climbingLadder: string;
  jetpackIgnited: string;
  grappling: string;
  ladderUp: string;
  thrusterRecovery: string;
  grapplingBackUp: string;
  parachuteDeployed: string;
  boing: string;
  wallRicochet: string;
  beltRide: string[];
  beltCardio: string[];
  beltBoing: string;
  beltWhoa: string;
  beltBackOn: string;
  beltLanded: string;
  beltBrakes: string;
  beltTooFast: string;
  beltPaused: string;
  beltRanOut: string;
  beltEdgeSave: string;
  floorGone: string;
  beltWipeout: string;
  beltWipeoutCoffee: string;
  beltWipeoutRamen: string;
  beltWipeoutDuck: string;
  beltWipeoutCore: string;
  plantingGift: string;
  recoveredCoffee: string;
  recoveredRamen: string;
  recoveredDuck: string;
  recoveredCore: string;
  flingHigh: string[];
  flingMid: string[];
  flingLow: string;
  walkBack: string;
  idleRamen: string;
  idleMusic: string;
  idleCoffee: string;
  tricks: ByteTrickSpec[];
}

export interface ByteLandingPerchConfig {
  /** Primary selector Byte prefers to perch on right after mount (e.g. "[data-byte-perch='primary']") */
  preferredSelector?: string;
  /** Secondary fallback selector (e.g. "[data-summary-card]") */
  secondarySelector?: string;
  /** Selector skipped on desktop (>= 1024px) */
  desktopSkipSelector?: string;
  /** Selector that receives a custom horizontal ratio on tablet (640..1023px) */
  tabletAdjustSelector?: string;
  /** Horizontal ratio override for the secondary selector */
  secondaryRatio?: number;
  /** Ratio override when landing on mobile edge of the secondary element */
  mobileSecondaryRatio?: number;
  /** Ratio override for preferred selector */
  preferredRatio?: number;
}

export interface ByteModalBackDismiss {
  useDismiss: (open: boolean, onClose: () => void) => void;
  consumeHistoryEntry: () => boolean;
}

export interface ByteCompanionProps {
  /** Accessible name for the mascot (default: "Byte") */
  name?: string;
  /** Current pathname for frameworks like Next.js App Router */
  pathname?: string;
  /** Navigation callback for links/tours (falls back to window.location.assign) */
  onNavigate?: (href: string, opts?: { replace?: boolean }) => void;
  /** CSS selector defining walkable ledges */
  platformSelector?: string;
  /** CSS selector defining forbidden zones (always merged with header, [role='dialog'], [data-no-byte]) */
  excludeSelector?: string;
  /** Optional conveyor belt physics state (e.g. Marquee) */
  conveyor?: ByteConveyorState | null;
  /** Routes where Byte automatically sleeps quietly (reading mode) */
  quietRoutes?: string[] | ((pathname: string) => boolean);
  /** Ordered context rules for block-specific messages & actions */
  contexts?: ByteContextRule[];
  /** Optional fallback messages when Byte lands on a generic section/card */
  fallbackMessages?: ByteContextRule;
  /** Guided tour configuration (button hidden if omitted) */
  tour?: ByteTourConfig;
  /** Ask popover configuration (Ask button hidden if both guide and tour are omitted) */
  guide?: ByteGuideConfig;
  /** Partial override map for built-in system/trick/physics strings */
  messages?: Partial<ByteSystemMessages>;
  /** Initial landing perch selector rules */
  landingPerch?: ByteLandingPerchConfig;
  /** Optional custom event names (defaults to "byte-companion:*") */
  eventNames?: Partial<ByteEventNames>;
  /** Optional storage key overrides */
  storageKeys?: Partial<ByteStorageKeys>;
  /** Dock corner placement (default: "bottom-left") */
  dockPosition?: "bottom-left" | "bottom-right";
  /** Dock display mode: "compact" starts as a 40x40 circle and expands on click (default), "auto" uses compact only on <640px, "expanded" always shows the full pill */
  dockMode?: "compact" | "auto" | "expanded";
  /** Automatically fall back to semantic tags and visible card heuristics when explicit ledges are absent (default: true) */
  autoDetectLedges?: boolean;
  /** Theme override for the dock, popovers, and bubbles when host OS color scheme differs from site design (default: "auto") */
  theme?: "auto" | "light" | "dark";
  /** Brand accent color override (any valid CSS color, e.g. "#ec4899" or "oklch(...)") */
  accentColor?: string;
  /** Mascot sprite scale factor, clamped to 0.5..2.0 (default: 1) */
  scale?: number;
  /** Extra bottom clearance (in px) for the dock, popover, tour HUD, and sleep perch */
  dockOffsetBottom?: number | { mobile?: number; desktop?: number };
  /** Portal Byte's stage and dock into document.body to escape ancestor transform/stacking traps (default: false) */
  portal?: boolean;
  /** Show subtle "Byte by Pulkit Mundra" link inside opened Ask popover (default: true) */
  showAttribution?: boolean;
  /** Attribution URL (default: "https://pulkitmundra.com/projects/byte-companion") */
  attributionUrl?: string;
  /** Initial mute state when no persisted preference exists (default: false) */
  defaultMuted?: boolean;
  /** Skip rendering/animation on known bot user agents (default: false) */
  skipOnBots?: boolean;
  /** Optional history back-button dismiss integration for Ask popover */
  modalBackDismiss?: ByteModalBackDismiss;
  /** Lifecycle callbacks so host apps can keep their own shared state in sync */
  onMounted?: () => void;
  onVisibilityChange?: (enabled: boolean) => void;
  onTourActiveChange?: (active: boolean) => void;
  hasIntroPlayed?: () => boolean;
  isIntroHandedOff?: () => boolean;
  getPersistedHidden?: () => boolean;
  /** Optional className added to root wrapper for custom CSS variable scoping */
  className?: string;
}
