export type ExamSkill = "listening" | "reading";

export type QuestionFormat = "mcq" | "fill" | "gap-match" | "text-match";

export interface McqOption {
  label: string; // e.g. "A", "B", "C" or "a", "b", "c"
  text: string;
}

export interface ExamQuestion {
  id: string;
  number: number;
  groupLabel?: string; // e.g. "Conversation 1"
  prompt: string;
  format: QuestionFormat;
  options?: McqOption[]; // for mcq, gap-match, text-match
  correctIndex?: number; // for mcq / text-match / gap-match
  correctLabel?: string; // e.g. "A", "G", "D"
  acceptedAnswers?: string[]; // for fill (1-5 words)
  maxWords?: number;
}

export interface MatchingTextItem {
  label: string; // "A", "B", "C", "D"
  content: string;
}

export interface ExamPart {
  id: string;
  partNumber: 1 | 2 | 3 | 4;
  title: string; // e.g. "Listening Part 1"
  instruction: string;
  format: QuestionFormat;
  passageTitle?: string;
  passageBody?: string; // For Reading Part 1, 2, 4 or Listening Part 3 notepad title/intro
  passageImage?: string; // Optional user-uploaded data URL
  matchingTexts?: MatchingTextItem[]; // For Reading Part 3 (A-D)
  gapSentences?: McqOption[]; // For Reading Part 2 (A-G)
  audioUrl?: string; // Optional local object URL or user-uploaded audio
  questions: ExamQuestion[];
}

export interface ExamSet {
  id: string;
  title: string;
  skill: ExamSkill;
  subtitle: string;
  source: "builtin" | "uploaded";
  createdAt: string;
  parts: ExamPart[];
}

export interface AttemptRecord {
  examId: string;
  partId: string; // or "full"
  score: number;
  total: number;
  timestamp: string;
  wrongQuestionIds: string[];
}
