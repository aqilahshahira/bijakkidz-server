import crypto from "node:crypto";
import { getSupabase, throwDatabaseError } from "../config/supabase";
import Quiz from "../models/quiz.model";
import type { AppUser } from "../types/auth.types";
import type { QuizInsert, QuizRow } from "../types/database.types";
import {
  LEVELS,
  SUBJECTS_BY_LEVEL,
  YEARS_BY_LEVEL,
  type Level,
  type QuizQuestion,
} from "../types/quiz.types";
import HttpError from "../utils/httpError";
import {
  flagField,
  intField,
  objectBody,
  textField,
  uuid,
} from "../utils/input";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode(): string {
  return Array.from(
    { length: 6 },
    () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)],
  ).join("");
}

// Teachers manage their own quizzes, admins manage all of them.
export function canManage(
  user: AppUser | undefined,
  row: Pick<QuizRow, "created_by">,
): boolean {
  if (!user) return false;
  return (
    user.userType === "admin" ||
    (user.userType === "teacher" && row.created_by === user.id)
  );
}

// Quizzes made by the BijakKidz team are open to everyone, even guests.
export function isOfficial(row: Pick<QuizRow, "created_by" | "is_public">): boolean {
  return row.created_by === null && row.is_public;
}

// A teacher's quiz can be opened when it is public, you manage it, or you give its code. All of those need a login.
export function canOpen(
  row: QuizRow,
  user: AppUser | undefined,
  code?: unknown,
): boolean {
  if (isOfficial(row)) return true;
  if (!user) return false;
  return (
    row.is_public ||
    canManage(user, row) ||
    (typeof code === "string" && code.trim().toUpperCase() === row.code)
  );
}

function questionsField(value: unknown): QuizQuestion[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100)
    throw new HttpError(400, "A quiz needs 1 to 100 questions.");
  return value.map((item, index) => {
    const label = `Question ${index + 1}`;
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new HttpError(400, `${label}: is invalid.`);
    const q = item as Record<string, unknown>;
    const text = typeof q.text === "string" ? q.text.trim() : "";
    if (!text || text.length > 300)
      throw new HttpError(400, `${label}: write the question (up to 300 characters).`);
    const choices = Array.isArray(q.choices) ? q.choices : [];
    if (
      choices.length !== 4 ||
      choices.some(
        (c) => typeof c !== "string" || !c.trim() || c.trim().length > 200,
      )
    )
      throw new HttpError(
        400,
        `${label}: provide four answers (up to 200 characters each).`,
      );
    if (
      typeof q.answerIndex !== "number" ||
      !Number.isInteger(q.answerIndex) ||
      q.answerIndex < 0 ||
      q.answerIndex > 3
    )
      throw new HttpError(400, `${label}: mark one correct answer.`);
    const id =
      typeof q.id === "string" && q.id.length > 0 && q.id.length <= 64
        ? q.id
        : crypto.randomUUID();
    return {
      id,
      text,
      choices: choices.map((c: string) => c.trim()),
      answerIndex: q.answerIndex,
    };
  });
}

function quizInput(value: unknown) {
  const input = objectBody(value);
  const level = (input.level ?? "elementary") as Level;
  if (!LEVELS.includes(level))
    throw new HttpError(400, "Choose elementary school or high school.");
  const subject = textField(input.subjectName, "subjectName", true, 50);
  if (!SUBJECTS_BY_LEVEL[level].includes(subject))
    throw new HttpError(400, "Choose a valid subject for this school level.");
  const years = YEARS_BY_LEVEL[level];
  return {
    title: textField(input.title, "title", true, 80),
    level,
    subject_name: subject,
    year: intField(input.year, "year", years.min, years.max),
    is_public: flagField(input.isPublic, "isPublic"),
    questions: questionsField(input.questions),
  };
}

export async function getQuizRow(id: string): Promise<QuizRow> {
  const { data, error } = await getSupabase()
    .from("quizzes")
    .select("*")
    .eq("id", uuid(id, "Quiz ID"))
    .maybeSingle();
  if (error) throwDatabaseError(error);
  if (!data) throw new HttpError(404, "Quiz not found.");
  return data;
}

export async function listPublicQuizzes() {
  const { data, error } = await getSupabase()
    .from("quizzes")
    .select("*")
    .eq("is_public", true)
    .order("level")
    .order("year")
    .order("subject_name")
    .order("title");
  if (error) throwDatabaseError(error);
  // Lists carry no questions at all, so nobody can read the answers from a list.
  return (data ?? []).map((row) => Quiz.fromDatabase(row, { showQuestions: false }));
}
export async function listMyQuizzes(user: AppUser) {
  let query = getSupabase().from("quizzes").select("*");
  if (user.userType !== "admin") query = query.eq("created_by", user.id);
  const { data, error } = await query.order("updated_at", { ascending: false });
  if (error) throwDatabaseError(error);
  return (data ?? []).map((row) => Quiz.fromDatabase(row, { showCode: true, showAnswers: true }));
}
const managerView = (row: QuizRow, user: AppUser | undefined) => ({
  showCode: canManage(user, row),
  showAnswers: canManage(user, row),
});
export async function getQuizByCode(code: unknown, user: AppUser) {
  const clean = textField(code, "code", true, 20).toUpperCase();
  const { data, error } = await getSupabase()
    .from("quizzes")
    .select("*")
    .eq("code", clean)
    .maybeSingle();
  if (error) throwDatabaseError(error);
  if (!data) throw new HttpError(404, "No quiz has this code.");
  return Quiz.fromDatabase(data, managerView(data, user));
}
export async function openQuiz(id: string, code: unknown, user?: AppUser) {
  const row = await getQuizRow(id);
  if (!isOfficial(row) && !user)
    throw new HttpError(401, "Please log in to open this quiz.");
  if (!canOpen(row, user, code))
    throw new HttpError(403, "This quiz needs a code.");
  return Quiz.fromDatabase(row, managerView(row, user));
}
export async function createQuiz(body: unknown, user: AppUser) {
  const input = quizInput(body);
  for (let attempt = 0; attempt < 5; attempt++) {
    const row: QuizInsert = {
      ...input,
      code: makeCode(),
      created_by: user.id, // from the verified login, never from the request body
      created_by_name: user.name,
    };
    const { data, error } = await getSupabase()
      .from("quizzes")
      .insert(row)
      .select("*")
      .single();
    if (error?.code === "23505") continue; // that code already exists, try another
    if (error) throwDatabaseError(error);
    return Quiz.fromDatabase(data!, { showCode: true, showAnswers: true });
  }
  throw new HttpError(503, "Could not create a unique quiz code. Please try again.");
}
export async function updateQuiz(id: string, body: unknown, user: AppUser) {
  const row = await getQuizRow(id);
  if (!canManage(user, row))
    throw new HttpError(403, "You can only edit your own quizzes.");
  const input = quizInput(body);
  // Results only count play-throughs of the current questions, so note when the questions change.
  const changed = JSON.stringify(input.questions) !== JSON.stringify(row.questions);
  const { data, error } = await getSupabase()
    .from("quizzes")
    .update(changed ? { ...input, questions_updated_at: new Date().toISOString() } : input)
    .eq("id", row.id)
    .select("*")
    .maybeSingle();
  if (error) throwDatabaseError(error);
  if (!data) throw new HttpError(404, "Quiz not found.");
  return Quiz.fromDatabase(data, { showCode: true, showAnswers: true });
}
export async function deleteQuiz(id: string, user: AppUser) {
  const row = await getQuizRow(id);
  if (!canManage(user, row))
    throw new HttpError(403, "You can only delete your own quizzes.");
  const { data, error } = await getSupabase()
    .from("quizzes")
    .delete()
    .eq("id", row.id)
    .select("id")
    .maybeSingle();
  if (error) throwDatabaseError(error);
  if (!data) throw new HttpError(404, "Quiz not found.");
}
