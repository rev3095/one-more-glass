// 03 AI·개인정보 동의(약관) — 고지 버전이 바뀌었거나 처음일 때만 보여 준다. (entry.privacy, copy.privacy*)
// 필수: 고지 확인. 선택: 대화 원문 분석 제공(기본 꺼짐). 타이틀의 'AI · 개인정보' 버튼은 openPrivacy()를 다시 연다.
import { el, loadStyle, mountScreen, storageGet, storageSet } from "../shared.mjs";

export const id = "privacy";

const keyFor = (pack) => `${pack.id}:privacy:v1`;

export function readPreference(pack) {
  return storageGet(localStorage, keyFor(pack));
}

export function shouldSkip(ctx) {
  return readPreference(ctx.pack)?.noticeVersion === ctx.pack.entry.privacy.noticeVersion;
}

// mode: "required"(처음 동의) | "settings"(나중에 다시 열기, 닫기 가능)
export function openPrivacy(ctx, { mode = "required" } = {}) {
  loadStyle("entry/steps/03-privacy.css");
  const { copy, pack } = ctx;
  const previous = readPreference(pack);
  const screen = mountScreen(ctx, "entry-privacy");
  const analytics = el("input", { type: "checkbox", id: "entry-privacy-analytics" });
  analytics.checked = previous?.transcriptAnalytics === true;

  return new Promise((resolve) => {
    const finish = (saved) => {
      screen.remove();
      resolve(saved);
    };
    const accept = el("button", { type: "button", class: "entry-button entry-button--primary", text: copy("privacyAccept") });
    accept.addEventListener("click", () => {
      const preference = {
        noticeVersion: pack.entry.privacy.noticeVersion,
        acknowledgedAt: new Date().toISOString(),
        transcriptAnalytics: analytics.checked,
      };
      storageSet(localStorage, keyFor(pack), preference);
      ctx.track(mode === "required" ? "privacy_acknowledged" : "privacy_updated", { transcriptAnalytics: analytics.checked });
      finish(preference);
    });
    const close = mode === "settings"
      ? el("button", { type: "button", class: "entry-button", text: copy("privacyClose"), onclick: () => finish(previous) })
      : null;

    screen.append(el("div", { class: "entry-panel entry-privacy__panel", role: "dialog", "aria-modal": "true" },
      el("p", { class: "entry-kicker", text: "AI & PRIVACY" }),
      el("h2", { text: copy("privacyTitle") }),
      el("div", { class: "entry-privacy__cards" },
        el("section", {}, el("span", { text: "GENERATIVE AI" }), el("h3", { text: copy("privacyAiTitle") }), el("p", { text: copy("privacyAiBody") })),
        el("section", {}, el("span", { text: "GAME SESSION" }), el("h3", { text: copy("privacySessionTitle") }), el("p", { text: copy("privacySessionBody") })),
      ),
      // entry.privacy.analytics가 false면(링크 버전처럼 아무것도 모으지 않을 때) 선택 동의 칸을 숨긴다.
      pack.entry.privacy.analytics === false ? null : el("label", { class: "entry-privacy__consent", for: "entry-privacy-analytics" },
        analytics,
        el("span", {}, el("strong", { text: copy("privacyAnalyticsTitle") }), el("small", { text: copy("privacyAnalyticsBody") })),
      ),
      el("p", { class: "entry-privacy__summary", text: copy("privacySummary") }),
      el("a", { class: "entry-privacy__link", href: pack.entry.privacy.policyUrl, target: "_blank", rel: "noopener", text: copy("privacyPolicy") }),
      el("div", { class: "entry-privacy__actions" }, close, accept),
    ));
    requestAnimationFrame(() => accept.focus({ preventScroll: true }));
  });
}

export async function run(ctx) {
  await openPrivacy(ctx, { mode: "required" });
}
