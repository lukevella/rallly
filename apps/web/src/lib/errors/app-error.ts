export type AppErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_SESSION"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INTERNAL_SERVER_ERROR"
  | "PAYMENT_REQUIRED"
  | "PAYLOAD_TOO_LARGE"
  | "POLL_FULL"
  | "POLL_CHANGED"
  | "SERVICE_UNAVAILABLE"
  | "SETUP_REQUIRED"
  | "TOO_MANY_REQUESTS"
  | "CONFERENCING_NOT_CONNECTED"
  | "CONFERENCING_MISSING_PERMISSION"
  | "CONFERENCING_CANNOT_HOST"
  | "CONFERENCING_FAILED";

export class AppError extends Error {
  code: AppErrorCode;
  constructor({
    code,
    message,
    cause,
  }: {
    code: AppErrorCode;
    message: string;
    cause?: unknown;
  }) {
    super(`[${code}]: ${message}`);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
  }
}
