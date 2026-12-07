import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import "./onboarding.css";
import { ExperienceHub } from "./ExperienceHub";
import { getAnonymousLearnerId, trackActivity, trackActivityOnce } from "./analytics";
import { authConfigured, initializeAuth, login, logout as signOut, refreshToken } from "./auth";
import { parseLessonBody, parseLessonInline } from "./lessonBody";
import { CalculatorButton, CalculatorPanel, calculatorProfileFor } from "./calculator/Calculator";
import { toggleNumericSign } from "./numericAnswer";
import { WavePlayground } from "./wave/WavePlayground";
import { MathMasteryPanel } from "./math/MathMasteryPanel";
import { registerRustAssist } from "./rustMonaco";
import { markerRanges, problemCount, useLiveCheck, type LiveCheckState } from "./liveCheck";
import { availableLessonSlugs, readReferenceMode, saveReferenceMode } from "./referenceMode";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clipboard,
  Code2,
  Flame,
  GripHorizontal,
  FolderKanban,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  LogIn,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";

type Choice = { id: string; text: string };
type CircuitNode = { id: string; label: string; x: number; y: number; ground: boolean };
type CircuitComponent = { id: string; kind: string; label: string; fromNode: string; toNode: string; value?: string };
type CircuitMeasurement = { meterMode: string; redNode: string; blackNode: string; value?: number | null; unit: string; display: string };
type CircuitDefinition = {
  title: string;
  description: string;
  safetyNote: string;
  meterModes: string[];
  nodes: CircuitNode[];
  components: CircuitComponent[];
  measurements: CircuitMeasurement[];
  task: { instruction: string; diagnosisChoices: Choice[] };
};
type Exercise = {
  kind: "MultipleChoice" | "Code" | "Presentation" | "Numeric" | "Circuit";
  title: string;
  prompt: string;
  requirements: string[];
  starterCode?: string;
  choices: Choice[];
  hint: string;
  tests: string[];
  expectedNumeric?: number;
  tolerance?: number;
  unit?: string;
  unitConversions?: Record<string, number>;
  workedSolution?: string;
  circuit?: CircuitDefinition;
};
type Lesson = {
  slug: string;
  module: string;
  order: number;
  title: string;
  subtitle: string;
  concept: string;
  body: string;
  example: string;
  exercise: Exercise;
  nextSlug?: string;
  version: {
    language: string;
    framework: string;
    lastReviewed: string;
    sourceUrl: string;
  };
};
type Course = {
  id: string;
  title: string;
  languageId: string;
  languageVersion: string;
  frameworkVersion: string;
  lastReviewed: string;
  modules: {
    title: string;
    level: string;
    lessons: { slug: string; title: string; order: number }[];
  }[];
};
type CourseCatalogItem = {
  id: string;
  title: string;
  languageId: string;
  languageVersion: string;
  frameworkVersion: string;
  available: boolean;
};
const courseBadgeText = (course: { id: string; languageId: string }) =>
  course.id === "algebra-1"
    ? "x²"
    : course.id === "prealgebra"
    ? "a+b"
    : course.id === "react-lite"
    ? "⚛L"
    : course.languageId === "react"
      ? "⚛"
      : course.languageId === "python"
        ? "Py"
        : course.languageId === "sqlite"
          ? "SQL"
          : course.languageId === "linux"
            ? "$_"
            : course.languageId === "kubernetes"
              ? "K8s"
              : course.languageId === "rust"
                ? "Rs"
                : course.languageId === "claude"
                  ? "AI"
                  : course.languageId === "computing"
                    ? "01"
                    : course.languageId === "electrical-engineering"
                      ? "EE"
                      : course.languageId === "math"
                      ? "f(x)"
                      : course.languageId === "llm"
                      ? "LLM"
                      : course.languageId === "git"
                        ? "Git"
                        : course.languageId === "web"
                          ? "WEB"
                          : course.languageId === "csharp"
                            ? "C#"
                            : course.languageId.slice(0, 3).toUpperCase();

// One colour per course so learners can tell tracks apart at a glance. Each pair is
// [light end, dark end] of the badge gradient; white text stays readable on both.
const courseBadgeColors: Record<string, [string, string]> = {
  "computing-foundations": ["#6366f1", "#3730a3"],
  "electrical-engineering-foundations": ["#ca8a04", "#854d0e"],
  prealgebra: ["#0d9488", "#115e59"],
  "algebra-1": ["#16a34a", "#166534"],
  precalculus: ["#db2777", "#9d174d"],
  "git-cli": ["#ea580c", "#9a3412"],
  "web-development-basics": ["#ef4444", "#b91c1c"],
  "tailwind-css": ["#0891b2", "#155e75"],
  sqlite: ["#3b82f6", "#1d4ed8"],
  "linux-cli-bash-vim": ["#64748b", "#334155"],
  kubernetes: ["#8b5cf6", "#5b21b6"],
  "react-enterprise": ["#0284c7", "#075985"],
  "react-lite": ["#38bdf8", "#0369a1"],
  "csharp-dotnet": ["#a855f7", "#6b21a8"],
  "python-web": ["#65a30d", "#3f6212"],
  "rust-systems": ["#b45309", "#78350f"],
  "claude-engineering": ["#d97757", "#a64b2a"],
  "ai-llm-engineering": ["#c026d3", "#86198f"],
};
const defaultBadgeColors: [string, string] = ["#8a63c9", "#5a3a96"];

// Deliberately not the `language-badge` class: the dark theme repaints that one with the accent colour.
function CourseBadge({
  course,
  className,
}: {
  course: { id: string; languageId: string };
  className: string;
}) {
  const [from, to] = courseBadgeColors[course.id] ?? defaultBadgeColors;
  return (
    <span
      className={`course-badge rounded text-white ${className}`}
      style={{
        background: `linear-gradient(135deg, ${from}, ${to})`,
        boxShadow: `0 4px 14px ${to}66`,
      }}
    >
      {courseBadgeText(course)}
    </span>
  );
}

type CodeReview = { summary: string; suggestions: string[] };
type Result = {
  passed: boolean;
  passingTests: number;
  totalTests: number;
  feedback: string;
  nextLessonSlug?: string;
  codeReview?: CodeReview;
  workedSolution?: string;
  circuitReading?: { value?: number | null; unit: string; display: string };
  checks?: CheckResult[];
};
/** One part of an exercise (usually one function the learner wrote) and how its checks went. */
type CheckResult = {
  name: string;
  passed: boolean;
  line?: number | null;
  details: string[];
  passingChecks: number;
  totalChecks: number;
};
type HookPlaygroundResult = {
  matcherMatched: boolean;
  executed: boolean;
  exitCode?: number | null;
  outcome: string;
  summary: string;
  reason?: string | null;
  stdout: string;
  stderr: string;
  inputJson: string;
};
type Account = {
  token: string;
  displayName: string;
  email: string;
  subject: string;
};
type Workspace =
  "learn" | "practice" | "projects" | "dashboard" | "community" | "coach";
const api = import.meta.env.VITE_API_BASE_URL ?? "";
const donationUrl = import.meta.env.VITE_DONATION_URL?.trim();
// Orange is the default; the first entry is also the fallback for unknown stored values.
const accentOptions = [
  { id: "orange", label: "Orange", value: "#ff9138" },
  { id: "purple", label: "Purple", value: "#b981ff" },
  { id: "pink", label: "Pink", value: "#ff4fa3" },
  { id: "green", label: "Green", value: "#42f58d" },
  { id: "cyan", label: "Cyan", value: "#28dfff" },
  { id: "red", label: "Red", value: "#ff4d5f" },
  { id: "yellow", label: "Yellow", value: "#ffe34f" },
];
const applyAccent = (accent: string) => {
  const color =
    accentOptions.find((option) => option.id === accent)?.value ??
    accentOptions[0].value;
  document.documentElement.dataset.accent = accent;
  const favicon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0f0d17"/><path d="M14 34h17L25 52l25-28H34l6-12z" fill="${color}"/></svg>`)}`;
  document
    .querySelector<HTMLLinkElement>('link[rel="icon"]')
    ?.setAttribute("href", favicon);
};
const defaultCourseId = "csharp-dotnet";
type LearningLocation = { courseId: string | null; lessonSlug: string | null };
const parseLearningLocation = (pathname: string): LearningLocation => {
  const parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== "courses" || !parts[1]) return { courseId: null, lessonSlug: null };
  if (parts.length === 2) return { courseId: parts[1], lessonSlug: null };
  if (parts.length === 4 && parts[2] === "lessons" && parts[3])
    return { courseId: parts[1], lessonSlug: parts[3] };
  return { courseId: null, lessonSlug: null };
};
const coursePath = (courseId: string) => `/courses/${encodeURIComponent(courseId)}`;
const lessonPath = (courseId: string, lessonSlug: string) =>
  `${coursePath(courseId)}/lessons/${encodeURIComponent(lessonSlug)}`;
const learnerId = getAnonymousLearnerId();
const progressStorageKey = (owner: string) =>
  `pathway-completed-lessons:${owner}`;
const readProgress = (owner: string) => {
  const saved = localStorage.getItem(progressStorageKey(owner));
  return saved ? (JSON.parse(saved) as string[]) : [];
};
const apiHeaders = (account: Account | null): Record<string, string> =>
  account
    ? {
        "content-type": "application/json",
        Authorization: `Bearer ${account.token}`,
      }
    : { "content-type": "application/json", "X-Learner-Id": learnerId };

function App() {
  const initialLocation = parseLearningLocation(window.location.pathname);
  const [course, setCourse] = useState<Course | null>(null);
  const [courseId, setCourseId] = useState(
    () => initialLocation.courseId ?? localStorage.getItem("pathway-course-id") ?? defaultCourseId,
  );
  const requestedLessonRef = useRef<string | null>(initialLocation.lessonSlug);
  const [routeVersion, setRouteVersion] = useState(0);
  // The base URL is the course catalogue, not a redirect to the last course. The last
  // course is remembered only to offer "Continue" on that page.
  const [view, setView] = useState<"home" | "course">(() =>
    initialLocation.courseId ? "course" : "home",
  );
  const [navOpen, setNavOpen] = useState(false);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [answer, setAnswer] = useState("");
  const [unit, setUnit] = useState("");
  const [meterMode, setMeterMode] = useState("");
  const [redProbe, setRedProbe] = useState("");
  const [blackProbe, setBlackProbe] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");
  const [completed, setCompleted] = useState<string[]>(() =>
    readProgress(`guest:${learnerId}`),
  );
  const [account, setAccount] = useState<Account | null>(null);
  const progressOwner = account
    ? `user:${account.subject}`
    : `guest:${learnerId}`;
  const accountIdentity = account?.subject || "guest";
  const [onboarding, setOnboarding] = useState(
    () => !localStorage.getItem("pathway-onboarding-complete"),
  );
  const [workspace, setWorkspace] = useState<Workspace>("learn");
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  // Reference mode is a per-device setting: it opens every lesson for browsing and never
  // changes progress. See referenceMode.ts.
  const [referenceMode, setReferenceMode] = useState(() => readReferenceMode(localStorage));
  useEffect(() => {
    trackActivityOnce("session_start", { eventType: "session_start" });
  }, []);
  useEffect(() => {
    trackActivityOnce(`course:${courseId}`, {
      eventType: "course_view",
      courseId,
    });
  }, [courseId]);
  useEffect(() => {
    if (!lesson) return;
    trackActivityOnce(`lesson:${lesson.slug}`, {
      eventType: "lesson_view",
      courseId,
      lessonSlug: lesson.slug,
    });
  }, [courseId, lesson?.slug]);
  useEffect(() => {
    trackActivityOnce(`workspace:${workspace}`, {
      eventType: "workspace_view",
      courseId,
      lessonSlug: lesson?.slug,
      workspace,
    });
  }, [courseId, lesson?.slug, workspace]);
  useEffect(
    () => applyAccent(localStorage.getItem("pathway-accent") ?? "orange"),
    [],
  );
  useEffect(() => {
    if (view === "home") document.title = "Pathway — Choose a course";
    else if (course)
      document.title = `Pathway — ${course.languageId === "claude" ? "Claude Engineering" : course.languageId === "computing" ? "Computing Foundations" : course.languageId === "electrical-engineering" ? "Electrical Engineering" : course.id === "prealgebra" ? "Pre-algebra" : course.id === "algebra-1" ? "Algebra I" : course.languageId === "math" ? "Precalculus" : course.languageId === "llm" ? "How AI Works" : course.languageId === "git" ? "Git CLI" : course.id === "react-lite" ? "React Lite 2026" : course.id === "react-enterprise" ? "React 2026" : course.languageId === "web" ? "Web Development Basics" : course.languageId === "sqlite" ? "SQLite" : course.languageId === "linux" ? "Linux CLI / Bash / Vim" : course.languageId === "kubernetes" ? "Kubernetes" : `Learn ${course.languageId === "python" ? "Python" : course.languageId === "rust" ? "Rust" : "C#"}`}`;
  }, [course, view]);
  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  };
  const toggleReferenceMode = () => {
    const next = !referenceMode;
    setReferenceMode(next);
    saveReferenceMode(localStorage, next);
    notify(
      next
        ? "Reference mode is on. Every lesson is open, and quizzes are optional."
        : "Reference mode is off. Lessons unlock as you complete them.",
    );
  };
  const lockedLessonNotice = () =>
    notify("Complete the previous lesson to unlock this one. Or turn on Reference mode to browse every lesson.");
  useEffect(() => {
    initializeAuth()
      .then(setAccount)
      .catch(() => notify("Sign-in could not be initialized."));
  }, []);
  useEffect(() => {
    if (!authConfigured || !account) return;
    const refresh = window.setInterval(
      () =>
        refreshToken()
          .then((refreshedToken) => {
            if (refreshedToken)
              setAccount((current) =>
                current && current.token !== refreshedToken
                  ? { ...current, token: refreshedToken }
                  : current,
              );
          })
          .catch(() => {
            setAccount(null);
            void login(false);
          }),
      30_000,
    );
    return () => window.clearInterval(refresh);
  }, [account]);
  const navigateToCourse = (id: string, historyMode: "push" | "replace" = "push") => {
    localStorage.setItem("pathway-course-id", id);
    requestedLessonRef.current = null;
    setCourseId(id);
    setRouteVersion((current) => current + 1);
    setWorkspace("learn");
    setView("course");
    setNavOpen(false);
    window.history[historyMode === "push" ? "pushState" : "replaceState"]({}, "", coursePath(id));
  };
  const goHome = () => {
    setNavOpen(false);
    setWorkspace("learn");
    setView("home");
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
  };
  const loadLesson = async (slug: string, historyMode: "push" | "replace" | "none" = "push") => {
    setLoading(true);
    setResult(null);
    setAnswer("");
    setUnit("");
    setMeterMode("");
    setRedProbe("");
    setBlackProbe("");
    setDiagnosis("");
    try {
      const response = await fetch(`${api}/api/lessons/${slug}`);
      if (!response.ok) throw Error();
      const next: Lesson = await response.json();
      setLesson(next);
      requestedLessonRef.current = next.slug;
      setCode(next.exercise.starterCode ?? "");
      setUnit(next.exercise.unit ?? "");
      if (historyMode !== "none") {
        window.history[historyMode === "push" ? "pushState" : "replaceState"]({}, "", lessonPath(courseId, next.slug));
      }
    } catch {
      notify("Could not load that lesson. Check the API connection.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    fetch(`${api}/api/courses/${courseId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(async (nextCourse: Course) => {
        const ordered = nextCourse.modules
          .flatMap((module) => module.lessons)
          .sort((a, b) => a.order - b.order);
        if (!ordered.length) throw Error();
        const progress = await fetch(`${api}/api/progress`, { headers: apiHeaders(account) })
          .then((r) => (r.ok ? r.json() : null));
        const stored = nextCourse.languageId === "math"
          ? (progress?.completedLessonSlugs ?? [])
          : (progress?.completedLessonSlugs ?? readProgress(progressOwner));
        const requestedLessonSlug = requestedLessonRef.current;
        const requested = requestedLessonSlug && ordered.some((item) => item.slug === requestedLessonSlug)
          ? requestedLessonSlug
          : null;
        const currentLocation = parseLearningLocation(window.location.pathname);
        const explicitCourseOnlyRoute =
          currentLocation.courseId === courseId && currentLocation.lessonSlug === null;
        const nextAvailable = ordered.find((item) => !stored.includes(item.slug))?.slug ?? ordered.at(-1)!.slug;
        const targetSlug = requested ?? (explicitCourseOnlyRoute ? nextAvailable : ordered[0].slug);
        const lessonResponse = await fetch(`${api}/api/lessons/${targetSlug}`);
        if (!lessonResponse.ok) throw Error();
        const nextLesson: Lesson = await lessonResponse.json();
        return [nextCourse, nextLesson, stored] as const;
      })
      .then(([nextCourse, nextLesson, stored]) => {
        setCourse(nextCourse);
        setLesson(nextLesson);
        requestedLessonRef.current = nextLesson.slug;
        setCode(nextLesson.exercise.starterCode ?? "");
        setAnswer("");
        setUnit(nextLesson.exercise.unit ?? "");
        setMeterMode("");
        setRedProbe("");
        setBlackProbe("");
        setDiagnosis("");
        setCompleted(stored);
        if (view === "course") localStorage.setItem("pathway-course-id", nextCourse.id);
        localStorage.setItem(progressStorageKey(progressOwner), JSON.stringify(stored));
        // Only canonicalize a course URL. On the base URL the catalogue stays put.
        const canonical = lessonPath(nextCourse.id, nextLesson.slug);
        if (
          parseLearningLocation(window.location.pathname).courseId !== null &&
          window.location.pathname !== canonical
        )
          window.history.replaceState({}, "", canonical);
      })
      .catch(() => notify("Start the API to load the curriculum."))
      .finally(() => setLoading(false));
  }, [accountIdentity, courseId, routeVersion]);

  useEffect(() => {
    const onPopState = () => {
      const location = parseLearningLocation(window.location.pathname);
      setNavOpen(false);
      if (!location.courseId) {
        setWorkspace("learn");
        setView("home");
        return;
      }
      setView("course");
      localStorage.setItem("pathway-course-id", location.courseId);
      requestedLessonRef.current = location.lessonSlug;
      setCourseId(location.courseId);
      setRouteVersion((current) => current + 1);
      setWorkspace("learn");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const submit = async () => {
    if (!lesson) return;
    if (lesson.exercise.kind === "MultipleChoice" && !answer)
      return notify("Choose an answer first.");
    if (lesson.exercise.kind === "Numeric" && !answer.trim())
      return notify("Enter a numeric answer first.");
    if (lesson.exercise.kind === "Circuit" && (!meterMode || !redProbe || !blackProbe))
      return notify("Choose a meter mode and place both probes first.");
    if (lesson.exercise.kind === "Circuit" && lesson.exercise.circuit?.task.diagnosisChoices.length && !diagnosis)
      return notify("Choose a diagnosis before checking your circuit.");
    // One submission at a time: a second click or ⌘↵ while the tests run would grade the same code twice.
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const response = await fetch(`${api}/api/submissions/validate`, {
        method: "POST",
        headers: apiHeaders(account),
        body: JSON.stringify({ lessonSlug: lesson.slug, answer, code, unit, meterMode, redProbe, blackProbe, diagnosis }),
      });
      if (response.status === 401 && !account) {
        notify("Sign in to run code exercises. Your guest progress stays on this device.");
        return;
      }
      if (!response.ok) throw Error();
      const next: Result = await response.json();
      setResult(next);
      void trackActivity({
        eventType: "exercise_submit",
        courseId,
        lessonSlug: lesson.slug,
        workspace,
        detail: next.passed ? "passed" : "failed",
      });
      if (next.passed) {
        if (course?.languageId !== "math") setCompleted((current) => {
          const updated = [...new Set([...current, lesson.slug])];
          localStorage.setItem(
            progressStorageKey(progressOwner),
            JSON.stringify(updated),
          );
          return updated;
        });
        notify(next.feedback);
      }
    } catch {
      notify("Validation service is unavailable. Try again shortly.");
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void submit();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  const logout = () => {
    setCompleted(readProgress(`guest:${learnerId}`));
    setAccount(null);
    void signOut();
  };
  // The catalogue needs only the course list, so it renders even while a course is loading
  // or if the remembered course fails to load.
  if (view === "home" && !onboarding)
    return (
      <CourseHome
        activeCourseId={localStorage.getItem("pathway-course-id")}
        account={account}
        onOpenCourse={(id) => navigateToCourse(id)}
        onSignIn={() => void login(false)}
        onLogout={logout}
      />
    );
  if (loading && !lesson)
    return (
      <div className="app-dark grid min-h-screen place-items-center bg-canvas font-display text-2xl text-forest">
        Loading your learning path…
      </div>
    );
  if (!lesson || !course)
    return (
      <div className="app-dark grid min-h-screen place-items-center bg-canvas text-sm text-[#687169]">
        The curriculum API is unavailable.
      </div>
    );
  if (onboarding)
    return (
      <Onboarding
        course={course}
        selectedCourseId={courseId}
        onSelectCourse={(id) => {
          navigateToCourse(id);
        }}
        onComplete={(nextAccount) => {
          if (nextAccount) setAccount(nextAccount);
          localStorage.setItem("pathway-onboarding-complete", "true");
          setOnboarding(false);
          navigateToCourse(courseId, "replace");
        }}
      />
    );
  const hasPassed = result?.passed === true;
  const orderedLessons = course.modules
    .flatMap((module) => module.lessons)
    .sort((a, b) => a.order - b.order);
  const available = availableLessonSlugs(
    orderedLessons.map((item) => item.slug),
    completed,
    course.languageId === "claude" || referenceMode,
  );
  const currentLessonIndex = orderedLessons.findIndex(
    (item) => item.slug === lesson.slug,
  );
  const previousLessonSlug =
    currentLessonIndex > 0 ? orderedLessons[currentLessonIndex - 1].slug : null;
  if (
    workspace === "dashboard" ||
    workspace === "projects" ||
    workspace === "community" ||
    workspace === "coach"
  )
    return (
      <div className="app-dark min-h-screen bg-canvas lg:flex">
        <Sidebar
          course={course}
          current={lesson.slug}
          completed={completed}
          available={available}
          workspace={workspace}
          onNavigate={setWorkspace}
          onChangeCourse={(id) => {
            navigateToCourse(id);
          }}
          onSelect={loadLesson}
          onLocked={lockedLessonNotice}
          referenceMode={referenceMode}
          onToggleReferenceMode={toggleReferenceMode}
          onHome={goHome}
          drawerOpen={navOpen}
          onDrawerClose={() => setNavOpen(false)}
          onSignIn={account ? undefined : () => void login(false)}
          onSignOut={account ? logout : undefined}
        />
        <main className="min-w-0 flex-1">
          <header className="top-shell flex h-[70px] items-center justify-between border-b border-[#3b3052] bg-[#0f0d17] px-4 sm:px-10">
            <div className="flex min-w-0 items-center gap-2">
              <MobileMenuButton onOpen={() => setNavOpen(true)} />
              <p className="truncate text-sm text-[#bdb2cf]">
                ‹{" "}
                <span>
                  {
                    {
                      dashboard: "Progress dashboard",
                      projects: "Project studio",
                      community: "Community",
                      coach: "Guided coach",
                    }[workspace]
                  }
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3">
              {donationUrl && (
                <a
                  href={donationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden rounded-md bg-pine px-3 py-2 text-xs font-bold text-white sm:block"
                >
                  Support Pathway
                </a>
              )}
              {account ? (
                <ProfileMenu account={account} onLogout={logout} />
              ) : (
                <button
                  onClick={() => void login(false)}
                  className="hidden rounded-md border border-[#7652a6] px-3 py-1.5 text-xs font-semibold text-[#e2d3ff] hover:bg-[#7a43c52b] sm:block"
                >
                  Sign in
                </button>
              )}
              <button
                onClick={() => notify("No new notifications.")}
                className="relative text-[#bdb2cf]"
                aria-label="Notifications"
              >
                <Bell size={19} />
                <i className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-[#e86f49]" />
              </button>
            </div>
          </header>
          <ExperienceHub
            view={workspace}
            course={course}
            completed={completed}
            onSelectLesson={(slug) => {
              setWorkspace("learn");
              void loadLesson(slug);
            }}
            onNotice={notify}
          />
        </main>
        <div
          className={`app-toast fixed bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-md bg-[#26342d] px-4 py-2.5 text-xs text-white transition ${toast ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
        >
          {toast}
        </div>
      </div>
    );
  const calculatorProfile = calculatorProfileFor(course?.languageId);
  return (
    <div className="app-dark min-h-screen bg-canvas lg:flex">
      {calculatorProfile && (
        <CalculatorPanel
          open={calculatorOpen}
          onClose={() => setCalculatorOpen(false)}
          siPrefixes={calculatorProfile.siPrefixes}
          onUseValue={
            workspace === "learn" && lesson.exercise.kind === "Numeric"
              ? (value) => {
                  setAnswer(value);
                  notify("Answer filled in. Check the unit, then press Check answer.");
                }
              : undefined
          }
        />
      )}
      <Sidebar
        course={course}
        current={lesson.slug}
        completed={completed}
        available={available}
        workspace={workspace}
        onNavigate={setWorkspace}
        onChangeCourse={(id) => {
          navigateToCourse(id);
          setWorkspace("learn");
        }}
        onSelect={loadLesson}
        onLocked={lockedLessonNotice}
        referenceMode={referenceMode}
        onToggleReferenceMode={toggleReferenceMode}
        onHome={goHome}
        drawerOpen={navOpen}
        onDrawerClose={() => setNavOpen(false)}
        onSignIn={account ? undefined : () => void login(false)}
        onSignOut={account ? logout : undefined}
      />
      <main className="min-w-0 flex-1">
        <header className="top-shell flex h-[70px] items-center justify-between border-b border-[#e4e1d8] bg-[#faf8f2] px-4 sm:px-10">
          <div className="flex min-w-0 items-center gap-2">
            <MobileMenuButton onOpen={() => setNavOpen(true)} />
            <p className="truncate text-sm text-[#70766f]">
              ‹{" "}
              <span>
                {workspace === "learn"
                  ? lesson.module
                  : workspace === "practice"
                    ? "Practice"
                    : "Projects"}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            {referenceMode && (
              <button
                type="button"
                onClick={toggleReferenceMode}
                title="Turn off Reference mode"
                className="flex items-center gap-1.5 rounded-full border border-[#c9b3ea] bg-[#f3ecfc] px-2.5 py-1 text-[11px] font-bold text-[#5f37a1]"
              >
                <BookOpen size={12} /> Reference mode
              </button>
            )}
            {calculatorProfile && (
              <CalculatorButton open={calculatorOpen} onToggle={() => setCalculatorOpen((open) => !open)} />
            )}
            <a
              href={lesson.version.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden text-xs text-[#70766f] sm:block"
            >
              {lesson.version.language} · {lesson.version.framework}
            </a>
            {donationUrl && (
              <a
                href={donationUrl}
                target="_blank"
                rel="noreferrer"
                className="hidden rounded-md bg-pine px-3 py-2 text-xs font-bold text-white sm:block"
              >
                Support Pathway
              </a>
            )}
            {account ? (
              <ProfileMenu account={account} onLogout={logout} />
            ) : (
              <button
                onClick={() => void login(false)}
                className="hidden rounded-md border border-[#7652a6] px-3 py-1.5 text-xs font-semibold text-[#e2d3ff] hover:bg-[#7a43c52b] sm:block"
              >
                Sign in
              </button>
            )}
            <button
              onClick={() => notify("No new notifications.")}
              className="relative text-[#70766f]"
              aria-label="Notifications"
            >
              <Bell size={19} />
              <i className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-[#e86f49]" />
            </button>
          </div>
        </header>
        {workspace === "learn" ? (
          <section className="flex min-h-[calc(100vh-70px)] w-full flex-col">
            <LessonContent lesson={lesson} />
            {lesson.exercise.kind === "Presentation" ? (
              <PresentationPanel
                lesson={lesson}
                canGoBack={previousLessonSlug !== null}
                onBack={() => previousLessonSlug && loadLesson(previousLessonSlug)}
                onNext={() => lesson.nextSlug && loadLesson(lesson.nextSlug)}
              />
            ) : (
              <div className="min-w-0 w-full">
              <ExercisePanel
                lesson={lesson}
                answer={answer}
                setAnswer={setAnswer}
                unit={unit}
                setUnit={setUnit}
                meterMode={meterMode}
                setMeterMode={setMeterMode}
                redProbe={redProbe}
                setRedProbe={setRedProbe}
                blackProbe={blackProbe}
                setBlackProbe={setBlackProbe}
                diagnosis={diagnosis}
                setDiagnosis={setDiagnosis}
                code={code}
                setCode={setCode}
                result={result}
                passed={hasPassed}
                submit={submit}
                checking={checking}
                onReset={() => setCode(lesson.exercise.starterCode ?? "")}
                onNext={() => lesson.nextSlug && loadLesson(lesson.nextSlug)}
                allowNext={course.languageId !== "math"}
                referenceMode={referenceMode}
                headers={() => apiHeaders(account)}
                signedIn={Boolean(account)}
              />
              {course.languageId === "math" && <MathMasteryPanel key={lesson.slug} slug={lesson.slug} api={api}
                headers={() => apiHeaders(account)} guidedPassed={hasPassed} mastered={completed.includes(lesson.slug)}
                onMastered={() => setCompleted(current => {
                  const updated = [...new Set([...current, lesson.slug])];
                  localStorage.setItem(progressStorageKey(progressOwner), JSON.stringify(updated));
                  return updated;
                })}
                onNext={() => lesson.nextSlug && loadLesson(lesson.nextSlug)} />}
              </div>
            )}
          </section>
        ) : (
          <WorkspacePanel
            workspace={workspace}
            course={course}
            completed={completed}
            available={available}
            onLearn={() => setWorkspace("learn")}
            onSelect={(slug) => {
              setWorkspace("learn");
              void loadLesson(slug);
            }}
            onLocked={lockedLessonNotice}
            referenceMode={referenceMode}
          />
        )}
      </main>
      <div
        className={`app-toast fixed bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-md bg-[#26342d] px-4 py-2.5 text-xs text-white transition ${toast ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
      >
        {toast}
      </div>
    </div>
  );
}

function Onboarding({
  course,
  selectedCourseId,
  onSelectCourse,
  onComplete,
}: {
  course: Course;
  selectedCourseId: string;
  onSelectCourse: (courseId: string) => void;
  onComplete: (account: Account | null) => void;
}) {
  const [mode, setMode] = useState<"welcome" | "register" | "login">("welcome");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const authenticate = async () => {
    setError("");
    setSubmitting(true);
    try {
      if (!authConfigured)
        throw new Error(
          "Sign-in is not configured yet. Add the VITE_AUTH0_DOMAIN, VITE_AUTH0_CLIENT_ID, and VITE_AUTH0_AUDIENCE variables.",
        );
      localStorage.setItem("pathway-onboarding-complete", "true");
      await login(mode === "register");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Something went wrong.",
      );
      setSubmitting(false);
    }
  };
  const computingSelected = selectedCourseId === "computing-foundations";
  const electricalSelected = selectedCourseId === "electrical-engineering-foundations";
  const prealgebraSelected = selectedCourseId === "prealgebra";
  const algebraOneSelected = selectedCourseId === "algebra-1";
  const precalculusSelected = selectedCourseId === "precalculus";
  const llmSelected = selectedCourseId === "ai-llm-engineering";
  const gitSelected = selectedCourseId === "git-cli";
  const webBasicsSelected = selectedCourseId === "web-development-basics";
  const sqliteSelected = selectedCourseId === "sqlite";
  const linuxSelected = selectedCourseId === "linux-cli-bash-vim";
  const kubernetesSelected = selectedCourseId === "kubernetes";
  const reactLiteSelected = selectedCourseId === "react-lite";
  const reactSelected = selectedCourseId === "react-enterprise";
  const pythonSelected = selectedCourseId === "python-web";
  const rustSelected = selectedCourseId === "rust-systems";
  const csharpSelected = selectedCourseId === "csharp-dotnet";
  const claudeSelected = selectedCourseId === "claude-engineering";
  return (
    <main className="onboarding app-dark grid min-h-screen place-items-center overflow-x-hidden px-5 py-10">
      <div className="onboarding-grid" />
      <section className="relative z-10 w-full max-w-[960px]">
        <div className="mb-12 flex items-center justify-between">
          <div className="flex items-center gap-2 font-display text-2xl font-bold tracking-[-1px]">
            <span className="brand-orbit text-3xl">⌁</span>pathway
          </div>
          <span className="rounded-full border border-[#9860ef55] bg-[#8d4be214] px-3 py-1 text-[10px] font-bold tracking-[1.4px] text-[#c9a6ff]">
            YOUR LEARNING PATH
          </span>
        </div>
        {mode === "welcome" ? (
          <div className="grid gap-12 lg:grid-cols-[1.05fr_.95fr] lg:items-end">
            <div>
              <p className="mb-5 text-xs font-bold tracking-[2px] text-[#b77dff]">
                LEARN WITH INTENTION
              </p>
              <h1 className="max-w-[620px] font-display text-5xl font-bold leading-[.98] tracking-[-3px] text-white sm:text-7xl">
                Build the skills
                <br />
                that <span className="neon-text">compound.</span>
              </h1>
              <p className="mt-7 max-w-[480px] text-base leading-relaxed text-[#aaa3b6]">
                Guided technical courses that build durable mental models, practical
                judgment, and skills you can carry into deeper engineering work.
              </p>
            </div>
            <div className="onboarding-card rounded-2xl p-6 sm:p-8">
              <p className="text-[10px] font-bold tracking-[1.5px] text-[#ad7cf4]">
                CHOOSE YOUR FIRST TRACK
              </p>
              <button
                onClick={() => onSelectCourse("computing-foundations")}
                className={`track-option mt-5 flex w-full items-center gap-4 rounded-xl p-4 text-left ${computingSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#4f7b69] font-mono text-sm font-bold text-white">
                  01
                </span>
                <span>
                  <strong className="block text-sm text-white">
                    Computing Foundations
                  </strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    Machine · data · processes · operating systems
                  </small>
                </span>
                {computingSelected && (
                  <Check className="ml-auto text-[#c198ff]" size={19} />
                )}
              </button>
              <button
                onClick={() => onSelectCourse("electrical-engineering-foundations")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${electricalSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#c9772d] font-mono text-sm font-bold text-white">EE</span>
                <span>
                  <strong className="block text-sm text-white">Electrical Engineering Foundations</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Circuits · measurement · components · signals</small>
                </span>
                {electricalSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select Pre-algebra course"
                onClick={() => onSelectCourse("prealgebra")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${prealgebraSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#457a8b] font-mono text-xs font-bold text-white">a+b</span>
                <span>
                  <strong className="block text-sm text-white">Pre-algebra</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Fractions · rates · percentages · equations</small>
                </span>
                {prealgebraSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select Algebra I course"
                onClick={() => onSelectCourse("algebra-1")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${algebraOneSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#5079a6] font-mono text-xs font-bold text-white">x²</span>
                <span>
                  <strong className="block text-sm text-white">Algebra I</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Equations · functions · systems · quadratics</small>
                </span>
                {algebraOneSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select Precalculus course"
                onClick={() => onSelectCourse("precalculus")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${precalculusSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#7a5bb5] font-mono text-xs font-bold text-white">f(x)</span>
                <span>
                  <strong className="block text-sm text-white">Precalculus</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Functions · growth · trigonometry · real-world models</small>
                </span>
                {precalculusSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select How AI works course"
                onClick={() => onSelectCourse("ai-llm-engineering")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${llmSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#3d6fb0] font-mono text-xs font-bold text-white">LLM</span>
                <span>
                  <strong className="block text-sm text-white">How AI works: LLMs end to end</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Math · neural networks · transformers · your own model in opencode</small>
                </span>
                {llmSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                onClick={() => onSelectCourse("git-cli")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${gitSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#f05032] font-mono text-sm font-bold text-white">
                  Git
                </span>
                <span>
                  <strong className="block text-sm text-white">Git CLI</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    Repositories · branches · remotes · recovery
                  </small>
                </span>
                {gitSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                onClick={() => onSelectCourse("web-development-basics")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${webBasicsSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#46658a] font-mono text-xs font-bold text-white">WEB</span>
                <span>
                  <strong className="block text-sm text-white">Web Development Basics 2026</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">HTML · CSS · JavaScript · TypeScript · HTTP</small>
                </span>
                {webBasicsSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select SQLite course"
                onClick={() => onSelectCourse("sqlite")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${sqliteSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#4d86c6] font-mono text-xs font-bold text-white">SQL</span>
                <span>
                  <strong className="block text-sm text-white">SQLite</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">SQLite 3.53.4 · sqlite3 CLI · DB Browser</small>
                </span>
                {sqliteSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select Linux CLI Bash Vim course"
                onClick={() => onSelectCourse("linux-cli-bash-vim")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${linuxSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#3f6b50] font-mono text-xs font-bold text-white">$_</span>
                <span>
                  <strong className="block text-sm text-white">Linux CLI / Bash / Vim</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Terminal · Bash 5.3 · GNU tools · Vim 9.2</small>
                </span>
                {linuxSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                aria-label="Select Kubernetes course"
                onClick={() => onSelectCourse("kubernetes")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${kubernetesSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#326ce5] font-mono text-xs font-bold text-white">K8s</span>
                <span>
                  <strong className="block text-sm text-white">Kubernetes: foundations to internals</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Containers · workloads · networking · storage · control plane</small>
                </span>
                {kubernetesSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                onClick={() => onSelectCourse("react-lite")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${reactLiteSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#149eca] font-mono text-xs font-bold text-white">⚛L</span>
                <span>
                  <strong className="block text-sm text-white">React Lite 2026</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">Build your first functional admin dashboard</small>
                </span>
                {reactLiteSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                onClick={() => onSelectCourse("react-enterprise")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${reactSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#149eca] font-mono text-sm font-bold text-white">
                  ⚛
                </span>
                <span>
                  <strong className="block text-sm text-white">React 2026: enterprise applications</strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    React 19.3 · TypeScript 6 · Router 8 · Tailwind 4
                  </small>
                </span>
                {reactSelected && <Check className="ml-auto text-[#c198ff]" size={19} />}
              </button>
              <button
                onClick={() => onSelectCourse("csharp-dotnet")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${csharpSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#a567ff] font-mono text-sm font-bold text-white shadow-lg shadow-[#8d4cff55]">
                  C#
                </span>
                <span>
                  <strong className="block text-sm text-white">
                    C# / .NET: zero to staff
                  </strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    C# 14 · .NET 10
                  </small>
                </span>
                {csharpSelected && (
                  <Check className="ml-auto text-[#c198ff]" size={19} />
                )}
              </button>
              <button
                onClick={() => onSelectCourse("python-web")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${pythonSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#3776ab] font-mono text-sm font-bold text-white">
                  Py
                </span>
                <span>
                  <strong className="block text-sm text-white">
                    Python Web: zero to staff
                  </strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    Python 3.14 · FastAPI · Flask · Django
                  </small>
                </span>
                {pythonSelected && (
                  <Check className="ml-auto text-[#c198ff]" size={19} />
                )}
              </button>
              <button
                onClick={() => onSelectCourse("rust-systems")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${rustSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#dea584] font-mono text-sm font-bold text-[#2b1d16]">
                  Rs
                </span>
                <span>
                  <strong className="block text-sm text-white">
                    Rust Systems: zero to staff
                  </strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    Rust 1.97 · Tokio · Axum
                  </small>
                </span>
                {rustSelected && (
                  <Check className="ml-auto text-[#c198ff]" size={19} />
                )}
              </button>
              <button
                onClick={() => onSelectCourse("claude-engineering")}
                className={`track-option mt-3 flex w-full items-center gap-4 rounded-xl p-4 text-left ${claudeSelected ? "ring-1 ring-[#bd87ff]" : ""}`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#d97757] font-mono text-sm font-bold text-white">
                  AI
                </span>
                <span>
                  <strong className="block text-sm text-white">
                    Claude Engineering: Hooks
                  </strong>
                  <small className="mt-1 block text-xs text-[#aaa3b6]">
                    Claude Code · lifecycle automation
                  </small>
                </span>
                {claudeSelected && (
                  <Check className="ml-auto text-[#c198ff]" size={19} />
                )}
              </button>
              <div className="mt-5 border-t border-[#ffffff12] pt-4">
                <p className="text-[10px] font-bold tracking-[1.4px] text-[#7f768c]">
                  COMING SOON
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {[
                    ["SQL Server", "T-SQL · SQL Server · SSMS"],
                    ["MySQL", "MySQL SQL · MySQL Server · Workbench"],
                    ["PostgreSQL", "PostgreSQL SQL · PostgreSQL · pgAdmin"],
                    ["Networking Fundamentals", "Packets · IP · routing · ports"],
                    ["DNS", "Names · records · resolvers · caching"],
                    ["HTTP & APIs", "Methods · status · headers · contracts"],
                    ["HTTPS & TLS", "Certificates · encryption · trust"],
                    ["Distributed Systems", "Latency · failure · retries · idempotency"],
                    ["Digital Electronics", "Logic · timing · state"],
                    ["Analog Electronics", "Amplifiers · filters · feedback"],
                    ["AC Circuit Analysis", "Phasors · impedance · resonance"],
                    ["Embedded Systems", "Firmware · peripherals · integration"],
                    ["Microcontrollers", "GPIO · timers · ADC · buses"],
                    ["PCB Design", "Schematic · layout · fabrication"],
                    ["Signals & Systems", "Signals · systems · transforms"],
                    ["Control Systems", "Feedback · stability · control"],
                    ["Electromagnetics", "Fields · waves · transmission"],
                    ["Power Electronics", "Converters · switching · magnetics"],
                  ].map(([title, subtitle]) => (
                    <div
                      key={title}
                      className="rounded-lg border border-[#ffffff0d] bg-[#ffffff05] px-3 py-2.5 opacity-70"
                    >
                      <strong className="block text-xs text-[#d4ccd9]">{title}</strong>
                      <small className="mt-1 block text-[10px] leading-relaxed text-[#8f8799]">
                        {subtitle}
                      </small>
                    </div>
                  ))}
                </div>
              </div>
              <p className="mt-4 text-xs text-[#aaa3b6]">
                Selected: {course.title}
              </p>
              <button
                onClick={() => onComplete(null)}
                className="onboarding-cta mt-6 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3.5 text-sm font-bold text-white"
              >
                Continue as guest <ArrowRight size={17} />
              </button>
              <p className="mt-2 text-center text-[10px] leading-relaxed text-[#857d91]">
                No account required. Progress stays on this browser.
              </p>
              <button
                onClick={() => setMode("register")}
                className="mt-4 w-full rounded-lg border border-[#7652a6] px-4 py-3 text-xs font-bold text-[#d8c5f3] hover:bg-[#ffffff08] hover:text-white"
              >
                Create free account
              </button>
              <button
                onClick={() => setMode("login")}
                className="mt-3 w-full text-xs text-[#bcb5c9] hover:text-white"
              >
                Already have an account?{" "}
                <span className="text-[#bc88ff]">Sign in</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[440px] onboarding-card rounded-2xl p-7 sm:p-9">
            <button
              onClick={() => setMode("welcome")}
              className="mb-6 text-xs text-[#a39bad] hover:text-white"
            >
              ← Back
            </button>
            <div className="mb-7 flex h-11 w-11 items-center justify-center rounded-xl bg-[#9353ef2c] text-[#c395ff]">
              <LogIn size={20} />
            </div>
            <h1 className="font-display text-3xl font-bold tracking-[-1.5px] text-white">
              {mode === "login" ? "Welcome back." : "Make it yours."}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#a9a2b7]">
              {mode === "login"
                ? "Sign in to continue your learning path."
                : "Your progress syncs securely across devices."}
            </p>
            <div className="mt-7 grid gap-4">
              {mode === "register" && (
                <label className="grid gap-1.5 text-xs font-semibold text-[#c5bdd2]">
                  Name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    autoComplete="name"
                    placeholder="Ada Lovelace"
                    className="onboarding-input rounded-lg px-3 py-3 text-sm outline-none"
                  />
                </label>
              )}
              <p className="text-xs leading-relaxed text-[#c5bdd2]">
                {mode === "login"
                  ? "You'll sign in on Pathway's secure sign-in page, then return here."
                  : "You'll create your account on Pathway's secure sign-in page, then return here."}
              </p>
              {error && (
                <p className="rounded-lg border border-[#ff659655] bg-[#ff4d8215] px-3 py-2 text-xs text-[#ffb3cc]">
                  {error}
                </p>
              )}
              <button
                disabled={submitting}
                onClick={authenticate}
                className="onboarding-cta mt-2 rounded-lg px-4 py-3.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {submitting
                  ? "One moment…"
                  : mode === "login"
                    ? "Sign in"
                    : "Create account"}
              </button>
            </div>
            <button
              onClick={() => setMode(mode === "login" ? "register" : "login")}
              className="mt-5 w-full text-xs text-[#aaa3b6]"
            >
              {mode === "login" ? "New here? " : "Already have an account? "}
              <span className="text-[#c193ff]">
                {mode === "login" ? "Create one" : "Sign in"}
              </span>
            </button>
            <div className="mt-5 border-t border-[#ffffff12] pt-5">
              <button
                onClick={() => onComplete(null)}
                className="w-full rounded-lg border border-[#ffffff18] px-4 py-3 text-xs font-bold text-[#c7bfce] hover:bg-[#ffffff08] hover:text-white"
              >
                Continue as guest instead
              </button>
              <p className="mt-2 text-center text-[10px] text-[#777080]">
                No account required. Guest progress stays on this browser.
              </p>
            </div>
          </div>
        )}
      </section>
      <footer className="relative z-10 mt-8 flex justify-center gap-4 text-[11px] text-[#8b809a]">
        <a href="/privacy.html">Privacy</a>
        <a href="/terms.html">Terms</a>
        <a href="/support.html">Support</a>
      </footer>
    </main>
  );
}

function ProfileMenu({
  account,
  onLogout,
}: {
  account: Account;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const initial = account.displayName.trim().slice(0, 1).toUpperCase();
  return (
    <div className="relative hidden sm:block">
      <button
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-full border border-[#7652a6] bg-[#241839] px-2 py-1.5 text-xs font-semibold text-[#f0e7ff] hover:bg-[#32204d]"
      >
        <span className="grid h-6 w-6 place-items-center rounded-full bg-[#a970ff] text-[10px] text-white">
          {initial}
        </span>
        <span className="max-w-28 truncate">{account.displayName}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div
          role="menu"
          className="profile-menu absolute right-0 top-11 z-30 w-64 rounded-xl border p-2 shadow-2xl"
        >
          <div className="border-b border-[#3d3155] px-3 py-2.5">
            <p className="m-0 text-sm font-semibold text-white">
              {account.displayName}
            </p>
            <p className="mt-1 truncate text-xs text-[#bdb2cf]">
              {account.email || "Signed-in learner"}
            </p>
          </div>
          <button
            role="menuitem"
            onClick={onLogout}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-[#ffd3e6] hover:bg-[#ff5f9718]"
          >
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function ThemePicker() {
  const [accent, setAccent] = useState(
    () => localStorage.getItem("pathway-accent") ?? "orange",
  );
  useEffect(() => {
    applyAccent(accent);
    localStorage.setItem("pathway-accent", accent);
  }, [accent]);
  return (
    <div className="mt-4 border-t border-[#332846] pt-4">
      <p className="text-[9px] font-bold tracking-[1px] text-[#9688ae]">
        PRIMARY COLOR
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {accentOptions.map((option) => (
          <button
            key={option.id}
            onClick={() => setAccent(option.id)}
            aria-label={`${option.label} theme`}
            aria-pressed={accent === option.id}
            className={`grid h-5 w-5 place-items-center rounded-full border-2 ${accent === option.id ? "border-white" : "border-transparent"}`}
            style={{ background: option.value }}
          >
            <span className="sr-only">{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MobileMenuButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open navigation"
      className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-[#bdb2cf] hover:bg-[#ffffff0b] hover:text-white lg:hidden"
    >
      <Menu size={22} />
    </button>
  );
}

// The base URL ("/"). It lists every course and never redirects into one; the last course
// the learner opened is offered as a "Continue" shortcut instead.
function CourseHome({
  activeCourseId,
  account,
  onOpenCourse,
  onSignIn,
  onLogout,
}: {
  activeCourseId: string | null;
  account: Account | null;
  onOpenCourse: (courseId: string) => void;
  onSignIn: () => void;
  onLogout: () => void;
}) {
  const [catalog, setCatalog] = useState<CourseCatalogItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch(`${api}/api/courses`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((items: CourseCatalogItem[]) => {
        if (!cancelled) setCatalog(items);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const availableCourses = (catalog ?? []).filter((item) => item.available);
  const comingSoonCourses = (catalog ?? []).filter((item) => !item.available);
  const resume = availableCourses.find((item) => item.id === activeCourseId);
  return (
    <div className="app-dark min-h-screen bg-canvas">
      <header className="top-shell flex h-[70px] items-center justify-between border-b border-[#29243a] px-4 sm:px-10">
        <div className="flex items-center gap-2 font-display text-[27px] font-semibold tracking-[-1.4px] text-white">
          <span className="brand-orbit font-sans text-[33px] leading-5 text-[#b981ff]">
            ⌁
          </span>
          <span>pathway</span>
        </div>
        <div className="flex items-center gap-3">
          {donationUrl && (
            <a
              href={donationUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-md bg-pine px-3 py-2 text-xs font-bold text-white sm:block"
            >
              Support Pathway
            </a>
          )}
          {account ? (
            <>
              <ProfileMenu account={account} onLogout={onLogout} />
              <button
                type="button"
                onClick={onLogout}
                className="rounded-md border border-[#332846] px-3 py-1.5 text-xs font-semibold text-[#bdb2cf] hover:text-white sm:hidden"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-md border border-[#7652a6] px-3 py-1.5 text-xs font-semibold text-[#e2d3ff] hover:bg-[#7a43c52b]"
            >
              Sign in
            </button>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-10 sm:py-14">
        <h1 className="font-display text-4xl font-semibold tracking-[-1.5px] text-forest sm:text-5xl">
          Choose a course
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#b9b3c8]">
          Pick up where you left off, or start a new track. You can come back
          here from any course with “All courses”.
        </p>
        {resume && (
          <button
            type="button"
            onClick={() => onOpenCourse(resume.id)}
            className="mt-8 flex w-full items-center gap-4 rounded-xl border border-[#7652a6] bg-[#8d4be21c] p-4 text-left hover:bg-[#8d4be238] sm:p-5"
          >
            <CourseBadge course={resume} className="min-w-9 shrink-0 px-1.5 py-1 text-center text-[10px]" />
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold tracking-[1.3px] text-[#9688ae]">
                CONTINUE WHERE YOU LEFT OFF
              </span>
              <strong className="mt-1 block truncate text-base text-white">
                {resume.title}
              </strong>
            </span>
            <ArrowRight className="shrink-0 text-[#e2d3ff]" size={20} />
          </button>
        )}
        {failed && (
          <p className="mt-8 text-sm text-[#b9b3c8]">
            Could not load the course list. Check the API connection and reload.
          </p>
        )}
        {!failed && catalog === null && (
          <p className="mt-8 text-sm text-[#9688ae]">Loading courses…</p>
        )}
        {availableCourses.length > 0 && (
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {availableCourses.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpenCourse(item.id)}
                  className="flex h-full w-full items-start gap-3 rounded-xl border border-[#332846] bg-[#171321] p-4 text-left hover:border-[#7652a6] hover:bg-[#21182f]"
                >
                  <CourseBadge course={item} className="min-w-9 shrink-0 px-1.5 py-1 text-center text-[10px]" />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm text-white">
                      {item.title}
                    </strong>
                    <small className="mt-1 block text-[11px] text-[#9688ae]">
                      {item.languageVersion} / {item.frameworkVersion}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {comingSoonCourses.length > 0 && (
          <>
            <p className="mb-2 mt-10 text-[10px] font-bold tracking-[1.15px] text-[#9688ae]">
              COMING SOON
            </p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {comingSoonCourses.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#29243a] px-4 py-3 text-xs text-[#786f86]"
                >
                  <span className="min-w-0 truncate">{item.title}</span>
                  <span className="shrink-0 text-[9px] font-bold uppercase tracking-[.8px]">
                    Soon
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mt-12 flex gap-4 text-[11px] text-[#9589a6]">
          <a href="/privacy.html" className="hover:text-white">
            Privacy
          </a>
          <a href="/terms.html" className="hover:text-white">
            Terms
          </a>
          <a href="/support.html" className="hover:text-white">
            Support
          </a>
        </div>
      </main>
    </div>
  );
}

function Sidebar({
  course,
  current,
  completed,
  available,
  workspace,
  onNavigate,
  onChangeCourse,
  onSelect,
  onLocked,
  referenceMode,
  onToggleReferenceMode,
  onHome,
  drawerOpen,
  onDrawerClose,
  onSignIn,
  onSignOut,
}: {
  course: Course;
  current: string;
  completed: string[];
  available: Set<string>;
  workspace: Workspace;
  onNavigate: (workspace: Workspace) => void;
  onChangeCourse: (courseId: string) => void;
  onSelect: (slug: string) => void;
  onLocked: () => void;
  referenceMode: boolean;
  onToggleReferenceMode: () => void;
  onHome: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
  onSignIn?: () => void;
  onSignOut?: () => void;
}) {
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [collapsedState, setCollapsed] = useState(
    () => localStorage.getItem("pathway-sidebar-collapsed") === "true",
  );
  const setSidebarCollapsed = (next: boolean) => {
    setCollapsed(next);
    setTrackMenuOpen(false);
    localStorage.setItem("pathway-sidebar-collapsed", String(next));
  };
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDrawerClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, onDrawerClose]);
  // The same panel is the desktop column and the mobile drawer. The drawer is never collapsed
  // and closes itself after any navigation.
  const panel = (drawer: boolean) => {
  const collapsed = drawer ? false : collapsedState;
  const afterNavigate = () => {
    if (drawer) onDrawerClose();
  };
  const navigate = (next: Workspace) => {
    onNavigate(next);
    afterNavigate();
  };
  const selectLesson = (slug: string) => {
    onSelect(slug);
    afterNavigate();
  };
  const changeCourse = (id: string) => {
    onChangeCourse(id);
    afterNavigate();
  };
  const goHome = () => {
    onHome();
    afterNavigate();
  };
  const Shell = drawer ? "div" : "aside";
  const nav = (id: Workspace, label: string, icon: ReactNode) => (
    <button
      onClick={() => navigate(id)}
      aria-current={workspace === id ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={`flex items-center rounded-lg py-2.5 text-left transition ${collapsed ? "justify-center px-2" : "gap-3 px-3"} ${workspace === id ? "bg-[#6d36ce42] font-bold text-white" : "text-[#bdb2cf] hover:bg-[#ffffff0b] hover:text-white"}`}
    >
      {icon}
      {!collapsed && label}
    </button>
  );
  return (
    <Shell className={drawer ? "sidebar-shell relative flex min-h-full w-full flex-col border-r border-[#332846] bg-[#0f0d17] px-4 py-7 text-[#eee6fa]" : `sidebar-shell sticky top-0 z-10 hidden h-screen self-start shrink-0 flex-col border-r border-[#332846] bg-[#0f0d17] py-7 text-[#eee6fa] transition-[width,padding] duration-200 lg:flex ${collapsed ? "w-[76px] px-3" : "w-[264px] px-4"}`}>
      <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between px-3"}`}>
        <div className={`flex items-center font-display font-semibold text-white ${collapsed ? "" : "gap-2 text-[27px] tracking-[-1.4px]"}`}>
          <span className="brand-orbit font-sans text-[33px] leading-5 text-[#b981ff]">
            ⌁
          </span>
          {!collapsed && <span>pathway</span>}
        </div>
        {drawer ? (
          <button
            type="button"
            onClick={onDrawerClose}
            aria-label="Close navigation"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-[#bdb2cf] hover:bg-[#ffffff0b] hover:text-white"
          >
            <X size={20} />
          </button>
        ) : (
        <button
          onClick={() => setSidebarCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-md text-[#9688ae] hover:bg-[#ffffff0b] hover:text-white ${collapsed ? "absolute left-[62px] top-7 border border-[#332846] bg-[#0f0d17]" : ""}`}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        )}
      </div>
      <div
        className={
          drawer
            ? "flex flex-1 flex-col"
            : `sidebar-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain ${collapsed ? "-mx-3 px-3" : "-mx-4 px-4"}`
        }
      >
      <nav className={`grid gap-1 text-sm font-medium ${collapsed ? "mt-10" : "mt-11"}`}>
        {nav("learn", "Learn", <Code2 size={17} />)}
        {nav(
          "practice",
          "Practice",
          <span className="text-lg leading-4">◌</span>,
        )}
        {nav(
          "dashboard",
          "Progress",
          <span className="text-lg leading-4">◔</span>,
        )}
        {nav("projects", "Projects", <FolderKanban size={17} />)}
        {nav("coach", "Coach", <Sparkles size={17} />)}
        {nav("community", "Community", <UserRound size={17} />)}
        <button
          type="button"
          onClick={goHome}
          aria-label={collapsed ? "All courses" : undefined}
          title={collapsed ? "All courses" : undefined}
          className={`mt-2 flex items-center rounded-lg border border-[#332846] py-2.5 text-left text-[#bdb2cf] transition hover:bg-[#ffffff0b] hover:text-white ${collapsed ? "justify-center px-2" : "gap-3 px-3"}`}
        >
          <LayoutGrid size={17} />
          {!collapsed && "All courses"}
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={referenceMode}
          aria-label="Reference mode"
          title={collapsed ? `Reference mode ${referenceMode ? "on" : "off"}` : "Open any lesson without completing quizzes first"}
          onClick={onToggleReferenceMode}
          className={`mt-1 flex items-center rounded-lg py-2.5 text-left transition ${collapsed ? "justify-center px-2" : "gap-3 px-3"} ${referenceMode ? "bg-[#6d36ce42] text-white" : "text-[#bdb2cf] hover:bg-[#ffffff0b] hover:text-white"}`}
        >
          <BookOpen size={17} />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">Reference mode</span>
              <span
                aria-hidden
                className={`relative h-[18px] w-8 shrink-0 rounded-full transition ${referenceMode ? "bg-[#9b5cff]" : "bg-[#3b3052]"}`}
              >
                <span
                  className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all ${referenceMode ? "left-[16px]" : "left-[2px]"}`}
                />
              </span>
            </>
          )}
        </button>
      </nav>
      {!collapsed && (
        <>
      <p className="mb-2 mt-8 px-3 text-[10px] font-bold tracking-[1.15px] text-[#9688ae]">
        YOUR TRACK
      </p>
      <div className="relative">
        <button
          onClick={() => setTrackMenuOpen((open) => !open)}
          aria-expanded={trackMenuOpen}
          aria-haspopup="menu"
          className="flex w-full items-center gap-2 rounded-md px-3 pb-4 text-left text-sm font-semibold hover:bg-[#ffffff0b]"
        >
          <CourseBadge course={course} className="px-1 py-0.5 text-[9px]" />
          <span className="min-w-0 flex-1 truncate">
            {course.languageVersion} / {course.frameworkVersion}
          </span>
          <ChevronDown
            className={
              trackMenuOpen
                ? "shrink-0 rotate-180 transition"
                : "shrink-0 transition"
            }
            size={15}
          />
        </button>
        {trackMenuOpen ? (
          <TrackMenu
            courseId={course.id}
            close={() => setTrackMenuOpen(false)}
            onChangeCourse={changeCourse}
          />
        ) : null}
      </div>
      <div className="border-t border-[#332846] pt-2">
        {workspace === "learn" &&
          course.modules.map((module) => (
            <div key={module.title}>
              <p className="px-2.5 pt-3 text-[9px] font-bold tracking-[1px] text-[#9688ae]">
                {module.title.toUpperCase()}
              </p>
              {module.lessons.map((item) => {
                const active = item.slug === current,
                  done = completed.includes(item.slug),
                  unlocked = available.has(item.slug);
                return (
                  <button
                    onClick={() =>
                      unlocked ? selectLesson(item.slug) : onLocked()
                    }
                    key={item.slug}
                    aria-label={unlocked ? item.title : `${item.title} locked`}
                    className={`lesson-nav flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-[13px] ${active ? "bg-[#ffffff12] font-bold text-white" : unlocked ? "font-medium text-[#c2b8d2] hover:bg-[#ffffff0b]" : "text-[#6d647a]"}`}
                  >
                    <span
                      className={`grid h-[19px] w-[19px] place-items-center rounded-full border text-[10px] ${done ? "border-[#a970ff] bg-[#8d4be2] text-white" : active ? "border-[5px] border-[#b981ff]" : unlocked ? "border-[#786b8f]" : "border-[#493f55]"}`}
                    >
                      {done ? (
                        <Check size={11} />
                      ) : !unlocked ? (
                        <LockKeyhole size={9} />
                      ) : null}
                    </span>
                    {item.title}
                  </button>
                );
              })}
            </div>
          ))}
      </div>
      <div className="mt-auto border-t border-[#332846] px-3 py-4">
        <div className="flex gap-3">
          <Flame className="text-[#ff9270]" />
          <div>
            <strong className="block text-xs text-white">Learning path</strong>
            <small className="block pt-1 text-[11px] text-[#a99dbd]">
              {
                completed.filter((slug) =>
                  course.modules.some((module) =>
                    module.lessons.some((lesson) => lesson.slug === slug),
                  ),
                ).length
              }{" "}
              lessons completed
            </small>
          </div>
        </div>
        <ThemePicker />
        {drawer && onSignIn && (
          <button
            type="button"
            onClick={() => {
              afterNavigate();
              onSignIn();
            }}
            className="mt-4 w-full rounded-lg border border-[#7652a6] px-3 py-2.5 text-center text-xs font-bold text-[#e2d3ff] hover:bg-[#7a43c52b]"
          >
            Sign in
          </button>
        )}
        {drawer && onSignOut && (
          <button
            type="button"
            onClick={() => {
              afterNavigate();
              onSignOut();
            }}
            className="mt-4 w-full rounded-lg border border-[#332846] px-3 py-2.5 text-center text-xs font-bold text-[#bdb2cf] hover:bg-[#ffffff0b] hover:text-white"
          >
            Sign out
          </button>
        )}
        {donationUrl && (
          <a
            href={donationUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 block rounded-lg border border-[#7652a6] bg-[#8d4be21c] px-3 py-2 text-center text-xs font-bold text-[#e6d8ff] hover:bg-[#8d4be238]"
          >
            Support Pathway →
          </a>
        )}
        <div className="mt-4 flex gap-3 text-[10px] text-[#9589a6]">
          <a href="/privacy.html" className="hover:text-white">
            Privacy
          </a>
          <a href="/terms.html" className="hover:text-white">
            Terms
          </a>
          <a href="/support.html" className="hover:text-white">
            Support
          </a>
        </div>
      </div>
        </>
      )}
      </div>
    </Shell>
  );
  };
  return (
    <>
      {panel(false)}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Course navigation"
        >
          <button
            type="button"
            aria-label="Close navigation"
            onClick={onDrawerClose}
            className="absolute inset-0 bg-black/65"
          />
          <div className="relative h-full w-[88vw] max-w-[340px] overflow-y-auto overscroll-contain shadow-2xl">
            {panel(true)}
          </div>
        </div>
      )}
    </>
  );
}

function TrackMenu({
  courseId,
  close,
  onChangeCourse,
}: {
  courseId: string;
  close: () => void;
  onChangeCourse: (courseId: string) => void;
}) {
  const [catalog, setCatalog] = useState<CourseCatalogItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch(`${api}/api/courses`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((items: CourseCatalogItem[]) => {
        if (!cancelled) setCatalog(items);
      })
      .catch(() => {
        if (!cancelled) setCatalog([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const select = (id: string) => {
    close();
    onChangeCourse(id);
  };
  const itemClass = (id: string) =>
    `flex w-full items-center gap-3 rounded px-3 py-2.5 text-left text-xs ${courseId === id ? "bg-[#6d36ce42] font-bold text-white" : "text-[#d5cae4] hover:bg-[#ffffff0b]"}`;
  const availableCourses = catalog.filter((item) => item.available);
  const comingSoonCourses = catalog.filter((item) => !item.available);

  return (
    <div
      role="menu"
      className="absolute z-20 max-h-[70vh] w-full overflow-y-auto rounded-md border border-[#4b3a67] bg-[#21182f] p-1 shadow-xl"
    >
      {availableCourses.length ? (
        availableCourses.map((item) => (
          <button
            key={item.id}
            role="menuitem"
            onClick={() => select(item.id)}
            className={itemClass(item.id)}
          >
            <CourseBadge course={item} className="min-w-8 px-1 py-0.5 text-center text-[9px]" />
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            {courseId === item.id && <Check className="ml-auto shrink-0" size={14} />}
          </button>
        ))
      ) : (
        <div className="px-3 py-2.5 text-xs text-[#9688ae]">Loading courses…</div>
      )}
      {comingSoonCourses.length ? <div className="my-1 border-t border-[#ffffff10]" /> : null}
      {comingSoonCourses.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-3 rounded px-3 py-2 text-[11px] text-[#786f86]"
        >
          <span className="min-w-0 truncate">{item.title}</span>
          <span className="shrink-0 text-[9px] font-bold uppercase tracking-[.8px]">Soon</span>
        </div>
      ))}
    </div>
  );
}

function WorkspacePanel({
  workspace,
  course,
  completed,
  available,
  onLearn,
  onSelect,
  onLocked,
  referenceMode,
}: {
  workspace: Exclude<Workspace, "learn">;
  course: Course;
  completed: string[];
  available: Set<string>;
  onLearn: () => void;
  onSelect: (slug: string) => void;
  onLocked: () => void;
  referenceMode: boolean;
}) {
  const lessons = course.modules
    .flatMap((module) => module.lessons)
    .sort((a, b) => a.order - b.order);
  if (workspace === "practice") {
    const reviewLessons = lessons.filter((item) =>
      completed.includes(item.slug),
    );
    const nextLesson = lessons.find(
      (item) => available.has(item.slug) && !completed.includes(item.slug),
    );
    return (
      <section className="mx-auto w-full max-w-4xl px-7 py-12 sm:px-12">
        <p className="text-[10px] font-bold tracking-[1.4px] text-[#5d886f]">
          PRACTICE STUDIO
        </p>
        <h1 className="mt-2 font-display text-5xl font-semibold tracking-[-2px] text-forest">
          Strengthen the signal.
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#59635c]">
          Return to completed lessons for deliberate review, or continue with
          the next unlocked challenge in your current track.
        </p>
        <div className="mt-9 grid gap-4 sm:grid-cols-2">
          <button
            onClick={() => (nextLesson ? onSelect(nextLesson.slug) : onLearn())}
            className="rounded-xl bg-pine p-5 text-left text-white shadow-sm"
          >
            <span className="text-[10px] font-bold tracking-[1.3px] text-[#bce9d8]">
              NEXT CHALLENGE
            </span>
            <strong className="mt-2 block text-lg">
              {nextLesson?.title ?? "Track complete — review your work"}
            </strong>
            <span className="mt-4 inline-block text-xs text-[#d8efe5]">
              Open lesson →
            </span>
          </button>
          <div className="rounded-xl border border-[#dfddd4] bg-[#fffefa] p-5">
            <span className="text-[10px] font-bold tracking-[1.3px] text-[#6e786f]">
              PROGRESS
            </span>
            <strong className="mt-2 block font-display text-3xl text-forest">
              {
                completed.filter((slug) =>
                  lessons.some((lesson) => lesson.slug === slug),
                ).length
              }{" "}
              / {lessons.length}
            </strong>
            <span className="mt-2 block text-xs text-[#70766f]">
              Lessons completed in this track
            </span>
          </div>
        </div>
        <h2 className="mt-11 font-display text-2xl font-semibold text-forest">
          Review queue
        </h2>
        <div className="mt-4 grid gap-2">
          {reviewLessons.length ? (
            reviewLessons.map((item) => (
              <button
                key={item.slug}
                onClick={() => onSelect(item.slug)}
                className="flex items-center justify-between rounded-lg border border-[#dfddd4] bg-[#fffefa] px-4 py-3 text-left text-sm text-[#3b4940] hover:border-[#75a991]"
              >
                <span>
                  <Check className="mr-2 inline text-[#278164]" size={15} />
                  {item.title}
                </span>
                <span className="text-xs text-[#4d8a70]">Practice again →</span>
              </button>
            ))
          ) : (
            <div className="rounded-lg border border-dashed border-[#d5d2c9] p-5 text-sm text-[#70766f]">
              Complete a lesson and it will appear here for review.
            </div>
          )}
        </div>
      </section>
    );
  }
  const stages =
    course.id === "algebra-1"
      ? [
          ["Expression and equation fluency", "Solve real equations and inequalities with meaningful signs, inverse operations, and checks."],
          ["Models and functions", "Graph lines, solve simultaneous constraints, and connect exponents, factoring, and quadratics to practical models."],
          ["Algebra I capstone", "Compare competing pricing plans using equations, break-even analysis, and inequalities."],
        ]
      : course.id === "prealgebra"
      ? [
          ["Number fluency", "Build place value, calculation sense, fractions, decimals, ratios, and percentages through worked everyday examples."],
          ["Algebra foundations", "Use negative numbers, powers, expressions, equations, and inequalities to describe and solve practical situations."],
          ["Apply and verify", "Graph patterns, measure shapes, interpret data, and complete a real-world budget capstone before continuing to precalculus."],
        ]
      : course.id === "ai-llm-engineering"
      ? [
          [
            "Build the pieces by hand",
            "Write a tokenizer, an autograd engine, attention and a sampler in plain Python, then train a tiny GPT on your own machine.",
          ],
          [
            "Fine-tune and measure",
            "Pick a narrow job, build a dataset, LoRA fine-tune a small open-weight model, and compare it with the base model and a frontier model on a held-out test set.",
          ],
          [
            "Ship it beside Claude and Codex",
            "Serve your model locally behind an OpenAI-compatible endpoint, run it as a specialist subagent in opencode, and present the whole pipeline with your numbers.",
          ],
        ]
      : course.id === "precalculus"
      ? [
          [
            "Model the everyday",
            "Turn rates, budgets, limits, and tiered prices from your own life or a favorite game into equations, and solve them with each step written in words.",
          ],
          [
            "Curves and growth",
            "Model an arcing shot, an average-cost curve, and a snowballing economy, then use logarithms to answer \"how long until?\"",
          ],
          [
            "Precalculus capstone",
            "Build a small game-economy or orbit model that combines linear, exponential, and trigonometric pieces, and explain which model fits each part and why.",
          ],
        ]
      : course.id === "linux-cli-bash-vim"
      ? [
          [
            "Terminal fluency",
            "Navigate, inspect, search, pipe, redirect, manage permissions/processes, and work confidently with the Linux filesystem.",
          ],
          [
            "Bash automation",
            "Turn reliable command sequences into scripts with safe quoting, arguments, conditionals, loops, functions, cleanup, and text processing.",
          ],
          [
            "Terminal-only capstone",
            "Build a robust support-bundle script and demonstrate practical Vim editing without leaving the terminal workflow.",
          ],
        ]
      : course.id === "sqlite"
      ? [
          [
            "Relational database foundation",
            "Build a constrained SQLite schema and prove CRUD, filtering, joins, aggregates, and transactional behavior.",
          ],
          [
            "Performance and reliability",
            "Add indexes from real query patterns, inspect query plans, evolve schema safely, and reason about WAL and locking.",
          ],
          [
            "SQLite capstone",
            "Ship a production-minded issue-tracker database with integrity constraints, dashboard queries, backup checks, and documented operations.",
          ],
        ]
      : course.id === "web-development-basics"
      ? [
          [
            "Web page foundations",
            "Build semantic HTML, responsive CSS, and JavaScript interactions without hiding the browser fundamentals behind a framework.",
          ],
          [
            "API-shaped interaction",
            "Practice HTTP/JSON, fetch, async behavior, browser DevTools, and accessible form behavior.",
          ],
          [
            "Web basics capstone",
            "Trace a small users feature from markup and layout through JavaScript behavior and an API-shaped data flow.",
          ],
        ]
      : course.id === "react-lite"
      ? [
          [
            "Dashboard foundations",
            "Bootstrap the modern React stack and build pages, components, state, routing, and Tailwind layouts.",
          ],
          [
            "Functional admin application",
            "Add a typed dummy API wrapper, CRUD forms, tables, filtering, loading/error states, and basic tests.",
          ],
          [
            "React Lite capstone",
            "Ship a responsive admin dashboard that can later swap its dummy service implementation for a real API.",
          ],
        ]
      : course.id === "react-enterprise"
      ? [
          [
            "Enterprise feature foundation",
            "Build a typed Vite/React application with route-owned data, reusable UI primitives, and focused component tests.",
          ],
          [
            "Production business workflow",
            "Add API boundaries, mutations, auth-aware UX, accessibility, observability, performance evidence, and browser tests.",
          ],
          [
            "Frontend platform capstone",
            "Define feature architecture, design-system boundaries, upgrade policy, delivery checks, and ownership for a multi-team React application.",
          ],
        ]
      : course.languageId === "python"
      ? [
          [
            "Foundation API",
            "Model lessons, publish a typed HTTP contract, and prove it with tests.",
          ],
          [
            "Production service",
            "Add persistence, authorization, background work, structured telemetry, and a safe release path.",
          ],
          [
            "Staff capstone",
            "Design the multi-tenant learning platform, write its ADR, and define ownership and SLOs.",
          ],
        ]
      : course.languageId === "rust"
        ? [
            [
              "Foundation service",
              "Build a typed Axum service with Cargo quality gates and contract tests.",
            ],
            [
              "Production service",
              "Add persistence, authorization, bounded Tokio concurrency, tracing, and safe delivery.",
            ],
            [
              "Staff capstone",
              "Design an evidence-backed Rust platform with explicit ownership, SLOs, and recovery.",
            ],
          ]
        : [
            [
              "Foundation API",
              "Model a small API with modern C# types and contract tests.",
            ],
            [
              "Production service",
              "Add persistence, cancellation, telemetry, and a safe release path.",
            ],
            [
              "Staff capstone",
              "Write an evidence-backed architecture decision with ownership and operational measures.",
            ],
          ];
  return (
    <section className="mx-auto w-full max-w-4xl px-7 py-12 sm:px-12">
      <p className="text-[10px] font-bold tracking-[1.4px] text-[#5d886f]">
        PROJECT STUDIO
      </p>
      <h1 className="mt-2 font-display text-5xl font-semibold tracking-[-2px] text-forest">
        Build the real thing.
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#59635c]">
        Projects turn isolated lessons into evidence of engineering judgment.
        Each stage is unlocked by the supporting learning path.
      </p>
      <div className="mt-9 grid gap-4">
        {stages.map(([title, description], index) => {
          const unlocked =
            referenceMode ||
            index === 0 ||
            completed.length >=
              Math.ceil((lessons.length * index) / stages.length);
          return (
            <div
              key={title}
              className={`rounded-xl border p-5 ${unlocked ? "border-[#c9ddd2] bg-[#fffefa]" : "border-[#e0ded7] bg-[#f3f1ea] text-[#858a84]"}`}
            >
              <div className="flex items-start gap-4">
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${unlocked ? "bg-[#dcefe5] text-[#176c53]" : "bg-[#e3e2dc]"}`}
                >
                  {index + 1}
                </span>
                <div>
                  <h2 className="font-display text-2xl font-semibold text-forest">
                    {title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#657068]">
                    {description}
                  </p>
                  <button
                    onClick={() => (unlocked ? onLearn() : onLocked())}
                    className="mt-4 text-xs font-bold text-[#278164]"
                  >
                    {unlocked
                      ? "Open supporting lessons →"
                      : "Complete more lessons to unlock"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

type SnippetLanguage =
  | "csharp"
  | "python"
  | "rust"
  | "typescript"
  | "javascript"
  | "html"
  | "css"
  | "json"
  | "sql"
  | "shell"
  | "plaintext";

const shellCommandPattern =
  /(^|\n)\s*(?:\$\s*)?(?:git|sqlite3|npm|npx|pnpm|yarn|dotnet|cargo|rustup|python(?:3)?|pip|pip3|uv|docker|docker-compose|curl|wget|cd|mkdir|rm|cp|mv|echo|printf|export|source|chmod|grep|cat)\b/;

const looksLikeJson = (code: string) => {
  const trimmed = code.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return /^\{[\s\S]*(?:"[^"]+"\s*:)/.test(trimmed);
  }
};

const looksLikeFileTree = (code: string) => {
  const lines = code.split("\n").filter((line) => line.trim());
  return (
    lines.length >= 3 &&
    lines.filter((line) => /^\s*[\w.@-]+\/?\s*$/.test(line)).length >=
      Math.ceil(lines.length * 0.75)
  );
};

function snippetLanguage(lesson: Lesson, code = lesson.example): SnippetLanguage {
  const trimmed = code.trim();
  if (!trimmed) return "plaintext";
  if (trimmed.startsWith("#!") || shellCommandPattern.test(trimmed)) return "shell";
  if (looksLikeJson(trimmed)) return "json";
  if (looksLikeFileTree(trimmed)) return "plaintext";

  if (lesson.slug.startsWith("ee-")) return "plaintext";
  if (lesson.slug.startsWith("git-")) return "shell";
  if (lesson.slug.startsWith("linux-") || lesson.slug.startsWith("bash-")) return "shell";
  if (lesson.slug.startsWith("vim-")) return "plaintext";
  if (lesson.slug.startsWith("sqlite-")) {
    if (/^sqlite3\b/.test(trimmed) || /^\.[a-z]+/m.test(trimmed)) return "shell";
    return "sql";
  }
  if (lesson.slug.startsWith("react-")) return "typescript";
  if (lesson.slug.startsWith("web-basics-")) {
    if (/^<[/!a-zA-Z]/.test(trimmed)) return "html";
    if (/^(?:@media|@supports|@keyframes|[.#][\w-]+\s*\{)/.test(trimmed)) return "css";
    if (/^(?:type|interface)\s/.test(trimmed)) return "typescript";
    if (/\b(?:const|let|function|async|await|fetch|Promise)\b/.test(trimmed))
      return "javascript";
    return "plaintext";
  }
  if (lesson.version.language.startsWith("Python")) return "python";
  if (lesson.version.language.startsWith("Rust")) return "rust";
  if (lesson.version.language.startsWith("C#")) return "csharp";
  if (lesson.version.language.startsWith("Claude")) return "plaintext";
  return "plaintext";
}

const snippetLanguageLabel: Record<SnippetLanguage, string> = {
  csharp: "C#",
  python: "Python",
  rust: "Rust",
  typescript: "TypeScript / TSX",
  javascript: "JavaScript",
  html: "HTML",
  css: "CSS",
  json: "JSON",
  sql: "SQLite SQL",
  shell: "Shell / CLI",
  plaintext: "Text",
};

function HighlightedCode({
  code,
  language,
  className = "",
}: {
  code: string;
  language: SnippetLanguage;
  className?: string;
}) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHtml(null);
    if (language === "plaintext") return () => { cancelled = true; };

    void loader
      .init()
      .then((monaco) => {
        monaco.editor.setTheme("vs-dark");
        return monaco.editor.colorize(code, language, { tabSize: 2 });
      })
      .then((highlighted) => {
        if (!cancelled) setHtml(highlighted);
      })
      .catch(() => {
        if (!cancelled) setHtml(null);
      });

    return () => {
      cancelled = true;
    };
  }, [code, language]);

  return (
    <pre
      className={className}
      data-syntax-language={language}
      data-syntax-highlighted={language === "plaintext" ? "plain" : html ? "true" : "pending"}
    >
      {html ? (
        <code dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <code>{code}</code>
      )}
    </pre>
  );
}

const fenceLanguages: Record<string, SnippetLanguage> = {
  rust: "rust",
  rs: "rust",
  csharp: "csharp",
  cs: "csharp",
  "c#": "csharp",
  python: "python",
  py: "python",
  typescript: "typescript",
  ts: "typescript",
  tsx: "typescript",
  javascript: "javascript",
  js: "javascript",
  jsx: "javascript",
  html: "html",
  css: "css",
  json: "json",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  shell: "shell",
  console: "shell",
  text: "plaintext",
  txt: "plaintext",
  plaintext: "plaintext",
};

function LessonInlineText({ text }: { text: string }) {
  return (
    <>
      {parseLessonInline(text).map((part, index) =>
        part.kind === "code" ? (
          <code key={index} className="lesson-inline-code">
            {part.text}
          </code>
        ) : part.kind === "strong" ? (
          <strong key={index} className="lesson-strong">
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

type LessonBlock = ReturnType<typeof parseLessonBody>[number];

function LessonBody({ lesson }: { lesson: Lesson }) {
  const blocks = useMemo(() => parseLessonBody(lesson.body), [lesson.body]);
  // Group blocks into sections that each start at an h2, so the material can be
  // laid out as a full-width "heading | content" grid that stays easy to scan.
  const sections = useMemo(() => {
    const groups: { heading: LessonBlock | null; items: { block: LessonBlock; index: number }[] }[] = [];
    blocks.forEach((block, index) => {
      if (block.kind === "heading" && block.level === 2) {
        groups.push({ heading: block, items: [] });
      } else {
        if (groups.length === 0) groups.push({ heading: null, items: [] });
        groups[groups.length - 1].items.push({ block, index });
      }
    });
    return groups;
  }, [blocks]);

  const renderBlock = (block: LessonBlock, index: number) => {
    switch (block.kind) {
      case "heading": {
        const Heading = `h${block.level}` as "h2" | "h3" | "h4";
        const size = block.level === 3 ? "text-[17px]" : "text-[14px]";
        return (
          <Heading key={index} className={`${size} lesson-heading pt-3 font-display font-semibold tracking-[-0.2px] text-forest`}>
            <LessonInlineText text={block.text} />
          </Heading>
        );
      }
      case "code": {
        const language =
          (block.language && fenceLanguages[block.language]) || snippetLanguage(lesson, block.code);
        return (
          <div key={index} className="overflow-hidden rounded-md bg-[#252b28] shadow-sm">
            <div className="bg-[#303735] px-4 py-2 font-mono text-[10px] text-[#bbc4bb]">
              {snippetLanguageLabel[language]}
            </div>
            <HighlightedCode
              code={block.code}
              language={language}
              className="syntax-code m-0 overflow-auto p-4 font-mono text-xs leading-6 text-[#dce6de]"
            />
          </div>
        );
      }
      case "list": {
        const List = block.ordered ? "ol" : "ul";
        return (
          <List key={index} className={`${block.ordered ? "list-decimal" : "list-disc"} space-y-1.5 pl-5`}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <LessonInlineText text={item} />
              </li>
            ))}
          </List>
        );
      }
      default:
        return (
          <p key={index} className="whitespace-pre-line">
            <LessonInlineText text={block.text} />
          </p>
        );
    }
  };

  return (
    <div className="lesson-body my-8 text-[15px] leading-[1.75] text-[#454d47]">
      {sections.map((section, sectionIndex) => (
        <section
          key={sectionIndex}
          className="border-t border-[#2a2438] py-8 first:border-t-0 first:pt-0"
        >
          {section.heading && section.heading.kind === "heading" && (
            <h2 className="lesson-heading mb-4 text-left font-display text-[22px] font-semibold leading-snug tracking-[-0.3px] text-forest">
              <LessonInlineText text={section.heading.text} />
            </h2>
          )}
          <div className="min-w-0 space-y-4 text-left">
            {section.items.map(({ block, index }) => renderBlock(block, index))}
          </div>
        </section>
      ))}
    </div>
  );
}

function LessonContent({ lesson }: { lesson: Lesson }) {
  const language = snippetLanguage(lesson);
  return (
    <article className="border-b border-[#e1dfd6] bg-[#fbf9f3] px-6 py-12 sm:px-8 lg:px-[clamp(28px,4vw,72px)] lg:py-16">
      <p className="text-[10px] font-bold tracking-[1.15px] text-[#6e786f]">
        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-[#e5744d]" />
        {lesson.module.toUpperCase()}{" "}
        <span className="mx-2 text-[#a6ada7]">/</span> LESSON{" "}
        {String(lesson.order).padStart(2, "0")}
      </p>
      <div className="mb-10 mt-6 grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)] lg:items-end">
        <div>
          <div className="mb-5 flex gap-4">
            <span className="pt-2 font-display text-[27px] text-[#b6bbb2]">
              {String(lesson.order).padStart(2, "0")}
            </span>
            <h1 className="font-display text-[44px] font-semibold leading-[1.04] tracking-[-2px] text-forest sm:text-[56px]">
              {lesson.title}
            </h1>
          </div>
          <p className="m-0 font-display text-[18px] leading-relaxed text-[#48524b]">
            {lesson.subtitle}
          </p>
        </div>
        <div className="flex gap-3 rounded-r-md border-l-[3px] border-[#54a987] bg-[#e5f2eb] px-4 py-3.5 text-[13px] leading-relaxed text-[#2e453a]">
          <Sparkles className="mt-0.5 shrink-0 text-[#278164]" size={15} />
          <p className="m-0">
            <strong>Key idea:</strong> {lesson.concept}
          </p>
        </div>
      </div>
      <LessonBody lesson={lesson} />
      {["ee-ac-fundamentals", "ee-wave-properties", "ee-wave-phase", "ee-phasors", "math-unit-circle"].includes(lesson.slug) && <WavePlayground phasors={lesson.slug === "ee-phasors"} />}
      <p className="mb-3 mt-2 text-[10px] font-bold tracking-[1.2px] text-[#6e786f]">WORKED EXAMPLE</p>
      <div className="overflow-hidden rounded-md bg-[#252b28] shadow-sm">
        <div className="bg-[#303735] px-4 py-2 font-mono text-[10px] text-[#bbc4bb]">
          {snippetLanguageLabel[language]}
        </div>
        <HighlightedCode
          code={lesson.example}
          language={language}
          className="syntax-code m-0 overflow-auto p-4 font-mono text-xs leading-7 text-[#dce6de]"
        />
      </div>
      <p className="mt-5 text-[11px] leading-relaxed text-[#727b73]">
        Reviewed {lesson.version.lastReviewed} · {lesson.version.language} /{" "}
        {lesson.version.framework}
      </p>
    </article>
  );
}

const hookStarterScript = `#!/bin/bash
COMMAND=$(jq -r '.tool_input.command')

if echo "$COMMAND" | grep -q 'rm -rf'; then
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "Destructive command blocked by hook"
    }
  }'
else
  exit 0
fi
`;

const hookCommandPresets = [
  { label: "Destructive rm", command: "rm -rf /tmp/build" },
  { label: "Run tests", command: "npm test" },
  { label: "Force push", command: "git push --force origin main" },
];

function HookPlayground() {
  const [matcher, setMatcher] = useState("Bash");
  const [script, setScript] = useState(hookStarterScript);
  const [command, setCommand] = useState(hookCommandPresets[0].command);
  const [result, setResult] = useState<HookPlaygroundResult | null>(null);
  const [running, setRunning] = useState(false);
  const runHook = async () => {
    setRunning(true);
    setResult(null);
    try {
      const response = await fetch(`${api}/api/claude-hooks/evaluate`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Learner-Id": learnerId,
        },
        body: JSON.stringify({
          event: "PreToolUse",
          matcher,
          script,
          command,
        }),
      });
      if (!response.ok) {
        let message = "The Hook Playground is unavailable.";
        try {
          const payload = await response.json();
          message = payload.detail ?? payload.message ?? message;
        } catch {
          // Keep the friendly fallback when the API returns non-JSON diagnostics.
        }
        throw new Error(message);
      }
      const next: HookPlaygroundResult = await response.json();
      setResult(next);
      void trackActivity({
        eventType: "hook_run",
        courseId: "claude-engineering",
        lessonSlug: "claude-hooks-pretooluse",
        workspace: "learn",
        detail: next.outcome,
      });
    } catch (error) {
      setResult({
        matcherMatched: false,
        executed: false,
        exitCode: null,
        outcome: "error",
        summary:
          error instanceof Error ? error.message : "The Hook Playground is unavailable.",
        reason: null,
        stdout: "",
        stderr: "",
        inputJson: "",
      });
    } finally {
      setRunning(false);
    }
  };

  const outcomeLabel =
    result?.outcome === "denied" || result?.outcome === "blocked"
      ? "BLOCKED"
      : result?.outcome === "allowed"
        ? "ALLOWED"
        : result?.outcome === "ask"
          ? "ASK"
          : result?.outcome === "deferred"
            ? "DEFERRED"
            : result?.outcome === "skipped"
              ? "SKIPPED"
              : result?.outcome === "no_decision"
                ? "NO DECISION"
                : "ERROR";

  return (
    <div className="mt-9 overflow-hidden rounded-xl border border-[#3b3052] bg-[#0d0b13] shadow-[0_18px_55px_#00000033]">
      <div className="border-b border-[#30283f] px-5 py-4">
        <p className="text-[10px] font-bold tracking-[1.3px] text-[#5d886f]">
          HOOK PLAYGROUND
        </p>
        <h3 className="mt-1 font-display text-xl font-semibold text-white">
          Run a real PreToolUse hook
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-[#aaa4b7]">
          Pathway sends a simulated Bash tool call to your script as JSON on stdin and runs the hook in an isolated sandbox.
        </p>
      </div>

      <div className="grid gap-0 xl:grid-cols-[1.15fr_.85fr]">
        <div className="border-b border-[#30283f] p-5 xl:border-b-0 xl:border-r">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <label className="text-xs text-[#aaa4b7]">
              Matcher
              <input
                value={matcher}
                onChange={(event) => setMatcher(event.target.value)}
                className="mt-2 w-full rounded-md border border-[#3b3052] bg-[#171321] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#7652a6]"
              />
            </label>
            <label className="text-xs text-[#aaa4b7]">
              Simulated Bash command
              <input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                className="mt-2 w-full rounded-md border border-[#3b3052] bg-[#171321] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#7652a6]"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {hookCommandPresets.map((preset) => (
              <button
                key={preset.label}
                onClick={() => setCommand(preset.command)}
                className="rounded-full border border-[#3b3052] px-3 py-1.5 text-[10px] font-bold text-[#aaa4b7] hover:border-[#7652a6] hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-xs text-[#aaa4b7]">
              <span>Hook script</span>
              <span className="font-mono text-[10px] text-[#81768f]">hook.sh · Bash</span>
            </div>
            <div className="overflow-hidden rounded-md border border-[#3b3052] bg-[#101018] focus-within:border-[#7652a6]">
              <Editor
                height="320px"
                language="shell"
                theme="vs-dark"
                value={script}
                onChange={(value) => setScript(value ?? "")}
                options={{
                  automaticLayout: true,
                  minimap: { enabled: false },
                  fontFamily: "'DM Mono', monospace",
                  fontSize: 12,
                  lineHeight: 22,
                  padding: { top: 14, bottom: 14 },
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                  insertSpaces: true,
                  renderLineHighlight: "all",
                  wordWrap: "off",
                  ariaLabel: "Hook script",
                }}
              />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <button
              onClick={() => void runHook()}
              disabled={running}
              className="rounded-md bg-[#ea7850] px-4 py-3 text-xs font-bold text-white hover:bg-[#d9653d] disabled:cursor-wait disabled:opacity-60"
            >
              <Play className="mr-1.5 inline fill-current" size={11} />
              {running ? "Running hook…" : "Run hook"}
            </button>
            <button
              onClick={() => {
                setScript(hookStarterScript);
                setMatcher("Bash");
                setCommand(hookCommandPresets[0].command);
                setResult(null);
              }}
              className="rounded-md border border-[#3b3052] px-3 py-3 text-xs font-bold text-[#aaa4b7] hover:border-[#7652a6] hover:text-white"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="p-5">
          <p className="text-[10px] font-bold tracking-[1.3px] text-[#5d886f]">
            CLAUDE CODE RESULT
          </p>
          {result ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-[#3b3052] bg-[#171321] p-4">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-sm text-white">{outcomeLabel}</strong>
                  <span className="font-mono text-[10px] text-[#81768f]">
                    exit {result.exitCode ?? "—"}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#b9b3c8]">
                  {result.summary}
                </p>
                {result.reason && (
                  <p className="mt-3 rounded-md bg-[#ffffff08] px-3 py-2 text-xs leading-relaxed text-[#d7cbe8]">
                    {result.reason}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div className="rounded-md border border-[#30283f] p-3">
                  <span className="text-[#81768f]">Matcher</span>
                  <strong className="mt-1 block text-white">
                    {result.matcherMatched ? "matched" : "did not match"}
                  </strong>
                </div>
                <div className="rounded-md border border-[#30283f] p-3">
                  <span className="text-[#81768f]">Handler</span>
                  <strong className="mt-1 block text-white">
                    {result.executed ? "executed" : "skipped"}
                  </strong>
                </div>
              </div>

              {result.inputJson && (
                <details className="rounded-md border border-[#30283f] bg-[#101018] p-3">
                  <summary className="cursor-pointer text-xs font-bold text-[#d7cbe8]">
                    Simulated stdin JSON
                  </summary>
                  <HighlightedCode
                    code={JSON.stringify(JSON.parse(result.inputJson), null, 2)}
                    language="json"
                    className="syntax-code mt-3 max-h-[220px] overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-5 text-[#aaa4b7]"
                  />
                </details>
              )}
              {(result.stdout || result.stderr) && (
                <details className="rounded-md border border-[#30283f] bg-[#101018] p-3">
                  <summary className="cursor-pointer text-xs font-bold text-[#d7cbe8]">
                    Raw hook output
                  </summary>
                  {result.stdout && (
                    <pre className="mt-3 max-h-[180px] overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-5 text-[#aaa4b7]">
                      {result.stdout}
                    </pre>
                  )}
                  {result.stderr && (
                    <pre className="mt-3 max-h-[180px] overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-5 text-[#d49393]">
                      {result.stderr}
                    </pre>
                  )}
                </details>
              )}
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-dashed border-[#3b3052] p-5 text-xs leading-relaxed text-[#81768f]">
              Run the starter hook against <code>rm -rf /tmp/build</code>. Then switch to <code>npm test</code> and observe how a silent exit 0 leaves normal permission handling in place.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PresentationPanel({
  lesson,
  canGoBack,
  onBack,
  onNext,
}: {
  lesson: Lesson;
  canGoBack: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <section className="border-t border-[#2a2438] bg-panel px-6 py-10 sm:px-8 lg:px-[clamp(28px,4vw,72px)] lg:py-[48px]">
      <p className="text-[10px] font-bold tracking-[1.2px] text-[#5d886f]">
        LESSON NOTES
      </p>
      <h2 className="mt-1 font-display text-[29px] font-semibold tracking-[-.8px]">
        {lesson.exercise.title}
      </h2>
      <p className="mt-5 text-sm leading-relaxed text-[#59635c]">
        {lesson.exercise.prompt}
      </p>
      <div className="mt-6 grid gap-3">
        {lesson.exercise.requirements.map((point) => (
          <div key={point} className="flex gap-3 text-sm leading-relaxed text-[#5d886f]">
            <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#e5f2eb] text-[11px] font-bold text-[#278164]">
              ✓
            </span>
            <span>{point}</span>
          </div>
        ))}
      </div>
      {lesson.slug === "claude-hooks-pretooluse" && <HookPlayground />}
      <a
        href={lesson.version.sourceUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-5 inline-flex text-xs font-bold text-[#5f37a1] hover:underline"
      >
        Open the {lesson.version.language} reference ↗
      </a>
      {lesson.nextSlug ? (
        <div className="mt-8 flex items-center gap-3">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            className="flex items-center gap-2 rounded-md border border-[#3b3052] bg-[#171321] px-4 py-3 text-xs font-bold text-[#d7cbe8] transition hover:border-[#7652a6] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <button
            onClick={onNext}
            className="flex items-center gap-2 rounded-md bg-[#ea7850] px-4 py-3 text-xs font-bold text-white hover:bg-[#d9653d]"
          >
            Continue <ArrowRight size={14} />
          </button>
        </div>
      ) : (
        <div className="mt-8">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            className="mb-4 flex items-center gap-2 rounded-md border border-[#3b3052] bg-[#171321] px-4 py-3 text-xs font-bold text-[#d7cbe8] transition hover:border-[#7652a6] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div className="rounded-lg border border-[#dce7de] bg-[#f6fbf7] p-4 text-sm text-[#365748]">
            <strong className="block">Course complete.</strong>
            <span className="mt-1 block text-xs">
              You’ve completed the Claude Hooks course. Revisit any lesson from the sidebar whenever you need a refresher.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

function ExercisePanel({
  lesson,
  answer,
  setAnswer,
  unit,
  setUnit,
  meterMode,
  setMeterMode,
  redProbe,
  setRedProbe,
  blackProbe,
  setBlackProbe,
  diagnosis,
  setDiagnosis,
  code,
  setCode,
  result,
  passed,
  submit,
  checking = false,
  onReset,
  onNext,
  allowNext = true,
  referenceMode = false,
  headers = () => ({ "content-type": "application/json" }),
  signedIn = false,
}: {
  lesson: Lesson;
  answer: string;
  setAnswer: (v: string) => void;
  unit: string;
  setUnit: (v: string) => void;
  meterMode: string;
  setMeterMode: (v: string) => void;
  redProbe: string;
  setRedProbe: (v: string) => void;
  blackProbe: string;
  setBlackProbe: (v: string) => void;
  diagnosis: string;
  setDiagnosis: (v: string) => void;
  code: string;
  setCode: (v: string) => void;
  result: Result | null;
  passed: boolean;
  submit: () => void;
  checking?: boolean;
  onReset: () => void;
  onNext: () => void;
  allowNext?: boolean;
  referenceMode?: boolean;
  /** Request headers for the live compiler check (the learner's sign-in or guest ID). */
  headers?: () => Record<string, string>;
  signedIn?: boolean;
}) {
  const e = lesson.exercise;
  const [focusLine, setFocusLine] = useState<{ line: number; at: number } | null>(null);
  const checks = result?.checks ?? [];
  const language = lesson.slug.startsWith("react-")
    ? "TypeScript"
    : lesson.slug.startsWith("vim-")
      ? "Plaintext"
    : lesson.version.language.startsWith("Python")
    ? "Python"
    : lesson.version.language.startsWith("Rust")
      ? "Rust"
      : lesson.version.language.startsWith("Git")
        ? "Shell"
      : lesson.version.language.startsWith("SQLite")
        ? "SQL"
      : lesson.version.language.startsWith("GNU/Linux") || lesson.version.language.startsWith("Vim")
        ? "Shell"
        : "C#";
  const liveCheck = useLiveCheck({
    enabled: e.kind === "Code" && language === "Rust",
    url: `${api}/api/submissions/check`,
    lessonSlug: lesson.slug,
    code,
    headers,
    signedIn,
  });
  const resultView = result && (
    <div
      aria-hidden={checking || undefined}
      className={`overflow-hidden rounded-md border transition-opacity ${checking ? "opacity-40" : ""} ${passed ? "border-[#dce7de] bg-[#f6fbf7]" : "border-[#f2c7ba] bg-[#fff7f4]"}`}
    >
      <div className="flex items-center gap-2 border-b border-inherit px-3.5 py-2.5 text-xs">
        <span
          className={`grid h-[17px] w-[17px] place-items-center rounded-full ${passed ? "bg-[#daf1e2] text-[#16835d]" : "bg-[#f9dfd7] text-[#ca5638]"}`}
        >
          {passed ? "✓" : "!"}
        </span>
        <strong>{passed ? (e.kind === "Numeric" || e.kind === "Circuit" ? "Correct" : "Passed") : "Try again"}</strong>
        <span
          className={`ml-auto text-[11px] ${passed ? "text-[#21815f]" : "text-[#c55a3d]"}`}
        >
          {result.passingTests} / {result.totalTests}
        </span>
      </div>
      {checks.length > 0 ? (
        <CheckList
          feedback={result.feedback}
          checks={checks}
          onShowLine={(line) => setFocusLine({ line, at: Date.now() })}
        />
      ) : (
        <p className="whitespace-pre-line px-3.5 py-3 text-xs leading-relaxed text-[#526157]">
          {result.feedback}
        </p>
      )}
    </div>
  );
  return (
    <section className="border-t border-[#2a2438] bg-panel px-6 py-10 sm:px-8 lg:px-[clamp(28px,4vw,72px)] lg:py-[48px]">
      <p className="text-[10px] font-bold tracking-[1.2px] text-[#5d886f]">
        YOUR TURN
      </p>
      <h2 className="mt-1 font-display text-[29px] font-semibold tracking-[-.8px]">
        {e.title}
      </h2>
      <p className="mt-5 text-sm leading-relaxed text-[#59635c]">{e.prompt}</p>
      <div className="mb-6 mt-4 space-y-2 text-xs text-[#4f5b53]">
        {e.requirements.map((r) => (
          <p key={r} className="m-0">
            <Check className="mr-1 inline text-[#25916d]" size={14} />
            {r}
          </p>
        ))}
      </div>
      {e.kind === "MultipleChoice" ? (
        <div className="grid gap-2">
          {e.choices.map((choice) => (
            <button
              onClick={() => setAnswer(choice.id)}
              key={choice.id}
              className={`rounded-md border p-3 text-left text-sm transition ${answer === choice.id ? "border-[#258160] bg-[#e5f2eb] text-[#164e3b]" : "border-[#e1dfd6] bg-white hover:border-[#9ab9aa]"}`}
            >
              <span className="mr-2 font-mono text-xs text-[#6d897b]">
                {choice.id.toUpperCase()}
              </span>
              {choice.text}
            </button>
          ))}
        </div>
      ) : e.kind === "Numeric" ? (
        <div className="flex max-w-sm gap-2">
          <label className="sr-only" htmlFor={`numeric-answer-${lesson.slug}`}>Numeric answer</label>
          <input
            id={`numeric-answer-${lesson.slug}`}
            inputMode="decimal"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder="0"
            className="min-w-0 flex-1 rounded-md border border-[#d5d2c9] bg-white px-3 py-3 font-mono text-sm text-[#26342d] outline-none focus:border-[#258160]"
          />
          <button type="button" aria-label="Toggle positive or negative" title="Change the sign of your answer" aria-pressed={answer.trim().startsWith("-") || answer.trim().startsWith("−")} onClick={() => setAnswer(toggleNumericSign(answer))} className="rounded-md border border-[#d5d2c9] bg-white px-3 py-3 font-mono text-sm font-semibold text-[#26342d] hover:border-[#258160] focus-visible:outline-2 focus-visible:outline-[#258160]">±</button>
          <label className="sr-only" htmlFor={`numeric-unit-${lesson.slug}`}>Unit</label>
          <select
            id={`numeric-unit-${lesson.slug}`}
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
            className="rounded-md border border-[#d5d2c9] bg-white px-3 py-3 font-mono text-sm text-[#26342d] outline-none focus:border-[#258160]"
          >
            {[...new Set([e.unit, ...Object.keys(e.unitConversions ?? {})].filter(Boolean) as string[])].map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </div>
      ) : e.kind === "Circuit" && e.circuit ? (
        <CircuitLab
          circuit={e.circuit}
          meterMode={meterMode}
          setMeterMode={setMeterMode}
          redProbe={redProbe}
          setRedProbe={setRedProbe}
          blackProbe={blackProbe}
          setBlackProbe={setBlackProbe}
          diagnosis={diagnosis}
          setDiagnosis={setDiagnosis}
        />
      ) : (
        <CodeEditor
          code={code}
          setCode={setCode}
          onReset={onReset}
          language={language}
          markers={checks
            .filter((check) => !check.passed && check.line)
            .map((check) => ({ line: check.line!, message: `${check.name}: ${check.details[0] ?? "needs a fix"}` }))}
          focusLine={focusLine}
          onRun={submit}
          running={checking}
          liveCheck={liveCheck}
          results={
            checking ? <CheckingNotice kind={e.kind} language={language} /> : resultView
          }
        />
      )}
      <div className="my-5 flex items-center gap-3">
        <SubmitButton kind={e.kind} checking={checking} onClick={submit} />
      </div>
      {checking && <CheckingNotice kind={e.kind} language={language} />}
      {resultView}
      {passed && result?.workedSolution && (
        <div className="mt-4 rounded-md border border-[#dce7de] bg-[#f6fbf7] p-3 text-xs text-[#365748]">
          <strong className="block">Worked solution</strong>
          <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-relaxed">{result.workedSolution}</pre>
        </div>
      )}
      {result?.codeReview && (
        <details className="mt-4 rounded-md border border-[#d7cbec] bg-[#f6f1ff] p-3 text-xs text-[#514467]">
          <summary className="cursor-pointer font-bold text-[#5f37a1]">
            Code review suggestions
          </summary>
          <p className="mb-2 mt-3 leading-relaxed">
            {result.codeReview.summary}
          </p>
          {result.codeReview.suggestions.length > 0 && (
            <ul className="list-disc space-y-2 pl-4 leading-relaxed">
              {result.codeReview.suggestions.map((suggestion) => (
                <li key={suggestion}>{suggestion}</li>
              ))}
            </ul>
          )}
        </details>
      )}
      {passed && (
        <details className="mt-4 rounded-md border border-[#e6dfd2] bg-[#fbf7ef] p-3 text-xs text-[#5b615b]">
          <summary className="cursor-pointer font-bold text-[#47554d]">
            Review the worked example
          </summary>
          <p className="mb-2 mt-3 leading-relaxed">
            This example demonstrates the same concept. Compare its intent with
            your solution rather than trying to match it
            character-for-character.
          </p>
          <HighlightedCode
            code={lesson.example}
            language={snippetLanguage(lesson)}
            className="syntax-code overflow-auto rounded bg-[#252b28] p-3 font-mono text-[11px] leading-relaxed text-[#dce6de]"
          />
        </details>
      )}
      {((passed && allowNext) || referenceMode) && lesson.nextSlug && (
        <button
          onClick={onNext}
          className="mt-5 rounded-md bg-pine px-4 py-3 text-[13px] font-bold text-white"
        >
          Next lesson <span className="pl-6 text-lg">→</span>
        </button>
      )}
      <div className="mt-5 flex gap-2 rounded-md bg-[#f7f0e8] p-3 text-[11px] leading-relaxed text-[#726656]">
        <Sparkles className="shrink-0 text-[#d68b4e]" size={14} />
        <p className="m-0">
          <strong>Hint</strong>
          <br />
          {e.hint}
        </p>
      </div>
    </section>
  );
}

function SubmitButton({
  kind,
  checking,
  onClick,
  compact = false,
}: {
  kind: Lesson["exercise"]["kind"];
  checking: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const label = kind === "Code" ? "Run tests" : "Check answer";
  return (
    <button
      onClick={onClick}
      disabled={checking}
      aria-busy={checking}
      className={`inline-flex items-center rounded-md bg-[#ea7850] font-bold text-white hover:bg-[#d9653d] disabled:cursor-progress disabled:bg-[#d9653d] ${compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2.5 text-xs"}`}
    >
      {checking ? (
        <LoaderCircle className="mr-1.5 animate-spin" size={compact ? 11 : 12} aria-hidden />
      ) : (
        <Play className="mr-1 inline fill-current" size={11} aria-hidden />
      )}
      {checking ? (kind === "Code" ? "Running tests…" : "Checking…") : label}
      {!checking && !compact && (
        <kbd className="ml-2 rounded bg-[#f3a082]/50 px-1.5 py-0.5 font-normal">
          ⌘ ↵
        </kbd>
      )}
    </button>
  );
}

// Shown from the moment the learner submits until the result arrives. Compiling and running
// code in the sandbox takes a while, so the timer shows the request is still alive.
function CheckingNotice({ kind, language }: { kind: Lesson["exercise"]["kind"]; language: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const message =
    kind !== "Code"
      ? "Checking your answer…"
      : language === "Rust" || language === "C#"
        ? `Compiling your ${language} and running the checks…`
        : "Running your code against the checks…";
  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-3 overflow-hidden rounded-md border border-[#e6dfd2] bg-[#fbf7ef] text-xs text-[#5b615b]"
    >
      <div className="flex items-center gap-2 px-3.5 py-2.5">
        <LoaderCircle className="animate-spin text-[#d68b4e]" size={14} aria-hidden />
        <span>{message}</span>
        {seconds >= 2 && <span className="ml-auto font-mono text-[11px] text-[#8a8270]">{seconds}s</span>}
      </div>
      <div className="pathway-progress h-0.5" aria-hidden />
    </div>
  );
}

function CircuitLab({
  circuit,
  meterMode,
  setMeterMode,
  redProbe,
  setRedProbe,
  blackProbe,
  setBlackProbe,
  diagnosis,
  setDiagnosis,
}: {
  circuit: CircuitDefinition;
  meterMode: string;
  setMeterMode: (value: string) => void;
  redProbe: string;
  setRedProbe: (value: string) => void;
  blackProbe: string;
  setBlackProbe: (value: string) => void;
  diagnosis: string;
  setDiagnosis: (value: string) => void;
}) {
  const [activeProbe, setActiveProbe] = useState<"red" | "black">("red");
  const nodeMap = new Map(circuit.nodes.map((node) => [node.id, node]));
  const exact = circuit.measurements.find(
    (item) =>
      item.meterMode === meterMode &&
      item.redNode === redProbe &&
      item.blackNode === blackProbe,
  );
  const reversed = circuit.measurements.find(
    (item) =>
      meterMode === "V DC" &&
      item.meterMode === meterMode &&
      item.redNode === blackProbe &&
      item.blackNode === redProbe &&
      item.value != null,
  );
  const liveDisplay = exact?.display ?? (reversed?.value != null ? `${(-reversed.value).toFixed(3)} ${reversed.unit}` : "—");

  const placeProbe = (nodeId: string) => {
    if (activeProbe === "red") {
      setRedProbe(nodeId);
      if (blackProbe !== nodeId) setActiveProbe("black");
    } else {
      setBlackProbe(nodeId);
      if (redProbe !== nodeId) setActiveProbe("red");
    }
  };

  const componentShape = (component: CircuitComponent) => {
    const from = nodeMap.get(component.fromNode);
    const to = nodeMap.get(component.toNode);
    if (!from || !to) return null;
    const x1 = from.x, y1 = from.y, x2 = to.x, y2 = to.y;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    if (component.kind === "resistor") {
      const points = [
        [x1, y1], [mx - 14, my], [mx - 10, my - 5], [mx - 6, my + 5],
        [mx - 2, my - 5], [mx + 2, my + 5], [mx + 6, my - 5],
        [mx + 10, my + 5], [mx + 14, my], [x2, y2],
      ].map(([x,y]) => `${x},${y}`).join(" ");
      return <polyline key={component.id} points={points} fill="none" stroke="currentColor" strokeWidth="1.8" />;
    }
    if (component.kind === "led") {
      return (
        <g key={component.id}>
          <line x1={x1} y1={y1} x2={mx - 5} y2={my} stroke="currentColor" strokeWidth="1.8" />
          <polygon points={`${mx-5},${my-7} ${mx-5},${my+7} ${mx+5},${my}`} fill="none" stroke="currentColor" strokeWidth="1.8" />
          <line x1={mx + 7} y1={my - 8} x2={mx + 7} y2={my + 8} stroke="currentColor" strokeWidth="1.8" />
          <line x1={mx + 7} y1={my} x2={x2} y2={y2} stroke="currentColor" strokeWidth="1.8" />
        </g>
      );
    }
    if (component.kind === "source") {
      return (
        <g key={component.id}>
          <line x1={x1} y1={y1} x2={mx - 5} y2={my} stroke="currentColor" strokeWidth="1.8" />
          <circle cx={mx} cy={my} r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <text x={mx} y={my + 2.5} textAnchor="middle" fontSize="6" fill="currentColor">+</text>
          <line x1={mx + 7} y1={my} x2={x2} y2={y2} stroke="currentColor" strokeWidth="1.8" />
        </g>
      );
    }
    return <line key={component.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth="1.8" />;
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[#d9d5ca] bg-[#fffefa]">
      <div className="border-b border-[#e1ddd2] px-4 py-3">
        <strong className="block text-sm text-[#26342d]">{circuit.title}</strong>
        <span className="mt-1 block text-xs text-[#667068]">{circuit.description}</span>
      </div>
      <div className="grid gap-4 p-4 xl:grid-cols-[1fr_210px]">
        <div>
          <div className="rounded-lg border border-[#d9d5ca] bg-[#f7f5ee] p-3 text-[#33423a]">
            <svg viewBox="0 0 100 52" className="h-[230px] w-full" role="img" aria-label={circuit.title}>
              {circuit.components.map(componentShape)}
              {circuit.components.map((component) => {
                const from = nodeMap.get(component.fromNode), to = nodeMap.get(component.toNode);
                if (!from || !to) return null;
                return (
                  <text key={`${component.id}-label`} x={(from.x + to.x) / 2} y={(from.y + to.y) / 2 - 10} textAnchor="middle" fontSize="4" fill="currentColor">
                    {component.label}{component.value ? ` · ${component.value}` : ""}
                  </text>
                );
              })}
              {circuit.nodes.map((node) => (
                <g key={node.id} onClick={() => placeProbe(node.id)} className="cursor-pointer" role="button" aria-label={`Circuit node ${node.label}`}>
                  <circle cx={node.x} cy={node.y} r="5.5" fill="transparent" />
                  <circle cx={node.x} cy={node.y} r="2.2" fill={redProbe === node.id ? "#d84f4f" : blackProbe === node.id ? "#252525" : "#fffefa"} stroke="currentColor" strokeWidth="1.2" />
                  <text x={node.x} y={node.y + 9} textAnchor="middle" fontSize="4" fill="currentColor">{node.label}</text>
                  {redProbe === node.id && <text x={node.x} y={node.y - 5} textAnchor="middle" fontSize="4" fill="#b52e2e">RED</text>}
                  {blackProbe === node.id && <text x={node.x} y={node.y - 5} textAnchor="middle" fontSize="4" fill="#222">BLACK</text>}
                </g>
              ))}
            </svg>
          </div>
          <p className="mt-3 rounded-md bg-[#f7f0e8] px-3 py-2 text-[11px] leading-relaxed text-[#726656]">
            <strong>Safety:</strong> {circuit.safetyNote}
          </p>
        </div>
        <div className="space-y-3">
          <div className="rounded-lg bg-[#202521] p-3 text-white">
            <span className="text-[9px] font-bold tracking-[1px] text-[#9ca69f]">VIRTUAL MULTIMETER</span>
            <div className="mt-3 rounded bg-[#b9d1af] px-3 py-4 text-right font-mono text-2xl text-[#172117]" aria-label="Meter reading">
              {liveDisplay}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {circuit.meterModes.map((mode) => (
                <button key={mode} onClick={() => setMeterMode(mode)} className={`rounded px-2 py-2 text-[10px] font-bold ${meterMode === mode ? "bg-[#ea7850] text-white" : "bg-[#303832] text-[#c9d0ca]"}`}>
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setActiveProbe("red")} className={`rounded-md border px-2 py-2 text-[10px] font-bold ${activeProbe === "red" ? "border-[#d84f4f] bg-[#fff0f0] text-[#a92f2f]" : "border-[#ddd8ce]"}`}>Place red</button>
            <button onClick={() => setActiveProbe("black")} className={`rounded-md border px-2 py-2 text-[10px] font-bold ${activeProbe === "black" ? "border-[#444] bg-[#eee] text-[#222]" : "border-[#ddd8ce]"}`}>Place black</button>
          </div>
          <p className="text-xs leading-relaxed text-[#59635c]">{circuit.task.instruction}</p>
        </div>
      </div>
      {circuit.task.diagnosisChoices.length > 0 && (
        <div className="border-t border-[#e1ddd2] p-4">
          <p className="mb-2 text-[10px] font-bold tracking-[1px] text-[#6e786f]">DIAGNOSIS</p>
          <div className="grid gap-2">
            {circuit.task.diagnosisChoices.map((choice) => (
              <button key={choice.id} onClick={() => setDiagnosis(choice.id)} className={`rounded-md border p-3 text-left text-xs ${diagnosis === choice.id ? "border-[#258160] bg-[#e5f2eb] text-[#164e3b]" : "border-[#e1dfd6] bg-white"}`}>
                {choice.text}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Text with `backtick` spans shown as code. */
function InlineCode({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`\n]+`)/).map((part, index) =>
        part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
          <code key={index} className="rounded bg-[#efe9df] px-1 py-px font-mono text-[11px] text-[#3d4741]">
            {part.slice(1, -1)}
          </code>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

/** Per-function results: which part of the exercise passed, which needs a fix and why. */
function CheckList({
  feedback,
  checks,
  onShowLine,
}: {
  feedback: string;
  checks: CheckResult[];
  onShowLine: (line: number) => void;
}) {
  const summary = feedback.split("\n")[0];
  const outputAt = feedback.indexOf("\nProgram output:\n");
  const output = outputAt >= 0 ? feedback.slice(outputAt + "\nProgram output:\n".length) : "";
  const ordered = [...checks.filter((check) => !check.passed), ...checks.filter((check) => check.passed)];
  return (
    <div className="px-3.5 py-3 text-xs leading-relaxed text-[#526157]">
      <p>
        <InlineCode text={summary} />
      </p>
      <ul className="mt-2.5 space-y-2" aria-label="Results by function">
        {ordered.map((check) => (
          <li
            key={check.name}
            className={`rounded border px-2.5 py-2 ${check.passed ? "border-[#dce7de] bg-white/60" : "border-[#f2c7ba] bg-white"}`}
          >
            <div className="flex items-center gap-2">
              <span className={check.passed ? "text-[#16835d]" : "text-[#ca5638]"} aria-hidden>
                {check.passed ? "✓" : "✗"}
              </span>
              <code className="font-mono text-[11.5px] font-bold text-[#2f3a33]">{check.name}</code>
              {check.line ? (
                <button
                  type="button"
                  onClick={() => onShowLine(check.line!)}
                  className="text-[11px] text-[#5d886f] underline decoration-dotted underline-offset-2 hover:text-[#2f6b4f]"
                  title="Show this line in the editor"
                >
                  line {check.line}
                </button>
              ) : null}
              {check.totalChecks > 0 && (
                <span className={`ml-auto text-[11px] ${check.passed ? "text-[#21815f]" : "text-[#c55a3d]"}`}>
                  {check.passingChecks} / {check.totalChecks}
                  <span className="sr-only">{check.passed ? " passed" : " checks passed"}</span>
                </span>
              )}
            </div>
            {!check.passed && check.details.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {check.details.map((detail, index) => (
                  <li key={index}>
                    <InlineCode text={detail} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {output && (
        <details className="mt-2.5">
          <summary className="cursor-pointer text-[11px] font-bold text-[#47554d]">Program output</summary>
          <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[#252b28] p-2 font-mono text-[11px] text-[#dce6de]">{output}</pre>
        </details>
      )}
    </div>
  );
}

type EditorInstance = Parameters<OnMount>[0];

const EDITOR_LINE_HEIGHT = 22;
const editorHeightKey = "pathway-editor-height";
const minEditorHeight = 200;
const maxEditorHeight = () => Math.max(minEditorHeight, (typeof window === "undefined" ? 900 : window.innerHeight) - 96);
const clampEditorHeight = (height: number) => Math.round(Math.min(maxEditorHeight(), Math.max(minEditorHeight, height)));
// Tall enough to show the starter code and room to write, without pushing the Run button off screen.
const autoEditorHeight = (code: string) =>
  clampEditorHeight(Math.min(640, Math.max(380, (code.split("\n").length + 6) * EDITOR_LINE_HEIGHT + 24)));
const savedEditorHeight = () => {
  try {
    const saved = Number(localStorage.getItem(editorHeightKey));
    return saved > 0 ? clampEditorHeight(saved) : null;
  } catch {
    return null;
  }
};

function CodeEditor({
  code,
  setCode,
  onReset,
  language,
  markers = [],
  focusLine = null,
  onRun,
  running = false,
  results,
  liveCheck = { status: "off" },
}: {
  code: string;
  setCode: (v: string) => void;
  onReset: () => void;
  language: "C#" | "Python" | "Rust" | "Shell" | "TypeScript" | "SQL" | "Plaintext";
  markers?: { line: number; message: string }[];
  focusLine?: { line: number; at: number } | null;
  /** Shown as a Run tests button in the expanded editor. */
  onRun?: () => void;
  running?: boolean;
  /** The latest result, shown under the expanded editor. */
  results?: ReactNode;
  /** Compiler errors from the live check, marked in the code and summed up under it. */
  liveCheck?: LiveCheckState;
}) {
  const editorRef = useRef<EditorInstance | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationsRef = useRef<ReturnType<EditorInstance["createDecorationsCollection"]> | null>(null);
  const markerKey = JSON.stringify(markers);
  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // null means "fit the code"; a number is the height the learner dragged it to.
  const [height, setHeight] = useState<number | null>(savedEditorHeight);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const currentHeight = height ?? autoEditorHeight(code);
  const setHeightAndSave = (next: number | null) => {
    setHeight(next);
    try {
      if (next === null) localStorage.removeItem(editorHeightKey);
      else localStorage.setItem(editorHeightKey, String(next));
    } catch {
      // Storage can be unavailable (private mode); the size just won't be remembered.
    }
  };
  // Mark the lines a failing result points at; decorations move with the learner's edits.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    decorationsRef.current?.clear();
    decorationsRef.current = editor.createDecorationsCollection(
      markers.map((marker) => ({
        range: { startLineNumber: marker.line, startColumn: 1, endLineNumber: marker.line, endColumn: 1 },
        options: {
          isWholeLine: true,
          className: "pathway-failing-line",
          linesDecorationsClassName: "pathway-failing-gutter",
          hoverMessage: { value: marker.message },
        },
      })),
    );
  }, [markerKey, mounted]);
  // Compiler errors and warnings as squiggles. They stay (and move with edits) while the learner
  // types, and are replaced when the next check comes back.
  const liveResult = liveCheck.status === "done" ? liveCheck : null;
  const liveKey = liveResult && !liveResult.stale ? JSON.stringify(liveResult.diagnostics) : liveCheck.status === "done" ? null : "clear";
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model || liveKey === null) return;
    const diagnostics = liveKey === "clear" || !liveResult ? [] : liveResult.diagnostics;
    monaco.editor.setModelMarkers(
      model,
      "pathway-live-check",
      markerRanges(diagnostics, model.getValue()).map(({ diagnostic, ...range }) => ({
        ...range,
        message: diagnostic.message,
        severity: diagnostic.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        source: "rustc",
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey, mounted]);
  const jumpToFirstProblem = () => {
    const first = liveResult?.diagnostics.find((diagnostic) => diagnostic.line !== null);
    const editor = editorRef.current;
    if (!first || !editor) return;
    editor.revealLineInCenter(first.line!);
    editor.setPosition({ lineNumber: first.line!, column: first.column ?? 1 });
    editor.focus();
  };
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !focusLine) return;
    editor.revealLineInCenter(focusLine.line);
    editor.setPosition({ lineNumber: focusLine.line, column: 1 });
    editor.focus();
  }, [focusLine]);
  // Full-screen editing: lock the page behind it and let Esc close it. Monaco handles Esc first
  // for its own popups (suggestions, find) and marks the event handled, so those still close first.
  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    editorRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);
  const isPython = language === "Python";
  const isRust = language === "Rust";
  const isShell = language === "Shell";
  const isTypeScript = language === "TypeScript";
  const isSql = language === "SQL";
  const isPlaintext = language === "Plaintext";
  const fileName = isPython ? "main.py" : isRust ? "main.rs" : isShell ? "exercise.sh" : isTypeScript ? "App.tsx" : isSql ? "exercise.sql" : isPlaintext ? "commands.vim" : "Program.cs";
  const iconButton = "rounded p-1 text-[#aeb8ae] hover:bg-white/10 hover:text-white";
  const editorBox = (
    <div
      className={`flex flex-col overflow-hidden rounded-md border border-[#303735] shadow-md shadow-[#19241f]/5 ${expanded ? "h-full min-h-0 flex-1" : ""}`}
      role={expanded ? "dialog" : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? `${fileName}, full screen` : undefined}
    >
      <div className="flex items-center justify-between gap-2 bg-[#2a302e] px-3 py-2 font-mono text-[11px] text-[#c3cac3]">
        <span className="truncate">
          <i className="mr-2 inline-block h-2 w-2 rounded-full bg-[#55b794]" />
          {fileName}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {expanded && onRun && (
            <span className="mr-2">
              <SubmitButton kind="Code" checking={running} onClick={onRun} compact />
            </span>
          )}
          <button onClick={onReset} className={iconButton} title="Reset to the starter code" aria-label="Reset to the starter code">
            <RotateCcw size={15} />
          </button>
          <button onClick={() => navigator.clipboard.writeText(code)} className={iconButton} title="Copy" aria-label="Copy code">
            <Clipboard size={15} />
          </button>
          <button
            onClick={() => setExpanded((current) => !current)}
            className={iconButton}
            title={expanded ? "Exit full screen (Esc)" : "Full screen"}
            aria-label={expanded ? "Exit full screen" : "Open the editor full screen"}
            aria-pressed={expanded}
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </span>
      </div>
      <div className={expanded ? "min-h-0 flex-1" : ""} style={expanded ? undefined : { height: currentHeight }}>
        <Editor
          height="100%"
          language={isPython ? "python" : isRust ? "rust" : isShell ? "shell" : isTypeScript ? "typescript" : isSql ? "sql" : isPlaintext ? "plaintext" : "csharp"}
          theme="vs-dark"
          value={code}
          onChange={(value) => setCode(value ?? "")}
          onMount={(editor, monaco) => {
            editorRef.current = editor;
            monacoRef.current = monaco;
            if (isRust) registerRustAssist(monaco);
            setMounted(true);
          }}
          options={{
            automaticLayout: true,
            minimap: { enabled: false },
            fontFamily: "'DM Mono', monospace",
            fontSize: 13,
            lineHeight: EDITOR_LINE_HEIGHT,
            padding: { top: 12, bottom: 12 },
            scrollBeyondLastLine: false,
            tabSize: 4,
            insertSpaces: true,
            renderLineHighlight: "all",
            ariaLabel: `${language} code editor`,
            // Popups like suggestions and hovers may extend past the editor's box.
            fixedOverflowWidgets: true,
            bracketPairColorization: { enabled: true },
            guides: { bracketPairs: "active", indentation: true },
            matchBrackets: "always",
            stickyScroll: { enabled: true },
            quickSuggestions: { other: true, comments: false, strings: false },
            suggestOnTriggerCharacters: true,
            parameterHints: { enabled: true },
            // Rust gets real completions from the file's own items instead of every word in it.
            wordBasedSuggestions: isRust ? "off" : "currentDocument",
            suggest: { showWords: !isRust, preview: true },
            folding: true,
            smoothScrolling: true,
          }}
        />
      </div>
      <LiveCheckBar state={liveCheck} onJump={jumpToFirstProblem} />
      {!expanded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the editor"
          aria-valuemin={minEditorHeight}
          aria-valuemax={maxEditorHeight()}
          aria-valuenow={currentHeight}
          tabIndex={0}
          title="Drag to resize. Double-click to fit the code."
          className="flex h-3.5 cursor-row-resize touch-none select-none items-center justify-center bg-[#2a302e] text-[#7d877f] hover:text-white focus-visible:outline-2 focus-visible:outline-[#55b794]"
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { startY: event.clientY, startHeight: currentHeight };
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            setHeight(clampEditorHeight(drag.current.startHeight + event.clientY - drag.current.startY));
          }}
          onPointerUp={(event) => {
            if (!drag.current) return;
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
            setHeightAndSave(currentHeight);
          }}
          onDoubleClick={() => setHeightAndSave(null)}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 120 : 40;
            if (event.key === "ArrowDown") setHeightAndSave(clampEditorHeight(currentHeight + step));
            else if (event.key === "ArrowUp") setHeightAndSave(clampEditorHeight(currentHeight - step));
            else if (event.key === "Home") setHeightAndSave(null);
            else return;
            event.preventDefault();
          }}
        >
          <GripHorizontal size={14} aria-hidden />
        </div>
      )}
    </div>
  );
  // The editor keeps the same place in the tree when it goes full screen, so Monaco keeps its
  // undo history and cursor; only the wrapper around it changes.
  return (
    <>
      {/* Keeps the page from jumping while the editor is lifted out of it. */}
      {expanded && <div style={{ height: currentHeight + 50 }} aria-hidden />}
      <div className={expanded ? "fixed inset-0 z-50 flex flex-col gap-3 bg-[#101413]/85 p-3 backdrop-blur-sm sm:p-6" : undefined}>
        {editorBox}
        {expanded && results && <div className="max-h-[38vh] shrink-0 overflow-auto rounded-md bg-panel">{results}</div>}
      </div>
    </>
  );
}
/** The line under the editor that sums up the live compiler check. */
function LiveCheckBar({ state, onJump }: { state: LiveCheckState; onJump: () => void }) {
  if (state.status === "off") return null;
  const base = "border-t border-[#303735] bg-[#1f2422] px-3 py-1.5 font-mono text-[11px]";
  if (state.status === "waiting" || state.status === "checking" || state.status === "paused") {
    const text =
      state.status === "paused" ? state.reason : state.status === "checking" ? "Checking with the Rust compiler…" : "Compiler errors show here as you type.";
    return (
      <div className={`${base} flex items-center gap-2 text-[#8c968e]`} role="status" aria-live="polite">
        {state.status === "checking" && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
        {text}
      </div>
    );
  }
  const count = problemCount(state.diagnostics);
  const general = state.diagnostics.filter((diagnostic) => diagnostic.line === null);
  const hasErrors = state.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  return (
    <div className={`${base} ${state.stale ? "opacity-60" : ""}`} role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        {count ? (
          <button
            type="button"
            onClick={onJump}
            className={`flex items-center gap-1.5 hover:underline ${hasErrors ? "text-[#f0a08a]" : "text-[#e3c36f]"}`}
            title="Go to the first problem"
          >
            {hasErrors ? <CircleX size={12} aria-hidden /> : <TriangleAlert size={12} aria-hidden />}
            {count}
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-[#7fd1ad]">
            <CircleCheck size={12} aria-hidden />
            No compiler errors
          </span>
        )}
        {state.stale && <span className="text-[#8c968e]">· updating…</span>}
      </div>
      {general.slice(0, 3).map((diagnostic) => (
        <p key={diagnostic.message} className="mt-1 whitespace-pre-wrap text-[#f0a08a]">
          {diagnostic.message}
        </p>
      ))}
      {state.message && <p className="mt-1 text-[#8c968e]">{state.message}</p>}
    </div>
  );
}
export default App;
