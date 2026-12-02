export type OrderErrorCode =
  | "AI_UNAVAILABLE"
  | "ADMISSION_NOT_FOUND"
  | "ADMISSION_CLOSED"
  | "CUTOFF_PASSED"
  | "OVERRIDE_NOT_ALLOWED"
  | "DISH_NOT_ON_MENU"
  | "INVALID_TAG"
  | "NEEDS_CONFIRMATION"
  | "SIGNATURE_REQUIRED"
  | "VERSION_CONFLICT"
  | "NO_CUTOFF_CONFIG"
  | "ROOM_NOT_FOUND"
  | "NO_OPEN_ADMISSION"
  | "WRONG_CODE"
  | "LOCKED"
  | "CANCEL_REASON_REQUIRED"
  // Thực đơn
  | "MENU_LOCKED"
  | "DISH_IN_USE"
  | "DISH_NOT_FOUND"
  | "DISH_EXISTS"
  | "STANDING_NOT_ALLOWED"
  | "IMPORT_INVALID"
  // Nhập viện, ra viện
  | "INVALID_FEEDBACK"
  | "INVALID_LABEL"
  | "INVALID_PID"
  | "INVALID_PATIENT"
  | "PATIENT_ADMITTED"
  | "EDIT_USED"
  | "EDIT_AVAILABLE"
  | "NO_CHANGE"
  | "REASON_REQUIRED"
  | "ROOM_OCCUPIED"
  | "IN_USE"
  | "ROOM_INACTIVE"
  | "DIET_NOT_FOUND"
  // Đăng nhập
  | "LOGIN_FAILED"
  | "LOGIN_LOCKED"
  | "TOO_MANY_REQUESTS"
  // Thu khay, đánh giá
  | "ORDER_NOT_FOUND"
  | "NOT_SERVED"
  | "NOT_RATEABLE"
  // Quản trị
  | "STAFF_NOT_FOUND"
  | "USERNAME_TAKEN"
  | "CANNOT_CHANGE_SELF"
  | "ROOM_EXISTS"
  | "DEPARTMENT_NOT_FOUND"
  | "CONFIG_INVALID"
  | "CODE_TAKEN"
  | "WRONG_PASSWORD"
  | "PASSWORD_INVALID";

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
