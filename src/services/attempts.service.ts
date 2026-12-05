import { getSupabase, throwDatabaseError } from "../config/supabase";
import type { AppUser } from "../types/auth.types";
import type { AttemptRow } from "../types/database.types";

function attemptResponse(row: AttemptRow) {
  return {
    id: row.id,
    quizId: row.quiz_id,
    quizTitle: row.quiz_title,
    level: row.level,
    subjectName: row.subject_name,
    year: row.year,
    userId: row.user_id,
    status: row.status,
    correct: row.correct,
    total: row.total,
    points: row.points, // XP earned in that session
    coins: row.coins,
    heartsLost: row.hearts_lost,
    takenAt: row.taken_at,
  };
}

// Attempts are written by the server when a play session finishes (see sessions.service.ts).
export async function listMyAttempts(user: AppUser) {
  const { data, error } = await getSupabase()
    .from("attempts")
    .select("*")
    .eq("user_id", user.id)
    .order("taken_at", { ascending: false });
  if (error) throwDatabaseError(error);
  return (data ?? []).map(attemptResponse);
}
