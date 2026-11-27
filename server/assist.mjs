// 힌트 도우미(난이도 완화). 정답 풀 20개와 속성표로 '남은 후보'를 계산해
// 생각 말풍선(알아낸 사실·후보 수·다음 행동 팁), 추천 질문, 서진의 공짜 힌트를 만든다.
// 정답 자체는 후보가 3개 이하로 좁혀졌을 때만 '후보 목록'으로 보인다.
import { FACTS, LIST_JOINER, QUESTIONS, TIPS } from "./assist-lines.mjs";
import { SECRETS, mentionedSecretIds, secretName } from "./secrets.mjs";

// 난이도 설정. 질문 번호는 1부터 센다(suggestFromQuestion 3 = 세 번째 질문을 고를 때부터 추천).
export const ASSIST = Object.freeze({
  suggestFromQuestion: 3,
  suggestionCount: 3,
  // 서진의 공짜 힌트가 나오는 '쓴 질문 수'. 1라운드는 더 자주.
  freeHintsAt: Object.freeze({ 1: [4, 8, 12], default: [6, 12] }),
  shortlistMax: 3,
  lowQuestions: 4,
  recentFacts: 5,
});

// 속성표가 정답 20개 모두에 대해 믿을 만한 속성만 추천·힌트에 쓴다(natural·indoor 등은 빈칸이 많아 제외).
export const HINT_ATTRIBUTES = Object.freeze(Object.keys(QUESTIONS["ko-KR"]));

const pickLocale = (table, locale) => table[locale] ?? table["ko-KR"];
const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ""));

// 알아낸 사실: 예/아니오로 답한 질문의 속성 + 서진이 알려 준 힌트. 값은 속성표 기준(정답과 항상 일치).
export function knownFacts(state, secret) {
  const facts = new Map();
  for (const qa of state.qas ?? []) {
    if (!qa.attribute || !HINT_ATTRIBUTES.includes(qa.attribute)) continue;
    if (qa.answer === "yes" || qa.answer === "no") facts.set(qa.attribute, Boolean(secret.attributes[qa.attribute]));
  }
  for (const attribute of state.hints ?? []) facts.set(attribute, Boolean(secret.attributes[attribute]));
  return facts;
}

export function candidatesFor(state, secret) {
  const facts = knownFacts(state, secret);
  const wrong = new Set((state.qas ?? []).filter((qa) => qa.answer === "wrong-guess").flatMap((qa) => mentionedSecretIds(qa.question)));
  wrong.delete(secret.id);
  return SECRETS.filter((candidate) => !wrong.has(candidate.id)
    && [...facts].every(([attribute, value]) => Boolean(candidate.attributes[attribute]) === value));
}

// 남은 후보를 가장 반반에 가깝게 가르는 속성 순서. 동점은 seed로 섞어 매번 같은 질문만 나오지 않게 한다.
function rankAttributes(candidates, facts, seed) {
  const hash = (text) => Array.from(`${seed}:${text}`).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  return HINT_ATTRIBUTES
    .filter((attribute) => !facts.has(attribute))
    .map((attribute) => {
      const yes = candidates.filter((candidate) => candidate.attributes[attribute]).length;
      return { attribute, score: Math.min(yes, candidates.length - yes), tie: hash(attribute) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.tie - b.tie)
    .map((item) => item.attribute);
}

// plan: 시나리오의 라운드별 freeHintsAt(없으면 ASSIST 기본값)
export function freeHintDue(state, plan = ASSIST.freeHintsAt[state.round] ?? ASSIST.freeHintsAt.default) {
  if (state.phase !== "playing" || !state.cardDrawn) return false;
  const given = (state.hints ?? []).length;
  return given < plan.length && state.questionsUsed >= plan[given];
}

// 공짜 힌트로 알려 줄 속성(후보를 가장 잘 가르는 것). 후보가 하나뿐이면 null.
export function chooseFreeHint(state, secret) {
  const candidates = candidatesFor(state, secret);
  if (candidates.length < 2) return null;
  return rankAttributes(candidates, knownFacts(state, secret), state.turn)[0] ?? null;
}

export function factText(attribute, value, locale) {
  const pair = pickLocale(FACTS, locale)[attribute];
  return pair ? pair[value ? 0 : 1] : "";
}

// 후보 이름 목록은 추천 질문과 같은 때(세 번째 질문)부터 보여 준다.
function showsShortlist(state, candidates) {
  return state.questionsUsed >= ASSIST.suggestFromQuestion && candidates.length <= ASSIST.shortlistMax;
}

function tipFor(state, candidates, locale) {
  const tips = pickLocale(TIPS, locale);
  const names = candidates.map((candidate) => secretName(candidate, locale));
  const used = state.questionsUsed;
  const last = state.qas.at(-1);
  if (candidates.length === 1) return { kind: "certain", text: fill(tips.certain, { name: names[0] }) };
  if (showsShortlist(state, candidates)) {
    return { kind: "shortlist", text: fill(tips.shortlist, { list: pickLocale(LIST_JOINER, locale)(names) }) };
  }
  if (last?.answer === "wrong-guess") return { kind: "wrong", text: fill(tips.wrong, { n: candidates.length }) };
  if (last?.answer === "partly") return { kind: "partly", text: tips.partly };
  if (state.questionsRemaining <= ASSIST.lowQuestions) return { kind: "low", text: fill(tips.low, { left: state.questionsRemaining }) };
  if (used === 0) return { kind: "start", text: tips.start };
  if (used < ASSIST.suggestFromQuestion - 1) return { kind: "early", text: tips.early };
  return { kind: "summary", text: fill(tips.summary, { n: candidates.length }) };
}

// 클라이언트에 보내는 도우미 정보. 카드를 뽑은 플레이 중에만 만든다.
export function buildAssist(state, secret, locale = "ko-KR") {
  if (state.phase !== "playing" || !state.cardDrawn) return null;
  const candidates = candidatesFor(state, secret);
  const facts = knownFacts(state, secret);
  const questions = pickLocale(QUESTIONS, locale);
  const suggesting = state.questionsUsed >= ASSIST.suggestFromQuestion - 1 && candidates.length > 1;
  return {
    remaining: candidates.length,
    total: SECRETS.length,
    facts: [...facts].slice(-ASSIST.recentFacts).map(([attribute, value]) => ({ text: factText(attribute, value, locale), value })),
    shortlist: showsShortlist(state, candidates) ? candidates.map((candidate) => secretName(candidate, locale)) : [],
    suggestions: suggesting
      ? rankAttributes(candidates, facts, state.turn).slice(0, ASSIST.suggestionCount).map((attribute) => ({ attribute, text: questions[attribute] }))
      : [],
    tip: tipFor(state, candidates, locale),
  };
}
