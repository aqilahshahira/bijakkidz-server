import Quiz from "../models/quiz.model";
import HttpError from "../utils/httpError";
import { objectBody, textField, uuid } from "../utils/input";
import { MAX_HEARTS, scorecard, simulate } from "./game.engine";
import { getQuizRow, isOfficial } from "./quizzes.service";

async function officialQuiz(id: unknown) {
  const quiz = await getQuizRow(uuid(textField(id, "quizId", true, 64), "Quiz ID"));
  if (!isOfficial(quiz))
    throw new HttpError(401, "Please log in to play this quiz.");
  return quiz;
}

// Guests play official quizzes with 5 hearts that last for that one play-through. Nothing is stored:
// the browser sends the picks so far and the server replays them from the start.
export async function guestStart(body: unknown) {
  const quiz = await officialQuiz(objectBody(body).quizId);
  return {
    quiz: Quiz.fromDatabase(quiz),
    hearts: MAX_HEARTS,
    maxHearts: MAX_HEARTS,
  };
}
export async function guestAnswer(body: unknown) {
  const input = objectBody(body);
  const quiz = await officialQuiz(input.quizId);
  const run = simulate(quiz.questions, input.choices, MAX_HEARTS);
  if (!run.answered) throw new HttpError(400, "Send at least one answer.");
  const last = run.steps[run.answered - 1];
  return {
    correct: last.correct,
    correctIndex: last.correctIndex,
    answered: run.answered,
    total: quiz.questions.length,
    heartsLeft: run.heartsLeft,
    maxHearts: MAX_HEARTS,
    nextHeartAt: null,
    status: run.status,
    // Guests see what they would have earned, but nothing is saved.
    scorecard: run.finished
      ? { ...scorecard(quiz.questions.length, run), saved: false, player: null }
      : null,
  };
}
