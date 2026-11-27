// 스무고개 규칙 엔진 — 순수 함수만 둔다. LLM은 여기서 정한 결과를 '연기'만 한다.
// 모든 전이는 (state, input) -> { state, events } 형태이며 입력 state를 바꾸지 않는다.

export const RULES = Object.freeze({
  totalRounds: 5,
  winsToEnd: 3,
  maxQuestions: 20,
  objectionRestore: 2,
  objectionPenalty: 1,
  affectionPerLevel: 4,
  touchAffectionCapPerRound: 2,
});

// 호감도 단계별로 허용되는 접촉 부위. 취기는 접촉 허용에 관여하지 않는다.
export const TOUCH_UNLOCK = Object.freeze({
  hand: 1,
  head: 2,
  face: 3,
});

export const PHASES = Object.freeze([
  "playing",
  "round_result",
  "game_result",
  "romance_confession",
  "romance_after_rejection",
  "post_romance",
  "ended",
]);

const clone = (value) => structuredClone(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function affectionLevel(points) {
  return clamp(1 + Math.floor(points / RULES.affectionPerLevel), 1, 3);
}

export function touchPermissions(state) {
  return Object.fromEntries(Object.entries(TOUCH_UNLOCK).map(([part, level]) => [
    part,
    { allowed: state.affection >= level, unlockLevel: level },
  ]));
}

function withDerived(state) {
  state.questionsRemaining = Math.max(0, state.maxQuestions - state.questionsUsed);
  state.affection = affectionLevel(state.affectionPoints);
  state.intoxication = clamp(state.heroineDrinks, 0, 3);
  return state;
}

export function createInitialState({ playerName, deck }) {
  if (!Array.isArray(deck) || deck.length < RULES.totalRounds) {
    throw new Error(`deck에는 최소 ${RULES.totalRounds}개의 정답이 필요합니다.`);
  }
  return withDerived({
    version: 1,
    phase: "playing",
    round: 1,
    turn: 0,
    totalRounds: RULES.totalRounds,
    winsToEnd: RULES.winsToEnd,
    maxQuestions: RULES.maxQuestions,
    questionsUsed: 0,
    playerName: String(playerName || "당신").slice(0, 20),
    playerScore: 0,
    heroineScore: 0,
    playerDrinks: 0,
    heroineDrinks: 0,
    affectionPoints: 0,
    roundTouchAffection: 0,
    qas: [],
    hints: [], // 이번 라운드에 서진이 공짜로 알려 준 속성(힌트 도우미)
    cardDrawn: false,
    roundWinner: null,
    lastAnswer: null,
    lastObjection: { serial: 0, result: null },
    lastInteractionCg: null,
    unlockedPhotos: 0,
    endingId: null,
    deck: deck.slice(0, RULES.totalRounds),
  });
}

// 클라이언트로 보내는 상태. 정답 덱은 절대 포함하지 않는다.
export function publicState(state) {
  const { deck, ...rest } = state;
  return { ...clone(rest), touchPermissions: touchPermissions(state) };
}

export function currentSecretId(state) {
  return state.deck[state.round - 1];
}

function finishRound(next, winner, events) {
  next.roundWinner = winner;
  next.lastAnswer = currentSecretId(next);
  next.phase = "round_result";
  if (winner === "player") {
    next.playerScore += 1;
    next.heroineDrinks += 1;
    next.unlockedPhotos += 1;
    next.affectionPoints += 2;
    events.push({ type: "photo-unlocked", payload: { index: next.unlockedPhotos } });
  } else {
    next.heroineScore += 1;
    next.playerDrinks += 1;
  }
  events.push({
    type: "round-result",
    payload: { round: next.round, winner, answerId: next.lastAnswer },
  });
  events.push({ type: "drink", payload: { who: winner === "player" ? "heroine" : "player" } });
  const decided = next.playerScore >= next.winsToEnd || next.heroineScore >= next.winsToEnd;
  if (decided || next.round >= next.totalRounds) {
    next.phase = "game_result";
    events.push({ type: "game-result", payload: { playerScore: next.playerScore, heroineScore: next.heroineScore } });
  }
  return next;
}

function requirePhase(state, phases) {
  if (!phases.includes(state.phase)) {
    const error = new Error(`지금(${state.phase})은 할 수 없는 행동입니다.`);
    error.code = "invalid_phase";
    throw error;
  }
}

export function drawCard(state) {
  requirePhase(state, ["playing"]);
  if (state.cardDrawn) return { state, events: [] };
  const next = clone(state);
  next.cardDrawn = true;
  next.turn += 1;
  return { state: withDerived(next), events: [{ type: "card-drawn", payload: { round: next.round } }] };
}

// verdict: "yes" | "no" | "partly" / attribute: 질문이 묻는 속성(알아낸 사실·후보 좁히기에 쓴다, 없으면 null)
export function askQuestion(state, { question, verdict, attribute = null }) {
  requirePhase(state, ["playing"]);
  const next = clone(state);
  const events = [];
  next.turn += 1;
  next.questionsUsed += 1;
  next.qas.push({ question: String(question).slice(0, 120), answer: verdict, objected: false, attribute });
  if (next.questionsUsed >= next.maxQuestions) finishRound(next, "heroine", events);
  return { state: withDerived(next), events };
}

export function makeGuess(state, { guess, correct }) {
  requirePhase(state, ["playing"]);
  const next = clone(state);
  const events = [];
  next.turn += 1;
  if (correct) {
    finishRound(next, "player", events);
  } else {
    next.questionsUsed += 1;
    next.qas.push({ question: String(guess).slice(0, 120), answer: "wrong-guess", objected: false });
    if (next.questionsUsed >= next.maxQuestions) finishRound(next, "heroine", events);
  }
  return { state: withDerived(next), events };
}

// 마지막으로 받은 예/아니오 답에 이의를 제기한다.
export function lastObjectableIndex(state) {
  for (let index = state.qas.length - 1; index >= 0; index -= 1) {
    const entry = state.qas[index];
    if ((entry.answer === "yes" || entry.answer === "no") && !entry.objected) return index;
  }
  return -1;
}

export function objection(state, { sustained }) {
  requirePhase(state, ["playing"]);
  const index = lastObjectableIndex(state);
  if (index < 0) {
    const error = new Error("이의를 제기할 답이 없습니다.");
    error.code = "nothing_to_object";
    throw error;
  }
  const next = clone(state);
  const events = [];
  next.turn += 1;
  next.qas[index].objected = true;
  next.lastObjection = { serial: state.lastObjection.serial + 1, result: sustained ? "sustained" : "overruled" };
  if (sustained) {
    next.qas[index].answer = next.qas[index].answer === "yes" ? "no" : "yes";
    next.qas[index].corrected = true;
    next.questionsUsed = Math.max(0, next.questionsUsed - RULES.objectionRestore);
  } else {
    next.questionsUsed += RULES.objectionPenalty;
  }
  events.push({ type: "objection", payload: { result: next.lastObjection.result, serial: next.lastObjection.serial } });
  if (next.questionsUsed >= next.maxQuestions) finishRound(next, "heroine", events);
  return { state: withDerived(next), events };
}

export function chat(state, { affectionDelta = 0 } = {}) {
  requirePhase(state, ["playing", "post_romance"]);
  const next = clone(state);
  next.turn += 1;
  next.affectionPoints = Math.max(0, next.affectionPoints + clamp(Math.trunc(affectionDelta), -1, 1));
  return { state: withDerived(next), events: [] };
}

export function touch(state, { part }) {
  requirePhase(state, ["playing", "post_romance"]);
  if (!(part in TOUCH_UNLOCK)) {
    const error = new Error(`알 수 없는 부위입니다: ${part}`);
    error.code = "invalid_touch";
    throw error;
  }
  const next = clone(state);
  const events = [];
  const allowed = state.affection >= TOUCH_UNLOCK[part];
  next.turn += 1;
  if (allowed && next.roundTouchAffection < RULES.touchAffectionCapPerRound) {
    next.affectionPoints += 1;
    next.roundTouchAffection += 1;
  }
  const before = affectionLevel(state.affectionPoints);
  const after = affectionLevel(next.affectionPoints);
  if (allowed) {
    const cg = part === "head" && after >= 2 ? "affinity2_head_pat"
      : part === "hand" && after >= 2 ? "affinity2_hand_hold"
        : part === "face" && after >= 3 ? "affinity3_face_touch"
          : null;
    if (cg && cg !== state.lastInteractionCg?.id) {
      next.lastInteractionCg = { id: cg, serial: (state.lastInteractionCg?.serial ?? 0) + 1 };
      events.push({ type: "interaction-cg", payload: next.lastInteractionCg });
    }
  }
  if (after > before) events.push({ type: "affection-up", payload: { level: after } });
  events.unshift({ type: "touch", payload: { part, allowed } });
  return { state: withDerived(next), events };
}

// 힌트 도우미: 서진이 속성 하나를 공짜로 알려 준다(질문 횟수는 쓰지 않는다).
export function addHint(state, { attribute }) {
  requirePhase(state, ["playing"]);
  const next = clone(state);
  next.hints = [...(next.hints ?? []), attribute];
  return { state: withDerived(next), events: [] };
}

export function nextRound(state) {
  requirePhase(state, ["round_result"]);
  const next = clone(state);
  next.round += 1;
  next.turn += 1;
  next.questionsUsed = 0;
  next.qas = [];
  next.hints = [];
  next.cardDrawn = false;
  next.roundWinner = null;
  next.roundTouchAffection = 0;
  next.phase = "playing";
  return { state: withDerived(next), events: [{ type: "round-start", payload: { round: next.round } }] };
}

// 선취 3승 이후: 플레이어 승리면 고백 장면, 패배면 아침 엔딩.
export function resolveGame(state) {
  requirePhase(state, ["game_result"]);
  const next = clone(state);
  next.turn += 1;
  if (next.playerScore > next.heroineScore) {
    next.phase = "romance_confession";
    return { state: withDerived(next), events: [{ type: "romance-start", payload: null }] };
  }
  next.phase = "ended";
  next.endingId = "morning-after-loss";
  return { state: withDerived(next), events: [{ type: "ending", payload: { id: next.endingId } }] };
}

// verdict: "accept" | "reject" (고백 단계), "joke" | "leave" (거절 이후)
export function answerConfession(state, { verdict }) {
  requirePhase(state, ["romance_confession", "romance_after_rejection"]);
  const next = clone(state);
  const events = [];
  next.turn += 1;
  if (state.phase === "romance_confession") {
    if (verdict === "accept") {
      next.phase = "post_romance";
      next.endingId = "romance-accepted";
      next.affectionPoints = Math.max(next.affectionPoints, RULES.affectionPerLevel * 2);
      next.lastInteractionCg = { id: "postending_love_talk", serial: (state.lastInteractionCg?.serial ?? 0) + 1 };
      events.push({ type: "ending", payload: { id: next.endingId, continues: true } });
      events.push({ type: "credits", payload: null });
    } else {
      next.phase = "romance_after_rejection";
    }
  } else if (verdict === "joke" || verdict === "accept") {
    next.phase = "post_romance";
    next.endingId = "romance-reconciled";
    events.push({ type: "ending", payload: { id: next.endingId, continues: true } });
    events.push({ type: "credits", payload: null });
  } else {
    next.phase = "ended";
    next.endingId = "romance-broken";
    events.push({ type: "ending", payload: { id: next.endingId } });
  }
  return { state: withDerived(next), events };
}

// 개발·테스트용: 현재 라운드를 플레이어 승리로 끝낸다.
export function forceRoundWin(state) {
  requirePhase(state, ["playing"]);
  const next = clone(state);
  const events = [];
  next.turn += 1;
  finishRound(next, "player", events);
  return { state: withDerived(next), events };
}
