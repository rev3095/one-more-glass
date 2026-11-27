// 링크(claude.ai 아티팩트) 버전의 Claude 작가 — server/llm.mjs 자리에 들어간다.
// API 키 대신 아티팩트의 sample 기능으로 "보는 사람 본인의 Claude 계정"을 쓴다(처음 한 번 허용을 묻는다).
// 쓸 수 없거나 실패하면 오류를 던지고, director가 규칙 기반(Mock) 판정·대사로 이어 간다. 그 사실은 notice로 한 번 알린다.
import { EMOTIONS } from "./mock-writer.mjs";
import { LANGUAGE_NAMES, SYSTEM_PROMPT, buildUserPrompt, parseTurn } from "./llm-prompt.mjs";

export const DEFAULT_MODEL = "viewer-claude";

// 이 코드가 오면 이번 화면에서는 다시 묻지 않는다.
const BLOCKING_CODES = new Set(["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed", "unavailable"]);

const NOTICES = {
  blocked: {
    "ko-KR": "Claude를 쓸 수 없어 이제부터 규칙 기반 대사로 진행합니다.",
    "en-US": "Claude isn't available here, so the game continues with rule-based lines.",
    "ja-JP": "Claudeを使えないため、ここからはルールベースのセリフで進みます。",
  },
  rate_limited: {
    "ko-KR": "Claude 사용량 한도에 걸려 이번 대사는 규칙 기반으로 진행했습니다.",
    "en-US": "Claude's usage limit was reached, so this line is rule-based.",
    "ja-JP": "Claudeの利用上限に達したため、今回はルールベースで進めました。",
  },
  failed: {
    "ko-KR": "Claude 응답을 받지 못해 이번 대사는 규칙 기반으로 진행했습니다.",
    "en-US": "No reply from Claude, so this line is rule-based.",
    "ja-JP": "Claudeから応答がなく、今回はルールベースで進めました。",
  },
};

let samplePromise = null;
let blocked = false;
let pendingNotice = null;
let blockedNoticeShown = false;

function getSample() {
  if (blocked || !globalThis.claude?.use) return Promise.resolve(null);
  samplePromise ??= globalThis.claude.use("sample").catch(() => null);
  return samplePromise;
}

// 로딩 화면에서 미리 연결해 둔다(허용 여부는 묻지 않는다 — 첫 대사 때 묻는다).
export function warmup() {
  void getSample();
}

export function claudeConfigured() {
  return !blocked && Boolean(globalThis.claude?.use);
}

// transport가 턴마다 가져가 화면에 한 번 띄운다.
export function takeNotice() {
  const notice = pendingNotice;
  pendingNotice = null;
  return notice;
}

const FORMAT = `<format>
다른 글 없이 JSON 객체 하나로만 답하세요:
{"intent": "question", "verdict": "yes", "affection_delta": 0, "beats": [{"text": "네, 맞아요.", "emotion": "gentle-smile"}]}
- intent: question | guess | objection | chat | confession_answer
- verdict: yes | no | partly | correct | wrong | sustained | overruled | accept | reject | joke | leave | none
- affection_delta: -1 | 0 | 1
- emotion: ${EMOTIONS.join(" | ")}
</format>`;

export async function interpretWithClaude({ state, secret, text, lastQa, situation, history = [], locale = "ko-KR" }) {
  const sample = await getSample();
  if (!sample) {
    blocked = true;
    throw Object.assign(new Error("sample을 쓸 수 없습니다."), { code: "unavailable" });
  }
  const prompt = [
    SYSTEM_PROMPT,
    buildUserPrompt({ state: { ...state, history }, secret, text, lastQa, situation }),
    `<language>beats의 text는 ${LANGUAGE_NAMES[locale] ?? "한국어"}로 쓰세요.</language>`,
    FORMAT,
  ].join("\n\n");
  try {
    return parseTurn(await sample.json(prompt, { modelTier: "quick" }));
  } catch (error) {
    const code = error?.code ?? "upstream_error";
    if (BLOCKING_CODES.has(code)) {
      blocked = true;
      if (!blockedNoticeShown) pendingNotice = NOTICES.blocked[locale] ?? NOTICES.blocked["ko-KR"];
      blockedNoticeShown = true;
    } else if (code !== "cancelled") {
      const notice = NOTICES[code === "rate_limited" ? "rate_limited" : "failed"];
      pendingNotice = notice[locale] ?? notice["ko-KR"];
    }
    throw Object.assign(new Error(error?.message ?? "Claude 응답 실패"), { code });
  }
}
