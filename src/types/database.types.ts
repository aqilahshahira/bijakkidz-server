import type { Level, QuizQuestion } from "./quiz.types";

export type UserType = "student" | "teacher" | "admin";

export type ProfileRow = {
  id: string;
  email: string;
  name: string;
  avatar: string;
  provider: string;
  user_type: UserType;
  is_active: boolean;
  onboarded: boolean;
  school_level: Level | null;
  hearts: number;
  hearts_updated_at: string;
  coins: number;
  xp: number;
  created_at: string;
  updated_at: string;
};
export type QuizRow = {
  id: string;
  code: string;
  title: string;
  level: Level;
  subject_name: string;
  year: number;
  is_public: boolean;
  questions: QuizQuestion[];
  questions_updated_at: string;
  created_by: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};
export type QuizInsert = Pick<
  QuizRow,
  "code" | "title" | "level" | "subject_name" | "year" | "questions"
> &
  Partial<
    Omit<
      QuizRow,
      "id" | "code" | "title" | "level" | "subject_name" | "year" | "questions"
    >
  >;
export type AttemptRow = {
  id: string;
  quiz_id: string;
  quiz_title: string;
  subject_name: string;
  year: number;
  user_id: string;
  correct: number;
  total: number;
  points: number;
  level: Level;
  coins: number;
  hearts_lost: number;
  status: "completed" | "failed";
  taken_at: string;
};
export type SessionRow = {
  id: string;
  quiz_id: string;
  user_id: string;
  answers: number[];
  correct: number;
  hearts_start: number;
  hearts_left: number;
  status: "active" | "completed" | "failed" | "abandoned";
  version: number;
  created_at: string;
  finished_at: string | null;
};
export type SessionInsert = Pick<SessionRow, "quiz_id" | "user_id" | "hearts_start" | "hearts_left">;
export type AttemptInsert = Omit<AttemptRow, "id" | "taken_at">;

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};
export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow, ProfileRow>;
      quizzes: Table<QuizRow, QuizInsert>;
      attempts: Table<AttemptRow, AttemptInsert>;
      quiz_sessions: Table<SessionRow, SessionInsert, Partial<SessionRow>>;
    };
    Views: Record<never, never>;
    Functions: {
      set_bijakkidz_user_type: {
        Args: { p_user_id: string; p_user_type: string };
        Returns: ProfileRow[];
      };
      bijakkidz_apply_game_delta: {
        Args: { p_user_id: string; p_hearts_lost: number; p_coins: number; p_xp: number };
        Returns: ProfileRow[];
      };
      complete_bijakkidz_onboarding: {
        Args: { p_user_id: string; p_name: string; p_user_type: string; p_school_level: string | null };
        Returns: ProfileRow[];
      };
      deactivate_bijakkidz_account: {
        Args: { p_user_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}
