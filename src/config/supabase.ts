import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../types/database.types";
import HttpError from "../utils/httpError";

let client: SupabaseClient<Database> | undefined;

export function getSupabase(): SupabaseClient<Database> {
  if (client) return client;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (
    !url ||
    !key ||
    url.includes("your-project-ref") ||
    key.includes("replace_with")
  ) {
    throw new Error("Set the server's SUPABASE_URL and SUPABASE_SECRET_KEY.");
  }

  // The secret key bypasses row level security, so it must only ever live on the server.
  client = createClient<Database>(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return client;
}

export function throwDatabaseError(error: {
  code?: string;
  message: string;
}): never {
  if (error.message.includes("LAST_ADMIN"))
    throw new HttpError(
      409,
      "Cannot revoke privileges or deactivate the account of the last administrator.",
    );
  if (error.message.includes("USER_NOT_FOUND"))
    throw new HttpError(404, "User not found.");
  if (error.message.includes("INACTIVE_USER"))
    throw new HttpError(409, "Cannot change privileges of an inactive account.");
  if (error.message.includes("ALREADY_ONBOARDED"))
    throw new HttpError(409, "You have already filled in this form.");
  if (error.code === "23505")
    throw new HttpError(409, "This data has already been registered or processed.");
  if (["23502", "23503", "23514", "22P02"].includes(error.code ?? ""))
    throw new HttpError(400, "The input values or referenced data are invalid.");
  console.error("[Supabase]", error.code ?? "request", error.message);
  throw new HttpError(503, "The Supabase request failed.");
}
