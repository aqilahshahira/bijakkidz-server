import type { Request, RequestHandler } from "express";
import { getSupabase, throwDatabaseError } from "../config/supabase";
import { profileResponse } from "../types/auth.types";
import HttpError from "../utils/httpError";
import asyncHandler from "../utils/asyncHandler";

async function authenticate(req: Request): Promise<void> {
  // The browser sends the Supabase access token on every request. Matching the Bearer format alone does not mean it is valid.
  const match = req.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
  if (!match) throw new HttpError(401, "Login is required.");
  const db = getSupabase();
  // Supabase Auth verifies the token. We never trust values decoded from it by ourselves.
  const { data, error } = await db.auth.getUser(match[1]);
  if (error) {
    if (!error.status || error.status >= 500)
      throw new HttpError(503, "Unable to connect to the authentication server.");
    throw new HttpError(401, "Login has expired or is invalid.");
  }
  if (!data.user) throw new HttpError(401, "Login is required.");
  // The app profile (and its role) is looked up with the verified user ID, never an ID from the request body.
  const result = await db
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();
  if (result.error) throwDatabaseError(result.error);
  if (!result.data)
    throw new HttpError(
      403,
      "User profile not found. Please check the Supabase schema configuration.",
    );
  if (!result.data.is_active)
    throw new HttpError(403, "This account has been deactivated.");
  req.auth = profileResponse(result.data);
}

export const isAuthenticated = asyncHandler(async (req, _res, next) => {
  await authenticate(req);
  next();
});

// For pages anyone may open. No Authorization header means a guest; a header that is wrong is still refused.
export const optionalAuth = asyncHandler(async (req, _res, next) => {
  if (req.get("authorization")) await authenticate(req);
  next();
});

// Authentication says who you are; these checks say what you may do.
export const requireStaff: RequestHandler = (req, _res, next) => {
  if (req.auth?.userType !== "teacher" && req.auth?.userType !== "admin")
    return next(
      new HttpError(403, "Only teachers and administrators can do this."),
    );
  next();
};
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.auth?.userType !== "admin")
    return next(new HttpError(403, "Administrator privileges are required."));
  next();
};
