// scenario.json에서 빌드 때 만든 파일(고치지 말 것)
export default {
  "comment": "서버 쪽 시나리오: 규칙 설명(briefing)과 라운드 1~5 설정. TQ Studio(/studio/)에서 편집한다. text는 언어별, [플레이어명]은 이름으로 바뀐다. null이면 기본 대사(server/mock-lines.mjs).",
  "briefing": [
    {
      "emotion": "confident",
      "text": {
        "ko-KR": "규칙은 간단해요, [플레이어명] 씨. 제가 카드를 한 장 뽑으면, 그게 뭔지 맞히는 거예요.",
        "en-US": "The rules are simple, [플레이어명]. I draw a card, and you guess what's on it.",
        "ja-JP": "ルールは簡単です、[플레이어명]さん。僕がカードを一枚引くので、それが何か当ててください。"
      },
      "id": "b-b0u2e7"
    },
    {
      "emotion": "gentle-smile",
      "text": {
        "ko-KR": "예, 아니오로 대답할 수 있는 질문만 하기. 20번 안에 맞히면 당신 승리.",
        "en-US": "Only questions I can answer with yes or no. Guess it within twenty and you win.",
        "ja-JP": "はい・いいえで答えられる質問だけ。二十回以内に当てたらあなたの勝ち。"
      },
      "id": "b-8c0k2q"
    },
    {
      "emotion": "teasing",
      "text": {
        "ko-KR": "진 사람은 한 잔. ...화면 보는 법도 하나씩 알려 줄게요.",
        "en-US": "Loser takes a drink. ...Let me show you around the screen, too.",
        "ja-JP": "負けた方が一杯。…画面の見方も、ひとつずつ教えますね。"
      },
      "id": "b-l5uu9a"
    }
  ],
  "rounds": [
    {
      "label": "1라운드 · 워밍업",
      "answer": {
        "mode": "easy"
      },
      "cardLine": null,
      "startLine": null,
      "freeHintsAt": [
        4,
        8,
        12
      ]
    },
    {
      "label": "2라운드",
      "answer": {
        "mode": "easy"
      },
      "cardLine": null,
      "startLine": null,
      "freeHintsAt": [
        6,
        12
      ]
    },
    {
      "label": "3라운드",
      "answer": {
        "mode": "any"
      },
      "cardLine": null,
      "startLine": null,
      "freeHintsAt": [
        6,
        12
      ]
    },
    {
      "label": "4라운드",
      "answer": {
        "mode": "any"
      },
      "cardLine": null,
      "startLine": null,
      "freeHintsAt": [
        6,
        12
      ]
    },
    {
      "label": "5라운드 · 결승",
      "answer": {
        "mode": "any"
      },
      "cardLine": null,
      "startLine": null,
      "freeHintsAt": [
        6,
        12
      ]
    }
  ]
};
