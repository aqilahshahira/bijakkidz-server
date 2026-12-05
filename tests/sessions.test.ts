jest.mock("../src/config/supabase", () => ({
  ...jest.requireActual("../src/config/supabase"),
  getSupabase: jest.fn(),
}));
import { getSupabase } from "../src/config/supabase";
import * as sessions from "../src/services/sessions.service";
import * as play from "../src/services/play.service";
import { profileResponse } from "../src/types/auth.types";
import { createFakeSupabase } from "./helpers/fakeSupabase";

const STUDENT = "44444444-4444-4444-8444-444444444444";
const OFFICIAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEACHER_QUIZ = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const questions = [1, 2, 0].map((answerIndex, i) => ({ id: `q${i}`, text: `Q${i}`, choices: ["a", "b", "c", "d"], answerIndex }));
const quizRow = (id: string, extra = {}) => ({
  id, code: "ABC234", title: "T", level: "high", subject_name: "Physics", year: 11, is_public: true,
  questions, created_by: null, created_by_name: "BijakKidz Team", created_at: "", updated_at: "", ...extra,
});
const profileRow = (extra = {}) => ({
  id: STUDENT, email: "s@example.test", name: "Sam", avatar: "", provider: "email", user_type: "student", is_active: true,
  hearts: 5, hearts_updated_at: new Date().toISOString(), coins: 0, xp: 0, created_at: "", updated_at: "", ...extra,
});

let fake: ReturnType<typeof createFakeSupabase>;
const me = () => profileResponse(fake.tables.profiles[0] as never);
beforeEach(() => {
  fake = createFakeSupabase({
    profiles: [profileRow()],
    quizzes: [quizRow(OFFICIAL), quizRow(TEACHER_QUIZ, { created_by: "t", is_public: false })],
  });
  jest.mocked(getSupabase).mockReturnValue(fake.client as never);
});
const start = async (quizId = OFFICIAL, extra = {}) => sessions.startSession({ quizId, ...extra }, me());
const pick = (sessionId: string, i: number, choice: number) => sessions.answer(sessionId, { questionId: `q${i}`, choice }, me());

describe("starting a session", () => {
  test("never sends the answers, and starts with the player's hearts", async () => {
    const result = await start();
    expect(JSON.stringify(result.quiz)).not.toContain("answerIndex");
    expect(result).toMatchObject({ hearts: 5, maxHearts: 5 });
    expect(fake.tables.quiz_sessions).toHaveLength(1);
  });
  test("a teacher's private quiz needs its code", async () => {
    await expect(start(TEACHER_QUIZ)).rejects.toMatchObject({ statusCode: 403 });
    await expect(start(TEACHER_QUIZ, { code: "abc234" })).resolves.toBeDefined();
  });
  test("with no hearts it is refused and says when the next heart arrives", async () => {
    fake.tables.profiles[0] = profileRow({ hearts: 0, hearts_updated_at: new Date(Date.now() - 60_000).toISOString() });
    const error = await start().catch((e) => e);
    expect(error).toMatchObject({ statusCode: 409 });
    expect(new Date(error.data.nextHeartAt).getTime()).toBeGreaterThan(Date.now());
    expect(fake.tables.quiz_sessions).toHaveLength(0);
  });
  test("hearts that came back while you were away count", async () => {
    fake.tables.profiles[0] = profileRow({ hearts: 0, hearts_updated_at: new Date(Date.now() - 31 * 60_000).toISOString() });
    await expect(start()).resolves.toMatchObject({ hearts: 2 });
  });
  test("starting again closes the unfinished session", async () => {
    await start();
    await start();
    expect(fake.tables.quiz_sessions.map((s) => s.status)).toEqual(["abandoned", "active"]);
  });
});

describe("answering", () => {
  test("a perfect run saves XP, coins and a history record", async () => {
    const { sessionId } = await start();
    expect(await pick(sessionId, 0, 1)).toMatchObject({ correct: true, correctIndex: 1, status: "active", scorecard: null });
    await pick(sessionId, 1, 2);
    const last = await pick(sessionId, 2, 0);
    expect(last.status).toBe("completed");
    expect(last.scorecard).toMatchObject({ saved: true, xpEarned: 30 + 20 + 30, coinsEarned: 15 + 10 + 15, correct: 3, accuracy: 100 });
    expect(last.scorecard!.player).toMatchObject({ xp: 80, coins: 40, hearts: 5, level: 1 });
    expect(fake.tables.profiles[0]).toMatchObject({ xp: 80, coins: 40, hearts: 5 });
    expect(fake.tables.attempts).toEqual([expect.objectContaining({ user_id: STUDENT, level: "high", status: "completed", points: 80, coins: 40, correct: 3, total: 3 })]);
  });
  test("a wrong answer costs a heart right away and reveals the right one", async () => {
    const { sessionId } = await start();
    const result = await pick(sessionId, 0, 3);
    expect(result).toMatchObject({ correct: false, correctIndex: 1, heartsLeft: 4 });
    expect(result.nextHeartAt).not.toBeNull();
    expect(fake.tables.profiles[0].hearts).toBe(4);
  });
  test("running out of hearts ends the session as failed", async () => {
    fake.tables.profiles[0] = profileRow({ hearts: 1 });
    const { sessionId } = await start();
    const result = await pick(sessionId, 0, 0);
    expect(result).toMatchObject({ status: "failed", heartsLeft: 0 });
    expect(result.scorecard).toMatchObject({ status: "failed", xpEarned: 0, coinsEarned: 0, heartsLost: 1 });
    expect(fake.tables.attempts[0]).toMatchObject({ status: "failed", hearts_lost: 1 });
    await expect(pick(sessionId, 1, 2)).rejects.toMatchObject({ statusCode: 409 });
    await expect(start()).rejects.toMatchObject({ statusCode: 409 }); // out of hearts now
  });
  test("the same answer cannot be counted twice, and questions must come in order", async () => {
    const { sessionId } = await start();
    await pick(sessionId, 0, 1);
    await expect(pick(sessionId, 0, 1)).rejects.toMatchObject({ statusCode: 409 });
    await expect(pick(sessionId, 2, 0)).rejects.toMatchObject({ statusCode: 409 });
    expect(fake.tables.quiz_sessions[0].answers).toEqual([1]);
  });
  test("two answers sent at once only count once", async () => {
    const { sessionId } = await start();
    const results = await Promise.allSettled([pick(sessionId, 0, 3), pick(sessionId, 0, 3)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(fake.tables.profiles[0].hearts).toBe(4);
  });
  test("you cannot play someone else's session, and choices are validated", async () => {
    const { sessionId } = await start();
    const other = { ...me(), id: "55555555-5555-4555-8555-555555555555" };
    await expect(sessions.answer(sessionId, { questionId: "q0", choice: 1 }, other)).rejects.toMatchObject({ statusCode: 404 });
    for (const choice of [4, -1, "1", 1.5, undefined])
      await expect(sessions.answer(sessionId, { questionId: "q0", choice }, me())).rejects.toMatchObject({ statusCode: 400 });
    expect(fake.tables.profiles[0].hearts).toBe(5);
  });
  test("the browser cannot choose its own rewards", async () => {
    const { sessionId } = await start();
    await sessions.answer(sessionId, { questionId: "q0", choice: 0, xp: 9999, coins: 9999, hearts: 5 }, me());
    expect(fake.tables.profiles[0]).toMatchObject({ xp: 0, coins: 0, hearts: 4 });
  });
});

describe("guest play", () => {
  test("official quizzes only, 5 hearts, no answers in the quiz, nothing saved", async () => {
    const started = await play.guestStart({ quizId: OFFICIAL });
    expect(JSON.stringify(started.quiz)).not.toContain("answerIndex");
    await expect(play.guestStart({ quizId: TEACHER_QUIZ })).rejects.toMatchObject({ statusCode: 401 });
    await expect(play.guestAnswer({ quizId: TEACHER_QUIZ, choices: [1] })).rejects.toMatchObject({ statusCode: 401 });
    expect(fake.tables.quiz_sessions).toHaveLength(0);
  });
  test("grades the picks so far, takes hearts and gives a scorecard at the end", async () => {
    expect(await play.guestAnswer({ quizId: OFFICIAL, choices: [3] })).toMatchObject({ correct: false, correctIndex: 1, heartsLeft: 4, status: "active", scorecard: null });
    const end = await play.guestAnswer({ quizId: OFFICIAL, choices: [1, 2, 0] });
    expect(end).toMatchObject({ status: "completed", heartsLeft: 5 });
    expect(end.scorecard).toMatchObject({ saved: false, player: null, xpEarned: 80, coinsEarned: 40 });
    expect(fake.tables.attempts).toHaveLength(0);
    expect(fake.tables.profiles[0]).toMatchObject({ xp: 0, coins: 0 });
  });
  test("rejects empty or overlong answer lists", async () => {
    await expect(play.guestAnswer({ quizId: OFFICIAL, choices: [] })).rejects.toMatchObject({ statusCode: 400 });
    await expect(play.guestAnswer({ quizId: OFFICIAL, choices: [1, 2, 0, 1] })).rejects.toMatchObject({ statusCode: 409 });
  });
});
