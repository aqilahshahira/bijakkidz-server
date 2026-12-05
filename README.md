# BijakKidz server

Express + TypeScript API on top of **Supabase** (Auth + Postgres). Layered like this:

```
server.ts                      starts the app
src/app.ts                     CORS, JSON, routes, error handling
src/routes/*.routes.ts         URL → controller, with the login / role checks
src/middleware/                isAuthenticated, optionalAuth, requireStaff, requireAdmin, rateLimit, errors
src/controllers/               read the request, send the response
src/services/                  rules, validation and database calls
  game.engine.ts               hearts, XP, coins, levels and the scorecard (pure functions, no database)
  sessions.service.ts          saved play sessions for logged-in players
  play.service.ts              stateless play for guests
src/models/quiz.model.ts       turns database rows into the API's quiz shape
src/config/supabase.ts         the Supabase client (secret key) and database error mapping
src/types/, src/utils/         types and small helpers
supabase/schema.sql            tables, triggers, and the role-change and game functions
supabase/seed.sql              optional sample quizzes: 63, one or more for every level, year and subject
scripts/                       db:check, auth:check, change-user-type
tests/                         Jest API + service tests, and the SQL schema run in a local Postgres
```

## Setup

1. Create a project at <https://supabase.com>.
2. **SQL Editor:** run `supabase/schema.sql`, then optionally `supabase/seed.sql`.
   If you already ran the previous version of `schema.sql`, just run the new file again: it upgrades your tables in place and keeps your data.
3. Copy `.env.example` to `.env` and fill in:
   - `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (Project Settings → API; use the **secret** key, never put it in the client)
   - `CLIENT_URL` (where the website runs, comma-separated for several)
4. **Authentication → URL Configuration:** set the Site URL to your client (`http://localhost:3000`) and add
   `http://localhost:3000/**` to Redirect URLs.
5. **Google sign-in:** in Google Cloud Console create an OAuth client (Web application) and add
   `https://<your-project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI. Paste the client ID and
   secret into Supabase → Authentication → Sign In / Providers → Google and switch it on.
   Menu names change now and then; search the dashboard if one is missing.
6. Run it:

```bash
npm install
npm run dev          # http://localhost:4000
npm run db:check     # confirms the tables are reachable
npm run auth:check   # shows whether email and Google sign-in are switched on
```

7. **Make the first admin:** sign up in the client, then
   `npm run change-user-type -- you@example.com admin`. After that, admins promote teachers on the People page.

## Roles

Every new sign-up (email or Google) starts as a **student** and has to fill in a one-time welcome form: name, **student or
teacher**, and (for students) a school level. The form calls `PUT /api/users/onboarding`, which runs the database function
`complete_bijakkidz_onboarding`:

- it works **once** per account (a second try gets `409`), so people cannot switch to teacher later on their own;
- **admin can never be chosen** there, and an existing teacher or admin keeps their role;
- accounts that existed before this version are treated as already done, so they do not see the form.

Only an administrator can make someone an admin, or change a role afterwards (People page, `PUT /api/users/:id/type`, or
`npm run change-user-type -- email admin` for the first admin). The API reads the role from the stored profile, never from the
request. The last active admin can never be demoted or deactivated (enforced in the database).

> Because anyone can pick "teacher" in the form, a teacher is not verified. A teacher's quizzes are still never "official"
> (guests can't play them), but if you want teachers approved by an admin first, change the form to request a role and let the People
> page approve it.

## School levels

| Level | Years | Subjects |
| ----- | ----- | -------- |
| `elementary` | Year 1-6 | Mathematics, Science, English, Social Studies, Art |
| `middle` | Grade 7-9 | Mathematics, Science, English, Social Studies, Art |
| `high` | Grade 10-12 | Mathematics, Physics, Chemistry, Biology, English, History |

A quiz's `level`, `subjectName` and `year` must fit together; the API and a database constraint both check this.

## Who can play what

| Quiz | Guest (no login) | Logged in |
| ---- | ---------------- | --------- |
| Official (made by the BijakKidz team, public) | yes | yes |
| Teacher's quiz, listed under Subjects | no (login) | yes |
| Teacher's quiz by join code | no (login) | yes, with the code |
| Create, edit, delete a quiz | no | teacher (own), admin (any) |

Players never receive `answerIndex`. Only the quiz's owner and admins see answers (for the edit form).
The server shows the right answer for a question only after it has graded the pick.

## Hearts, XP and coins

- **Hearts:** 5 at most. A wrong answer costs 1. One heart comes back every 15 minutes while you are below 5
  (worked out from the clock, so nothing runs in the background). With 0 hearts you cannot start a quiz; the API replies
  `409` with `data.nextHeartAt`. Running out in the middle of a quiz ends it as `failed`.
- **XP:** 10 per correct answer, +20 for finishing the quiz, +30 more for a perfect score. 100 XP per level.
- **Coins:** 5 per correct answer, +10 for finishing, +15 more for a perfect score.
- XP, coins and hearts are stored on the player's profile and changed by one database function
  (`bijakkidz_apply_game_delta`) that locks the row, so two requests cannot overwrite each other.
- **Guests** get 5 hearts for one play-through only. Nothing is saved, and the scorecard shows what they *would* have earned.
- Every finished (or failed) session adds a row to `attempts` (XP, coins, hearts lost, status).

All amounts live in `src/services/game.engine.ts` (and the 15-minute interval is also in the SQL function).

## Teacher results

For each of their own quizzes, a teacher (or an admin) can open **Results** and see:

- **How students answered:** for every question, how many students picked A, B, C and D (with percentages), and which answer is correct.
- **Ranking:** students ordered by correct answers on that quiz. Students with the same score share a rank.

The scores come from that one quiz only. A student's practice on other quizzes, including other teachers' quizzes, never changes it.
Each student counts once, with their best finished try (the number of tries is shown), and the owner's own tries are left out.
If the teacher edits the questions, earlier tries are left out (they answered different questions) and the page says how many.
Edits that don't touch the questions (title, level, listing) don't reset anything. Results read at most the first 1000 tries per quiz.

## API

Responses look like `{ success, message?, data }`; errors are `{ success: false, message }` (some errors also carry `data`).
Send `Authorization: Bearer <Supabase access token>` when logged in.

| Method | Path | Who |
| ------ | ---- | --- |
| GET | `/health` | anyone |
| GET | `/api/auth/providers` | anyone (which login methods are on) |
| GET | `/api/auth/me` | logged in. Includes `stats`: hearts, coins, XP, level |
| GET | `/api/quizzes/public` | anyone. Summaries only (`questionCount`, no questions, no codes) |
| GET | `/api/quizzes/code/:code` | logged in (rate limited: 30 per minute per IP) |
| GET | `/api/quizzes/:id?code=` | guests: official quizzes only (else `401`). Logged in: public, own, or with the code |
| GET | `/api/quizzes/mine` | teacher, admin (admins get all quizzes) |
| POST, PUT, DELETE | `/api/quizzes`, `/api/quizzes/:id` | teacher (own quizzes), admin (any). Body has `level`, `subjectName`, `year` |
| GET | `/api/quizzes/:id/results` | the quiz's owner or an admin. Answer counts per question (how many chose A, B, C, D) and a ranking of students |
| POST | `/api/sessions` | logged in. `{ quizId, code? }` starts a play session (needs 1+ hearts) |
| POST | `/api/sessions/:id/answer` | logged in. `{ questionId, choice }`; returns `correct`, `correctIndex`, `heartsLeft`, `status` and, at the end, the `scorecard` |
| POST | `/api/play/guest/start`, `/api/play/guest/answer` | anyone. Official quizzes. `{ quizId, choices[] }` replays the picks so far (rate limited: 120 per minute per IP) |
| GET | `/api/attempts/mine` | logged in (history) |
| PUT | `/api/users/onboarding` | logged in, once. `{ name, userType: "student" | "teacher", schoolLevel? }` |
| GET, PUT, DELETE | `/api/users/profile`, `/api/users/account` | logged in |
| GET | `/api/users/all` | admin |
| PUT | `/api/users/:userId/type` | admin. `{ userType: "student" | "teacher" | "admin" }` |

## Tests

```bash
npm test         # Jest (routes, services, the game engine, play sessions on an in-memory Supabase) and then the SQL schema in a local Postgres (PGlite)
npm run typecheck
npm run build && npm start
```

These do not call a real Supabase project, so try the app against your own project once as well.

## Known limits and before going live

- A player who replays a quiz earns XP and coins again each time (the hearts limit slows this down, but it does not stop it).
  If that matters, give a repeat-play rate or pay out only on a quiz's first completion.
- If the server fails between recording an answer and updating the hearts, that answer costs no heart (it errs in the
  player's favour). Starting a new quiz closes the unfinished one; hearts already lost stay lost.
- The rate limiter is in memory and per server process. With several instances, use a shared store (for example Redis).
- Guests can brute-force answers by replaying with different picks. Nothing is saved for guests, so there is nothing to gain.
- Google sign-in was not tested against a real Google or Supabase project here; try it once on your own project.
- Deploy behind HTTPS (and set `trust proxy` if your host sits behind a proxy, so the limiter sees real IPs) and set `CLIENT_URL` to your real site.
