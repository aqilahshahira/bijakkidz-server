import type { QuizRow } from "../types/database.types";
import type { QuizData } from "../types/quiz.types";

export interface QuizView {
  showCode?: boolean; // owners and admins only
  showAnswers?: boolean; // owners and admins only (needed by the edit form)
  showQuestions?: boolean; // false for list pages
}

export default class Quiz implements QuizData {
  id: string;
  code: string;
  title: string;
  level: QuizData["level"];
  subjectName: string;
  year: number;
  isPublic: boolean;
  official: boolean;
  questionCount: number;
  questions: QuizData["questions"];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;

  constructor(data: QuizData) {
    this.id = data.id;
    this.code = data.code;
    this.title = data.title;
    this.level = data.level;
    this.subjectName = data.subjectName;
    this.year = data.year;
    this.isPublic = data.isPublic;
    this.official = data.official;
    this.questionCount = data.questionCount;
    this.questions = data.questions;
    this.createdBy = data.createdBy;
    this.createdByName = data.createdByName;
    this.createdAt = data.createdAt;
    this.updatedAt = data.updatedAt;
  }

  static fromDatabase(row: QuizRow, view: QuizView = {}): Quiz {
    const { showCode = false, showAnswers = false, showQuestions = true } = view;
    const questions = !showQuestions
      ? []
      : showAnswers
        ? row.questions.map((q) => ({ ...q, choices: [...q.choices] }))
        : row.questions.map((q) => ({ id: q.id, text: q.text, choices: [...q.choices] }));
    return new Quiz({
      id: row.id,
      code: showCode ? row.code : "",
      title: row.title,
      level: row.level,
      subjectName: row.subject_name,
      year: row.year,
      isPublic: row.is_public,
      official: row.created_by === null && row.is_public,
      questionCount: row.questions.length,
      questions,
      createdBy: row.created_by ?? "",
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }
}
