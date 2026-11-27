// 02 로딩 — 타이틀·배경·기본 표정을 미리 받고, AI 서버를 깨운다(warmup). (entry.loading)
import { el, loadStyle, mountScreen, sleep } from "../shared.mjs";
import { preload } from "../../runtime/assets.mjs";

export const id = "loading";

export async function run(ctx) {
  loadStyle("entry/steps/02-loading.css");
  const { pack } = ctx;
  const screen = mountScreen(ctx, "entry-loading");
  screen.append(
    el("div", { class: "entry-loading__glass", "aria-hidden": "true" }),
    el("p", { class: "entry-loading__label", text: ctx.copy("loadingLabel") }),
    el("small", { text: ctx.copy("loadingCopy") }),
  );
  const character = pack.characters[pack.heroine.id];
  void ctx.transport.warmup();
  await Promise.all([
    preload([
      pack.entry.title.background,
      pack.stage.background,
      ...pack.entry.intro.map((beat) => beat.background),
      ...pack.entry.intro.filter((beat) => beat.sprite).map((beat) => `${character.spriteDir}/${beat.sprite.emotion}.webp`),
      `${character.spriteDir}/${character.defaultEmotion}.webp`,
    ]),
    sleep(pack.entry.loading?.minimumMs ?? 600),
  ]);
  screen.classList.add("entry-fade-out");
  await sleep(420);
  screen.remove();
}
