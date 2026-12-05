// Pure game rules: hearts, rewards, levels and the scorecard. No database or network in here,
// so the same rules run for guests (stateless) and for logged-in players (saved sessions).
import HttpError from "../utils/httpError";

export const MAX_HEARTS = 5;
export const HEART_REGEN_MS = 15 * 60 * 1000; // one heart every 15 minutes (the SQL function uses the same 900 seconds)
export const XP_PER_CORRECT = 10;
export const COINS_PER_CORRECT = 5;
export const COMPLETE_BONUS = { xp: 20, coins: 10 }; // answered every question before running out of hearts
export const PERFECT_BONUS = { xp: 30, coins: 15 }; // and got every question right
export const XP_PER_LEVEL = 100;

export type SessionStatus = "completed" | "failed";

export function heartsNow(hearts: number, updatedAt: string | Date, now = Date.now()) {
  if (hearts >= MAX_HEARTS) return { hearts: MAX_HEARTS, nextHeartAt: null as string | null };
  const since = new Date(updatedAt).getTime();
  const regen = Math.max(0, Math.floor((now - since) / HEART_REGEN_MS));
  const current = Math.min(MAX_HEARTS, hearts + regen);
  if (current >= MAX_HEARTS) return { hearts: MAX_HEARTS, nextHeartAt: null as string | null };
  return {
    hearts: current,
    nextHeartAt: new Date(since + (regen + 1) * HEART_REGEN_MS).toISOString(),
  };
}

export function levelInfo(xp: number) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const into = xp % XP_PER_LEVEL;
  return { level, xpIntoLevel: into, xpToNextLevel: XP_PER_LEVEL - into, xpPerLevel: XP_PER_LEVEL };
}

export interface Step {
  correct: boolean;
  correctIndex: number;
}
export interface Run {
  steps: Step[];
  answered: number;
  correct: number;
  heartsLost: number;
  heartsLeft: number;
  finished: boolean;
  status: SessionStatus | "active";
}

// Replays the picks from the start, so the result never depends on anything the browser claims.
export function simulate(
  questions: { answerIndex: number }[],
  choices: unknown,
  startHearts = MAX_HEARTS,
): Run {
  if (!Array.isArray(choices) || choices.some((c) => !Number.isInteger(c) || c < 0 || c > 3))
    throw new HttpError(400, "Answers must be a list of choices from 0 to 3.");
  const steps: Step[] = [];
  let hearts = startHearts;
  for (const choice of choices as number[]) {
    if (hearts <= 0 || steps.length >= questions.length)
      throw new HttpError(409, "This quiz is already finished.");
    const correctIndex = questions[steps.length].answerIndex;
    const correct = choice === correctIndex;
    if (!correct) hearts -= 1;
    steps.push({ correct, correctIndex });
  }
  const answered = steps.length;
  const correct = steps.filter((s) => s.correct).length;
  const allDone = answered === questions.length;
  const finished = allDone || hearts <= 0;
  return {
    steps,
    answered,
    correct,
    heartsLost: startHearts - hearts,
    heartsLeft: hearts,
    finished,
    status: !finished ? "active" : allDone ? "completed" : "failed",
  };
}

export interface Scorecard {
  status: SessionStatus;
  total: number;
  answered: number;
  correct: number;
  accuracy: number; // % of all questions answered correctly
  heartsLost: number;
  heartsLeft: number;
  xpEarned: number;
  coinsEarned: number;
  breakdown: { label: string; xp: number; coins: number }[];
}

export function scorecard(total: number, run: Run): Scorecard {
  if (!run.finished) throw new Error("scorecard() needs a finished run");
  const status = run.status as SessionStatus;
  const breakdown = [
    {
      label: `${run.correct} correct answer${run.correct === 1 ? "" : "s"}`,
      xp: run.correct * XP_PER_CORRECT,
      coins: run.correct * COINS_PER_CORRECT,
    },
  ];
  if (status === "completed")
    breakdown.push({ label: "Finished the quiz", ...COMPLETE_BONUS });
  if (status === "completed" && run.correct === total)
    breakdown.push({ label: "Perfect score", ...PERFECT_BONUS });
  return {
    status,
    total,
    answered: run.answered,
    correct: run.correct,
    accuracy: total ? Math.round((run.correct / total) * 100) : 0,
    heartsLost: run.heartsLost,
    heartsLeft: run.heartsLeft,
    xpEarned: breakdown.reduce((n, b) => n + b.xp, 0),
    coinsEarned: breakdown.reduce((n, b) => n + b.coins, 0),
    breakdown,
  };
}
