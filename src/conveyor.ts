import type { ByteConveyorState } from "./types";

export type { ByteConveyorState };

export function createConveyorState(): ByteConveyorState {
  return {
    element: null,
    beltVx: 0,
    screenTravelPx: 0,
    trackWidth: 0,
    isDragging: false,
    isInertia: false,
    pointerType: "mouse",
    lastUpdated: 0,
  };
}
