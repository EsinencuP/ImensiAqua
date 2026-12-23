import type { ErrorBody, ErrorCode } from "@/lib/contracts";

const STATUS: Record<ErrorCode, number> = {
  unauthorized: 401, unknown_user: 403, forbidden: 403, invalid: 400, closed: 409, conflict: 409,
  duplicate: 409, self_lockout: 409, telegram_only: 403, room_disabled: 409, rate_limited: 429, internal: 500,
};

export class AppError extends Error {
  constructor(readonly code: ErrorCode, readonly details: Omit<ErrorBody, "error"> = {}) {
    super(code);
  }
  get status() {
    return STATUS[this.code];
  }
  get body(): ErrorBody {
    return { error: this.code, ...this.details };
  }
}
