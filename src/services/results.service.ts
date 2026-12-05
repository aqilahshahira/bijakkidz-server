import { getSupabase, throwDatabaseError } from "../config/supabase";
import type { AppUser } from "../types/auth.types";
import type { SessionRow } from "../types/database.types";
import HttpError from "../utils/httpError";
import { canManage, getQuizRow } from "./quizzes.service";

// What a teacher sees about one of their own quizzes: how many students picked each answer,
// and a ranking of the students by correct answers. Only play-throughs of THIS quiz are counted,
// so the scores never mix in a student's own practice or another teacher's quizzes.
//
// Rules:
// - each student counts once, with their best finished play-through (most correct, then the latest);
// - the quiz owner's own play-throughs are left out;
// - play-throughs from before the questions were last changed are left out (they answered different questions).
export async function getQuizResults(quizId: string, user: AppUser) {
  const quiz = await getQuizRow(quizId);
  if (!canManage(user, quiz))
    throw new HttpError(403, "You can only see results of your own quizzes.");
  const db = getSupabase();
  const found = await db.from("quiz_sessions").select("*").eq("quiz_id", quiz.id);
  if (found.error) throwDatabaseError(found.error);
  const finished = (found.data ?? []).filter(
    (s) => (s.status === "completed" || s.status === "failed") && s.user_id !== quiz.created_by,
  );
  const since = new Date(quiz.questions_updated_at).getTime();
  const current = finished.filter((s) => new Date(s.created_at).getTime() >= since);

  const best = new Map<string, SessionRow>();
  const tries = new Map<string, number>();
  for (const s of current) {
    tries.set(s.user_id, (tries.get(s.user_id) ?? 0) + 1);
    const prev = best.get(s.user_id);
    const better =
      !prev ||
      s.correct > prev.correct ||
      (s.correct === prev.correct && (s.finished_at ?? "") > (prev.finished_at ?? ""));
    if (better) best.set(s.user_id, s);
  }

  const ids = [...best.keys()];
  const people = new Map<string, { name: string; email: string }>();
  if (ids.length) {
    const profiles = await db.from("profiles").select("*").in("id", ids);
    if (profiles.error) throwDatabaseError(profiles.error);
    for (const p of profiles.data ?? []) people.set(p.id, { name: p.name, email: p.email });
  }

  const total = quiz.questions.length;
  const sessions = [...best.values()];
  const questions = quiz.questions.map((q, index) => {
    const counts = [0, 0, 0, 0];
    for (const s of sessions) {
      const choice = s.answers[index];
      if (Number.isInteger(choice) && choice >= 0 && choice <= 3) counts[choice] += 1;
    }
    const answered = counts.reduce((a, b) => a + b, 0);
    return {
      id: q.id,
      text: q.text,
      choices: q.choices,
      answerIndex: q.answerIndex,
      counts, // how many students picked A, B, C, D
      answered,
      correctCount: counts[q.answerIndex],
    };
  });

  const sorted = sessions
    .map((s) => ({
      userId: s.user_id,
      name: people.get(s.user_id)?.name ?? "Student",
      email: people.get(s.user_id)?.email ?? "",
      correct: s.correct,
      total,
      accuracy: total ? Math.round((s.correct / total) * 100) : 0,
      answered: s.answers.length,
      heartsLost: s.hearts_start - s.hearts_left,
      status: s.status as "completed" | "failed",
      attempts: tries.get(s.user_id) ?? 1,
      finishedAt: s.finished_at,
    }))
    .sort(
      (a, b) =>
        b.correct - a.correct ||
        (a.finishedAt ?? "").localeCompare(b.finishedAt ?? "") ||
        a.name.localeCompare(b.name),
    );
  // Students with the same number correct share a rank (1, 2, 2, 4).
  const ranking = sorted.map((r, i) => ({
    rank: i > 0 && sorted[i - 1].correct === r.correct ? 0 : i + 1,
    ...r,
  }));
  ranking.forEach((r, i) => {
    if (r.rank === 0) r.rank = ranking[i - 1].rank;
  });

  return {
    quiz: {
      id: quiz.id,
      title: quiz.title,
      level: quiz.level,
      subjectName: quiz.subject_name,
      year: quiz.year,
      questionCount: total,
    },
    participants: ranking.length,
    averageCorrect: ranking.length
      ? Math.round((ranking.reduce((n, r) => n + r.correct, 0) / ranking.length) * 10) / 10
      : 0,
    // Play-throughs that were left out because the questions were edited afterwards.
    skippedOldVersions: finished.length - current.length,
    questions,
    ranking,
  };
}
