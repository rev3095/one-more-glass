// API 키 없이도 끝까지 플레이되도록 하는 규칙 기반 '작가'.
// LLM 작가와 같은 인터페이스(interpretText, performSituation)를 가진다. 대사 문장은 mock-lines.mjs(한·영·일).
import { linesFor } from "./mock-lines.mjs";
import { attributeForQuestion, mentionedSecretIds, mentionsSecret, secretById, secretName } from "./secrets.mjs";

export const EMOTIONS = Object.freeze([
  "neutral", "gentle-smile", "joy", "embarrassed", "surprised", "guarded",
  "anxious", "annoyed", "confident", "teasing", "sad", "tired",
]);

const pick = (list, seed) => list[Math.abs(seed) % list.length];
const beat = ([text, emotion = "neutral"]) => ({ text, emotion });
const narration = (text) => ({ text, emotion: "neutral", speaker: "protagonist" });

// 입력 해석 규칙(한·영·일)
const OBJECTION = /이의|모순|거짓말|틀렸|틀린\s*것|아니잖|이상한데|반칙|말이\s*안\s*돼|번복|objection|you('re| are) wrong|that's wrong|liar|you lied|contradict|異議|嘘|うそ|矛盾|違うじゃん|おかしい/i;
const GUESS_MARK = /정답은|답은|정답!|정답이야|정답이지|맞히|맞춰|이거\s*맞지|the answer is|my guess is|i guess it'?s|答えは|正解は/i;
const QUESTION_MARK = /\?|？|(니|나|까|요|야|지|죠|냐|래|か|の|かな)\s*$/;
const KIND_WORDS = /고마워|귀엽|예쁘|좋아|최고|재밌|잘했|멋있|다정|thank|cute|pretty|love|great|fun|nice|cool|ありがと|かわい|可愛|好き|最高|楽し|優し|かっこい/i;
const RUDE_WORDS = /바보|멍청|짜증|못생|닥쳐|꺼져|stupid|idiot|shut up|ugly|annoying|バカ|馬鹿|うるさい|ブス|黙れ/i;
const CONFESSION_YES = /좋아|나도|사귀|응|그래|당연|기뻐|고마워|같은\s*마음|\byes\b|yeah|me too|i like you|i love you|\bsure\b|of course|うん|はい|私も|僕も|俺も|好き|もちろん/i;
const CONFESSION_NO = /싫|미안|안\s*돼|아니|별로|\bno\b|sorry|can't|cannot|ごめん|無理|いや/i;
const JOKE = /장난|농담|거짓말|사실은|아니야\s*좋아|좋아해|미안|joke|kidding|teasing|actually|i like you|sorry|冗談|うそ|嘘|本当は|好き|ごめん/i;

export function classifyTextMock({ state, secret, text }) {
  if (state.phase === "romance_confession") {
    const yes = CONFESSION_YES.test(text) && !CONFESSION_NO.test(text);
    return { intent: "confession_answer", verdict: yes ? "accept" : "reject" };
  }
  if (state.phase === "romance_after_rejection") {
    return { intent: "confession_answer", verdict: JOKE.test(text) ? "joke" : "leave" };
  }
  if (state.phase === "post_romance") {
    return { intent: "chat", verdict: "none", affectionDelta: KIND_WORDS.test(text) ? 1 : 0 };
  }
  if (OBJECTION.test(text)) return { intent: "objection", verdict: "pending" };
  if (mentionsSecret(text, secret)) return { intent: "guess", verdict: "correct" };
  if (GUESS_MARK.test(text) || mentionedSecretIds(text).length > 0) return { intent: "guess", verdict: "wrong" };
  if (QUESTION_MARK.test(text.trim())) {
    const attribute = attributeForQuestion(text);
    if (!attribute) return { intent: "question", verdict: "partly", attribute: null };
    return { intent: "question", verdict: secret.attributes[attribute] ? "yes" : "no", attribute };
  }
  const affectionDelta = KIND_WORDS.test(text) ? 1 : RUDE_WORDS.test(text) ? -1 : 0;
  return { intent: "chat", verdict: "none", affectionDelta };
}

// Mock 이의제기 판정: 속성 사전으로 다시 따져 보고, 판단할 수 없으면 기각한다.
export function judgeObjectionMock({ secret, qa }) {
  const attribute = attributeForQuestion(qa.question);
  if (!attribute) return false;
  const truth = secret.attributes[attribute] ? "yes" : "no";
  return truth !== qa.answer;
}

export function endingInfo(endingId, locale) {
  return linesFor(locale).endings[endingId] ?? null;
}

export function nothingToObjectLine(locale) {
  return linesFor(locale).nothingToObject;
}

// 엔진 판정 이후의 대사. LLM 모드에서도 구조적 이벤트(라운드 종료 등)는 이 템플릿을 쓴다.
export function performSituation(situation, seed = 0, locale = "ko-KR") {
  const L = linesFor(locale);
  const { kind } = situation;
  if (kind === "session-start") return L.sessionStart(situation.playerName).map(beat);
  if (kind === "card") return [beat(pick(L.card, seed))];
  if (kind === "question") return [beat(pick(L[situation.verdict], seed))];
  if (kind === "guess") return [beat(pick(situation.correct ? L.correct : L.wrong, seed))];
  if (kind === "objection") return [beat(situation.sustained ? L.objectionSustained : L.objectionOverruled)];
  if (kind === "chat") {
    const key = situation.affectionDelta > 0 ? "kindChat" : situation.affectionDelta < 0 ? "rudeChat" : "chat";
    return [beat(pick(L[key], seed))];
  }
  if (kind === "touch") {
    if (!situation.allowed) return [beat(pick(L.touchDenied, seed))];
    return [beat(L.touch[situation.part] ?? ["...?", "surprised"])];
  }
  if (kind === "round-result") {
    const answer = secretName(secretById(situation.answerId), locale);
    return situation.winner === "player"
      ? [narration(L.roundWinNarration(answer)), beat(L.roundWinLine)]
      : [narration(L.roundLossNarration(answer)), beat(L.roundLossLine(answer))];
  }
  if (kind === "hint") return [beat(pick(L.freeHint, seed))];
  if (kind === "round-start") return [beat([L.roundStart(situation.round), situation.round >= 3 ? "teasing" : "confident"])];
  if (kind === "game-result-win") return [narration(L.gameWinNarration), beat(L.gameWinLine)];
  if (kind === "confession") return L.confession.map(beat);
  if (kind === "confession-accept") return L.confessionAccept.map(beat);
  if (kind === "confession-reject") return L.confessionReject.map(beat);
  if (kind === "reconciled") return L.reconciled.map(beat);
  if (kind === "broken") return [beat(L.broken), narration(L.brokenNarration)];
  if (kind === "morning-after-loss") return [narration(L.morningNarration), beat(L.morningLine)];
  return [beat(["...", "neutral"])];
}
