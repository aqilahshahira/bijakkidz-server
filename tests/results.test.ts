jest.mock("../src/config/supabase", () => ({
  ...jest.requireActual("../src/config/supabase"),
  getSupabase: jest.fn(),
}));
import { getSupabase } from "../src/config/supabase";
import * as quizzes from "../src/services/quizzes.service";
import { getQuizResults } from "../src/services/results.service";
import { profileResponse } from "../src/types/auth.types";
import { createFakeSupabase } from "./helpers/fakeSupabase";

const id = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const TEACHER = id(1), OTHER_TEACHER = id(2), ANA = id(3), BEN = id(4), CARA = id(5), DAN = id(6);
const MINE = id(7), THEIRS = id(8);
const questions = [1, 2, 0].map((answerIndex, i) => ({ id: `q${i}`, text: `Q${i}`, choices: ["a", "b", "c", "d"], answerIndex }));
const quiz = (qid: string, owner: string, extra = {}) => ({
  id: qid, code: "ABC234", title: "T", level: "elementary", subject_name: "Science", year: 3, is_public: false, questions,
  questions_updated_at: "2026-01-01T00:00:00Z", created_by: owner, created_by_name: "x", created_at: "", updated_at: "", ...extra,
});
const person = (pid: string, name: string, type = "student") => ({
  id: pid, email: `${name.toLowerCase()}@example.test`, name, avatar: "", provider: "email", user_type: type, is_active: true,
  hearts: 5, hearts_updated_at: new Date().toISOString(), coins: 0, xp: 0, created_at: "", updated_at: "",
});
let n = 0;
const session = (quizId: string, userId: string, answers: number[], extra = {}) => ({
  id: id(9) + String(n++), quiz_id: quizId, user_id: userId, answers, correct: answers.filter((a, i) => a === questions[i].answerIndex).length,
  hearts_start: 5, hearts_left: 5, status: "completed", version: answers.length, created_at: "2026-02-01T00:00:00Z",
  finished_at: `2026-02-01T10:0${n}:00Z`, ...extra,
});

let fake: ReturnType<typeof createFakeSupabase>;
const as = (row: ReturnType<typeof person>) => profileResponse(row as never);
beforeEach(() => {
  fake = createFakeSupabase({
    profiles: [person(TEACHER, "Tina", "teacher"), person(OTHER_TEACHER, "Omar", "teacher"), person(ANA, "Ana"), person(BEN, "Ben"), person(CARA, "Cara"), person(DAN, "Dan")],
    quizzes: [quiz(MINE, TEACHER), quiz(THEIRS, OTHER_TEACHER)],
    quiz_sessions: [
      session(MINE, ANA, [1, 2, 0]), // 3/3
      session(MINE, BEN, [1, 0, 3]), // 1/3
      session(MINE, CARA, [0, 2, 1]), // 1/3, finished after Ben
      session(MINE, DAN, [3], { status: "failed", hearts_left: 0, hearts_start: 1 }), // ran out after 1 question
      session(MINE, TEACHER, [1, 2, 0]), // the owner's own play-through
      session(THEIRS, ANA, [0, 0, 0]), // another teacher's quiz
    ],
  });
  jest.mocked(getSupabase).mockReturnValue(fake.client as never);
});
const results = (who = TEACHER) => getQuizResults(MINE, as(fake.tables.profiles.find((p) => p.id === who) as never));

test("shows how many students chose each answer, per question", async () => {
  const r = await results();
  expect(r.questions[0]).toMatchObject({ counts: [1, 2, 0, 1], answered: 4, correctCount: 2, answerIndex: 1 }); // Ana B, Ben B, Cara A, Dan D
  expect(r.questions[1]).toMatchObject({ counts: [1, 0, 2, 0], answered: 3 }); // Dan never reached question 2
  expect(r.questions[2]).toMatchObject({ counts: [1, 1, 0, 1], answered: 3 }); // Ana A, Cara B, Ben D
});

test("ranks students by correct answers; ties share a rank", async () => {
  const { ranking, participants } = await results();
  expect(participants).toBe(4);
  expect(ranking.map((r) => [r.rank, r.name, r.correct])).toEqual([[1, "Ana", 3], [2, "Ben", 1], [2, "Cara", 1], [4, "Dan", 0]]);
  expect(ranking[0]).toMatchObject({ total: 3, accuracy: 100, status: "completed", email: "ana@example.test" });
  expect(ranking[3]).toMatchObject({ status: "failed", answered: 1, heartsLost: 1 });
});

test("only this quiz counts: not the owner's own plays, and not other teachers' quizzes", async () => {
  const r = await results();
  expect(r.ranking.map((x) => x.userId)).not.toContain(TEACHER);
  // Ana's 0/3 on the other teacher's quiz does not lower her score here
  expect(r.ranking[0]).toMatchObject({ name: "Ana", correct: 3 });
  const theirs = await getQuizResults(THEIRS, as(fake.tables.profiles[1] as never));
  expect(theirs.ranking.map((x) => [x.name, x.correct])).toEqual([["Ana", 1]]); // her own score on that quiz, separate from this one
});

test("each student counts once with their best attempt, and the number of tries is shown", async () => {
  fake.tables.quiz_sessions.push(session(MINE, BEN, [1, 2, 0], { finished_at: "2026-03-01T00:00:00Z" }));
  fake.tables.quiz_sessions.push(session(MINE, BEN, [3, 3, 3], { finished_at: "2026-04-01T00:00:00Z" })); // later but worse
  const r = await results();
  expect(r.participants).toBe(4);
  expect(r.ranking.find((x) => x.name === "Ben")).toMatchObject({ correct: 3, attempts: 3 });
  expect(r.questions[0].answered).toBe(4); // Ben is counted once, not three times
});

test("unfinished and abandoned sessions are ignored", async () => {
  fake.tables.quiz_sessions.push(session(MINE, id(3), [1], { status: "active" }), session(MINE, BEN, [1, 2, 0], { status: "abandoned" }));
  expect((await results()).ranking.find((x) => x.name === "Ben")).toMatchObject({ correct: 1, attempts: 1 });
});

test("after the questions are edited, older play-throughs are left out and counted separately", async () => {
  fake.tables.quizzes[0].questions_updated_at = "2026-03-01T00:00:00Z";
  fake.tables.quiz_sessions.push(session(MINE, ANA, [1, 1, 1], { created_at: "2026-03-02T00:00:00Z" }));
  const r = await results();
  expect(r.ranking.map((x) => [x.name, x.correct])).toEqual([["Ana", 1]]);
  expect(r.skippedOldVersions).toBe(4);
});

test("an empty quiz has an empty ranking, not an error", async () => {
  fake.tables.quiz_sessions.length = 0;
  expect(await results()).toMatchObject({ participants: 0, averageCorrect: 0, ranking: [] });
});

test("only the owner or an admin can see results", async () => {
  await expect(results(OTHER_TEACHER)).rejects.toMatchObject({ statusCode: 403 });
  await expect(results(ANA)).rejects.toMatchObject({ statusCode: 403 });
  fake.tables.profiles.push(person(id(0), "Root", "admin"));
  await expect(results(id(0))).resolves.toMatchObject({ participants: 4 });
  await expect(getQuizResults("bad", as(fake.tables.profiles[0] as never))).rejects.toMatchObject({ statusCode: 400 });
});

test("the average is of each student's best score", async () => {
  expect((await results()).averageCorrect).toBe(1.3);
});
void quizzes;
