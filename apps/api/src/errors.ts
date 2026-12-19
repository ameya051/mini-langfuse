/** An error with an HTTP status. The error middleware turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = "error",
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = "Invalid or missing API keys") {
    super(401, message, "unauthorized");
  }
}
