jest.mock("../src/config/supabase", () => ({
  ...jest.requireActual("../src/config/supabase"),
  getSupabase: jest.fn(),
}));
import { getSupabase } from "../src/config/supabase";
import * as quizzes from "../src/services/quizzes.service";
import * as users from "../src/services/users.service";
import { playerStats, type AppUser } from "../src/types/auth.types";
import type { QuizRow } from "../src/types/database.types";

const query = {
  select: jest.fn().mockReturnThis(),
  insert: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(),
  delete: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  single: jest.fn(),
  maybeSingle: jest.fn(),
};
const client = { from: jest.fn(() => query), rpc: jest.fn() };

const QUIZ_ID = "33333333-3333-4333-8333-333333333333";
const user = (userType: AppUser["userType"], id: string): AppUser => ({
  id,
  email: `${userType}@example.test`,
  name: `Real ${userType}`,
  avatar: "",
  provider: "email",
  userType,
  isActive: true,
  onboarded: true,
  schoolLevel: null,
  stats: playerStats({ hearts: 5, hearts_updated_at: "2026-01-01", coins: 0, xp: 0 } as never),
  createdAt: "",
  updatedAt: "",
});
const teacher = user("teacher", "11111111-1111-4111-8111-111111111111");
const otherTeacher = user("teacher", "22222222-2222-4222-8222-222222222222");
const student = user("student", "44444444-4444-4444-8444-444444444444");
const admin = user("admin", "55555555-5555-4555-8555-555555555555");

const questions = [0, 1, 2].map((i) => ({
  id: `q${i}`,
  text: `Question ${i}?`,
  choices: ["a", "b", "c", "d"],
  answerIndex: 1,
}));
const row: QuizRow = {
  id: QUIZ_ID,
  code: "ABC234",
  title: "Quiz",
  level: "elementary",
  subject_name: "Science",
  year: 2,
  is_public: false,
  questions,
  questions_updated_at: "2026-01-01T00:00:00Z",
  created_by: teacher.id,
  created_by_name: teacher.name,
  created_at: "",
  updated_at: "",
};
const profileRow = { id: "x", email: "", name: "X", avatar: "", provider: "email", is_active: true, hearts: 5, hearts_updated_at: "2026-01-01T00:00:00Z", coins: 0, xp: 0, created_at: "", updated_at: "" };
const body = { title: " Quiz ", subjectName: "Science", year: 2, isPublic: false, questions };

beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getSupabase)
    .mockReturnValue(client as unknown as ReturnType<typeof getSupabase>);
  query.single.mockResolvedValue({ data: row, error: null });
  query.maybeSingle.mockResolvedValue({ data: row, error: null });
});

describe("quiz creation", () => {
  test("uses the verified teacher and a generated code, never owner or code from the body", async () => {
    const result = await quizzes.createQuiz(
      { ...body, created_by: student.id, createdBy: student.id, code: "HACKED", id: "x" },
      teacher,
    );
    const inserted = query.insert.mock.calls[0][0];
    expect(inserted.created_by).toBe(teacher.id);
    expect(inserted.created_by_name).toBe(teacher.name);
    expect(inserted.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(inserted.title).toBe("Quiz");
    expect(inserted).not.toHaveProperty("id");
    expect(result.code).toBe("ABC234"); // owners get the code back
  });
  test("tries another code when one is already taken", async () => {
    query.single
      .mockResolvedValueOnce({ data: null, error: { code: "23505", message: "dup" } })
      .mockResolvedValueOnce({ data: row, error: null });
    await quizzes.createQuiz(body, teacher);
    expect(query.insert).toHaveBeenCalledTimes(2);
  });
  test.each([
    ["no questions", { ...body, questions: [] }],
    ["unknown subject", { ...body, subjectName: "Cooking" }],
    ["a high school subject at elementary level", { ...body, subjectName: "Physics" }],
    ["an elementary subject at high school level", { ...body, level: "high", year: 10, subjectName: "Art" }],
    ["high school with an elementary year", { ...body, level: "high", subjectName: "Physics", year: 2 }],
    ["elementary with a high school grade", { ...body, year: 11 }],
    ["unknown level", { ...body, level: "college" }],
    ["year out of range", { ...body, year: 9 }],
    ["year as text", { ...body, year: "2" }],
    ["blank title", { ...body, title: "  " }],
    ["three answers", { ...body, questions: [{ ...questions[0], choices: ["a", "b", "c"] }] }],
    ["blank answer", { ...body, questions: [{ ...questions[0], choices: ["a", "", "c", "d"] }] }],
    ["answer index 4", { ...body, questions: [{ ...questions[0], answerIndex: 4 }] }],
    ["over 100 questions", { ...body, questions: Array(101).fill(questions[0]) }],
    ["isPublic as text", { ...body, isPublic: "yes" }],
  ])("rejects %s", async (_name, input) => {
    await expect(quizzes.createQuiz(input, teacher)).rejects.toMatchObject({ statusCode: 400 });
    expect(query.insert).not.toHaveBeenCalled();
  });
});

test("a middle school quiz uses Grade 7-9 and the middle school subjects", async () => {
  await quizzes.createQuiz({ ...body, level: "middle", subjectName: "Science", year: 8 }, teacher);
  expect(query.insert.mock.calls[0][0]).toMatchObject({ level: "middle", year: 8 });
  for (const bad of [{ year: 6 }, { year: 10 }, { subjectName: "Physics" }])
    await expect(quizzes.createQuiz({ ...body, level: "middle", subjectName: "Science", year: 8, ...bad }, teacher)).rejects.toMatchObject({ statusCode: 400 });
});

test("a high school quiz uses Grade 10-12 and high school subjects", async () => {
  await quizzes.createQuiz({ ...body, level: "high", subjectName: "Physics", year: 11 }, teacher);
  expect(query.insert.mock.calls[0][0]).toMatchObject({ level: "high", subject_name: "Physics", year: 11 });
});

describe("who may edit and delete", () => {
  test("owner and admin may; other teachers and students may not", async () => {
    await expect(quizzes.updateQuiz(QUIZ_ID, body, teacher)).resolves.toBeDefined();
    await expect(quizzes.updateQuiz(QUIZ_ID, body, admin)).resolves.toBeDefined();
    await expect(quizzes.updateQuiz(QUIZ_ID, body, otherTeacher)).rejects.toMatchObject({ statusCode: 403 });
    await expect(quizzes.updateQuiz(QUIZ_ID, body, student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(quizzes.deleteQuiz(QUIZ_ID, otherTeacher)).rejects.toMatchObject({ statusCode: 403 });
    query.maybeSingle.mockResolvedValueOnce({ data: row, error: null }).mockResolvedValueOnce({ data: { id: QUIZ_ID }, error: null });
    await expect(quizzes.deleteQuiz(QUIZ_ID, teacher)).resolves.toBeUndefined();
  });
  test("update cannot change owner or code", async () => {
    await quizzes.updateQuiz(QUIZ_ID, { ...body, code: "HACKED", created_by: student.id }, teacher);
    expect(query.update.mock.calls[0][0]).toEqual({
      title: "Quiz", level: "elementary", subject_name: "Science", year: 2, is_public: false, questions,
    });
  });
  test("changing the questions is recorded, other edits are not", async () => {
    await quizzes.updateQuiz(QUIZ_ID, { ...body, title: "New title" }, teacher);
    expect(query.update.mock.calls[0][0]).not.toHaveProperty("questions_updated_at");
    const edited = [{ ...questions[0], text: "Changed?" }, questions[1], questions[2]];
    await quizzes.updateQuiz(QUIZ_ID, { ...body, questions: edited }, teacher);
    expect(query.update.mock.calls[1][0]).toHaveProperty("questions_updated_at");
  });
  test("a quiz that does not exist is a 404, and a bad id is a 400", async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(quizzes.updateQuiz(QUIZ_ID, body, teacher)).rejects.toMatchObject({ statusCode: 404 });
    await expect(quizzes.updateQuiz("nope", body, teacher)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("join codes", () => {
  test("a code-only quiz needs the right code, public and own quizzes do not", async () => {
    await expect(quizzes.openQuiz(QUIZ_ID, undefined, student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(quizzes.openQuiz(QUIZ_ID, "WRONG1", student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(quizzes.openQuiz(QUIZ_ID, "abc234", student)).resolves.toBeDefined();
    await expect(quizzes.openQuiz(QUIZ_ID, undefined, teacher)).resolves.toBeDefined();
    query.maybeSingle.mockResolvedValue({ data: { ...row, is_public: true }, error: null });
    await expect(quizzes.openQuiz(QUIZ_ID, undefined, student)).resolves.toBeDefined();
  });
  test("students never receive the code, owners do", async () => {
    expect((await quizzes.openQuiz(QUIZ_ID, "ABC234", student)).code).toBe("");
    expect((await quizzes.openQuiz(QUIZ_ID, undefined, teacher)).code).toBe("ABC234");
    expect((await quizzes.getQuizByCode("abc234", student)).code).toBe("");
    expect((await quizzes.getQuizByCode("abc234", admin)).code).toBe("ABC234");
  });
  test("an unknown code is a 404", async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(quizzes.getQuizByCode("ZZZZZZ", student)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("guests", () => {
  const official = { ...row, is_public: true, created_by: null, created_by_name: "BijakKidz Team" };
  test("may open an official quiz, but never receive the answers", async () => {
    query.maybeSingle.mockResolvedValue({ data: official, error: null });
    const quiz = await quizzes.openQuiz(QUIZ_ID, undefined, undefined);
    expect(quiz.official).toBe(true);
    expect(quiz.questions).toHaveLength(3);
    expect(JSON.stringify(quiz)).not.toContain("answerIndex");
    expect(quiz.code).toBe("");
  });
  test("need to log in for a teacher's quiz, even a public one or with the right code", async () => {
    query.maybeSingle.mockResolvedValue({ data: { ...row, is_public: true }, error: null });
    await expect(quizzes.openQuiz(QUIZ_ID, undefined, undefined)).rejects.toMatchObject({ statusCode: 401 });
    query.maybeSingle.mockResolvedValue({ data: row, error: null });
    await expect(quizzes.openQuiz(QUIZ_ID, "ABC234", undefined)).rejects.toMatchObject({ statusCode: 401 });
  });
  test("students get the questions without answers, the owner gets them for the edit form", async () => {
    expect(JSON.stringify(await quizzes.openQuiz(QUIZ_ID, "ABC234", student))).not.toContain("answerIndex");
    expect((await quizzes.openQuiz(QUIZ_ID, undefined, teacher)).questions[0]).toHaveProperty("answerIndex", 1);
  });
  test("the public list has summaries only: no questions, no code", async () => {
    const chain: Record<string, unknown> = {};
    chain.select = chain.eq = chain.order = () => chain;
    chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [official], error: null });
    client.from.mockReturnValueOnce(chain as never);
    const list = await quizzes.listPublicQuizzes();
    expect(list[0]).toMatchObject({ questionCount: 3, questions: [], code: "", official: true });
  });
});


describe("users", () => {
  test("only student, teacher and admin are accepted, and the rule runs in the database", async () => {
    client.rpc.mockResolvedValue({ data: [{ ...profileRow, user_type: "teacher" }], error: null });
    await users.changeUserType(student.id, { userType: "teacher" });
    expect(client.rpc).toHaveBeenCalledWith("set_bijakkidz_user_type", { p_user_id: student.id, p_user_type: "teacher" });
    await expect(users.changeUserType(student.id, { userType: "owner" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(users.changeUserType("bad", { userType: "teacher" })).rejects.toMatchObject({ statusCode: 400 });
  });
  test("the last admin cannot be removed", async () => {
    client.rpc.mockResolvedValue({ data: null, error: { message: "LAST_ADMIN" } });
    await expect(users.changeUserType(admin.id, { userType: "student" })).rejects.toMatchObject({ statusCode: 409 });
  });
  test("the welcome form saves name, student or teacher and school level, once", async () => {
    const fresh = { ...student, onboarded: false };
    client.rpc.mockResolvedValue({ data: [{ ...profileRow, user_type: "teacher", onboarded: true }], error: null });
    await users.completeOnboarding({ name: " Ms Rina ", userType: "teacher", schoolLevel: "middle" }, fresh);
    expect(client.rpc).toHaveBeenCalledWith("complete_bijakkidz_onboarding", { p_user_id: student.id, p_name: "Ms Rina", p_user_type: "teacher", p_school_level: "middle" });
    await users.completeOnboarding({ name: "Sam", userType: "student" }, fresh);
    expect(client.rpc).toHaveBeenLastCalledWith("complete_bijakkidz_onboarding", expect.objectContaining({ p_school_level: null }));
  });
  test("the welcome form never lets you pick admin, and checks every field", async () => {
    const fresh = { ...student, onboarded: false };
    for (const bad of [{ name: "Sam", userType: "admin" }, { name: "Sam", userType: "owner" }, { name: "Sam" }, { name: "S", userType: "student" }, { name: "", userType: "student" }, { name: "Sam", userType: "student", schoolLevel: "college" }])
      await expect(users.completeOnboarding(bad, fresh)).rejects.toMatchObject({ statusCode: 400 });
    expect(client.rpc).not.toHaveBeenCalledWith("complete_bijakkidz_onboarding", expect.anything());
  });
  test("the welcome form works only once", async () => {
    await expect(users.completeOnboarding({ name: "Sam", userType: "teacher" }, student)).rejects.toMatchObject({ statusCode: 409 });
    client.rpc.mockResolvedValue({ data: null, error: { message: "ALREADY_ONBOARDED" } });
    await expect(users.completeOnboarding({ name: "Sam", userType: "teacher" }, { ...student, onboarded: false })).rejects.toMatchObject({ statusCode: 409 });
  });
  test("profile updates only change name and avatar", async () => {
    query.single.mockResolvedValue({ data: { ...profileRow, user_type: "student" }, error: null });
    await users.updateProfile(student.id, { name: " New ", user_type: "admin", is_active: true });
    expect(query.update).toHaveBeenCalledWith({ name: "New" });
    await expect(users.updateProfile(student.id, { user_type: "admin" })).rejects.toMatchObject({ statusCode: 400 });
  });
});
