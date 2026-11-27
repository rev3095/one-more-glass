// 06 이름 설정 — 새 게임일 때만. 이름은 서버 세션에만 보내고 브라우저에는 따로 저장하지 않는다.
// (entry.profile: maxLength, holdMs / copy.profile*)
import { el, loadStyle, localized, mountScreen, sleep } from "../shared.mjs";

export const id = "profile";

export function shouldSkip(ctx) {
  return ctx.data.mode === "resume";
}

export async function run(ctx) {
  loadStyle("entry/steps/06-profile.css");
  const { copy, pack } = ctx;
  const config = pack.entry.profile;
  const screen = mountScreen(ctx, "entry-profile");
  const input = el("input", { id: "entry-profile-name", maxlength: String(config.maxLength), required: true, autocomplete: "off", placeholder: copy("profilePlaceholder", { name: localized(pack.heroine.displayName, ctx.locale) }) });

  const outcome = await new Promise((resolve) => {
    const form = el("form", { class: "entry-panel entry-profile__panel" },
      el("p", { class: "entry-kicker", text: "PLAYER PROFILE" }),
      el("h2", { text: copy("profileTitle") }),
      el("label", { for: "entry-profile-name", text: copy("profileLabel") }),
      input,
      el("div", { class: "entry-profile__actions" },
        el("button", { type: "button", class: "entry-button", text: copy("back"), onclick: () => resolve({ goto: "save-slot" }) }),
        el("button", { type: "submit", class: "entry-button entry-button--primary", text: copy("profileSubmit") }),
      ),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const playerName = input.value.trim().slice(0, config.maxLength);
      if (!playerName) {
        input.focus();
        return;
      }
      resolve({ playerName });
    });
    screen.append(form);
    requestAnimationFrame(() => input.focus({ preventScroll: true }));
  });

  if (outcome.goto) {
    screen.remove();
    return outcome;
  }
  ctx.data.profile = { playerName: outcome.playerName };
  ctx.track("profile_saved", { length: outcome.playerName.length });
  // 친구 게임처럼 이름 확정 뒤 잠깐 어두운 화면을 두고 이야기로 넘어간다.
  screen.replaceChildren();
  screen.classList.add("entry-profile--hold");
  await sleep(config.holdMs ?? 0);
  screen.remove();
}
