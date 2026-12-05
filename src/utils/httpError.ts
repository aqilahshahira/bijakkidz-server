export default class HttpError extends Error {
  statusCode: number;
  data?: unknown; // extra details for the browser, for example when the next heart arrives

  constructor(statusCode: number, message: string, data?: unknown) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.data = data;
  }
}
