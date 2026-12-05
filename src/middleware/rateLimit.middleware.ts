import type { RequestHandler } from "express";
import HttpError from "../utils/httpError";

// A small in-memory limiter (per IP address). It slows down guessing of join codes and quiz answers.
// With several server instances each one counts separately; use a shared store if you scale out.
export default function rateLimit(max: number, windowMs = 60_000): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 5000)
      for (const [key, hit] of hits) if (hit.resetAt <= now) hits.delete(key);
    const key = req.ip ?? "unknown";
    const hit = hits.get(key);
    if (!hit || hit.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    hit.count += 1;
    if (hit.count > max)
      return next(new HttpError(429, "Too many requests. Please wait a moment and try again."));
    next();
  };
}
