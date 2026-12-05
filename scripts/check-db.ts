import "dotenv/config";
import { getSupabase, throwDatabaseError } from "../src/config/supabase";

async function main() {
  for (const table of ["profiles", "quizzes", "attempts", "quiz_sessions"] as const) {
    const { error } = await getSupabase().from(table).select("id").limit(1);
    if (error) throwDatabaseError(error);
    console.log(`[Supabase] ${table} connection confirmed successfully`);
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
