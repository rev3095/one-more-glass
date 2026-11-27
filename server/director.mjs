// 턴 연출 감독: 입력 해석(LLM 또는 Mock) → 엔진 전이 → 대사 조립 → 저장.
const randomUUID = () => crypto.randomUUID();
import { buildAssist, chooseFreeHint, factText, freeHintDue } from "./assist.mjs";
import {
  RULES, addHint, answerConfession, askQuestion, chat, createInitialState, currentSecretId, drawCard,
  forceRoundWin, lastObjectableIndex, makeGuess, nextRound, objection, publicState, resolveGame, touch,
} from "./engine.mjs";
import { claudeConfigured, interpretWithClaude } from "./llm.mjs";
import { classifyTextMock, endingInfo, judgeObjectionMock, nothingToObjectLine, performSituation } from "./mock-writer.mjs";
import { drawScenarioDeck, lineText, loadScenario } from "./scenario.mjs";
import { attributeForQuestion, mentionsSecret, secretById } from "./secrets.mjs";
import { getStore } from "./store.mjs";

export const GAME_ID = "twenty-questions";
const HEROINE_ID = "seojin";
const MAX_HISTORY = 40;

export class GameError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function toBeats(lines) {
  return lines.map((line) => ({
    characterId: HEROINE_ID,
    speaker: line.speaker === "protagonist" ? "protagonist" : HEROINE_ID,
    text: line.text,
    emotion: line.emotion ?? "neutral",
    ...(line.speaker === "protagonist" ? { dialogueStyle: "subtitle" } : {}),
  }));
}

function remember(record, role, text) {
  record.history.push({ role, text: String(text).slice(0, 300) });
  if (record.history.length > MAX_HISTORY) record.history.splice(0, record.history.length - MAX_HISTORY);
}

// 힌트 도우미 정보(생각 말풍선·추천 질문). 플레이 중이 아니면 null.
function assistFor(record) {
  if (record.state.phase !== "playing" || !record.state.cardDrawn) return null;
  return buildAssist(record.state, secretById(currentSecretId(record.state)), record.locale);
}

function respond(sessionId, record, lines, events) {
  for (const line of lines) remember(record, line.speaker === "protagonist" ? "narration" : "heroine", line.text);
  const state = publicState(record.state);
  const ending = record.state.phase === "ended" ? endingInfo(record.state.endingId, record.locale) : null;
  return {
    sessionId,
    beats: toBeats(lines),
    state,
    events,
    ending: ending ? { id: record.state.endingId, ...ending } : null,
    assist: assistFor(record),
  };
}

// 시나리오(scenario.json)에 라운드별 대사가 있으면 그것을, 없으면 기본 대사를 쓴다.
function roundLine(record, round, key) {
  const line = record.scenarioRounds?.[round - 1]?.[key];
  if (!line) return null;
  return [{ text: lineText(line, record.locale, record.state.playerName), emotion: line.emotion }];
}

// 질문을 일정 횟수 쓰면 서진이 속성 하나를 공짜로 알려 준다(input.assist === false면 끈다).
function maybeFreeHint(record, result, lines, seed) {
  const plan = record.scenarioRounds?.[result.state.round - 1]?.freeHintsAt;
  if (!freeHintDue(result.state, plan)) return { result, lines };
  const secret = secretById(currentSecretId(result.state));
  const attribute = chooseFreeHint(result.state, secret);
  if (!attribute) return { result, lines };
  const hinted = addHint(result.state, { attribute });
  const text = factText(attribute, Boolean(secret.attributes[attribute]), record.locale);
  return {
    result: { state: hinted.state, events: [...result.events, { type: "hint", payload: { attribute, text } }] },
    lines: [...lines, ...performSituation({ kind: "hint" }, seed, record.locale)],
  };
}

// 엔진 이벤트 중 템플릿 연출이 필요한 것(라운드 결과, 최종 결과)을 대사로 덧붙인다.
function structuralLines(record, events, seed) {
  const lines = [];
  for (const event of events) {
    if (event.type === "round-result") {
      lines.push(...performSituation({ kind: "round-result", ...event.payload }, seed, record.locale));
    }
  }
  return lines;
}

async function interpret(record, text, env) {
  const { state } = record;
  const secret = secretById(currentSecretId(state));
  const index = lastObjectableIndex(state);
  const lastQa = index >= 0 ? state.qas[index] : null;
  if (claudeConfigured(env)) {
    try {
      const result = await interpretWithClaude({ state, secret, text, lastQa, history: record.history, locale: record.locale, env });
      return { ...result, secret, lastQa, source: "claude" };
    } catch (error) {
      console.warn("[director] Claude 해석 실패, Mock으로 대체:", error.code ?? error.message);
    }
  }
  const mock = classifyTextMock({ state, secret, text });
  if (mock.intent === "objection" && lastQa) mock.verdict = judgeObjectionMock({ secret, qa: lastQa }) ? "sustained" : "overruled";
  return { ...mock, secret, lastQa, beats: null, source: "mock" };
}

export async function createSession({ profile } = {}, { env = process.env } = {}) {
  const playerName = String(profile?.playerName ?? "").trim().slice(0, 20) || "당신";
  const locale = ["ko-KR", "en-US", "ja-JP"].includes(profile?.locale) ? profile.locale : "ko-KR";
  const scenario = loadScenario();
  const record = {
    gameId: GAME_ID,
    locale,
    createdAt: new Date().toISOString(),
    state: createInitialState({ playerName, deck: drawScenarioDeck(scenario.rounds) }),
    // 시작 시점의 라운드 설정을 복사해 둔다(편집해도 진행 중인 게임은 그대로).
    scenarioRounds: scenario.rounds.map(({ cardLine, startLine, freeHintsAt }) => ({ cardLine, startLine, freeHintsAt })),
    history: [],
  };
  const sessionId = randomUUID();
  const lines = scenario.briefing.length
    ? scenario.briefing.map((line) => ({ text: lineText(line, locale, playerName), emotion: line.emotion }))
    : performSituation({ kind: "session-start", playerName }, 0, locale);
  const response = respond(sessionId, record, lines, [{ type: "session-start", payload: null }]);
  await getStore(env).save(sessionId, record);
  return response;
}

export async function resumeSession({ sessionId }, { env = process.env } = {}) {
  const record = await getStore(env).load(String(sessionId ?? ""));
  if (!record) throw new GameError(404, "session_not_found", "저장된 세션을 찾을 수 없습니다. 새 게임을 시작하세요.");
  return { sessionId, beats: [], state: publicState(record.state), events: [], ending: null, assist: assistFor(record) };
}

export async function runTurn({ sessionId, input }, { env = process.env } = {}) {
  const store = getStore(env);
  const record = await store.load(String(sessionId ?? ""));
  if (!record) throw new GameError(404, "session_not_found", "세션이 만료되었습니다. 타이틀에서 다시 시작하세요.");
  const kind = String(input?.kind ?? "");
  const text = String(input?.text ?? "").trim().slice(0, 500);
  const seed = record.state.turn;
  let result;
  let lines = [];

  try {
    if (kind === "card") {
      result = drawCard(record.state);
      lines = roundLine(record, record.state.round, "cardLine") ?? performSituation({ kind: "card" }, seed, record.locale);
    } else if (kind === "auto") {
      if (record.state.phase === "round_result") {
        result = nextRound(record.state);
        lines = roundLine(record, result.state.round, "startLine") ?? performSituation({ kind: "round-start", round: result.state.round }, seed, record.locale);
      } else if (record.state.phase === "game_result") {
        result = resolveGame(record.state);
        lines = result.state.phase === "romance_confession"
          ? [...performSituation({ kind: "game-result-win" }, seed, record.locale), ...performSituation({ kind: "confession" }, seed, record.locale)]
          : performSituation({ kind: "morning-after-loss" }, seed, record.locale);
      } else {
        throw new GameError(409, "nothing_to_advance", "지금은 자동 진행할 단계가 아닙니다.");
      }
    } else if (kind === "touch") {
      remember(record, "player", `(서진의 ${text}에 손을 뻗는다)`);
      result = touch(record.state, { part: text });
      const touchEvent = result.events.find((event) => event.type === "touch");
      lines = performSituation({ kind: "touch", part: text, allowed: touchEvent.payload.allowed }, seed, record.locale);
    } else if (kind === "dev-win") {
      if (env.ALLOW_DEV_ACTIONS !== "1") throw new GameError(403, "dev_disabled", "개발자 액션이 꺼져 있습니다.");
      result = forceRoundWin(record.state);
    } else if (kind === "text") {
      if (!text) throw new GameError(400, "empty_input", "내용을 입력하세요.");
      if (record.state.phase === "playing" && !record.state.cardDrawn) {
        throw new GameError(409, "card_required", "먼저 카드를 뽑아야 합니다.");
      }
      remember(record, "player", text);
      const reading = await interpret(record, text, env);
      ({ result, lines } = applyReading(record.state, reading, text, seed, record.locale));
      if (input?.assist !== false) ({ result, lines } = maybeFreeHint(record, result, lines, seed));
    } else {
      throw new GameError(400, "invalid_input_kind", `지원하지 않는 입력입니다: ${kind}`);
    }
  } catch (error) {
    if (error instanceof GameError) throw error;
    if (error.code) throw new GameError(409, error.code, error.message);
    throw error;
  }

  record.state = result.state;
  lines = [...lines, ...structuralLines(record, result.events, seed)];
  const response = respond(sessionId, record, lines, result.events);
  await store.save(sessionId, record);
  return response;
}

function applyReading(state, reading, text, seed, locale = "ko-KR") {
  const llmLines = reading.beats?.length ? reading.beats : null;
  const say = (situation) => llmLines ?? performSituation(situation, seed, locale);

  if (state.phase === "romance_confession" || state.phase === "romance_after_rejection") {
    const allowed = state.phase === "romance_confession" ? ["accept", "reject"] : ["joke", "leave", "accept"];
    const verdict = allowed.includes(reading.verdict) ? reading.verdict : allowed[1];
    const result = answerConfession(state, { verdict });
    const kind = result.state.phase === "post_romance"
      ? state.phase === "romance_confession" ? "confession-accept" : "reconciled"
      : result.state.phase === "ended" ? "broken" : "confession-reject";
    return { result, lines: say({ kind }) };
  }

  if (state.phase === "post_romance") {
    const result = chat(state, { affectionDelta: reading.affectionDelta ?? 0 });
    return { result, lines: say({ kind: "chat", affectionDelta: reading.affectionDelta ?? 0 }) };
  }

  if (state.phase !== "playing") throw new GameError(409, "invalid_phase", "지금은 대화를 보낼 수 없습니다.");

  if (reading.intent === "objection") {
    if (!reading.lastQa) {
      const result = chat(state, {});
      return { result, lines: performSituation({ kind: "chat", affectionDelta: 0 }, seed, locale).map((line) => ({ ...line, text: nothingToObjectLine(locale) })) };
    }
    const sustained = reading.verdict === "sustained";
    const result = objection(state, { sustained });
    return { result, lines: say({ kind: "objection", sustained }) };
  }

  if (reading.intent === "guess") {
    // 정답 별칭이 포함되면 LLM 판단과 관계없이 정답으로 인정한다.
    const correct = mentionsSecret(text, reading.secret) || reading.verdict === "correct";
    const result = makeGuess(state, { guess: text, correct });
    const lines = correct === (reading.verdict === "correct") ? say({ kind: "guess", correct }) : performSituation({ kind: "guess", correct }, seed, locale);
    return { result, lines };
  }

  if (reading.intent === "question") {
    const verdict = ["yes", "no", "partly"].includes(reading.verdict) ? reading.verdict : "partly";
    const attribute = reading.attribute ?? attributeForQuestion(text);
    const result = askQuestion(state, { question: text, verdict, attribute });
    return { result, lines: say({ kind: "question", verdict }) };
  }

  const result = chat(state, { affectionDelta: reading.affectionDelta ?? 0 });
  return { result, lines: say({ kind: "chat", affectionDelta: reading.affectionDelta ?? 0 }) };
}
