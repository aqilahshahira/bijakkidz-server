export const LEVELS = ["elementary", "middle", "high"] as const;
export type Level = (typeof LEVELS)[number];

// Elementary school is Year 1-6, middle school is Grade 7-9, high school is Grade 10-12. Each level has its own subjects.
export const SUBJECTS_BY_LEVEL: Record<Level, readonly string[]> = {
  elementary: ["Mathematics", "Science", "English", "Social Studies", "Art"],
  middle: ["Mathematics", "Science", "English", "Social Studies", "Art"],
  high: ["Mathematics", "Physics", "Chemistry", "Biology", "English", "History"],
};
export const YEARS_BY_LEVEL: Record<Level, { min: number; max: number }> = {
  elementary: { min: 1, max: 6 },
  middle: { min: 7, max: 9 },
  high: { min: 10, max: 12 },
};

export interface QuizQuestion {
  id: string;
  text: string;
  choices: string[];
  answerIndex: number;
}
// What a player receives: the answer is never sent until the server has graded a pick.
export type PlayQuestion = Omit<QuizQuestion, "answerIndex">;

export interface QuizData {
  id: string;
  code: string;
  title: string;
  level: Level;
  subjectName: string;
  year: number;
  isPublic: boolean;
  official: boolean; // made by the BijakKidz team: anyone can play it without logging in
  questionCount: number;
  questions: QuizQuestion[] | PlayQuestion[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}
