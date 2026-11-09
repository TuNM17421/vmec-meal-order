export type OrderErrorCode =
  | "ADMISSION_NOT_FOUND"
  | "ADMISSION_CLOSED"
  | "CUTOFF_PASSED"
  | "OVERRIDE_NOT_ALLOWED"
  | "DISH_NOT_ON_MENU"
  | "INVALID_TAG"
  | "NEEDS_CONFIRMATION"
  | "VERSION_CONFLICT"
  | "NO_CUTOFF_CONFIG"
  | "ROOM_NOT_FOUND"
  | "NO_OPEN_ADMISSION"
  | "WRONG_CODE"
  | "LOCKED";

export class OrderError extends Error {
  constructor(
    public readonly code: OrderErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "OrderError";
  }
}
