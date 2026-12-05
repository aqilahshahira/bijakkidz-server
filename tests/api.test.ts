jest.mock("../src/config/supabase", () => ({
  ...jest.requireActual("../src/config/supabase"),
  getSupabase: jest.fn(),
}));
jest.mock("../src/services/quizzes.service", () => ({
  ...jest.requireActual("../src/services/quizzes.service"),
  listPublicQuizzes: jest.fn().mockResolvedValue([]),
  listMyQuizzes: jest.fn().mockResolvedValue([]),
  getQuizByCode: jest.fn().mockResolvedValue({ id: "q" }),
  openQuiz: jest.fn().mockResolvedValue({ id: "q" }),
  createQuiz: jest.fn().mockResolvedValue({ id: "q" }),
  updateQuiz: jest.fn().mockResolvedValue({ id: "q" }),
  deleteQuiz: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../src/services/results.service", () => ({ getQuizResults: jest.fn().mockResolvedValue({ ranking: [] }) }));
jest.mock("../src/services/attempts.service");
jest.mock("../src/services/sessions.service");
jest.mock("../src/services/play.service");
jest.mock("../src/services/users.service");
import request from "supertest";
import createApp from "../src/app";
import { getSupabase } from "../src/config/supabase";
import * as quizzes from "../src/services/quizzes.service";
import * as attempts from "../src/services/attempts.service";
import * as sessions from "../src/services/sessions.service";
import * as play from "../src/services/play.service";
import * as users from "../src/services/users.service";
import type { ProfileRow } from "../src/types/database.types";

const QUIZ_ID = "33333333-3333-4333-8333-333333333333";
const profile: ProfileRow = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "student@example.test",
  name: "Student",
  avatar: "",
  provider: "email",
  user_type: "student",
  is_active: true,
  onboarded: true,
  school_level: null,
  hearts: 5,
  hearts_updated_at: "2026-01-01",
  coins: 0,
  xp: 0,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};
const profileQuery = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn(),
};
const client = {
  auth: { getUser: jest.fn() },
  from: jest.fn(() => profileQuery),
};
const app = createApp();
const as = (userType: ProfileRow["user_type"]) =>
  profileQuery.maybeSingle.mockResolvedValue({
    data: { ...profile, user_type: userType },
    error: null,
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getSupabase)
    .mockReturnValue(client as unknown as ReturnType<typeof getSupabase>);
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: profile.id } },
    error: null,
  });
  as("student");
  jest.mocked(sessions.startSession).mockResolvedValue({} as never);
  jest.mocked(sessions.answer).mockResolvedValue({} as never);
  jest.mocked(play.guestStart).mockResolvedValue({} as never);
  jest.mocked(play.guestAnswer).mockResolvedValue({} as never);
  jest.mocked(quizzes.openQuiz).mockResolvedValue({ id: "q" } as never);
  jest.mocked(attempts.listMyAttempts).mockResolvedValue([]);
  jest.mocked(users.getAllUsers).mockResolvedValue([]);
  jest.mocked(users.completeOnboarding).mockResolvedValue({ onboarded: true } as never);
  jest.mocked(users.changeUserType).mockResolvedValue({} as never);
  jest.mocked(users.updateProfile).mockResolvedValue({} as never);
});

const loginRoutes: [string, string][] = [
  ["get", "/api/auth/me"],
  ["get", "/api/quizzes/code/ABC234"],
  ["get", "/api/attempts/mine"],
  ["put", "/api/users/onboarding"],
  ["post", "/api/sessions"],
  ["post", `/api/sessions/${QUIZ_ID}/answer`],
  ["get", "/api/users/profile"],
];
const staffRoutes: [string, string][] = [
  ["get", "/api/quizzes/mine"],
  ["get", `/api/quizzes/${QUIZ_ID}/results`],
  ["post", "/api/quizzes"],
  ["put", `/api/quizzes/${QUIZ_ID}`],
  ["delete", `/api/quizzes/${QUIZ_ID}`],
];
const adminRoutes: [string, string][] = [
  ["get", "/api/users/all"],
  ["put", `/api/users/${profile.id}/type`],
];

test.each([...loginRoutes, ...staffRoutes, ...adminRoutes])(
  "Logged-out %s %s returns 401 without calling Supabase",
  async (method, url) => {
    const result = await request(app)[method as "get"](url);
    expect(result.status).toBe(401);
    expect(getSupabase).not.toHaveBeenCalled();
  },
);
test.each(loginRoutes)("Student may use %s %s", async (method, url) => {
  const result = await request(app)
    [method as "get"](url)
    .set("Authorization", "Bearer student-token")
    .send({});
  expect([200, 201]).toContain(result.status);
});
test.each([...staffRoutes, ...adminRoutes])(
  "Student %s %s returns 403",
  async (method, url) => {
    const result = await request(app)
      [method as "get"](url)
      .set("Authorization", "Bearer student-token");
    expect(result.status).toBe(403);
  },
);
test.each(staffRoutes)("Teacher may use %s %s", async (method, url) => {
  as("teacher");
  const result = await request(app)
    [method as "get"](url)
    .set("Authorization", "Bearer teacher-token")
    .send({});
  expect([200, 201, 204]).toContain(result.status);
});
test.each(adminRoutes)("Teacher %s %s returns 403", async (method, url) => {
  as("teacher");
  const result = await request(app)
    [method as "get"](url)
    .set("Authorization", "Bearer teacher-token");
  expect(result.status).toBe(403);
});
test.each(adminRoutes)("Admin may use %s %s", async (method, url) => {
  as("admin");
  const result = await request(app)
    [method as "get"](url)
    .set("Authorization", "Bearer admin-token")
    .send({ userType: "teacher" });
  expect([200, 201]).toContain(result.status);
});

test("Guests can open a quiz and play, the service decides which quizzes are official", async () => {
  const open = await request(app).get(`/api/quizzes/${QUIZ_ID}`);
  expect(open.status).toBe(200);
  expect(quizzes.openQuiz).toHaveBeenCalledWith(QUIZ_ID, undefined, undefined);
  expect((await request(app).post("/api/play/guest/start").send({ quizId: QUIZ_ID })).status).toBe(200);
  expect((await request(app).post("/api/play/guest/answer").send({ quizId: QUIZ_ID, choices: [1] })).status).toBe(200);
  expect(client.auth.getUser).not.toHaveBeenCalled();
});
test("A logged-in player is passed to openQuiz, and a bad token on a guest page is still refused", async () => {
  await request(app).get(`/api/quizzes/${QUIZ_ID}?code=abc234`).set("Authorization", "Bearer student-token");
  expect(quizzes.openQuiz).toHaveBeenCalledWith(QUIZ_ID, "abc234", expect.objectContaining({ id: profile.id }));
  client.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 401 } });
  const bad = await request(app).get(`/api/quizzes/${QUIZ_ID}`).set("Authorization", "Bearer nope");
  expect(bad.status).toBe(401);
});
test("Errors can carry data, for example when the next heart arrives", async () => {
  const HttpError = jest.requireActual("../src/utils/httpError").default;
  jest.mocked(sessions.startSession).mockRejectedValueOnce(new HttpError(409, "No hearts", { nextHeartAt: "later" }));
  const result = await request(app).post("/api/sessions").set("Authorization", "Bearer s").send({});
  expect(result.status).toBe(409);
  expect(result.body).toMatchObject({ success: false, message: "No hearts", data: { nextHeartAt: "later" } });
});
test("Code lookups and guest answers are rate limited", async () => {
  const limited = createApp();
  let status = 0;
  for (let i = 0; i < 31 && status !== 429; i++)
    status = (await request(limited).get("/api/quizzes/code/ABC234").set("Authorization", "Bearer s")).status;
  expect(status).toBe(429);
  status = 0;
  for (let i = 0; i < 125 && status !== 429; i++)
    status = (await request(limited).post("/api/play/guest/answer").send({})).status;
  expect(status).toBe(429);
});

test("Public quiz list and health do not need a login", async () => {
  jest.mocked(quizzes.listPublicQuizzes).mockResolvedValue([]);
  const list = await request(app).get("/api/quizzes/public");
  expect(list.status).toBe(200);
  expect(list.body).toEqual({ success: true, data: [] });
  expect((await request(app).get("/health")).body).toEqual({ status: "ok" });
  expect(client.auth.getUser).not.toHaveBeenCalled();
});

// The mocks below make Supabase Auth report a failure so that the HTTP handling can be checked.
// They do not tamper with a real JWT.
test("Rejects invalid tokens, deactivated accounts and missing profiles", async () => {
  client.auth.getUser.mockResolvedValueOnce({
    data: { user: null },
    error: { status: 401 },
  });
  expect(
    (await request(app).get("/api/auth/me").set("Authorization", "Bearer bad"))
      .status,
  ).toBe(401);
  profileQuery.maybeSingle.mockResolvedValueOnce({
    data: { ...profile, is_active: false },
    error: null,
  });
  expect(
    (await request(app).get("/api/auth/me").set("Authorization", "Bearer t"))
      .status,
  ).toBe(403);
  profileQuery.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
  expect(
    (await request(app).get("/api/auth/me").set("Authorization", "Bearer t"))
      .status,
  ).toBe(403);
});
test("Tells login problems apart from an authentication server outage", async () => {
  client.auth.getUser.mockResolvedValueOnce({
    data: { user: null },
    error: { status: 503 },
  });
  expect(
    (await request(app).get("/api/auth/me").set("Authorization", "Bearer t"))
      .status,
  ).toBe(503);
  client.auth.getUser.mockResolvedValueOnce({
    data: { user: null },
    error: { name: "AuthRetryableFetchError", status: 0 },
  });
  expect(
    (await request(app).get("/api/auth/me").set("Authorization", "Bearer t"))
      .status,
  ).toBe(503);
});
test("The role comes from the stored profile, never from the request", async () => {
  const result = await request(app)
    .post("/api/quizzes")
    .set("Authorization", "Bearer student-token")
    .send({ userType: "admin", user_type: "admin", role: "teacher" });
  expect(result.status).toBe(403);
  expect(quizzes.createQuiz).not.toHaveBeenCalled();
});
test("Errors use one JSON shape and never leak internal text", async () => {
  const unknown = await request(app).get("/api/nope");
  expect(unknown.status).toBe(404);
  expect(unknown.body.success).toBe(false);
  const broken = await request(app)
    .post("/api/sessions")
    .set("Authorization", "Bearer t")
    .set("Content-Type", "application/json")
    .send("{ not json");
  expect(broken.status).toBe(400);
  expect(broken.body.message).toBe("The request could not be read.");
  as("teacher");
  jest.mocked(quizzes.createQuiz).mockRejectedValueOnce(new Error("secret db detail"));
  const crashed = await request(app)
    .post("/api/quizzes")
    .set("Authorization", "Bearer t")
    .send({});
  expect(crashed.status).toBe(500);
  expect(JSON.stringify(crashed.body)).not.toContain("secret db detail");
});
