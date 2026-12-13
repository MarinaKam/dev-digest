/**
 * Domain error taxonomy + structured API error envelope. The UX taxonomy
 * (toast/inline/full-screen) is the frontend's concern; the API returns a
 * stable structured body (ApiErrorBody): { error: { code, message, details } }.
 */

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found', details?: unknown) {
    super('not_found', message, 404, details);
  }
}

/** A request that is well-formed but breaks a business rule (e.g. a path rule): 400, not the 422 of schema validation. */
export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: unknown) {
    super('bad_request', message, 400, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super('validation_error', message, 422, details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', details?: unknown) {
    super('conflict', message, 409, details);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'Payload too large', details?: unknown) {
    super('payload_too_large', message, 413, details);
  }
}

/**
 * GitHub answered, but refuses this repository to the configured token
 * (spec 005, rule 8). 424 Failed Dependency: the request is fine and the server
 * is fine; it depends on a GitHub call that failed. Not 5xx, which says the
 * server broke and which the web app toasts; not 409, which is a conflict with
 * the resource's own state. `details` carries the access problem
 * `{ code, source, at }` and nothing GitHub said.
 */
export class RepoAccessError extends AppError {
  constructor(message: string, details?: unknown) {
    super('repo_access_problem', message, 424, details);
  }
}

export class ExternalServiceError extends AppError {
  constructor(message: string, details?: unknown) {
    super('external_service_error', message, 502, details);
  }
}

export class ConfigError extends AppError {
  constructor(message: string, details?: unknown) {
    super('config_error', message, 500, details);
  }
}
