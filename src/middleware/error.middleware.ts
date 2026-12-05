import type { ErrorRequestHandler } from "express";
import HttpError from "../utils/httpError";

const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  let status = 500;
  let message = "A server error occurred.";
  let data: unknown;
  if (err instanceof HttpError) {
    status = err.statusCode;
    message = err.message;
    data = err.data;
  } else if (
    err instanceof Error &&
    "statusCode" in err &&
    typeof err.statusCode === "number" &&
    err.statusCode < 500
  ) {
    // Errors raised by Express itself, such as unreadable JSON.
    status = err.statusCode;
    message = "The request could not be read.";
  } else {
    // Never send internal error text to the browser.
    console.error("[Server]", err);
  }
  res
    .status(status)
    .json({ success: false, message, error: { message }, ...(data === undefined ? {} : { data }) });
};
export default errorHandler;
