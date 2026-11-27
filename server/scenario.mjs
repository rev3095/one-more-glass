// 서버 쪽 시나리오(server/content/scenario.json): 규칙 설명 대사와 라운드 1~5 설정.
// TQ Studio가 이 파일을 고친다. 개발 중에는 새 세션마다 다시 읽고, 배포(NODE_ENV=production)에서는 한 번만 읽는다.
// 진행 중인 세션은 시작할 때의 라운드 설정을 record에 복사해 두므로, 편집이 이미 시작한 게임을 바꾸지 않는다.
import SCENARIO_DATA from "./content/scenario-data.mjs";
const readFileSync = () => JSON.stringify(SCENARIO_DATA);
import { EASY_SECRET_IDS, SECRETS } from "./secrets.mjs";

const FILE = new URL("./content/scenario.json", import.meta.url);
const ANSWER_MODES = ["easy", "any", "fixed"];
const DEFAULT_ROUND = Object.freeze({ answer: { mode: "any" }, cardLine: null, startLine: null, freeHintsAt: [6, 12] });

function normalizeLine(line) {
  if (!line || typeof line !== "object" || !line.text) return null;
  return { emotion: typeof line.emotion === "string" ? line.emotion : "neutral", text: line.text };
}

function normalizeRound(round = {}) {
  const mode = ANSWER_MODES.includes(round.answer?.mode) ? round.answer.mode : DEFAULT_ROUND.answer.mode;
  const id = mode === "fixed" && SECRETS.some((secret) => secret.id === round.answer.id) ? round.answer.id : null;
  const hints = Array.isArray(round.freeHintsAt) ? round.freeHintsAt.map(Number).filter((n) => n > 0 && n < 20).sort((a, b) => a - b) : DEFAULT_ROUND.freeHintsAt;
  return {
    answer: id ? { mode, id } : { mode: mode === "fixed" ? "any" : mode },
    cardLine: normalizeLine(round.cardLine),
    startLine: normalizeLine(round.startLine),
    freeHintsAt: hints,
  };
}

export function normalizeScenario(raw = {}, totalRounds = 5) {
  return {
    briefing: Array.isArray(raw.briefing) ? raw.briefing.map(normalizeLine).filter(Boolean) : [],
    rounds: Array.from({ length: totalRounds }, (_, index) => normalizeRound(raw.rounds?.[index])),
  };
}

let cached = null;
export function loadScenario({ fresh = process.env.NODE_ENV !== "production" } = {}) {
  if (cached && !fresh) return cached;
  try {
    cached = normalizeScenario(JSON.parse(readFileSync(FILE, "utf8")));
  } catch (error) {
    console.warn("[scenario] scenario.json을 읽지 못해 기본값을 씁니다:", error.message);
    cached ??= normalizeScenario({});
  }
  return cached;
}

// 라운드별 정답 뽑기: fixed는 지정한 정답, easy는 쉬운 정답 중, any는 전체 중(이미 나온 정답은 빼고).
export function drawScenarioDeck(rounds, random = Math.random) {
  const used = new Set(rounds.filter((round) => round.answer.mode === "fixed").map((round) => round.answer.id));
  const pickFrom = (ids) => {
    const pool = ids.filter((id) => !used.has(id));
    const id = pool[Math.floor(random() * pool.length)];
    used.add(id);
    return id;
  };
  const allIds = SECRETS.map((secret) => secret.id);
  return rounds.map((round) => {
    if (round.answer.mode === "fixed") return round.answer.id;
    if (round.answer.mode === "easy" && EASY_SECRET_IDS.some((id) => !used.has(id))) return pickFrom([...EASY_SECRET_IDS]);
    return pickFrom(allIds);
  });
}

// 대사 한 줄을 세션 언어로. [플레이어명]은 이름으로 바꾼다.
export function lineText(line, locale, playerName = "") {
  const text = typeof line.text === "string" ? line.text : line.text[locale] ?? line.text["ko-KR"] ?? "";
  return text.replaceAll("[플레이어명]", playerName);
}
