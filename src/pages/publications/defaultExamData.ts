import type { ExamSet } from "./examTypes";
import { READING_TEST_2 } from "./exams/readingTest2";
import { READING_TEST_3 } from "./exams/readingTest3";
import { READING_TEST_6 } from "./exams/readingTest6";
import { READING_TEST_7 } from "./exams/readingTest7";

export const DEFAULT_EXAM_SETS: ExamSet[] = [
  READING_TEST_2,
  READING_TEST_3,
  READING_TEST_6,
  READING_TEST_7,
];
