import { heartsNow, HEART_REGEN_MS, levelInfo, scorecard, simulate } from "../src/services/game.engine";

const quiz = [1, 2, 0, 3].map((answerIndex) => ({ answerIndex })); // 4 questions
const t0 = Date.parse("2026-03-01T10:00:00Z");

describe("hearts over time", () => {
  test("a full heart bar has no countdown", () => {
    expect(heartsNow(5, "2026-03-01T10:00:00Z", t0)).toEqual({ hearts: 5, nextHeartAt: null });
  });
  test("one heart comes back every 15 minutes", () => {
    expect(heartsNow(2, new Date(t0).toISOString(), t0 + 14 * 60_000)).toMatchObject({ hearts: 2 });
    expect(heartsNow(2, new Date(t0).toISOString(), t0 + 15 * 60_000)).toMatchObject({ hearts: 3 });
    expect(heartsNow(0, new Date(t0).toISOString(), t0 + 31 * 60_000)).toMatchObject({ hearts: 2 });
  });
  test("tells you when the next heart arrives, and caps at 5", () => {
    expect(heartsNow(0, new Date(t0).toISOString(), t0 + 5 * 60_000).nextHeartAt).toBe(new Date(t0 + HEART_REGEN_MS).toISOString());
    expect(heartsNow(0, new Date(t0).toISOString(), t0 + 20 * 60_000).nextHeartAt).toBe(new Date(t0 + 2 * HEART_REGEN_MS).toISOString());
    expect(heartsNow(3, new Date(t0).toISOString(), t0 + 24 * 3600_000)).toEqual({ hearts: 5, nextHeartAt: null });
  });
});

describe("levels", () => {
  test("every 100 XP is a new level", () => {
    expect(levelInfo(0)).toMatchObject({ level: 1, xpIntoLevel: 0, xpToNextLevel: 100 });
    expect(levelInfo(99)).toMatchObject({ level: 1, xpToNextLevel: 1 });
    expect(levelInfo(250)).toMatchObject({ level: 3, xpIntoLevel: 50, xpToNextLevel: 50 });
  });
});

describe("a play-through", () => {
  test("a perfect run completes with every bonus", () => {
    const run = simulate(quiz, [1, 2, 0, 3]);
    expect(run).toMatchObject({ correct: 4, heartsLost: 0, heartsLeft: 5, finished: true, status: "completed" });
    const card = scorecard(4, run);
    expect(card).toMatchObject({ accuracy: 100, xpEarned: 40 + 20 + 30, coinsEarned: 20 + 10 + 15 });
    expect(card.breakdown.map((b) => b.label)).toEqual(["4 correct answers", "Finished the quiz", "Perfect score"]);
  });
  test("each wrong answer costs one heart", () => {
    const run = simulate(quiz, [0, 2, 3]);
    expect(run).toMatchObject({ correct: 1, heartsLost: 2, heartsLeft: 3, finished: false, status: "active" });
    expect(run.steps.map((s) => s.correct)).toEqual([false, true, false]);
  });
  test("finishing with mistakes earns the finish bonus but not the perfect bonus", () => {
    const card = scorecard(4, simulate(quiz, [1, 0, 0, 3]));
    expect(card).toMatchObject({ status: "completed", correct: 3, heartsLost: 1, xpEarned: 30 + 20, coinsEarned: 15 + 10, accuracy: 75 });
  });
  test("running out of hearts ends the quiz as failed, with no bonuses", () => {
    const run = simulate(quiz, [1, 0, 1], 2); // starts with 2 hearts
    expect(run).toMatchObject({ correct: 1, heartsLeft: 0, finished: true, status: "failed", answered: 3 });
    expect(scorecard(4, run)).toMatchObject({ status: "failed", xpEarned: 10, coinsEarned: 5, accuracy: 25, heartsLost: 2 });
  });
  test("losing the last heart on the very last question still counts as completed", () => {
    expect(simulate(quiz, [1, 2, 0, 0], 1)).toMatchObject({ status: "completed", heartsLeft: 0, finished: true });
    expect(simulate(quiz, [1, 2, 3], 1)).toMatchObject({ status: "failed", answered: 3 });
  });
  test("refuses answers after the end and choices that are not 0-3", () => {
    expect(() => simulate(quiz, [1, 2, 0, 3, 0])).toThrow(expect.objectContaining({ statusCode: 409 }));
    expect(() => simulate(quiz, [1, 0, 0], 1)).toThrow(expect.objectContaining({ statusCode: 409 }));
    for (const bad of [[4], [-1], [1.5], ["1"], "1", null])
      expect(() => simulate(quiz, bad)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});
