import { getSupabase, throwDatabaseError } from "../config/supabase";
import Quiz from "../models/quiz.model";
import { profileResponse, type AppUser } from "../types/auth.types";
import type { SessionRow } from "../types/database.types";
import HttpError from "../utils/httpError";
import { intField, objectBody, textField, uuid } from "../utils/input";
import { MAX_HEARTS, scorecard, simulate } from "./game.engine";
import { canOpen, getQuizRow } from "./quizzes.service";

async function getSession(id: string, user: AppUser): Promise<SessionRow> {
  const { data, error } = await getSupabase()
    .from("quiz_sessions")
    .select("*")
    .eq("id", uuid(id, "Session ID"))
    .eq("user_id", user.id) // you can only play your own session
    .maybeSingle();
  if (error) throwDatabaseError(error);
  if (!data) throw new HttpError(404, "Play session not found.");
  return data;
}

// Starting a quiz costs nothing, but you need at least one heart.
export async function startSession(body: unknown, user: AppUser) {
  const input = objectBody(body);
  const quiz = await getQuizRow(uuid(textField(input.quizId, "quizId", true, 64), "Quiz ID"));
  if (!canOpen(quiz, user, input.code))
    throw new HttpError(403, "This quiz needs a code.");
  const { hearts, nextHeartAt } = user.stats;
  if (hearts <= 0)
    throw new HttpError(409, "You are out of hearts. Wait for one to come back, then try again.", {
      hearts: 0,
      maxHearts: MAX_HEARTS,
      nextHeartAt,
    });
  const db = getSupabase();
  // Only one quiz can be played at a time; an unfinished one is closed (hearts already lost stay lost).
  const closed = await db
    .from("quiz_sessions")
    .update({ status: "abandoned", finished_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("status", "active");
  if (closed.error) throwDatabaseError(closed.error);
  const { data, error } = await db
    .from("quiz_sessions")
    .insert({ quiz_id: quiz.id, user_id: user.id, hearts_start: hearts, hearts_left: hearts })
    .select("*")
    .single();
  if (error) throwDatabaseError(error);
  return {
    sessionId: data!.id,
    quiz: Quiz.fromDatabase(quiz, { showCode: false, showAnswers: false }),
    hearts,
    maxHearts: MAX_HEARTS,
    nextHeartAt,
  };
}

// The server grades each pick, takes a heart for a wrong one and, at the end, saves the rewards.
export async function answer(sessionId: string, body: unknown, user: AppUser) {
  const input = objectBody(body);
  const session = await getSession(sessionId, user);
  if (session.status !== "active")
    throw new HttpError(409, "This quiz is already finished.");
  const quiz = await getQuizRow(session.quiz_id);
  const index = session.answers.length;
  const question = quiz.questions[index];
  if (!question || textField(input.questionId, "questionId", true, 64) !== question.id)
    throw new HttpError(409, "That question was already answered. Start the quiz again if you got stuck.");
  const choice = intField(input.choice, "choice", 0, 3);

  const run = simulate(quiz.questions, [...session.answers, choice], session.hearts_start);
  const step = run.steps[index];
  const db = getSupabase();

  // Only one request can move this session forward: the version must still match.
  const moved = await db
    .from("quiz_sessions")
    .update({
      answers: [...session.answers, choice],
      correct: run.correct,
      hearts_left: run.heartsLeft,
      status: run.status === "active" ? "active" : run.status,
      version: session.version + 1,
      finished_at: run.finished ? new Date().toISOString() : null,
    })
    .eq("id", session.id)
    .eq("version", session.version)
    .select("id")
    .maybeSingle();
  if (moved.error) throwDatabaseError(moved.error);
  if (!moved.data) throw new HttpError(409, "That answer was already received.");

  const card = run.finished ? scorecard(quiz.questions.length, run) : null;
  const applied = await db.rpc("bijakkidz_apply_game_delta", {
    p_user_id: user.id,
    p_hearts_lost: step.correct ? 0 : 1,
    p_coins: card?.coinsEarned ?? 0,
    p_xp: card?.xpEarned ?? 0,
  });
  if (applied.error) throwDatabaseError(applied.error);
  const profile = profileResponse(applied.data![0]);

  if (card) {
    const saved = await db.from("attempts").insert({
      quiz_id: quiz.id,
      quiz_title: quiz.title,
      level: quiz.level,
      subject_name: quiz.subject_name,
      year: quiz.year,
      user_id: user.id,
      status: card.status,
      correct: card.correct,
      total: card.total,
      points: card.xpEarned,
      coins: card.coinsEarned,
      hearts_lost: card.heartsLost,
    });
    if (saved.error) throwDatabaseError(saved.error);
  }
  return {
    correct: step.correct,
    correctIndex: step.correctIndex,
    answered: run.answered,
    total: quiz.questions.length,
    heartsLeft: run.heartsLeft,
    maxHearts: MAX_HEARTS,
    nextHeartAt: profile.stats.nextHeartAt,
    status: run.status,
    scorecard: card ? { ...card, saved: true, player: profile.stats } : null,
  };
}

