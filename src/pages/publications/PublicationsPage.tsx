import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DEFAULT_EXAM_SETS } from "./defaultExamData";
import {
  countWords,
  exportExamSetsToJson,
  isFillAnswerCorrect,
  parseGoogleFormExamText,
  parseJsonExamSets,
} from "./examParser";
import type { AttemptRecord, ExamPart, ExamQuestion, ExamSet, ExamSkill } from "./examTypes";
import "./PublicationsPage.css";

const STORAGE_EXAMS_KEY = "portfolio_exam_prep_uploaded_v1";
const STORAGE_ATTEMPTS_KEY = "portfolio_exam_prep_attempts_v1";

type StudyMode = "practice" | "exam";
type SkillFilter = "all" | ExamSkill | "uploaded";

function loadUploadedExams(): ExamSet[] {
  try {
    const raw = localStorage.getItem(STORAGE_EXAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadAttempts(): AttemptRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Filters available exam sets by the selected skill or uploaded tab. */
function filterExamsBySkill(exams: ExamSet[], filter: SkillFilter): ExamSet[] {
  if (filter === "all") return exams;
  if (filter === "uploaded") return exams.filter((e) => e.source === "uploaded");
  return exams.filter((e) => e.skill === filter);
}

export default function PublicationsPage() {
  const { t } = useTranslation();

  const [uploadedExams, setUploadedExams] = useState<ExamSet[]>(() => loadUploadedExams());
  const [attempts, setAttempts] = useState<AttemptRecord[]>(() => loadAttempts());
  const [skillFilter, setSkillFilter] = useState<SkillFilter>("all");

  const allExams = useMemo(
    () => [...uploadedExams, ...DEFAULT_EXAM_SETS],
    [uploadedExams]
  );

  const filteredExams = useMemo(
    () => filterExamsBySkill(allExams, skillFilter),
    [allExams, skillFilter]
  );

  const [activeExamId, setActiveExamId] = useState<string>(
    () => loadUploadedExams()[0]?.id ?? DEFAULT_EXAM_SETS[0].id
  );
  const activeExam = useMemo(
    () => filteredExams.find((e) => e.id === activeExamId) ?? filteredExams[0],
    [filteredExams, activeExamId]
  );

  const [activePartIndex, setActivePartIndex] = useState<number>(0);
  const activePart: ExamPart | undefined = activeExam?.parts[activePartIndex] ?? activeExam?.parts[0];

  const [studyMode, setStudyMode] = useState<StudyMode>("practice");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checkedQuestions, setCheckedQuestions] = useState<Record<string, boolean>>({});
  const [submittedPartIds, setSubmittedPartIds] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const [audioUrls, setAudioUrls] = useState<Record<string, { url: string; name: string }>>({});
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importTab, setImportTab] = useState<"text" | "json">("text");
  const [importTitle, setImportTitle] = useState("Đề ôn thi của tôi");
  const [importRawText, setImportRawText] = useState("");
  const [importError, setImportError] = useState("");
  const [importSuccess, setImportSuccess] = useState("");

  const [showEditPassage, setShowEditPassage] = useState(false);
  const [editPassageTitle, setEditPassageTitle] = useState("");
  const [editPassageBody, setEditPassageBody] = useState("");
  const [editMatchingTexts, setEditMatchingTexts] = useState<Record<string, string>>({});
  const [editPassageImage, setEditPassageImage] = useState<string | undefined>(undefined);

  const [showMistakes, setShowMistakes] = useState(false);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Drag-and-drop / click-to-place state for Reading Part 2 (gap-match)
  const [dragPayload, setDragPayload] = useState<{
    letter: string;
    fromQuestionId?: string;
  } | null>(null);
  const [dragOverQuestionId, setDragOverQuestionId] = useState<string | null>(null);
  const [selectedBankLetter, setSelectedBankLetter] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EXAMS_KEY, JSON.stringify(uploadedExams));
    } catch {
      // Ignore quota errors if large images were attached
    }
  }, [uploadedExams]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ATTEMPTS_KEY, JSON.stringify(attempts));
    } catch {
      // Ignore quota errors
    }
  }, [attempts]);

  const isPartSubmitted = activePart ? Boolean(submittedPartIds[activePart.id]) : false;
  useEffect(() => {
    if (studyMode !== "exam" || isPartSubmitted) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [studyMode, isPartSubmitted, activePart?.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, activePart?.id]);

  const handleSelectExam = (examId: string) => {
    setActiveExamId(examId);
    setActivePartIndex(0);
    setElapsedSeconds(0);
    setShowMistakes(false);
    setSelectedBankLetter(null);
  };

  const handleFilterChange = (nextFilter: SkillFilter) => {
    setSkillFilter(nextFilter);
    const nextFiltered = filterExamsBySkill(allExams, nextFilter);
    if (nextFiltered.length > 0 && !nextFiltered.some((e) => e.id === activeExamId)) {
      setActiveExamId(nextFiltered[0].id);
      setActivePartIndex(0);
      setElapsedSeconds(0);
      setSelectedBankLetter(null);
    }
  };

  const handleSelectPart = (index: number) => {
    setActivePartIndex(index);
    setElapsedSeconds(0);
    setSelectedBankLetter(null);
  };

  const handleAssignGapSentence = (
    targetQuestionId: string,
    letter: string,
    fromQuestionId?: string
  ) => {
    if (!activePart) return;
    if (studyMode === "exam" && isPartSubmitted) return;

    const normalizedLetter = letter.toUpperCase();
    setAnswers((prev) => {
      const next = { ...prev };
      const existingTargetVal = next[targetQuestionId];

      // Clear previous placement of the dragged letter if coming from another gap
      if (fromQuestionId && fromQuestionId !== targetQuestionId) {
        if (existingTargetVal) {
          next[fromQuestionId] = existingTargetVal;
        } else {
          delete next[fromQuestionId];
        }
      } else {
        // If letter was already placed elsewhere from bank, move it cleanly
        for (const q of activePart.questions) {
          if (
            q.id !== targetQuestionId &&
            (next[q.id] || "").toUpperCase() === normalizedLetter
          ) {
            delete next[q.id];
          }
        }
      }

      next[targetQuestionId] = normalizedLetter;
      return next;
    });
    setSelectedBankLetter(null);
  };

  const isQuestionCorrect = (q: ExamQuestion, val: string | undefined): boolean => {
    if (!val || !val.trim()) return false;
    if (q.format === "fill") {
      return isFillAnswerCorrect(val, q.acceptedAnswers);
    }
    if (q.correctLabel) {
      return val.trim().toLowerCase() === q.correctLabel.trim().toLowerCase();
    }
    if (q.correctIndex !== undefined && q.options?.[q.correctIndex]) {
      return (
        val.trim().toLowerCase() === q.options[q.correctIndex].label.trim().toLowerCase()
      );
    }
    return false;
  };

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const handleCheckSingle = (questionId: string) => {
    setCheckedQuestions((prev) => ({ ...prev, [questionId]: true }));
  };

  const handleSubmitPart = () => {
    if (!activeExam || !activePart) return;
    setSubmittedPartIds((prev) => ({ ...prev, [activePart.id]: true }));

    let score = 0;
    const wrongIds: string[] = [];
    for (const q of activePart.questions) {
      if (isQuestionCorrect(q, answers[q.id])) {
        score++;
      } else {
        wrongIds.push(q.id);
      }
    }

    const record: AttemptRecord = {
      examId: activeExam.id,
      partId: activePart.id,
      score,
      total: activePart.questions.length,
      timestamp: new Date().toISOString(),
      wrongQuestionIds: wrongIds,
    };
    setAttempts((prev) => [record, ...prev].slice(0, 50));
  };

  const handleResetPart = () => {
    if (!activePart) return;
    setAnswers((prev) => {
      const next = { ...prev };
      for (const q of activePart.questions) {
        delete next[q.id];
      }
      return next;
    });
    setCheckedQuestions((prev) => {
      const next = { ...prev };
      for (const q of activePart.questions) {
        delete next[q.id];
      }
      return next;
    });
    setSubmittedPartIds((prev) => {
      const next = { ...prev };
      delete next[activePart.id];
      return next;
    });
    setElapsedSeconds(0);
  };

  const handleCheckAllPractice = () => {
    if (!activePart) return;
    const next: Record<string, boolean> = {};
    for (const q of activePart.questions) {
      next[q.id] = true;
    }
    setCheckedQuestions((prev) => ({ ...prev, ...next }));
  };

  const handleFileUpload = async (file: File, mode: "text" | "json") => {
    setImportError("");
    setImportSuccess("");
    const text = await file.text();
    if (mode === "text") {
      setImportRawText(text);
      if (!importTitle || importTitle === "Đề ôn thi của tôi") {
        setImportTitle(file.name.replace(/\.[^.]+$/, ""));
      }
    } else {
      try {
        const sets = parseJsonExamSets(text);
        if (sets.length === 0) {
          setImportError("File JSON không hợp lệ hoặc không chứa đề thi nào.");
          return;
        }
        setUploadedExams((prev) => [...sets, ...prev]);
        setActiveExamId(sets[0].id);
        setActivePartIndex(0);
        setSkillFilter("all");
        setShowImportModal(false);
      } catch {
        setImportError("Không đọc được file JSON. Vui lòng kiểm tra cú pháp.");
      }
    }
  };

  const handleParseAndSaveText = () => {
    setImportError("");
    setImportSuccess("");
    if (!importRawText.trim()) {
      setImportError("Vui lòng dán nội dung đề thi hoặc chọn file .txt trước.");
      return;
    }
    const parsedSets = parseGoogleFormExamText(
      importRawText,
      importTitle.trim() || "Đề ôn thi"
    );
    if (parsedSets.length === 0) {
      setImportError(
        "Không tìm thấy phần đề nào (ví dụ: 'Listening Part 1', 'Reading Part 1'...). Hãy kiểm tra lại định dạng văn bản."
      );
      return;
    }

    setUploadedExams((prev) => [...parsedSets, ...prev]);
    setActiveExamId(parsedSets[0].id);
    setActivePartIndex(0);
    setSkillFilter("all");
    setImportSuccess(
      `Đã tạo thành công ${parsedSets.length} bộ đề (${parsedSets.reduce((s, e) => s + e.parts.reduce((ps, p) => ps + p.questions.length, 0), 0)} câu hỏi)!`
    );
    setImportRawText("");
    setShowImportModal(false);
  };

  const handleExportJson = () => {
    const content = exportExamSetsToJson(allExams);
    const blob = new Blob([content], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "exam-prep-bank.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteUploadedExam = (examId: string) => {
    setUploadedExams((prev) => prev.filter((e) => e.id !== examId));
    if (activeExamId === examId) {
      const remaining = allExams.filter((e) => e.id !== examId);
      if (remaining[0]) {
        setActiveExamId(remaining[0].id);
        setActivePartIndex(0);
      }
    }
  };

  const handleAudioUpload = (file: File) => {
    if (!activePart) return;
    const url = URL.createObjectURL(file);
    setAudioUrls((prev) => ({
      ...prev,
      [activePart.id]: { url, name: file.name },
    }));
  };

  const openEditPassageModal = () => {
    if (!activePart) return;
    setEditPassageTitle(activePart.passageTitle || "");
    setEditPassageBody(activePart.passageBody || "");
    setEditPassageImage(activePart.passageImage);
    const map: Record<string, string> = {};
    for (const item of activePart.matchingTexts || []) {
      map[item.label] = item.content;
    }
    setEditMatchingTexts(map);
    setShowEditPassage(true);
  };

  const handlePassageImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setEditPassageImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePassageEdit = () => {
    if (!activeExam || !activePart) return;

    const updatePart = (part: ExamPart): ExamPart => {
      if (part.id !== activePart.id) return part;
      return {
        ...part,
        passageTitle: editPassageTitle.trim() || part.passageTitle,
        passageBody: editPassageBody,
        passageImage: editPassageImage,
        matchingTexts: part.matchingTexts
          ? part.matchingTexts.map((m) => ({
              ...m,
              content: editMatchingTexts[m.label] ?? m.content,
            }))
          : undefined,
      };
    };

    if (activeExam.source === "uploaded") {
      setUploadedExams((prev) =>
        prev.map((e) =>
          e.id === activeExam.id ? { ...e, parts: e.parts.map(updatePart) } : e
        )
      );
    } else {
      const cloned: ExamSet = {
        ...activeExam,
        id: `custom-${Date.now()}`,
        title: `${activeExam.title} (Đã chỉnh sửa)`,
        source: "uploaded",
        parts: activeExam.parts.map(updatePart),
      };
      setUploadedExams((prev) => [cloned, ...prev]);
      setActiveExamId(cloned.id);
    }
    setShowEditPassage(false);
  };

  const wrongQuestionList = useMemo(() => {
    const wrongIds = new Set<string>();
    for (const att of attempts) {
      for (const id of att.wrongQuestionIds) {
        wrongIds.add(id);
      }
    }
    const items: { examTitle: string; partTitle: string; question: ExamQuestion }[] = [];
    for (const exam of allExams) {
      for (const part of exam.parts) {
        for (const q of part.questions) {
          if (wrongIds.has(q.id)) {
            items.push({ examTitle: exam.title, partTitle: part.title, question: q });
          }
        }
      }
    }
    return items;
  }, [attempts, allExams]);

  const partStats = useMemo(() => {
    if (!activePart) return { answered: 0, correct: 0, total: 0 };
    let answered = 0;
    let correct = 0;
    for (const q of activePart.questions) {
      const val = answers[q.id];
      if (val && val.trim()) answered++;
      if (isQuestionCorrect(q, val)) correct++;
    }
    return { answered, correct, total: activePart.questions.length };
  }, [activePart, answers]);

  const hasLeftContext = Boolean(
    activePart &&
      (activePart.passageBody ||
        activePart.passageImage ||
        activePart.matchingTexts?.length ||
        activePart.gapSentences?.length)
  );

  const gapSelectionCounts = useMemo(() => {
    if (!activePart || activePart.format !== "gap-match") return {};
    const counts: Record<string, number> = {};
    for (const q of activePart.questions) {
      const val = answers[q.id]?.toUpperCase();
      if (val) counts[val] = (counts[val] || 0) + 1;
    }
    return counts;
  }, [activePart, answers]);

  const renderPassageWithGaps = (body: string, part: ExamPart) => {
    const segments = body.split(/(\(\d+\)\s*_{2,})/g);
    return segments.map((seg, idx) => {
      const match = seg.match(/^\((\d+)\)\s*_{2,}$/);
      if (!match) {
        return <span key={idx}>{seg}</span>;
      }
      const gapNum = Number(match[1]);
      const q = part.questions.find((item) => item.number === gapNum);
      const selected = q ? answers[q.id] : "";
      return (
        <span
          key={idx}
          className={`exam-gap-inline ${selected ? "exam-gap-inline--filled" : ""}`}
        >
          ({gapNum}) {selected ? `[${selected}]` : "______"}
        </span>
      );
    });
  };

  return (
    <div className="exam-page">
      <div className="exam-container">
        <header className="exam-header">
          <div className="exam-header-text">
            <span className="exam-kicker">English Exam Practice Studio</span>
            <h1 className="exam-title">{t("publications_page.title")}</h1>
            <p className="exam-subtitle">{t("publications_page.subtitle")}</p>
          </div>

          <div className="exam-actions">
            <button
              type="button"
              className="exam-btn exam-btn--primary"
              onClick={() => {
                setImportError("");
                setImportSuccess("");
                setShowImportModal(true);
              }}
            >
              + Tải đề lên (TXT / JSON)
            </button>
            <button
              type="button"
              className={`exam-btn exam-btn--outline ${showMistakes ? "exam-btn--active" : ""}`}
              onClick={() => setShowMistakes((v) => !v)}
            >
              Ôn câu sai ({wrongQuestionList.length})
            </button>
            <button
              type="button"
              className="exam-btn exam-btn--ghost"
              onClick={handleExportJson}
            >
              Xuất JSON
            </button>
          </div>
        </header>

        <section className="exam-stats-bar">
          <div className="exam-stat-card">
            <span className="exam-stat-value">{allExams.length}</span>
            <span className="exam-stat-label">Bộ đề hiện có</span>
          </div>
          <div className="exam-stat-card">
            <span className="exam-stat-value">
              {allExams.reduce(
                (sum, e) => sum + e.parts.reduce((pSum, p) => pSum + p.questions.length, 0),
                0
              )}
            </span>
            <span className="exam-stat-label">Tổng số câu hỏi</span>
          </div>
          <div className="exam-stat-card">
            <span className="exam-stat-value">{attempts.length}</span>
            <span className="exam-stat-label">Lượt thi đã nộp</span>
          </div>
          <div className="exam-stat-card">
            <span className="exam-stat-value">{wrongQuestionList.length}</span>
            <span className="exam-stat-label">Câu cần ôn lại</span>
          </div>
        </section>

        {showMistakes && (
          <section className="exam-mistakes-panel">
            <div className="exam-mistakes-head">
              <div>
                <h2>Ngân hàng câu đã làm sai</h2>
                <p>Tự động lưu lại các câu bạn trả lời sai trong chế độ Thi thử.</p>
              </div>
              <div className="exam-mistakes-btns">
                {attempts.length > 0 && (
                  <button
                    type="button"
                    className="exam-btn exam-btn--ghost"
                    onClick={() => setAttempts([])}
                  >
                    Xoá lịch sử
                  </button>
                )}
                <button
                  type="button"
                  className="exam-btn exam-btn--outline"
                  onClick={() => setShowMistakes(false)}
                >
                  Đóng
                </button>
              </div>
            </div>

            {wrongQuestionList.length === 0 ? (
              <p className="exam-empty-note">
                Chưa có câu sai nào được ghi nhận. Hãy làm bài ở chế độ <strong>Thi thử</strong> và nộp bài để lưu các câu cần ôn lại.
              </p>
            ) : (
              <div className="exam-mistakes-grid">
                {wrongQuestionList.map(({ examTitle, partTitle, question }) => {
                  const correctText =
                    question.format === "fill"
                      ? (question.acceptedAnswers || []).join(" / ")
                      : question.options?.find(
                          (o) =>
                            o.label.toLowerCase() ===
                            (question.correctLabel || "").toLowerCase()
                        )?.text || question.correctLabel;
                  return (
                    <div className="exam-mistake-card" key={question.id}>
                      <span className="exam-mistake-meta">
                        {examTitle} • {partTitle} • Câu {question.number}
                      </span>
                      <p className="exam-mistake-prompt">{question.prompt}</p>
                      <p className="exam-mistake-answer">
                        Đáp án đúng:{" "}
                        <strong>
                          {question.correctLabel ? `${question.correctLabel}. ` : ""}
                          {correctText || "Chưa có đáp án"}
                        </strong>
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <section className="exam-selector-section">
          <div className="exam-filter-row">
            {(
              [
                { id: "all", label: "Tất cả đề" },
                { id: "reading", label: "Reading" },
                { id: "listening", label: "Listening" },
                { id: "uploaded", label: `Đã tải lên (${uploadedExams.length})` },
              ] as { id: SkillFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`exam-filter-chip ${skillFilter === f.id ? "exam-filter-chip--active" : ""}`}
                onClick={() => handleFilterChange(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="exam-sets-grid">
            {filteredExams.length === 0 ? (
              <div className="exam-empty-card">
                <p>
                  Chưa có bộ đề nào trong mục này. Nhấn{" "}
                  <strong>"+ Tải đề lên (TXT / JSON)"</strong> để thêm đề Google Forms của bạn.
                </p>
              </div>
            ) : (
              filteredExams.map((exam) => {
                const totalQ = exam.parts.reduce((s, p) => s + p.questions.length, 0);
                const isActive = activeExam?.id === exam.id;
                return (
                  <div
                    key={exam.id}
                    className={`exam-set-card ${isActive ? "exam-set-card--active" : ""}`}
                    onClick={() => handleSelectExam(exam.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") handleSelectExam(exam.id);
                    }}
                  >
                    <div className="exam-set-card-top">
                      <span
                        className={`exam-skill-badge exam-skill-badge--${exam.skill}`}
                      >
                        {exam.skill === "reading" ? "READING" : "LISTENING"}
                      </span>
                      <span className="exam-source-tag">
                        {exam.source === "uploaded" ? "Đã tải lên" : "Đề chuẩn"}
                      </span>
                      {exam.source === "uploaded" && (
                        <button
                          type="button"
                          className="exam-delete-btn"
                          title="Xoá bộ đề này"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteUploadedExam(exam.id);
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <h3 className="exam-set-title">{exam.title}</h3>
                    <p className="exam-set-sub">{exam.subtitle}</p>
                    <div className="exam-set-foot">
                      <span>{exam.parts.length} phần</span>
                      <span>•</span>
                      <span>{totalQ} câu hỏi</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {activeExam && activePart && (
          <section className="exam-workspace">
            <div className="exam-workspace-bar">
              <div className="exam-part-tabs">
                {activeExam.parts.map((part, idx) => (
                  <button
                    key={part.id}
                    type="button"
                    className={`exam-part-tab ${idx === activePartIndex ? "exam-part-tab--active" : ""}`}
                    onClick={() => handleSelectPart(idx)}
                  >
                    <span>Part {part.partNumber}</span>
                    <small>{part.questions.length} câu</small>
                  </button>
                ))}
              </div>

              <div className="exam-mode-controls">
                <div className="exam-mode-switch">
                  <button
                    type="button"
                    className={studyMode === "practice" ? "is-active" : ""}
                    onClick={() => setStudyMode("practice")}
                  >
                    Luyện tập
                  </button>
                  <button
                    type="button"
                    className={studyMode === "exam" ? "is-active" : ""}
                    onClick={() => setStudyMode("exam")}
                  >
                    Thi thử
                  </button>
                </div>

                {studyMode === "exam" && (
                  <span className="exam-timer" title="Thời gian làm bài">
                    ⏱ {formatTimer(elapsedSeconds)}
                  </span>
                )}

                <button
                  type="button"
                  className="exam-btn exam-btn--ghost"
                  onClick={handleResetPart}
                >
                  Làm lại
                </button>
              </div>
            </div>

            <div className="exam-part-header">
              <div>
                <h2 className="exam-part-title">{activePart.title}</h2>
                <p className="exam-part-instruction">{activePart.instruction}</p>
              </div>

              <div className="exam-part-tools">
                {(activeExam.skill === "reading" || activePart.partNumber === 3) && (
                  <button
                    type="button"
                    className="exam-btn exam-btn--outline"
                    onClick={openEditPassageModal}
                  >
                    ✎ Sửa bài đọc / Tải ảnh
                  </button>
                )}

                {activeExam.skill === "listening" && (
                  <label className="exam-btn exam-btn--outline exam-upload-label">
                    ♫ Tải file nghe (MP3/WAV)
                    <input
                      type="file"
                      accept="audio/*"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleAudioUpload(f);
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            {activeExam.skill === "listening" && (
              <div className="exam-audio-bar">
                {audioUrls[activePart.id] ? (
                  <>
                    <div className="exam-audio-info">
                      <strong>File nghe:</strong> {audioUrls[activePart.id].name}
                    </div>
                    <audio
                      ref={audioRef}
                      controls
                      src={audioUrls[activePart.id].url}
                      className="exam-audio-player"
                    />
                    <div className="exam-speed-group">
                      {[0.75, 1, 1.25].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          className={`exam-speed-btn ${playbackRate === rate ? "is-active" : ""}`}
                          onClick={() => setPlaybackRate(rate)}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="exam-audio-placeholder">
                    Chưa có file nghe cho <strong>{activePart.title}</strong>. Nhấn{" "}
                    <strong>"♫ Tải file nghe (MP3/WAV)"</strong> ở góc phải để mở audio luyện nghe trực tiếp trên web.
                  </div>
                )}
              </div>
            )}

            <div className={`exam-body ${hasLeftContext ? "exam-body--split" : ""}`}>
              {hasLeftContext && (
                <aside className="exam-passage-pane">
                  {activePart.passageTitle && (
                    <h3 className="exam-passage-title">{activePart.passageTitle}</h3>
                  )}

                  {activePart.passageImage && (
                    <div className="exam-passage-image-wrap">
                      <img
                        src={activePart.passageImage}
                        alt={activePart.passageTitle || "Exam passage"}
                        className="exam-passage-image exam-passage-image--zoomable"
                        onClick={() => setZoomImageUrl(activePart.passageImage!)}
                      />
                      <button
                        type="button"
                        className="exam-zoom-btn"
                        onClick={() => setZoomImageUrl(activePart.passageImage!)}
                      >
                        🔍 Phóng to ảnh bài đọc
                      </button>
                    </div>
                  )}

                  {activePart.passageBody && (
                    <div className="exam-passage-text">
                      {activePart.format === "gap-match"
                        ? renderPassageWithGaps(activePart.passageBody, activePart)
                        : activePart.passageBody.split("\n\n").map((para, i) => (
                            <p key={i}>{para}</p>
                          ))}
                    </div>
                  )}

                  {activePart.matchingTexts && activePart.matchingTexts.length > 0 && (
                    <div className="exam-matching-texts">
                      {activePart.matchingTexts.map((item) => (
                        <div className="exam-matching-card" key={item.label}>
                          <span className="exam-matching-badge">Text {item.label}</span>
                          <p>{item.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </aside>
              )}

              <div className="exam-questions-pane">
                {activePart.format === "gap-match" &&
                  activePart.gapSentences &&
                  activePart.gapSentences.length > 0 && (
                    <div className="exam-dnd-bank">
                      <div className="exam-dnd-bank-head">
                        <h4>Danh sách câu (A–G) — Kéo thả vào các chỗ trống bên dưới</h4>
                        <span className="exam-dnd-hint">
                          Kéo thẻ câu thả vào ô Gap (1)–(6) hoặc bấm chọn câu rồi bấm vào ô Gap
                        </span>
                      </div>
                      <div className="exam-dnd-list">
                        {activePart.gapSentences.map((opt) => {
                          const letter = opt.label.toUpperCase();
                          const placedInGap = activePart.questions.find(
                            (q) => (answers[q.id] || "").toUpperCase() === letter
                          );
                          const isLocked = studyMode === "exam" && isPartSubmitted;
                          const isPicked = selectedBankLetter === letter;

                          return (
                            <div
                              key={letter}
                              draggable={!isLocked}
                              onDragStart={(e) => {
                                if (isLocked) return;
                                setDragPayload({
                                  letter,
                                  fromQuestionId: placedInGap?.id,
                                });
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", letter);
                              }}
                              onDragEnd={() => {
                                setDragPayload(null);
                                setDragOverQuestionId(null);
                              }}
                              onClick={() => {
                                if (isLocked) return;
                                setSelectedBankLetter((prev) =>
                                  prev === letter ? null : letter
                                );
                              }}
                              className={`exam-dnd-card ${
                                placedInGap ? "is-used" : ""
                              } ${isPicked ? "is-picked" : ""}`}
                            >
                              <span className="exam-dnd-grip" aria-hidden="true">
                                ⠿
                              </span>
                              <span className="exam-gap-letter">{letter}</span>
                              <span className="exam-dnd-text">{opt.text}</span>
                              {placedInGap && (
                                <span className="exam-dnd-placed-tag">
                                  Gap ({placedInGap.number})
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {activePart.questions.map((q, qIdx) => {
                  const prevGroup = qIdx > 0 ? activePart.questions[qIdx - 1].groupLabel : undefined;
                  const showGroupBanner = q.groupLabel && q.groupLabel !== prevGroup;
                  const userVal = answers[q.id] ?? "";
                  const isRevealed =
                    (studyMode === "practice" && Boolean(checkedQuestions[q.id])) ||
                    (studyMode === "exam" && isPartSubmitted);
                  const isCorrect = isQuestionCorrect(q, userVal);
                  const hasKey =
                    q.format === "fill"
                      ? Boolean(q.acceptedAnswers && q.acceptedAnswers.length > 0)
                      : Boolean(q.correctLabel || q.correctIndex !== undefined);

                  return (
                    <div key={q.id}>
                      {showGroupBanner && (
                        <div className="exam-group-banner">{q.groupLabel}</div>
                      )}

                      <article
                        className={`exam-q-card ${
                          isRevealed
                            ? hasKey
                              ? isCorrect
                                ? "exam-q-card--correct"
                                : "exam-q-card--wrong"
                              : ""
                            : ""
                        }`}
                      >
                        <div className="exam-q-head">
                          <span className="exam-q-num">Câu {q.number}</span>
                          <p className="exam-q-prompt">{q.prompt}</p>
                        </div>

                        {q.format === "mcq" && q.options && (
                          <div className="exam-options-list">
                            {q.options.map((opt) => {
                              const isSelected =
                                userVal.toLowerCase() === opt.label.toLowerCase();
                              const isOptionCorrect =
                                (q.correctLabel &&
                                  opt.label.toLowerCase() ===
                                    q.correctLabel.toLowerCase()) ||
                                (q.correctIndex !== undefined &&
                                  q.options?.[q.correctIndex]?.label === opt.label);

                              let stateClass = "";
                              if (isRevealed && hasKey) {
                                if (isOptionCorrect) stateClass = "is-correct";
                                else if (isSelected) stateClass = "is-wrong";
                              } else if (isSelected) {
                                stateClass = "is-selected";
                              }

                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  disabled={studyMode === "exam" && isPartSubmitted}
                                  className={`exam-option-btn ${stateClass}`}
                                  onClick={() => handleAnswerChange(q.id, opt.label)}
                                >
                                  <span className="exam-option-letter">
                                    {opt.label.toUpperCase()}
                                  </span>
                                  <span className="exam-option-text">{opt.text}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {q.format === "fill" && (
                          <div className="exam-fill-wrap">
                            <div className="exam-fill-row">
                              <input
                                type="text"
                                className="exam-fill-input"
                                placeholder="Nhập câu trả lời (1–5 từ)..."
                                value={userVal}
                                disabled={studyMode === "exam" && isPartSubmitted}
                                onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && studyMode === "practice") {
                                    handleCheckSingle(q.id);
                                  }
                                }}
                              />
                              <span
                                className={`exam-word-count ${
                                  countWords(userVal) > (q.maxWords || 5)
                                    ? "is-over"
                                    : ""
                                }`}
                              >
                                {countWords(userVal)}/{q.maxWords || 5} từ
                              </span>
                            </div>
                          </div>
                        )}

                        {q.format === "gap-match" && (() => {
                          const assignedSentence = userVal
                            ? activePart.gapSentences?.find(
                                (s) => s.label.toUpperCase() === userVal.toUpperCase()
                              )
                            : undefined;
                          const isLocked = studyMode === "exam" && isPartSubmitted;
                          const isDragTarget = dragOverQuestionId === q.id;
                          const isDuplicate =
                            Boolean(userVal) &&
                            (gapSelectionCounts[userVal.toUpperCase()] || 0) > 1;

                          return (
                            <div
                              className={`exam-dropzone ${
                                assignedSentence ? "is-filled" : ""
                              } ${isDragTarget ? "is-drag-over" : ""} ${
                                selectedBankLetter && !isLocked ? "is-awaiting-click" : ""
                              } ${isDuplicate && !isRevealed ? "is-duplicate" : ""}`}
                              onDragOver={(e) => {
                                if (isLocked) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverQuestionId !== q.id) {
                                  setDragOverQuestionId(q.id);
                                }
                              }}
                              onDragLeave={() => {
                                if (dragOverQuestionId === q.id) {
                                  setDragOverQuestionId(null);
                                }
                              }}
                              onDrop={(e) => {
                                if (isLocked) return;
                                e.preventDefault();
                                const letter =
                                  dragPayload?.letter ||
                                  e.dataTransfer.getData("text/plain");
                                if (letter) {
                                  handleAssignGapSentence(
                                    q.id,
                                    letter,
                                    dragPayload?.fromQuestionId
                                  );
                                }
                                setDragPayload(null);
                                setDragOverQuestionId(null);
                              }}
                              onClick={() => {
                                if (isLocked || !selectedBankLetter) return;
                                handleAssignGapSentence(q.id, selectedBankLetter);
                              }}
                            >
                              {assignedSentence ? (
                                <div
                                  className="exam-dropped-item"
                                  draggable={!isLocked}
                                  onDragStart={(e) => {
                                    if (isLocked) return;
                                    setDragPayload({
                                      letter: assignedSentence.label.toUpperCase(),
                                      fromQuestionId: q.id,
                                    });
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData(
                                      "text/plain",
                                      assignedSentence.label.toUpperCase()
                                    );
                                  }}
                                  onDragEnd={() => {
                                    setDragPayload(null);
                                    setDragOverQuestionId(null);
                                  }}
                                >
                                  <span className="exam-dnd-grip" aria-hidden="true">
                                    ⠿
                                  </span>
                                  <span className="exam-gap-letter">
                                    {assignedSentence.label.toUpperCase()}
                                  </span>
                                  <span className="exam-dnd-text">
                                    {assignedSentence.text}
                                  </span>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      className="exam-drop-clear"
                                      title="Bỏ câu này khỏi chỗ trống"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleAnswerChange(q.id, "");
                                      }}
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div className="exam-dropzone-empty">
                                  {selectedBankLetter
                                    ? `Bấm vào đây để đặt câu ${selectedBankLetter} vào Gap (${q.number})`
                                    : `Kéo thả câu A–G vào đây cho Gap (${q.number})`}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {q.format === "text-match" && (
                          <div className="exam-pill-group">
                            {["A", "B", "C", "D"].map((letter) => {
                              const isSelected = userVal.toUpperCase() === letter;
                              const isOptionCorrect =
                                q.correctLabel?.toUpperCase() === letter;

                              let stateClass = "";
                              if (isRevealed && hasKey) {
                                if (isOptionCorrect) stateClass = "is-correct";
                                else if (isSelected) stateClass = "is-wrong";
                              } else if (isSelected) {
                                stateClass = "is-selected";
                              }

                              return (
                                <button
                                  key={letter}
                                  type="button"
                                  disabled={studyMode === "exam" && isPartSubmitted}
                                  className={`exam-pill-btn ${stateClass}`}
                                  onClick={() => handleAnswerChange(q.id, letter)}
                                >
                                  Text {letter}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="exam-q-foot">
                          {studyMode === "practice" && !isRevealed && (
                            <button
                              type="button"
                              className="exam-check-btn"
                              onClick={() => handleCheckSingle(q.id)}
                            >
                              Kiểm tra đáp án
                            </button>
                          )}

                          {isRevealed && (
                            <div className="exam-feedback">
                              {!hasKey ? (
                                <span className="exam-feedback-neutral">
                                  Câu này chưa có đáp án tự động trong file nguồn.
                                </span>
                              ) : isCorrect ? (
                                <span className="exam-feedback-ok">✓ Chính xác!</span>
                              ) : (
                                <span className="exam-feedback-err">
                                  ✕ Chưa đúng. Đáp án đúng:{" "}
                                  <strong>
                                    {q.format === "fill"
                                      ? (q.acceptedAnswers || []).join(" / ")
                                      : q.correctLabel?.toUpperCase()}
                                  </strong>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    </div>
                  );
                })}

                <div className="exam-submit-bar">
                  <div className="exam-progress-info">
                    Đã trả lời:{" "}
                    <strong>
                      {partStats.answered}/{partStats.total}
                    </strong>{" "}
                    câu
                  </div>

                  {studyMode === "practice" ? (
                    <button
                      type="button"
                      className="exam-btn exam-btn--primary"
                      onClick={handleCheckAllPractice}
                    >
                      Hiện tất cả đáp án Part {activePart.partNumber}
                    </button>
                  ) : !isPartSubmitted ? (
                    <button
                      type="button"
                      className="exam-btn exam-btn--primary"
                      onClick={handleSubmitPart}
                    >
                      Nộp bài & Chấm điểm
                    </button>
                  ) : (
                    <div className="exam-score-result">
                      <span>
                        Kết quả:{" "}
                        <strong>
                          {partStats.correct}/{partStats.total}
                        </strong>{" "}
                        điểm (
                        {partStats.total > 0
                          ? Math.round((partStats.correct / partStats.total) * 100)
                          : 0}
                        %) • Thời gian: {formatTimer(elapsedSeconds)}
                      </span>
                      <button
                        type="button"
                        className="exam-btn exam-btn--outline"
                        onClick={handleResetPart}
                      >
                        Làm lại phần này
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </div>

      {showImportModal && (
        <div
          className="exam-modal-backdrop"
          onClick={() => setShowImportModal(false)}
        >
          <div className="exam-modal" onClick={(e) => e.stopPropagation()}>
            <div className="exam-modal-head">
              <h2>Tải dữ liệu đề thi lên</h2>
              <button
                type="button"
                className="exam-modal-close"
                onClick={() => setShowImportModal(false)}
              >
                ×
              </button>
            </div>

            <div className="exam-modal-tabs">
              <button
                type="button"
                className={importTab === "text" ? "is-active" : ""}
                onClick={() => setImportTab("text")}
              >
                Dán đề Google Forms / File .TXT
              </button>
              <button
                type="button"
                className={importTab === "json" ? "is-active" : ""}
                onClick={() => setImportTab("json")}
              >
                Tải file .JSON
              </button>
            </div>

            {importTab === "text" ? (
              <div className="exam-modal-body">
                <p className="exam-modal-hint">
                  Hệ thống tự động nhận diện định dạng Google Forms bạn gửi (
                  <code>Listening Part 1–4</code>, <code>Reading Part 1–4</code>, đáp án{" "}
                  <code>A./B./C.</code> hoặc <code>a)/b)/c)</code>, mục{" "}
                  <code>Câu trả lời đúng</code>).
                </p>

                <label className="exam-field-label">
                  Tên bộ đề
                  <input
                    type="text"
                    className="exam-text-input"
                    value={importTitle}
                    onChange={(e) => setImportTitle(e.target.value)}
                    placeholder="Ví dụ: Đề ôn B2 Tiếng Anh - Bộ 1"
                  />
                </label>

                <div className="exam-file-drop">
                  <label className="exam-btn exam-btn--outline exam-upload-label">
                    Chọn file .TXT từ máy tính
                    <input
                      type="file"
                      accept=".txt,text/plain"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileUpload(f, "text");
                      }}
                    />
                  </label>
                  <span>hoặc dán trực tiếp nội dung đề vào ô bên dưới:</span>
                </div>

                <textarea
                  className="exam-textarea"
                  rows={10}
                  value={importRawText}
                  onChange={(e) => setImportRawText(e.target.value)}
                  placeholder={`Ví dụ:\nListening Part 1\n1. *\n1/1\nA. ...\nB. ...\nC. ...\nCâu trả lời đúng\nA. ...`}
                />

                {importError && <p className="exam-error-msg">{importError}</p>}
                {importSuccess && <p className="exam-success-msg">{importSuccess}</p>}

                <div className="exam-modal-foot">
                  <button
                    type="button"
                    className="exam-btn exam-btn--ghost"
                    onClick={() => setShowImportModal(false)}
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    className="exam-btn exam-btn--primary"
                    onClick={handleParseAndSaveText}
                  >
                    Phân tích & Tạo đề ôn thi
                  </button>
                </div>
              </div>
            ) : (
              <div className="exam-modal-body">
                <p className="exam-modal-hint">
                  Chọn file <code>.json</code> đã xuất từ trang này hoặc theo cấu trúc{" "}
                  <code>ExamSet[]</code> để khôi phục nhanh toàn bộ đề thi, bài đọc và đáp án.
                </p>

                <div className="exam-file-drop">
                  <label className="exam-btn exam-btn--primary exam-upload-label">
                    Chọn file .JSON
                    <input
                      type="file"
                      accept=".json,application/json"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileUpload(f, "json");
                      }}
                    />
                  </label>
                </div>

                {importError && <p className="exam-error-msg">{importError}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {showEditPassage && activePart && (
        <div
          className="exam-modal-backdrop"
          onClick={() => setShowEditPassage(false)}
        >
          <div className="exam-modal" onClick={(e) => e.stopPropagation()}>
            <div className="exam-modal-head">
              <h2>Cập nhật bài đọc / Ảnh đề ({activePart.title})</h2>
              <button
                type="button"
                className="exam-modal-close"
                onClick={() => setShowEditPassage(false)}
              >
                ×
              </button>
            </div>

            <div className="exam-modal-body">
              <label className="exam-field-label">
                Tiêu đề bài đọc / Ghi chú
                <input
                  type="text"
                  className="exam-text-input"
                  value={editPassageTitle}
                  onChange={(e) => setEditPassageTitle(e.target.value)}
                />
              </label>

              <div className="exam-file-drop">
                <label className="exam-btn exam-btn--outline exam-upload-label">
                  Tải ảnh bài đọc / phiếu ghi chú (PNG, JPG)
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handlePassageImageFile(f);
                    }}
                  />
                </label>
                {editPassageImage && (
                  <button
                    type="button"
                    className="exam-btn exam-btn--ghost"
                    onClick={() => setEditPassageImage(undefined)}
                  >
                    Xoá ảnh
                  </button>
                )}
              </div>

              {editPassageImage && (
                <img
                  src={editPassageImage}
                  alt="Preview"
                  className="exam-edit-preview-img"
                />
              )}

              {activePart.format === "text-match" && activePart.matchingTexts ? (
                <div className="exam-matching-editors">
                  {activePart.matchingTexts.map((m) => (
                    <label className="exam-field-label" key={m.label}>
                      Đoạn Text {m.label}
                      <textarea
                        className="exam-textarea"
                        rows={3}
                        value={editMatchingTexts[m.label] ?? m.content}
                        onChange={(e) =>
                          setEditMatchingTexts((prev) => ({
                            ...prev,
                            [m.label]: e.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <label className="exam-field-label">
                  Nội dung bài đọc (với Part 2 giữ nguyên các chỗ trống dạng (1) ______)
                  <textarea
                    className="exam-textarea"
                    rows={8}
                    value={editPassageBody}
                    onChange={(e) => setEditPassageBody(e.target.value)}
                  />
                </label>
              )}

              <div className="exam-modal-foot">
                <button
                  type="button"
                  className="exam-btn exam-btn--ghost"
                  onClick={() => setShowEditPassage(false)}
                >
                  Huỷ
                </button>
                <button
                  type="button"
                  className="exam-btn exam-btn--primary"
                  onClick={handleSavePassageEdit}
                >
                  Lưu thay đổi
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {zoomImageUrl && (
        <div
          className="exam-modal-backdrop"
          onClick={() => setZoomImageUrl(null)}
        >
          <div className="exam-lightbox" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="exam-lightbox-close"
              onClick={() => setZoomImageUrl(null)}
            >
              ×
            </button>
            <img src={zoomImageUrl} alt="Zoomed passage" className="exam-lightbox-img" />
          </div>
        </div>
      )}
    </div>
  );
}
