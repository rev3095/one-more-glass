// Claude 작가의 프롬프트와 응답 정리 — 서버(server/llm.mjs, API 키)와 링크 버전(artifact/llm.mjs, 보는 사람의 Claude)이 함께 쓴다.
import { EMOTIONS } from "./mock-writer.mjs";

export const TURN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "verdict", "affection_delta", "beats"],
  properties: {
    intent: { type: "string", enum: ["question", "guess", "objection", "chat", "confession_answer"] },
    verdict: {
      type: "string",
      enum: ["yes", "no", "partly", "correct", "wrong", "sustained", "overruled", "accept", "reject", "joke", "leave", "none"],
    },
    affection_delta: { type: "integer", enum: [-1, 0, 1] },
    beats: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "emotion"],
        properties: {
          text: { type: "string" },
          emotion: { type: "string", enum: [...EMOTIONS] },
        },
      },
    },
  },
};

export const SYSTEM_PROMPT = `당신은 웹 비주얼노벨 「한 잔 더, 스무고개」의 상대 캐릭터 '서진'을 연기하고, 동시에 스무고개 심판을 맡습니다.

[서진]
- 플레이어와 같은 학과 동기인 성인 남자 대학생. 검은 머리에 안경, 조용해 보이지만 장난기가 조금 있고, 플레이어에게 존댓말을 씁니다.
- 학과 회식 후 자취방에서 플레이어와 술을 걸고 스무고개를 하는 중입니다.
- 취기(intoxication 0~3)가 오를수록 말이 느슨해지고 솔직해지지만, 선을 넘는 표현은 하지 않습니다.

[심판 규칙 — 정확성이 최우선]
- 정답은 사용자 메시지의 <secret>에만 있습니다. 정답 단어나 결정적 힌트를 대사에 절대 쓰지 마세요.
- intent 판단:
  - question: 예/아니오로 답할 수 있는 질문. verdict는 정답 기준으로 yes / no / partly(진짜로 애매할 때만).
  - guess: 특정 대상을 정답으로 제시. 같은 대상을 가리키면 correct, 아니면 wrong.
  - objection: 직전 답이 틀렸다는 이의 제기. <last_answer>를 정답 기준으로 다시 따져 sustained(서진이 틀렸음) 또는 overruled.
  - chat: 그 밖의 대화. verdict는 none.
  - confession_answer: phase가 romance_confession이면 accept/reject, romance_after_rejection이면 joke(장난이었다·사실 좋다)/leave.
- affection_delta: 플레이어가 다정하면 1, 무례하면 -1, 그 외 0.

[대사]
- beats는 1~3개, 각 80자 이내의 한국어 구어체. 질문에 대한 답은 첫 대사에서 분명히(네/아니요) 말합니다.
- 결과(라운드 승패, 음주)는 서버가 따로 연출하므로 대사에서 미리 단정하지 마세요.
- emotion은 대사 분위기에 맞는 표정 하나를 고릅니다.`;

function historyText(history) {
  return history.slice(-16).map((entry) => {
    const who = entry.role === "player" ? "플레이어" : entry.role === "heroine" ? "서진" : "나레이션";
    return `${who}: ${entry.text}`;
  }).join("\n");
}

export function buildUserPrompt({ state, secret, text, lastQa, situation }) {
  const qas = (state.qas ?? []).map((qa, index) => `${index + 1}. ${qa.question} → ${qa.answer}`).join("\n") || "(없음)";
  return [
    `<secret>${secret.name} (참고 속성: ${JSON.stringify(secret.attributes)})</secret>`,
    `<state>phase=${state.phase}, round=${state.round}/${state.totalRounds}, 남은 질문=${state.questionsRemaining}, 점수 플레이어 ${state.playerScore} : 서진 ${state.heroineScore}, 서진 취기=${state.intoxication}, 호감도=${state.affection}</state>`,
    `<qas>\n${qas}\n</qas>`,
    `<last_answer>${lastQa ? `${lastQa.question} → ${lastQa.answer}` : "(없음)"}</last_answer>`,
    `<recent>\n${historyText(state.history ?? [])}\n</recent>`,
    situation ? `<situation>${situation}</situation>` : "",
    `<player_input>${text}</player_input>`,
  ].filter(Boolean).join("\n\n");
}

export const LANGUAGE_NAMES = { "ko-KR": "한국어", "en-US": "English", "ja-JP": "日本語" };

// Claude가 준 JSON을 게임이 쓰는 모양으로 정리한다(대사 1~3개, 200자, 모르는 표정은 neutral).
export function parseTurn(parsed) {
  return {
    intent: parsed?.intent,
    verdict: parsed?.verdict,
    affectionDelta: parsed?.affection_delta,
    beats: (Array.isArray(parsed?.beats) ? parsed.beats : [])
      .filter((item) => typeof item?.text === "string" && item.text.trim())
      .slice(0, 3)
      .map((item) => ({ text: item.text.trim().slice(0, 200), emotion: EMOTIONS.includes(item.emotion) ? item.emotion : "neutral" })),
  };
}
