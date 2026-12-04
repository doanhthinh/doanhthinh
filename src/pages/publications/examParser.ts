import type {
  ExamPart,
  ExamQuestion,
  ExamSet,
  ExamSkill,
  McqOption,
  QuestionFormat,
} from "./examTypes";

/**
 * Normalize an answer string for lenient comparison (case-insensitive,
 * collapses whitespace, normalizes curly quotes, strips trailing punctuation).
 */
export function normalizeAnswer(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[.,!?;:]+$/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Expand optional parenthetical parts in an answer key, e.g. "quiz (night)" -> ["quiz", "quiz night"].
 */
function expandOptionalParens(answer: string): string[] {
  const variants = new Set<string>([answer]);
  if (/\([^)]+\)/.test(answer)) {
    variants.add(answer.replace(/\([^)]+\)/g, "").replace(/\s+/g, " ").trim());
    variants.add(answer.replace(/[()]/g, "").replace(/\s+/g, " ").trim());
  }
  return Array.from(variants).filter(Boolean);
}

export function isFillAnswerCorrect(
  userInput: string,
  acceptedAnswers: string[] = []
): boolean {
  const normalizedInput = normalizeAnswer(userInput);
  if (!normalizedInput) return false;

  for (const raw of acceptedAnswers) {
    for (const variant of expandOptionalParens(raw)) {
      if (normalizeAnswer(variant) === normalizedInput) {
        return true;
      }
    }
  }
  return false;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const PART_HEADER_RE = /^(Listening|Reading)\s+Part\s+([1-4])\b/i;
const SCORE_HEADER_RE = /^\d+\/\d+\s*điểm$/i;
const QUESTION_SCORE_RE = /^(\d+|···)\/(\d+)$/;
const QUESTION_START_RE = /^(\d+)\.\s*(.*)$/;
const CONVERSATION_RE = /^Conversation\s+\d+/i;
const OPTION_DOT_RE = /^([A-Ga-g])[.)]\s+(.+)$/;
const SINGLE_LETTER_RE = /^([A-D])$/;
const CORRECT_LABEL_RE = /^Câu trả lời đúng$/i;

function inferFormat(skill: ExamSkill, partNumber: 1 | 2 | 3 | 4): QuestionFormat {
  if (skill === "listening") {
    return partNumber === 3 ? "fill" : "mcq";
  }
  switch (partNumber) {
    case 1:
      return "mcq";
    case 2:
      return "gap-match";
    case 3:
      return "text-match";
    case 4:
      return "fill";
  }
}

function defaultInstruction(skill: ExamSkill, partNumber: 1 | 2 | 3 | 4): string {
  if (skill === "listening") {
    switch (partNumber) {
      case 1:
        return "You will hear some short conversations twice. Choose the correct answer to complete each conversation.";
      case 2:
        return "You will hear three longer conversations twice. Choose the correct answers for each conversation.";
      case 3:
        return "You will hear someone talking twice. Complete the notes using one to five words.";
      case 4:
        return "You will hear a conversation twice. Choose the correct answers.";
    }
  }
  switch (partNumber) {
    case 1:
      return "Read the text and choose the correct answer for each question.";
    case 2:
      return "Read the text and choose the correct sentence (A–G) for each gap. There is one extra sentence you will not need.";
    case 3:
      return "Read the four texts (A–D) and match each question to the correct text.";
    case 4:
      return "Read the text and answer each question using a maximum of five words.";
  }
}

/**
 * Parse raw Google Forms quiz text (matching the user's exam export format)
 * into one or more structured ExamSet objects grouped by Skill and Part 1-4.
 */
export function parseGoogleFormExamText(
  rawText: string,
  baseTitle = "Đề tải lên"
): ExamSet[] {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");

  interface RawPart {
    skill: ExamSkill;
    partNumber: 1 | 2 | 3 | 4;
    title: string;
    lines: string[];
  }

  const rawParts: RawPart[] = [];
  let currentPart: RawPart | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(PART_HEADER_RE);
    if (match) {
      if (currentPart) rawParts.push(currentPart);
      const skill = match[1].toLowerCase() as ExamSkill;
      const partNumber = Number(match[2]) as 1 | 2 | 3 | 4;
      currentPart = {
        skill,
        partNumber,
        title: `${skill === "listening" ? "Listening" : "Reading"} Part ${partNumber}`,
        lines: [],
      };
    } else if (currentPart) {
      currentPart.lines.push(line);
    }
  }
  if (currentPart) rawParts.push(currentPart);

  if (rawParts.length === 0) {
    return [];
  }

  // Group sequential parts into ExamSets: start a new set when skill changes
  // or when partNumber <= previous partNumber in the same skill.
  const groupedSets: { skill: ExamSkill; parts: ExamPart[] }[] = [];
  let activeGroup: { skill: ExamSkill; parts: ExamPart[] } | null = null;

  for (const rp of rawParts) {
    const parsedPart = parseSinglePart(rp.skill, rp.partNumber, rp.title, rp.lines);
    const lastPart = activeGroup?.parts[activeGroup.parts.length - 1];
    const needsNewSet =
      !activeGroup ||
      activeGroup.skill !== rp.skill ||
      (lastPart && rp.partNumber <= lastPart.partNumber);

    if (needsNewSet) {
      activeGroup = { skill: rp.skill, parts: [parsedPart] };
      groupedSets.push(activeGroup);
    } else if (activeGroup) {
      activeGroup.parts.push(parsedPart);
    }
  }

  let listeningCount = 0;
  let readingCount = 0;
  const now = new Date().toISOString();

  return groupedSets.map((g, idx) => {
    const num = g.skill === "listening" ? ++listeningCount : ++readingCount;
    const skillLabel = g.skill === "listening" ? "Listening" : "Reading";
    const totalQuestions = g.parts.reduce((acc, p) => acc + p.questions.length, 0);

    return {
      id: `uploaded-${Date.now()}-${idx}`,
      title: `${baseTitle} — ${skillLabel} #${num}`,
      skill: g.skill,
      subtitle: `${g.parts.length} phần • ${totalQuestions} câu hỏi (tải lên)`,
      source: "uploaded",
      createdAt: now,
      parts: g.parts,
    };
  });
}

function parseSinglePart(
  skill: ExamSkill,
  partNumber: 1 | 2 | 3 | 4,
  title: string,
  lines: string[]
): ExamPart {
  const format = inferFormat(skill, partNumber);
  const instructionLines: string[] = [];
  const questions: ExamQuestion[] = [];
  const collectedGapSentences = new Map<string, string>();

  let pendingGroupLabel: string | undefined;
  let i = 0;

  // Collect instruction lines before first Conversation or Question
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t || SCORE_HEADER_RE.test(t) || t === "Mục khác:") {
      i++;
      continue;
    }
    if (CONVERSATION_RE.test(t) || QUESTION_START_RE.test(t)) {
      break;
    }
    if (
      !t.startsWith("Which text provides") &&
      !t.startsWith("Read the text") &&
      !t.startsWith("You will hear")
    ) {
      // keep useful lines if short
    }
    instructionLines.push(t);
    i++;
  }

  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (!trimmed || trimmed === "*" || trimmed === "Mục khác:") {
      i++;
      continue;
    }

    if (CONVERSATION_RE.test(trimmed)) {
      pendingGroupLabel = trimmed;
      i++;
      continue;
    }

    const qMatch = trimmed.match(QUESTION_START_RE);
    if (!qMatch) {
      i++;
      continue;
    }

    const qNumber = Number(qMatch[1]);
    let promptText = qMatch[2].trim();
    i++;

    // Gather prompt continuation lines before '*' or score line
    while (i < lines.length) {
      const next = lines[i].trim();
      if (next === "*" || QUESTION_SCORE_RE.test(next)) break;
      if (QUESTION_START_RE.test(next) || CONVERSATION_RE.test(next)) break;
      if (next) {
        promptText = promptText ? `${promptText} ${next}` : next;
      }
      i++;
    }

    // Consume '*' and score line like '1/1', '0/1', '···/1'
    let isFullScore = false;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (next === "*") {
        i++;
        continue;
      }
      const sMatch = next.match(QUESTION_SCORE_RE);
      if (sMatch) {
        isFullScore = sMatch[1] === sMatch[2];
        i++;
        break;
      }
      break;
    }

    // Collect options, user response, and 'Câu trả lời đúng' block
    const blockLines: string[] = [];
    while (i < lines.length) {
      const nextRaw = lines[i];
      const next = nextRaw.trim();
      if (CONVERSATION_RE.test(next) || QUESTION_START_RE.test(next)) break;
      if (next === "Mục khác:") break;
      // In Google Forms copy-paste, 'Which text provides...' precedes the next question
      if (next.startsWith("Which text provides the answers")) {
        i++;
        continue;
      }
      blockLines.push(nextRaw);
      i++;
    }

    const correctIdxMarker = blockLines.findIndex((l) =>
      CORRECT_LABEL_RE.test(l.trim())
    );
    const bodyLines =
      correctIdxMarker >= 0 ? blockLines.slice(0, correctIdxMarker) : blockLines;
    const answerLines =
      correctIdxMarker >= 0
        ? blockLines
            .slice(correctIdxMarker + 1)
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

    const options: McqOption[] = [];
    let selectedBySpaceIndex: number | undefined;

    for (let bIdx = 0; bIdx < bodyLines.length; bIdx++) {
      const bTrim = bodyLines[bIdx].trim();
      if (!bTrim) continue;

      const optMatch = bTrim.match(OPTION_DOT_RE);
      if (optMatch) {
        const label = optMatch[1];
        const text = optMatch[2].trim();
        options.push({ label, text });
        if (format === "gap-match") {
          collectedGapSentences.set(label.toUpperCase(), text);
        }
        // Check Google Forms trailing space/blank cue for 1/1 questions
        if (isFullScore && bIdx + 1 < bodyLines.length && bodyLines[bIdx + 1] === " ") {
          selectedBySpaceIndex = options.length - 1;
        }
      } else if (format === "text-match" && SINGLE_LETTER_RE.test(bTrim)) {
        options.push({ label: bTrim, text: `Text ${bTrim}` });
        if (isFullScore && bIdx + 1 < bodyLines.length && bodyLines[bIdx + 1] === " ") {
          selectedBySpaceIndex = options.length - 1;
        }
      }
    }

    // Determine correct answer
    let correctIndex: number | undefined;
    let correctLabel: string | undefined;
    let acceptedAnswers: string[] | undefined;

    if (format === "fill") {
      if (answerLines.length > 0) {
        acceptedAnswers = answerLines;
      } else {
        const nonEmptyBody = bodyLines.map((l) => l.trim()).filter(Boolean);
        if (isFullScore && nonEmptyBody.length > 0) {
          acceptedAnswers = nonEmptyBody;
        } else {
          acceptedAnswers = [];
        }
      }
    } else {
      if (answerLines.length > 0) {
        const ansLine = answerLines[0];
        const ansOptMatch = ansLine.match(OPTION_DOT_RE);
        if (ansOptMatch) {
          correctLabel = ansOptMatch[1];
          correctIndex = options.findIndex(
            (o) => o.label.toLowerCase() === correctLabel!.toLowerCase()
          );
        } else if (SINGLE_LETTER_RE.test(ansLine)) {
          correctLabel = ansLine;
          correctIndex = options.findIndex(
            (o) => o.label.toLowerCase() === ansLine.toLowerCase()
          );
        } else {
          correctIndex = options.findIndex(
            (o) => normalizeAnswer(o.text) === normalizeAnswer(ansLine)
          );
          if (correctIndex >= 0) {
            correctLabel = options[correctIndex].label;
          }
        }
      } else if (selectedBySpaceIndex !== undefined && options[selectedBySpaceIndex]) {
        correctIndex = selectedBySpaceIndex;
        correctLabel = options[selectedBySpaceIndex].label;
      }
    }

    const finalOptions =
      format === "text-match" && options.length === 0
        ? [
            { label: "A", text: "Text A" },
            { label: "B", text: "Text B" },
            { label: "C", text: "Text C" },
            { label: "D", text: "Text D" },
          ]
        : options.length > 0
          ? options
          : undefined;

    questions.push({
      id: `${skill}-p${partNumber}-q${qNumber}-${questions.length}`,
      number: qNumber,
      groupLabel: pendingGroupLabel,
      prompt: promptText || `Câu ${qNumber}`,
      format,
      options: finalOptions,
      correctIndex: correctIndex !== undefined && correctIndex >= 0 ? correctIndex : undefined,
      correctLabel,
      acceptedAnswers,
      maxWords: format === "fill" ? 5 : undefined,
    });

    pendingGroupLabel = undefined;
  }

  const gapSentences: McqOption[] | undefined =
    format === "gap-match" && collectedGapSentences.size > 0
      ? Array.from(collectedGapSentences.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([label, text]) => ({ label, text }))
      : undefined;

  const matchingTexts =
    format === "text-match"
      ? ["A", "B", "C", "D"].map((label) => ({
          label,
          content:
            "Chưa có nội dung đoạn văn bản. Nhấn 'Chỉnh sửa đề / Thêm bài đọc' để dán đoạn văn hoặc tải ảnh từ đề của bạn.",
        }))
      : undefined;

  return {
    id: `${skill}-part-${partNumber}-${Math.random().toString(36).slice(2, 7)}`,
    partNumber,
    title,
    instruction:
      instructionLines.join(" ").trim() || defaultInstruction(skill, partNumber),
    format,
    passageTitle:
      skill === "reading"
        ? `Reading Part ${partNumber} — Bài đọc (có thể dán văn bản hoặc tải ảnh lên)`
        : partNumber === 3
          ? "Listening Part 3 — Phiếu ghi chú (có thể tải ảnh hoặc nhập nội dung)"
          : undefined,
    passageBody:
      skill === "reading" && format !== "text-match"
        ? "Chưa có văn bản bài đọc (do file Google Forms gốc dùng hình ảnh). Bạn có thể nhấn nút 'Thêm bài đọc / Ảnh' ngay trên khung này để dán nội dung hoặc tải ảnh đề thi lên."
        : undefined,
    matchingTexts,
    gapSentences,
    questions,
  };
}

export function parseJsonExamSets(jsonText: string): ExamSet[] {
  const parsed = JSON.parse(jsonText);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const valid: ExamSet[] = [];
  for (const item of arr) {
    if (
      item &&
      typeof item.title === "string" &&
      (item.skill === "listening" || item.skill === "reading") &&
      Array.isArray(item.parts)
    ) {
      valid.push({
        ...item,
        id: item.id || `json-${Date.now()}-${valid.length}`,
        source: "uploaded",
        createdAt: item.createdAt || new Date().toISOString(),
      });
    }
  }
  return valid;
}

export function exportExamSetsToJson(sets: ExamSet[]): string {
  return JSON.stringify(sets, null, 2);
}
