import type { ByteContextRule, ByteSystemMessages } from "./types";

export const DEFAULT_PLATFORM_SELECTOR =
  "[data-byte-ledge], [data-byte-say], [data-byte-context], .surface-card, footer";

export const DEFAULT_SEMANTIC_PLATFORM_SELECTOR =
  "article, figure, fieldset, dl, pre, blockquote, [role='region']";

export const DEFAULT_EXCLUDE_SELECTOR = "header, [role='dialog'], [data-no-byte]";

export const DEFAULT_ATTRIBUTION_URL =
  "https://pulkitmundra.com/projects/byte-companion";

export const DEFAULT_FALLBACK_RULE: ByteContextRule = {
  id: "default",
  actions: ["backflip", "coffee_sip", "coding"],
  messages: [
    "Shipped to prod! 🤸",
    "Fueled by espresso ☕",
    "git push origin main 🚀",
    "0 lint warnings!",
    "Clean architecture!",
  ],
  chance: 0.72,
  backflipChance: 0.22,
  actionDurations: {
    backflip: 0.75,
    coffee_sip: 3.0,
    coding: 3.2,
  },
  bubbleDuration: 2.5,
};

export const DEFAULT_CONTEXT_RULES: ByteContextRule[] = [
  {
    id: "contact",
    match: { sectionId: "contact" },
    actions: ["paper_plane"],
    messages: ["Drop a note here! ✈️"],
    chance: 0.78,
    actionDuration: 2.2,
    bubbleDuration: 2.4,
  },
  {
    id: "testimonials",
    match: { sectionId: "testimonials" },
    actions: ["heart"],
    messages: ["Kind words! ♥"],
    chance: 0.78,
    actionDuration: 2.6,
    bubbleDuration: 2.4,
  },
  {
    id: "hero",
    match: { sectionId: "hero" },
    actions: ["wave", "coffee_sip"],
    messages: ["Welcome! 👋", "Coffee + Code ☕"],
    chance: 0.68,
    actionDurations: { wave: 2.5, coffee_sip: 3.0 },
    bubbleDuration: 2.4,
  },
  {
    id: "blog",
    match: { pathnamePrefix: "/blog" },
    actions: ["coffee_sip", "coding"],
    messages: ["Happy reading! ☕", "Notes & deep dives 📚"],
    chance: 0.76,
    actionDuration: 3.1,
    bubbleDuration: 2.6,
  },
  {
    id: "projects",
    match: { pathnamePrefix: "/projects" },
    actions: ["coding", "backflip"],
    messages: ["Shipped to prod! 🚀", "Fresh builds ahead! ⚡"],
    chance: 0.75,
    actionDurations: { backflip: 0.75, coding: 3.2 },
    bubbleDuration: 2.5,
  },
];

export const DEFAULT_SYSTEM_MESSAGES: ByteSystemMessages = {
  sleepUntilWake: "Sleeping until you wake me 💤",
  powerNap: "Power nap... Zzz 💤",
  refreshedLedge: "Refreshed & ready! 🚀",
  refreshedHover: "Refreshed & hovering! 🚀",
  wakeReady: "Huh?! Ready to code! ⚡",
  grappleHang: [
    "Just hanging around. 🦇",
    "Watching over the DOM. 🦇",
    "I am the night! 🦇",
  ],
  batHookLocked: "Bat-hook locked in! 🦇",
  airHover: [
    "No floor? No problem! 🛹",
    "Anti-grav cruise control! ✨",
    "Hovering till the next card! 🚀",
  ],
  glideTurbo: "Gliding turbo! ☂️",
  glideDown: "Gliding down! ☂️",
  batGlide: "Bat-glide! 🦇",
  glideForLedge: "Gliding for a ledge! ☂️",
  batGlideForLedge: "Bat-gliding... 🦇",
  dragWaaah: "Waaah! Where are we going?!",
  kickGear: "HEY!! Stop kicking my gear! 😆",
  summonDefault: "On my way!! 🚀",
  summonBelt: "On the belt! Let's roll!! 🏃💨",
  climbingLadder: "Climbing up! 🪜",
  jetpackIgnited: "Jetpack ignited! 🚀",
  grappling: "Grappling! 🦇",
  ladderUp: "Ladder up! 🪜",
  thrusterRecovery: "Thruster recovery! 🚀",
  grapplingBackUp: "Grappling back up! 🦇",
  parachuteDeployed: "Parachute deployed! ☂️",
  boing: "Boing! 💫",
  wallRicochet: "Wall ricochet! ⚡",
  beltRide: [
    "Lazy conveyor ride! ☕",
    "Moving sidewalk ramen 🍜",
    "Hope nobody yanks this belt... 👀",
  ],
  beltCardio: [
    "Free treadmill cardio! 🏃",
    "Flick the belt, I dare you! ⚡",
    "Treadmill cardio! 💨",
  ],
  beltBoing: "BOING!! Stop the belt!! 🌀",
  beltWhoa: "Whoa, conveyor belt!! 🏃💨",
  beltBackOn: "Back on the treadmill! 🏃💨",
  beltLanded: "Landed on the conveyor!! 🏃💨",
  beltBrakes: "Screeech! Brakes!! 🛑",
  beltTooFast: "WHOAAA TOO FAST!! 🌀",
  beltPaused: "Belt paused! Catching my breath 😮‍💨",
  beltRanOut: "Ack! Ran outta belt!! 😱",
  beltEdgeSave: "Almost rode off the edge!! 😅",
  floorGone: "Wait where did the floor go?! 😱",
  beltWipeout: "WHOA!! Lost my sprout! 🌱",
  beltWipeoutCoffee: "NOT THE ESPRESSO!! ☕💦",
  beltWipeoutRamen: "NOOO MY RAMEN!! 🍜💦",
  beltWipeoutDuck: "Quack! Duck overboard! 🦆💦",
  beltWipeoutCore: "Dropped the core! ⚡",
  plantingGift: "Leaving a lil gift 🌱",
  recoveredCoffee: "Got my espresso back! ☕✨",
  recoveredRamen: "Saved the ramen!! 🍜✨",
  recoveredDuck: "Quack! Rescued the duck! 🦆",
  recoveredCore: "Core recovered! All green ⚡",
  flingHigh: ["WOOOAAAH!! 🚀", "To the moon!! ✨", "Incoming!! 💫"],
  flingMid: ["Nice throw! 😄", "Parkour!! 🤸", "Wheeee!! 🚀"],
  flingLow: "Wheee!",
  walkBack: "Walking back!",
  idleRamen: "Quick ramen break 🍜",
  idleMusic: "Lo-fi beats ♪ ♫",
  idleCoffee: "Espresso boost ☕",
  tricks: [
    { action: "backflip", bubble: "360° deploy flip! 🤸", duration: 0.75 },
    { action: "ramen", bubble: "Hot ramen break! 🍜", duration: 3.5 },
    { action: "music", bubble: "Lo-fi beats ♪", duration: 3.5 },
    { action: "camera", bubble: "Cheese! Snapshot time 📸", duration: 3.2 },
    { action: "workout", bubble: "High throughput! 💪", duration: 3.0 },
    { action: "coffee_sip", bubble: "Fueled by espresso ☕", duration: 3.0 },
    { action: "planting", bubble: "Leaving a lil gift 🌱", duration: 1.3 },
    { action: "coding", bubble: "Shipping clean code ⚡", duration: 3.2 },
    { action: "batarang", bubble: "Batarang! 🦇", batman: true, duration: 1.5 },
  ],
};

export function mergeSystemMessages(
  overrides?: Partial<ByteSystemMessages>
): ByteSystemMessages {
  if (!overrides) return DEFAULT_SYSTEM_MESSAGES;
  return {
    ...DEFAULT_SYSTEM_MESSAGES,
    ...overrides,
    tricks: overrides.tricks?.length ? overrides.tricks : DEFAULT_SYSTEM_MESSAGES.tricks,
  };
}
