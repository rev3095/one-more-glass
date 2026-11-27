// 05 세이브 슬롯 — 빈 슬롯이면 새 게임, 기록이 있으면 서버 세션을 복원한다. 삭제는 두 번 눌러야 된다.
// 저장 형식은 ../save-store.mjs. 슬롯 수는 pack.entry.saveSlots.count. (copy.save*)
import { el, loadStyle, localized, mountScreen, pixelBackdrop } from "../shared.mjs";

export const id = "save-slot";

function phaseText(record, copy) {
  if (record.endingId) return copy("savePhaseEnding");
  if (record.phase === "playing") return copy("savePhasePlaying", { round: record.round, used: record.questionsUsed, max: record.maxQuestions });
  if (record.phase === "round_result") return copy("savePhaseRound", { round: record.round });
  if (record.phase.startsWith("romance") || record.phase === "post_romance") return copy("savePhaseRomance");
  return copy("savePhaseResult");
}

function dateText(iso, locale) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

function pickSlot(ctx, statusMessage) {
  loadStyle("entry/steps/05-save-slot.css");
  const { copy, saves, pack } = ctx;
  const screen = mountScreen(ctx, "entry-save");
  const status = el("p", { class: "entry-save__status", "aria-live": "polite", text: statusMessage });
  const list = el("div", { class: "entry-save__list" });

  return new Promise((resolve) => {
    const finish = (value) => {
      screen.remove();
      resolve(value);
    };
    function render() {
      const store = saves.list();
      list.replaceChildren(...store.slots.map((record, index) => {
        const slotId = index + 1;
        const open = el("button", { type: "button", class: "entry-save__open", dataset: { empty: String(!record), active: String(store.activeSlotId === slotId) } },
          el("span", { class: "entry-save__number", text: `SLOT ${String(slotId).padStart(2, "0")}` }),
          el("span", { class: "entry-save__main" },
            el("strong", { text: record ? record.playerName : copy("saveEmpty") }),
            el("span", { text: record ? phaseText(record, copy) : copy("saveNewGame") }),
          ),
          el("span", { class: "entry-save__progress", text: record
            ? copy("saveProgress", { wins: record.playerScore, name: localized(pack.heroine.displayName, ctx.locale), drinks: record.heroineDrinks, date: dateText(record.updatedAt, ctx.locale) })
            : "NEW GAME" }),
        );
        open.addEventListener("click", () => {
          saves.setActive(slotId);
          finish({ slotId, record, mode: record ? "resume" : "new" });
        }, { once: true });
        const row = el("article", { class: "entry-save__slot" }, open);
        if (record) {
          const remove = el("button", { type: "button", class: "entry-save__delete", text: copy("saveDelete") });
          let timer = 0;
          remove.addEventListener("click", () => {
            if (remove.dataset.armed !== "true") {
              remove.dataset.armed = "true";
              remove.textContent = copy("saveDeleteAgain");
              timer = setTimeout(() => { delete remove.dataset.armed; remove.textContent = copy("saveDelete"); }, 2500);
              return;
            }
            clearTimeout(timer);
            saves.clear(slotId);
            status.textContent = copy("saveDeleted", { slot: slotId });
            render();
          });
          row.append(remove);
        }
        return row;
      }));
    }
    render();
    screen.append(pixelBackdrop(pack, pack.entry.title.background, "entry-save__bg"));
    screen.append(el("div", { class: "entry-panel entry-save__panel", role: "dialog", "aria-modal": "true" },
      el("p", { class: "entry-kicker", text: "SAVE DATA" }),
      el("h2", { text: copy("saveTitle") }),
      el("p", { class: "entry-save__description", text: copy("saveDescription") }),
      list,
      status,
      el("div", { class: "entry-save__actions" },
        el("button", { type: "button", class: "entry-button", text: copy("back"), onclick: () => finish({ back: true }) })),
    ));
    requestAnimationFrame(() => list.querySelector("button")?.focus({ preventScroll: true }));
  });
}

export async function run(ctx) {
  let message = "";
  for (;;) {
    const choice = await pickSlot(ctx, message);
    if (choice.back) return { goto: "title" };
    ctx.data.slotId = choice.slotId;
    ctx.data.mode = choice.mode;
    if (choice.mode === "new") {
      ctx.track("save_slot_new", { slot: choice.slotId });
      return;
    }
    try {
      ctx.data.resumeResult = await ctx.transport.resumeSession(choice.record.sessionId);
      ctx.data.profile = { playerName: choice.record.playerName };
      ctx.track("save_slot_resumed", { slot: choice.slotId });
      return;
    } catch (error) {
      // 서버 세션이 만료(30일)됐거나 서버가 재시작돼 기록이 없으면 슬롯을 비우고 다시 고르게 한다.
      ctx.saves.clear(choice.slotId);
      message = error?.code === "session_not_found" ? ctx.copy("saveStale") : ctx.copy("saveFailed");
      ctx.data.mode = null;
    }
  }
}
