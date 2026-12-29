/** An error that is safe to show. Pages can translate it by its code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status; this.code = code; this.details = details;
  }
}
export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} was not found.`);

/** The name of the database rule that was broken, for turning it into a clear message. */
export const brokenRule = (e: unknown): string | undefined =>
  e instanceof Error && 'constraint' in e && typeof e.constraint === 'string' ? e.constraint : undefined;
