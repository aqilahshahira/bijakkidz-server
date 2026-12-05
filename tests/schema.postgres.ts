import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { test, before, beforeEach, after } from "node:test";

const schema = readFileSync(path.join(__dirname, "../supabase/schema.sql"), "utf8");
const seed = readFileSync(path.join(__dirname, "../supabase/seed.sql"), "utf8");

const adminId = "11111111-1111-4111-8111-111111111111";
const teacherId = "22222222-2222-4222-8222-222222222222";
const studentId = "33333333-3333-4333-8333-333333333333";

// Supabase provides these roles and the auth schema; they are recreated here so the schema can run on its own.
const authBootstrap = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb,
    raw_app_meta_data jsonb
  );
`;

let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(authBootstrap);
  await db.exec(schema);
});
beforeEach(async () => {
  await db.exec("reset role;");
  await db.exec("truncate auth.users, public.profiles, public.quizzes, public.attempts, public.quiz_sessions restart identity cascade;");
  await db.query(
    `insert into auth.users values
      ($1, 'admin@example.test', '{"name":"Admin"}', '{"provider":"email"}'),
      ($2, 'teacher@example.test', '{"name":"Teacher","user_type":"admin"}', '{"provider":"email"}'),
      ($3, 'student@example.test', '{"full_name":"Student","avatar_url":"http://x/a.png"}', '{"provider":"google"}')`,
    [adminId, teacherId, studentId],
  );
  await db.query("update public.profiles set user_type = 'admin' where id = $1", [adminId]);
  await db.query("update public.profiles set user_type = 'teacher' where id = $1", [teacherId]);
});
after(async () => {
  await db?.close();
});

const questions = JSON.stringify([
  { id: "q1", text: "Q?", choices: ["a", "b", "c", "d"], answerIndex: 1 },
]);
const insertQuiz = (code = "ABC234") =>
  db.query<{ id: string }>(
    `insert into public.quizzes (code, title, subject_name, year, questions, created_by)
     values ($1, 'Quiz', 'Science', 2, $2, $3) returning *`,
    [code, questions, teacherId],
  );

test("every sign-up becomes a student, whatever the metadata says", async () => {
  const { rows } = await db.query<{ id: string; name: string; user_type: string; provider: string; avatar: string }>(
    "select id, name, user_type, provider, avatar from public.profiles order by email",
  );
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  // 'user_type: admin' in the sign-up metadata was ignored; only the explicit promotions above took effect.
  assert.equal(byId[studentId].user_type, "student");
  assert.equal(byId[studentId].name, "Student");
  assert.equal(byId[studentId].provider, "google");
  assert.equal(byId[studentId].avatar, "http://x/a.png");
  await db.query("insert into auth.users values ('44444444-4444-4444-8444-444444444444','sneaky@example.test','{\"user_type\":\"admin\",\"role\":\"admin\"}','{}')");
  const sneaky = await db.query<{ user_type: string }>("select user_type from public.profiles where email = 'sneaky@example.test'");
  assert.equal(sneaky.rows[0].user_type, "student");
});

test("the last active administrator cannot be demoted or deactivated", async () => {
  await assert.rejects(db.query("select * from public.set_bijakkidz_user_type($1, 'student')", [adminId]), /LAST_ADMIN/);
  await assert.rejects(db.query("select public.deactivate_bijakkidz_account($1)", [adminId]), /LAST_ADMIN/);
  await db.query("select * from public.set_bijakkidz_user_type($1, 'admin')", [teacherId]);
  const demoted = await db.query<{ user_type: string }>("select * from public.set_bijakkidz_user_type($1, 'teacher')", [adminId]);
  assert.equal(demoted.rows[0].user_type, "teacher");
});

test("roles are validated and inactive or missing people are refused", async () => {
  await assert.rejects(db.query("select * from public.set_bijakkidz_user_type($1, 'owner')", [studentId]), /INVALID_USER_TYPE/);
  await assert.rejects(db.query("select * from public.set_bijakkidz_user_type('99999999-9999-4999-8999-999999999999', 'teacher')"), /USER_NOT_FOUND/);
  await db.query("select public.deactivate_bijakkidz_account($1)", [studentId]);
  await assert.rejects(db.query("select * from public.set_bijakkidz_user_type($1, 'teacher')", [studentId]), /INACTIVE_USER/);
});

test("quiz rules: codes are unique and six characters, questions must be a list", async () => {
  await insertQuiz("ABC234");
  await assert.rejects(insertQuiz("ABC234"), /duplicate key|unique/i);
  await assert.rejects(insertQuiz("SHORT"), /bijakkidz_quiz_values/);
  await assert.rejects(db.query("insert into public.quizzes (code,title,subject_name,year,questions) values ('ZZZ234','Q','Science',1,'[]')"), /bijakkidz_quiz_values/);
  await assert.rejects(db.query("insert into public.quizzes (code,title,subject_name,year,questions) values ('ZZZ235','Q','Science',9,$1)", [questions]), /check/i);
  await assert.rejects(db.query("insert into public.quizzes (code,title,subject_name,year,questions) values ('ZZZ236','Q','Cooking',1,$1)", [questions]), /check/i);
});

test("levels: elementary is Year 1-6, middle school Grade 7-9, high school Grade 10-12, each with its own subjects", async () => {
  const add = (level: string, subject: string, year: number, code: string) =>
    db.query("insert into public.quizzes (code,title,level,subject_name,year,questions) values ($1,'Q',$2,$3,$4,$5)", [code, level, subject, year, questions]);
  await add("elementary", "Art", 6, "EL2345");
  await add("high", "Physics", 10, "HI2345");
  await add("high", "History", 12, "HI2346");
  await add("middle", "Science", 7, "MI2345");
  await add("middle", "Art", 9, "MI2346");
  await assert.rejects(add("middle", "Science", 6, "BAD240"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("middle", "Science", 10, "BAD241"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("middle", "Physics", 8, "BAD242"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("elementary", "Science", 7, "BAD243"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("high", "Physics", 9, "BAD234"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("high", "Physics", 13, "BAD235"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("high", "Art", 11, "BAD236"), /bijakkidz_quiz_level_values/); // an elementary subject
  await assert.rejects(add("elementary", "Chemistry", 3, "BAD237"), /bijakkidz_quiz_level_values/); // a high school subject
  await assert.rejects(add("elementary", "Art", 10, "BAD238"), /bijakkidz_quiz_level_values/);
  await assert.rejects(add("college", "Art", 1, "BAD239"), /check/i);
});

const player = async () => (await db.query<{ hearts: number; coins: number; xp: number }>("select hearts, coins, xp from public.profiles where id=$1", [studentId])).rows[0];
const delta = (lost: number, coins: number, xp: number) =>
  db.query<{ hearts: number; coins: number; xp: number; hearts_updated_at: string }>("select * from public.bijakkidz_apply_game_delta($1,$2,$3,$4)", [studentId, lost, coins, xp]);

test("new sign-ups must fill in the welcome form; they choose student or teacher, once, never admin", async () => {
  const flag = async () => (await db.query<{ onboarded: boolean }>("select onboarded from public.profiles where id=$1", [studentId])).rows[0].onboarded;
  assert.equal(await flag(), false); // the sign-up trigger sets this
  const submit = (name: string, type: string, level: string | null) =>
    db.query<{ user_type: string; name: string; school_level: string | null; onboarded: boolean }>("select * from public.complete_bijakkidz_onboarding($1,$2,$3,$4)", [studentId, name, type, level]);
  await assert.rejects(submit("Sam", "admin", null), /INVALID_USER_TYPE/);
  await assert.rejects(submit("Sam", "owner", null), /INVALID_USER_TYPE/);
  await assert.rejects(submit("Sam", "student", "college"), /check/i);
  assert.equal(await flag(), false); // nothing changed by the failed tries
  const done = (await submit("  Ms Rina ", "teacher", "middle")).rows[0];
  assert.deepEqual({ type: done.user_type, name: done.name, level: done.school_level, onboarded: done.onboarded }, { type: "teacher", name: "Ms Rina", level: "middle", onboarded: true });
  await assert.rejects(submit("Sam", "student", null), /ALREADY_ONBOARDED/); // cannot switch afterwards
  await assert.rejects(db.query("select * from public.complete_bijakkidz_onboarding('99999999-9999-4999-8999-999999999999','Sam','student',null)"), /USER_NOT_FOUND/);
});

test("an admin who fills in the form keeps the admin role", async () => {
  await db.query("update public.profiles set user_type='admin' where id=$1", [studentId]);
  const r = (await db.query<{ user_type: string }>("select * from public.complete_bijakkidz_onboarding($1,'Boss','student','high')", [studentId])).rows[0];
  assert.equal(r.user_type, "admin");
});

test("a new player has 5 hearts, 0 coins and 0 XP", async () => {
  assert.deepEqual(await player(), { hearts: 5, coins: 0, xp: 0 });
});

test("hearts, coins and XP change together, hearts stop at 0, and coins/XP add up", async () => {
  await delta(1, 5, 10);
  await delta(2, 10, 20);
  assert.deepEqual(await player(), { hearts: 2, coins: 15, xp: 30 });
  const empty = await delta(5, 0, 0);
  assert.equal(empty.rows[0].hearts, 0); // never below zero
  const rewards = await delta(0, 15, 50);
  assert.deepEqual({ hearts: rewards.rows[0].hearts, coins: rewards.rows[0].coins, xp: rewards.rows[0].xp }, { hearts: 0, coins: 30, xp: 80 });
});

test("one heart comes back every 15 minutes, up to 5", async () => {
  await db.query("update public.profiles set hearts=0, hearts_updated_at=now()-interval '31 minutes' where id=$1", [studentId]);
  assert.equal((await delta(0, 0, 0)).rows[0].hearts, 2); // 31 minutes = 2 hearts, 1 minute into the next
  await db.query("update public.profiles set hearts=2, hearts_updated_at=now()-interval '14 minutes' where id=$1", [studentId]);
  assert.equal((await delta(0, 0, 0)).rows[0].hearts, 2);
  await db.query("update public.profiles set hearts=2, hearts_updated_at=now()-interval '3 hours' where id=$1", [studentId]);
  assert.equal((await delta(0, 0, 0)).rows[0].hearts, 5);
  // Losing a heart from a full bar starts the countdown now; a loss when already below full keeps the old countdown.
  await db.query("update public.profiles set hearts=5, hearts_updated_at=now()-interval '2 days' where id=$1", [studentId]);
  const first = await delta(1, 0, 0);
  assert.equal(first.rows[0].hearts, 4);
  assert.ok(Date.now() - new Date(first.rows[0].hearts_updated_at).getTime() < 60_000);
  await db.query("update public.profiles set hearts=3, hearts_updated_at=now()-interval '10 minutes' where id=$1", [studentId]);
  const second = await delta(1, 0, 0);
  assert.equal(second.rows[0].hearts, 2);
  assert.ok(Date.now() - new Date(second.rows[0].hearts_updated_at).getTime() > 9 * 60_000);
});

test("game values are validated, and the table rejects impossible numbers", async () => {
  await assert.rejects(delta(-1, 0, 0), /INVALID_GAME_DELTA/);
  await assert.rejects(delta(0, -5, 0), /INVALID_GAME_DELTA/);
  await assert.rejects(delta(6, 0, 0), /INVALID_GAME_DELTA/);
  await assert.rejects(db.query("select * from public.bijakkidz_apply_game_delta('99999999-9999-4999-8999-999999999999',0,0,0)"), /USER_NOT_FOUND/);
  await assert.rejects(db.query("update public.profiles set hearts=6 where id=$1", [studentId]), /check/i);
  await assert.rejects(db.query("update public.profiles set xp=-1 where id=$1", [studentId]), /check/i);
});

test("play sessions: one per play-through, answers must be a list, and they go with the quiz", async () => {
  const { rows } = await insertQuiz("SES234");
  const add = (answers: string, correct: number, status = "active") =>
    db.query("insert into public.quiz_sessions (quiz_id,user_id,answers,correct,hearts_start,hearts_left,status) values ($1,$2,$3,$4,5,5,$5)", [rows[0].id, studentId, answers, correct, status]);
  await add("[1,2]", 1);
  await assert.rejects(add("[1]", 2), /bijakkidz_session_values/); // more correct than answered
  await assert.rejects(add('{"a":1}', 0), /bijakkidz_session_values/);
  await assert.rejects(add("[]", 0, "cheating"), /check/i);
  await assert.rejects(db.query("insert into public.quiz_sessions (quiz_id,user_id,hearts_start,hearts_left) values ($1,$2,0,0)", [rows[0].id, studentId]), /check/i); // cannot start with no hearts
  await db.query("delete from public.quizzes where id=$1", [rows[0].id]);
  assert.equal((await db.query("select * from public.quiz_sessions")).rows.length, 0);
});

test("attempts record XP, coins, hearts lost and how the session ended", async () => {
  const { rows } = await insertQuiz("ATT234");
  await db.query("insert into public.attempts (quiz_id,quiz_title,level,subject_name,year,user_id,correct,total,points,coins,hearts_lost,status) values ($1,'Quiz','high','Physics',11,$2,2,3,50,25,1,'completed')", [rows[0].id, studentId]);
  const r = (await db.query("select level,coins,hearts_lost,status from public.attempts")).rows[0];
  assert.deepEqual(r, { level: "high", coins: 25, hearts_lost: 1, status: "completed" });
  await assert.rejects(db.query("insert into public.attempts (quiz_id,quiz_title,subject_name,year,user_id,correct,total,points,status) values ($1,'Q','Art',1,$2,1,1,1,'active')", [rows[0].id, studentId]), /check/i);
});

test("a database created by the previous version is upgraded in place", async () => {
  const old = new PGlite();
  await old.exec(authBootstrap);
  // The previous schema, as shipped before levels and hearts existed.
  await old.exec(`
    create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, email text not null default '', name text not null, avatar text not null default '', provider text not null default 'email', user_type text not null default 'student' check (user_type in ('student','teacher','admin')), is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table public.quizzes (id uuid primary key default gen_random_uuid(), code text not null unique, title text not null, subject_name text not null check (subject_name in ('Mathematics','Science','English','Social Studies','Art')), year integer not null check (year between 1 and 6), is_public boolean not null default false, questions jsonb not null, created_by uuid references public.profiles(id) on delete cascade, created_by_name text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table public.attempts (id uuid primary key default gen_random_uuid(), quiz_id uuid not null, quiz_title text not null, subject_name text not null, year integer not null, user_id uuid not null references public.profiles(id) on delete cascade, correct integer not null, total integer not null, points integer not null, taken_at timestamptz not null default now());
    insert into auth.users values ('${studentId}','s@example.test','{"name":"Sam"}','{}');
    insert into public.profiles (id,name) values ('${studentId}','Sam');
    insert into public.quizzes (code,title,subject_name,year,questions) values ('OLD234','Old quiz','Science',3,'[{"id":"a","text":"Q","choices":["1","2","3","4"],"answerIndex":0}]');
    insert into public.attempts (quiz_id,quiz_title,subject_name,year,user_id,correct,total,points) select id,title,subject_name,year,'${studentId}',1,1,10 from public.quizzes;
  `);
  await old.exec(schema);
  const p = (await old.query<{ hearts: number; coins: number; xp: number }>("select hearts,coins,xp from public.profiles")).rows[0];
  assert.deepEqual(p, { hearts: 5, coins: 0, xp: 0 });
  const upgraded = await old.query<{ ok: boolean }>("select questions_updated_at is not null as ok from public.quizzes");
  assert.equal(upgraded.rows[0].ok, true); // old quizzes get a questions_updated_at, so their results can be counted
  assert.equal((await old.query<{ onboarded: boolean }>("select onboarded from public.profiles")).rows[0].onboarded, true); // existing accounts skip the welcome form
  await old.query("insert into auth.users values ('77777777-7777-4777-8777-777777777777','new@example.test','{\"name\":\"New\"}','{}')");
  assert.equal((await old.query<{ onboarded: boolean }>("select onboarded from public.profiles where email='new@example.test'")).rows[0].onboarded, false);
  assert.equal((await old.query<{ level: string }>("select level from public.quizzes")).rows[0].level, "elementary");
  assert.deepEqual((await old.query("select level,coins,hearts_lost,status,points from public.attempts")).rows[0], { level: "elementary", coins: 0, hearts_lost: 0, status: "completed", points: 10 });
  await old.exec(schema); // and it can run again
  await old.query("insert into public.quizzes (code,title,level,subject_name,year,questions) values ('NEW234','New','high','Biology',10,$1)", [questions]);
  await old.query("insert into public.quizzes (code,title,level,subject_name,year,questions) values ('NEW235','New','middle','Science',8,$1)", [questions]);
  await old.close();
});

test("deleting a teacher removes their quizzes, but a deleted quiz keeps students' attempts", async () => {
  const { rows } = await insertQuiz("ABC234");
  await db.query(
    "insert into public.attempts (quiz_id, quiz_title, subject_name, year, user_id, correct, total, points) values ($1,'Quiz','Science',2,$2,1,1,10)",
    [rows[0].id, studentId],
  );
  await db.query("delete from public.quizzes where id = $1", [rows[0].id]);
  assert.equal((await db.query("select * from public.attempts")).rows.length, 1);
  await assert.rejects(
    db.query("insert into public.attempts (quiz_id, quiz_title, subject_name, year, user_id, correct, total, points) values ($1,'Q','Art',1,$2,5,1,50)", [rows[0].id, studentId]),
    /bijakkidz_attempt_values/,
  );
  await insertQuiz("DEF234");
  await db.query("delete from auth.users where id = $1", [teacherId]);
  assert.equal((await db.query("select * from public.quizzes")).rows.length, 0);
});

test("the browser roles (anon, authenticated) cannot touch any table or function", async () => {
  await insertQuiz();
  for (const role of ["anon", "authenticated"]) {
    for (const table of ["profiles", "quizzes", "attempts", "quiz_sessions"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query(`select * from public.${table}`), /permission denied/, `${role} read ${table}`);
      await db.exec("reset role");
    }
    await db.exec(`set role ${role}`);
    await assert.rejects(db.query("select * from public.set_bijakkidz_user_type($1,'admin')", [studentId]), /permission denied/);
    await assert.rejects(db.query("update public.profiles set user_type='admin'"), /permission denied/);
    await assert.rejects(db.query("select * from public.bijakkidz_apply_game_delta($1,0,9999,9999)", [studentId]), /permission denied/);
    await db.exec("reset role");
  }
});

test("the API's service_role can read and write", async () => {
  await db.exec("set role service_role");
  const result = await db.query("select * from public.set_bijakkidz_user_type($1,'teacher')", [studentId]);
  assert.equal(result.rows.length, 1);
  await insertQuiz();
  assert.equal((await db.query("select * from public.quizzes")).rows.length, 1);
});

test("running the schema twice is safe and keeps data", async () => {
  await insertQuiz();
  await db.exec(schema);
  assert.equal((await db.query("select * from public.quizzes")).rows.length, 1);
  assert.equal((await db.query("select * from public.profiles")).rows.length, 3);
});

test("seed adds public sample quizzes once, and every level, year and subject has at least one", async () => {
  await db.exec(seed);
  await db.exec(seed);
  const { rows } = await db.query<{ level: string; year: number; subject_name: string; created_by: string | null; is_public: boolean; n: number }>(
    "select level, year, subject_name, created_by, is_public, jsonb_array_length(questions) as n from public.quizzes",
  );
  assert.equal(rows.length, 63); // 30 elementary + 15 middle + 18 high school, one quiz each
  assert.ok(rows.every((r) => r.created_by === null && r.is_public && r.n >= 3));
  const have = new Set(rows.map((r) => `${r.level}|${r.year}|${r.subject_name}`));
  const levels: Record<string, [number[], string[]]> = {
    elementary: [[1, 2, 3, 4, 5, 6], ["Mathematics", "Science", "English", "Social Studies", "Art"]],
    middle: [[7, 8, 9], ["Mathematics", "Science", "English", "Social Studies", "Art"]],
    high: [[10, 11, 12], ["Mathematics", "Physics", "Chemistry", "Biology", "English", "History"]],
  };
  for (const [level, [years, subjects]] of Object.entries(levels))
    for (const year of years)
      for (const subject of subjects) assert.ok(have.has(`${level}|${year}|${subject}`), `missing ${level} ${year} ${subject}`);
  // Every sample question is well formed: four different answers and a valid right answer.
  const all = await db.query<{ questions: { text: string; choices: string[]; answerIndex: number }[] }>("select questions from public.quizzes");
  for (const { questions } of all.rows)
    for (const q of questions) {
      assert.equal(new Set(q.choices).size, 4, q.text);
      assert.ok(q.answerIndex >= 0 && q.answerIndex <= 3, q.text);
    }
});
