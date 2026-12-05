import "dotenv/config";
import { getSupabase, throwDatabaseError } from "../src/config/supabase";

async function main() {
  const [email, role] = process.argv.slice(2);
  if (!email || !["student", "teacher", "admin"].includes(role))
    throw new Error(
      "Usage: npm run change-user-type -- <email> <student|teacher|admin>",
    );
  const db = getSupabase();
  const { data, error } = await db
    .from("profiles")
    .select("id")
    .eq("email", email.trim().toLowerCase());
  if (error) throwDatabaseError(error);
  if (!data || data.length !== 1)
    throw new Error(
      "One profile for that email is required. Please sign up first.",
    );
  const result = await db.rpc("set_bijakkidz_user_type", {
    p_user_id: data[0].id,
    p_user_type: role,
  });
  if (result.error) throwDatabaseError(result.error);
  console.log(`Changed user role to ${role}.`);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
