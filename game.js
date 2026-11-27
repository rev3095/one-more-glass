// 한 잔 더, 스무고개 — 클라이언트. 서버가 준 beats/state/events를 연출만 한다(규칙 판정은 서버).
import { loadImage, preload, setImage } from "./runtime/assets.mjs";
import { cues, setVolumes, typeClick, unlockAudio, voiceBlip } from "./runtime/audio.mjs";
import { renderPixelFilter } from "./runtime/pixel-filter.mjs";
import { collection, devSettings, options } from "./runtime/storage.mjs";
import { createTransport } from "./runtime/transport.mjs";
import { runEntryFlow } from "./entry/flow.mjs";
import { createSaveStore } from "./entry/save-store.mjs";
import { createTable, localized } from "./entry/shared.mjs";

const $ = (selector) => document.querySelector(selector);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ui = {
  stage: $("#stage"),
  screens: { scene: $("#scene"), credits: $("#credits") },
  entryLayer: $("#entry-layer"),
  bgCanvas: $("#background-canvas"), chCanvas: $("#character-canvas"), rig: $("#character-rig"),
  touchLayer: $("#touch-layer"), touchMark: $("#touch-mark"),
  hudRound: $("#hud-round"), hudCount: $("#hud-count"), hudPhotos: $("#hud-photos"),
  objective: $("#objective"), objectiveText: $("#objective-text"), objectiveSub: $("#objective-sub"),
  clues: $("#clues"), clueList: $("#clue-list"), score: $("#score"),
  heroineState: $("#heroine-state"), pipsAffection: $("#pips-affection"), pipsIntox: $("#pips-intoxication"), touchAccess: $("#touch-access"),
  dialogue: $("#dialogue"), speaker: $("#speaker"), line: $("#line"), lineNext: $("#line-next"),
  form: $("#input-form"), input: $("#player-input"), send: $("#send"), playerName: $("#player-name"),
  tutorial: $("#tutorial"), tutorialSpot: $("#tutorial-spot"), tutorialStep: $("#tutorial-step"), tutorialTitle: $("#tutorial-title"), tutorialSkip: $("#tutorial-skip"),
  assist: $("#assist"), assistCount: $("#assist-count"), assistTip: $("#assist-tip"), assistFacts: $("#assist-facts"),
  assistChips: $("#assist-chips"), assistChipList: $("#assist-chip-list"), hintPop: $("#hint-pop"), hintPopText: $("#hint-pop-text"),
  roundBanner: $("#round-banner"), roundBannerTitle: $("#round-banner-title"), roundBannerSub: $("#round-banner-sub"),
  card: $("#card-draw"), cardTrigger: $("#card-trigger"), cardRound: $("#card-round"), cardCaption: $("#card-caption"),
  objection: $("#objection"), objectionTitle: $("#objection-title"), objectionResult: $("#objection-result"),
  cutscene: $("#cutscene"), cutsceneImage: $("#cutscene-image"), cutsceneCaption: $("#cutscene-caption"), cutsceneProgress: $("#cutscene-progress"),
  cg: $("#cg"), cgImage: $("#cg-image"), cgCaption: $("#cg-caption"),
  reward: $("#reward"), rewardImage: $("#reward-image"), rewardTitle: $("#reward-title"), rewardAccept: $("#reward-accept"),
  creditsImage: $("#credits-image"), creditsReturn: $("#credits-return"),
  toast: $("#toast"), dev: $("#dev-panel"),
  dialogs: {
    log: $("#log-dialog"),
    options: $("#options-dialog"), help: $("#help-dialog"), collection: $("#collection-dialog"), ending: $("#ending-dialog"),
  },
};

const game = {
  pack: null,
  transport: null,
  sessionId: null,
  slotId: null,
  saves: null,
  locale: "ko-KR",
  playerName: "당신",
  state: null,
  phase: "boot", // boot | ready | sending | presenting
  emotion: "neutral",
  log: [],
  zoom: 1,
  dev: null,
  advanceWaiter: null,
  tutorial: null, // 튜토리얼 진행 중이면 { current, total }
  briefing: false, // 새 게임 첫 규칙 설명 중
  assist: null, // 서버가 준 힌트 도우미 정보(생각 메모·추천 질문)
};

// ───────── 스테이지 스케일 ─────────
function fitStage() {
  const scale = Math.min(innerWidth / 1280, innerHeight / 720);
  ui.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
}
addEventListener("resize", fitStage);
fitStage();

function show(screen) {
  for (const [name, element] of Object.entries(ui.screens)) element.hidden = name !== screen;
  ui.stage.dataset.screen = screen;
}

let toastTimer = 0;
function toast(message) {
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 3200);
}

// ───────── 텔레메트리(원문 없이 이벤트 이름과 숫자만) ─────────
const telemetryQueue = [];
function track(type, data = {}) {
  telemetryQueue.push({ type, data, at: Date.now() });
}
setInterval(() => {
  if (!telemetryQueue.length || !game.pack?.telemetry?.endpoint) return;
  const events = telemetryQueue.splice(0, telemetryQueue.length);
  fetch(game.pack.telemetry.endpoint, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }), keepalive: true,
  }).catch(() => {});
}, 15_000);

// ───────── 타자 효과 ─────────
let typingToken = 0;
async function typewrite(element, text, { voice = null, narration = false } = {}) {
  const token = ++typingToken;
  element.textContent = "";
  const glyphs = Array.from(text);
  const speed = game.pack.presentation.typewriterMs;
  let skipped = false;
  const skip = () => { skipped = true; };
  game.skipTyping = skip;
  for (let index = 0; index < glyphs.length; index += 1) {
    if (token !== typingToken) return;
    if (skipped) {
      element.textContent = text;
      break;
    }
    element.textContent += glyphs[index];
    if (voice) voiceBlip(voice, glyphs[index], index);
    else if (narration) typeClick(index);
    await sleep(/[.…?!]/.test(glyphs[index]) ? speed * 5 : speed);
  }
  game.skipTyping = null;
}

function waitForAdvance() {
  return new Promise((resolve) => { game.advanceWaiter = resolve; });
}

function advance() {
  if (game.skipTyping) {
    game.skipTyping();
    return;
  }
  const waiter = game.advanceWaiter;
  game.advanceWaiter = null;
  waiter?.();
}

// ───────── 캐릭터·배경 렌더 ─────────
function pixelSettings() {
  const off = options.get().pixel === "off";
  return {
    bg: { mode: off ? "off" : game.dev.bgMode, size: game.dev.bgSize },
    ch: { mode: off ? "off" : game.dev.chMode, size: game.dev.chSize },
  };
}

let backgroundImage = null;
async function drawBackground(path = game.pack.stage.background) {
  backgroundImage = await loadImage(path).catch(() => null);
  const { bg } = pixelSettings();
  renderPixelFilter({ image: backgroundImage, canvas: ui.bgCanvas, mode: bg.mode, size: bg.size, fit: "cover" });
}

function spritePath(emotion) {
  const character = game.pack.characters[game.pack.heroine.id];
  const known = character.emotions.includes(emotion) ? emotion : character.defaultEmotion;
  const tipsy = (game.state?.heroineDrinks ?? 0) >= 1;
  return `${tipsy ? character.tipsySpriteDir : character.spriteDir}/${known}.webp`;
}

let spriteToken = 0;
let spriteImage = null;
async function showEmotion(emotion = game.emotion) {
  game.emotion = emotion;
  const token = ++spriteToken;
  const image = await loadImage(spritePath(emotion)).catch(() => null);
  if (token !== spriteToken) return;
  spriteImage = image;
  const { ch } = pixelSettings();
  renderPixelFilter({ image, canvas: ui.chCanvas, mode: ch.mode, size: ch.size, fit: "contain" });
}

function applyCharacterTransform() {
  const { scale, x, y } = game.dev;
  ui.rig.style.transform = `translate(${x}%, ${y}%) scale(${(scale / 100) * game.zoom})`;
}

function redrawAll() {
  const { bg, ch } = pixelSettings();
  renderPixelFilter({ image: backgroundImage, canvas: ui.bgCanvas, mode: bg.mode, size: bg.size, fit: "cover" });
  renderPixelFilter({ image: spriteImage, canvas: ui.chCanvas, mode: ch.mode, size: ch.size, fit: "contain" });
  ui.stage.dataset.pixel = options.get().pixel;
}

// ───────── 문구(pack.ui.copy, 한·영·일) ─────────
let t = (key) => key;
const heroineName = () => localized(game.pack.heroine.displayName, game.locale);

function setLocaleCopy(locale) {
  game.locale = locale;
  const table = createTable(game.pack.ui.copy, locale);
  t = (key, vars = {}) => table(key, { name: heroineName(), ...vars });
  document.documentElement.lang = locale.slice(0, 2);
  for (const element of document.querySelectorAll("[data-i18n]")) element.textContent = t(element.dataset.i18n);
  for (const element of document.querySelectorAll("[data-i18n-html]")) element.innerHTML = t(element.dataset.i18nHtml);
  for (const element of document.querySelectorAll("[data-i18n-aria]")) element.setAttribute("aria-label", t(element.dataset.i18nAria));
  $("#credits-title").textContent = localized(game.pack.meta.title, locale);
}

// ───────── HUD ─────────
const pips = (level) => "●".repeat(level) + "○".repeat(Math.max(0, 3 - level));
const TOUCH_KEYS = { hand: "partHand", head: "partHead", face: "partFace" };

function objectiveFor(state) {
  if (game.tutorial) return [t("objTutorial"), t("subTutorial", game.tutorial)];
  if (game.briefing) return [t("objTutorial"), `ROUND ${state.round} / ${state.totalRounds}`];
  const vars = { round: state.round, total: state.totalRounds, max: state.maxQuestions, left: state.questionsRemaining };
  if (state.phase === "playing" && !state.cardDrawn) return [t("objCard"), t("subCard", vars)];
  if (state.phase === "playing") return [t(state.questionsUsed === 0 ? "objFirst" : "objPlaying", vars), t("subPlaying", vars)];
  const key = {
    round_result: "objRoundResult",
    game_result: "objGameResult",
    romance_confession: "objConfession",
    romance_after_rejection: "objRejection",
    post_romance: "objPostRomance",
    ended: "objEnded",
  }[state.phase];
  return [key ? t(key) : "", `ROUND ${state.round} / ${state.totalRounds}`];
}

let lastObjective = "";
function render() {
  const state = game.state;
  if (!state) return;
  ui.hudRound.textContent = `ROUND ${state.round}/${state.totalRounds}`;
  ui.hudCount.textContent = `Q ${String(state.questionsUsed).padStart(2, "0")}/${state.maxQuestions}`;
  ui.hudPhotos.textContent = `${String(collection.unlocked().size).padStart(2, "0")}/${game.pack.collection.length}`;
  const [objective, sub] = objectiveFor(state);
  ui.objectiveText.textContent = objective;
  ui.objectiveSub.textContent = sub;
  if (objective !== lastObjective) {
    lastObjective = objective;
    ui.objective.dataset.updated = "false";
    void ui.objective.offsetWidth;
    ui.objective.dataset.updated = "true";
  }
  const answerLabel = { yes: t("ansYes"), no: t("ansNo"), partly: t("ansPartly"), "wrong-guess": t("ansWrong") };
  ui.clueList.replaceChildren(...state.qas.map((qa, index) => {
    const item = document.createElement("li");
    item.dataset.answer = qa.answer;
    item.textContent = `${index + 1}. ${qa.question} — ${answerLabel[qa.answer] ?? qa.answer}${qa.corrected ? ` ${t("corrected")}` : ""}`;
    return item;
  }));
  ui.clues.hidden = state.qas.length === 0;
  ui.score.replaceChildren(...[
    { name: state.playerName, score: state.playerScore, drinks: state.playerDrinks, self: true },
    { name: heroineName(), score: state.heroineScore, drinks: state.heroineDrinks, self: false },
  ].map((row) => {
    const item = document.createElement("li");
    item.dataset.self = String(row.self);
    const name = document.createElement("span");
    name.textContent = row.name;
    const stats = document.createElement("small");
    stats.textContent = `${row.score} WIN · ${row.drinks} DRINK`;
    item.append(name, stats);
    return item;
  }));
  ui.pipsAffection.textContent = pips(state.affection);
  ui.pipsIntox.textContent = pips(state.intoxication);
  const open = Object.entries(state.touchPermissions ?? {}).filter(([, value]) => value.allowed).map(([part]) => t(TOUCH_KEYS[part]));
  ui.touchAccess.textContent = t("touchAccess", { parts: open.join(" / ") || t("touchNone") });

  const ready = game.phase === "ready";
  const needsCard = state.phase === "playing" && !state.cardDrawn;
  const textPhase = ["playing", "romance_confession", "romance_after_rejection", "post_romance"].includes(state.phase);
  ui.form.hidden = !(ready && textPhase && !needsCard);
  ui.input.disabled = !ready;
  ui.send.disabled = !ready;
  ui.input.placeholder = t({
    romance_confession: "inputConfession",
    romance_after_rejection: "inputRejection",
    post_romance: "inputPostRomance",
  }[state.phase] ?? "inputDefault");
  ui.touchLayer.hidden = !(ready && ["playing", "post_romance"].includes(state.phase) && !needsCard);
  if (ready && needsCard) armCardDraw();
  if (!ui.form.hidden) requestAnimationFrame(() => ui.input.focus({ preventScroll: true }));
  renderAssist();
}

// ───────── 힌트 도우미: 생각 메모 + 추천 질문 ─────────
const assistEnabled = () => options.get().assist !== "off";
let lastAssistTip = "";
let lastChipKey = "";

function fillAssist({ kind, tip, remaining, total, facts }) {
  ui.assist.dataset.kind = kind;
  ui.assistCount.replaceChildren(t("assistCandidates"), " ", Object.assign(document.createElement("b"), { textContent: remaining }), `/${total}`);
  ui.assistTip.textContent = tip;
  ui.assistFacts.replaceChildren(...facts.map((fact) => {
    const item = document.createElement("li");
    item.dataset.value = String(fact.value);
    item.textContent = fact.text;
    return item;
  }));
  if (tip !== lastAssistTip) {
    lastAssistTip = tip;
    bump(ui.assist, "updated");
  }
}

function fillChips(questions, { disabled = false } = {}) {
  const key = questions.join("|");
  if (key !== lastChipKey) {
    lastChipKey = key;
    ui.assistChipList.replaceChildren(...questions.map((text) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (game.phase !== "ready" || game.tutorial) return;
        track("assist_suggestion_used", { index: questions.indexOf(text) });
        void submit({ kind: "text", text, assist: assistEnabled() });
      });
      return button;
    }));
  }
  for (const button of ui.assistChipList.children) button.disabled = disabled;
}

function renderAssist() {
  const assist = game.assist;
  const show = Boolean(assistEnabled() && assist && game.state?.phase === "playing" && game.state.cardDrawn && !game.tutorial);
  ui.assist.hidden = !show;
  ui.assistChips.hidden = !(show && assist.suggestions.length && game.phase === "ready");
  if (!show) return;
  fillAssist({ kind: assist.tip.kind, tip: assist.tip.text, remaining: assist.remaining, total: assist.total, facts: assist.facts });
  fillChips(assist.suggestions.map((item) => item.text));
}

async function playHint(text) {
  pushLog("narration", "", `★ ${t("hintTitle")} — ${text}`);
  ui.hintPopText.textContent = text;
  cues.unlock();
  track("assist_hint_shown", {});
  await showOverlayUntilClick(ui.hintPop, 700, 4500);
}

function positionTouchZones() {
  for (const button of ui.touchLayer.querySelectorAll("[data-touch]")) {
    const zone = game.pack.presentation.touchZones[button.dataset.touch];
    Object.assign(button.style, { left: `${zone.x}%`, top: `${zone.y}%`, width: `${zone.width}%`, height: `${zone.height}%` });
  }
}

// ───────── 대사 연출 ─────────
function pushLog(role, name, text) {
  game.log.push({ role, name, text });
  if (game.log.length > 200) game.log.shift();
}

async function presentBeats(beats) {
  for (let index = 0; index < beats.length; index += 1) {
    const beat = beats[index];
    const narration = beat.speaker === "protagonist";
    ui.dialogue.dataset.style = narration ? "subtitle" : "bubble";
    ui.speaker.textContent = narration ? "" : heroineName();
    if (!narration) void showEmotion(beat.emotion);
    pushLog(narration ? "narration" : "heroine", narration ? "" : heroineName(), beat.text);
    ui.lineNext.hidden = true;
    await typewrite(ui.line, beat.text, { voice: narration ? null : game.pack.heroine.voice, narration });
    if (index < beats.length - 1) {
      ui.lineNext.hidden = false;
      await Promise.race([waitForAdvance(), sleep(Math.max(2600, beat.text.length * 90))]);
      game.advanceWaiter = null;
    }
  }
  ui.lineNext.hidden = true;
}

function showOverlayUntilClick(element, minimumMs = 600, maximumMs = 6000) {
  return new Promise((resolve) => {
    element.hidden = false;
    const started = Date.now();
    let done = false;
    const finish = () => {
      if (done || Date.now() - started < minimumMs) return;
      done = true;
      element.hidden = true;
      element.removeEventListener("click", finish);
      resolve();
    };
    element.addEventListener("click", finish);
    setTimeout(finish, maximumMs);
  });
}

async function playObjection(result) {
  const sustained = result === "sustained";
  ui.objection.dataset.result = "";
  ui.objectionTitle.textContent = t("objectionTitle");
  ui.objectionResult.textContent = "";
  ui.objection.hidden = false;
  cues.objection();
  cues[sustained ? "sustained" : "overruled"]();
  await sleep(2100);
  ui.objection.dataset.result = result;
  ui.objectionTitle.textContent = t(sustained ? "objectionSustainedTitle" : "objectionOverruledTitle");
  ui.objectionResult.textContent = t(sustained ? "objectionSustainedResult" : "objectionOverruledResult");
  await sleep(2000);
  ui.objection.hidden = true;
}

async function playDrinkCutscene() {
  const frames = game.pack.cutscenes.drink;
  for (let index = 0; index < frames.length; index += 1) {
    setImage(ui.cutsceneImage, frames[index].source);
    ui.cutsceneCaption.textContent = localized(frames[index].caption, game.locale);
    ui.cutsceneProgress.textContent = t("cutsceneProgress", { current: index + 1, total: frames.length });
    if (index === 1) cues.clink();
    await showOverlayUntilClick(ui.cutscene, 500, 3200);
  }
}

async function playPlayerDrink() {
  cues.clink();
  ui.stage.animate([{ filter: "blur(0)" }, { filter: "blur(3px) brightness(.8)" }, { filter: "blur(0)" }], { duration: 1600, easing: "ease-in-out" });
  await sleep(1600);
}

async function playReward() {
  const item = collection.unlockNext(game.pack.collection);
  if (!item) return;
  cues.unlock();
  setImage(ui.rewardImage, item.source);
  ui.rewardTitle.textContent = `No.${item.id} ${localized(item.title, game.locale)}`;
  ui.reward.hidden = false;
  await new Promise((resolve) => ui.rewardAccept.addEventListener("click", resolve, { once: true }));
  ui.reward.hidden = true;
  track("photo_unlocked", { index: Number(item.id) });
}

async function playCg(id) {
  const cg = game.pack.cutscenes.interaction[id];
  if (!cg) return;
  setImage(ui.cgImage, cg.source);
  ui.cgCaption.textContent = localized(cg.caption, game.locale);
  await showOverlayUntilClick(ui.cg, 900, 5200);
}

async function playCredits(endingId) {
  setImage(ui.creditsImage, game.pack.cutscenes.endings[endingId] ?? game.pack.cutscenes.confession);
  show("credits");
  track("credits_started", {});
  await new Promise((resolve) => ui.creditsReturn.addEventListener("click", resolve, { once: true }));
  show("scene");
}

function showEnding(ending) {
  ui.dialogs.ending.querySelector("#ending-title").textContent = ending.label;
  ui.dialogs.ending.querySelector("#ending-description").textContent = ending.description ?? "";
  ui.dialogs.ending.showModal();
  track("ending_reached", {});
}

async function presentResult(result) {
  game.phase = "presenting";
  render();
  const before = game.state;
  const events = result.events;
  // 이의제기 컷인은 대사보다 먼저 나온다(대사가 판정 결과를 설명하므로).
  const objection = events.find((event) => event.type === "objection");
  if (objection) await playObjection(objection.payload.result);
  if (result.state) game.state = result.state;
  if ((before?.heroineDrinks ?? 0) !== (game.state?.heroineDrinks ?? 0)) void showEmotion();
  await presentBeats(result.beats);
  // 연출 순서: 서진의 힌트 → 음주 컷신 → 사진 보상 → 상호작용 CG → 크레딧
  const ORDER = { hint: -1, drink: 0, "photo-unlocked": 1, "interaction-cg": 2, "affection-up": 3, credits: 4 };
  const staged = events.filter((event) => event.type in ORDER).sort((a, b) => ORDER[a.type] - ORDER[b.type]);
  for (const event of staged) {
    if (event.type === "hint") await playHint(event.payload.text);
    else if (event.type === "drink") await (event.payload.who === "heroine" ? playDrinkCutscene() : playPlayerDrink());
    else if (event.type === "photo-unlocked") await playReward();
    else if (event.type === "interaction-cg") await playCg(event.payload.id);
    else if (event.type === "affection-up") bump(ui.heroineState);
    else if (event.type === "credits") await playCredits(game.state.endingId);
  }
  // 생각 메모는 서진의 대답·힌트를 다 본 뒤에 갱신한다.
  game.assist = result.assist ?? null;
  saveSlot();
  game.phase = "ready";
  render();
  if (result.ending) {
    showEnding(result.ending);
    return;
  }
  scheduleAuto();
}

function bump(element, key = "bump") {
  element.dataset[key] = "false";
  void element.offsetWidth;
  element.dataset[key] = "true";
}

// 라운드 결과·최종 결과 단계는 잠시 뒤 자동으로 다음 단계를 요청한다.
function scheduleAuto() {
  const phase = game.state?.phase;
  if (phase !== "round_result" && phase !== "game_result") return;
  setTimeout(() => {
    if (game.phase === "ready" && game.state?.phase === phase) void submit({ kind: "auto", text: "next" }, { silent: true });
  }, 1400);
}

// ───────── 서버 요청 ─────────
async function submit(input, { silent = false } = {}) {
  if (game.phase !== "ready") return;
  game.phase = "sending";
  ui.dialogue.dataset.busy = "true";
  render();
  if (!silent && input.kind === "text") {
    pushLog("player", game.playerName, input.text);
    ui.dialogue.dataset.style = "bubble";
    ui.speaker.textContent = game.playerName;
    ui.line.textContent = input.text;
  }
  const started = performance.now();
  try {
    const result = await game.transport.sendTurn(game.sessionId, input);
    track("turn_completed", { ms: Math.round(performance.now() - started), length: input.text?.length ?? 0 });
    ui.dialogue.dataset.busy = "false";
    // 링크 버전: Claude를 못 써서 규칙 기반 대사로 바뀌었을 때 한 번 알린다.
    if (result.notice) toast(result.notice);
    await presentResult(result);
  } catch (error) {
    ui.dialogue.dataset.busy = "false";
    game.phase = "ready";
    render();
    toast(error.code && t(`err_${error.code}`) !== `err_${error.code}` ? t(`err_${error.code}`) : error.message ?? t("errRequest"));
    track("turn_failed", { status: error.status ?? 0 });
  }
}

// 세이브 슬롯 갱신: 턴이 끝날 때마다 서버 세션 ID와 진행 요약을 저장한다(형식: entry/save-store.mjs).
function saveSlot() {
  if (!game.slotId || !game.sessionId || !game.state) return;
  game.saves.writeProgress(game.slotId, { sessionId: game.sessionId, state: game.state, locale: game.locale });
}

// ───────── 조작법 튜토리얼(pack.tutorial) ─────────
// 새 게임에서 서진의 규칙 설명 뒤, 첫 카드 전에 나온다. 대상 요소를 하이라이트하고 대사는 대화창으로 보여 준다.
function spotlight(selector) {
  const target = selector ? $(selector) : null;
  const rect = target?.getBoundingClientRect();
  if (!rect || !rect.width) {
    Object.assign(ui.tutorialSpot.style, { left: "640px", top: "360px", width: "0px", height: "0px" });
    ui.tutorialSpot.dataset.empty = "true";
    return;
  }
  const stageRect = ui.stage.getBoundingClientRect();
  const scale = stageRect.width / 1280;
  const pad = 8;
  // 화면 밖으로 넘치는 요소(캐릭터)는 스테이지 안쪽으로 자른다.
  const left = Math.max(4, (rect.left - stageRect.left) / scale - pad);
  const top = Math.max(4, (rect.top - stageRect.top) / scale - pad);
  const right = Math.min(1276, (rect.right - stageRect.left) / scale + pad);
  const bottom = Math.min(716, (rect.bottom - stageRect.top) / scale + pad);
  Object.assign(ui.tutorialSpot.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
  ui.tutorialSpot.dataset.empty = "false";
}

function tutorialDemo(kind) {
  const tutorial = game.pack.tutorial;
  if (kind === "clues") {
    ui.clueList.replaceChildren(...localized(tutorial.clueSamples, game.locale).map((text, index) => {
      const item = document.createElement("li");
      item.textContent = `${index + 1}. ${text}`;
      return item;
    }));
    ui.clues.dataset.demo = "true";
    ui.clues.hidden = false;
  } else if (ui.clues.dataset.demo === "true") {
    // 예시 단서를 치우고 실제 단서로 되돌린다(조작법 다시 보기를 라운드 중에 눌렀을 때).
    delete ui.clues.dataset.demo;
    ui.clues.hidden = true;
    render();
  }
  if (kind === "assist") {
    const sample = localized(tutorial.assistSample, game.locale);
    fillAssist({ kind: "summary", tip: sample.tip, remaining: sample.remaining, total: 20, facts: sample.facts });
    fillChips(sample.suggestions, { disabled: true });
    ui.assist.hidden = false;
    ui.assistChips.hidden = false;
  } else {
    ui.assist.hidden = true;
    ui.assistChips.hidden = true;
  }
  ui.form.hidden = kind !== "input";
  if (kind === "input") {
    ui.input.disabled = true;
    ui.send.disabled = true;
    ui.input.value = "";
    ui.input.placeholder = localized(tutorial.inputSample, game.locale);
  }
}

async function playTutorial() {
  const steps = game.pack.tutorial?.steps ?? [];
  if (!steps.length) return;
  let skipped = false;
  const skip = () => {
    skipped = true;
    game.skipTyping?.();
    advance();
  };
  ui.tutorialSkip.addEventListener("click", skip);
  ui.tutorial.hidden = false;
  ui.stage.dataset.tutorial = "on";
  track("tutorial_started", {});
  for (let index = 0; index < steps.length && !skipped; index += 1) {
    const step = steps[index];
    game.tutorial = { current: index + 1, total: steps.length };
    render();
    tutorialDemo(step.demo);
    spotlight(step.target);
    ui.tutorialStep.textContent = `HOW TO PLAY ${index + 1}/${steps.length}`;
    ui.tutorialTitle.textContent = localized(step.title, game.locale);
    ui.dialogue.dataset.style = "bubble";
    ui.speaker.textContent = heroineName();
    void showEmotion(step.emotion ?? "gentle-smile");
    const text = localized(step.text, game.locale);
    pushLog("heroine", heroineName(), text);
    ui.lineNext.hidden = true;
    await typewrite(ui.line, text, { voice: game.pack.heroine.voice });
    if (skipped) break;
    ui.lineNext.hidden = false;
    await waitForAdvance();
  }
  ui.tutorialSkip.removeEventListener("click", skip);
  tutorialDemo(null);
  ui.lineNext.hidden = true;
  ui.tutorial.hidden = true;
  delete ui.stage.dataset.tutorial;
  game.tutorial = null;
  track(skipped ? "tutorial_skipped" : "tutorial_completed", {});
}

async function showRoundBanner() {
  ui.roundBannerTitle.textContent = t("roundBanner", { round: game.state.round, total: game.state.totalRounds });
  ui.roundBannerSub.textContent = t("roundBannerSub");
  ui.roundBanner.hidden = false;
  await sleep(1800);
  ui.roundBanner.hidden = true;
}

// ───────── 카드 뽑기 ─────────
function armCardDraw() {
  if (!ui.card.hidden) return;
  ui.cardRound.textContent = `ROUND ${game.state.round}`;
  ui.cardCaption.textContent = t("cardCaption");
  ui.card.dataset.state = "waiting";
  ui.card.hidden = false;
  ui.cardTrigger.disabled = false;
}

ui.cardTrigger.addEventListener("click", async () => {
  if (ui.card.dataset.state !== "waiting" || game.phase !== "ready") return;
  unlockAudio();
  ui.cardTrigger.disabled = true;
  ui.card.dataset.state = "drawing";
  ui.cardCaption.textContent = t("cardDrawn");
  cues.card();
  track("card_drawn", { round: game.state.round });
  await sleep(1800);
  ui.card.hidden = true;
  delete ui.card.dataset.state;
  await showRoundBanner();
  await submit({ kind: "card", text: "draw" }, { silent: true });
});

// ───────── 터치·줌 ─────────
ui.touchLayer.addEventListener("click", (event) => {
  const button = event.target.closest("[data-touch]");
  if (!button || game.phase !== "ready") return;
  const part = button.dataset.touch;
  const allowed = game.state?.touchPermissions?.[part]?.allowed;
  const stageRect = ui.stage.getBoundingClientRect();
  const scale = stageRect.width / 1280;
  ui.touchMark.style.setProperty("--x", `${(event.clientX - stageRect.left) / scale - 8}px`);
  ui.touchMark.style.setProperty("--y", `${(event.clientY - stageRect.top) / scale - 40}px`);
  ui.touchMark.hidden = false;
  ui.touchMark.style.animation = "none";
  void ui.touchMark.offsetWidth;
  ui.touchMark.style.animation = "";
  (allowed ? cues.touch : cues.denied)();
  track("character_touched", { allowed: Boolean(allowed) });
  void submit({ kind: "touch", text: part }, { silent: true });
});

ui.screens.scene.addEventListener("wheel", (event) => {
  if (game.phase === "boot") return;
  event.preventDefault();
  game.zoom = Math.min(1.6, Math.max(1, game.zoom + (event.deltaY < 0 ? 0.08 : -0.08)));
  applyCharacterTransform();
}, { passive: false });

// ───────── 입력 ─────────
ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = ui.input.value.trim();
  if (!text || game.phase !== "ready") return;
  ui.input.value = "";
  void submit({ kind: "text", text, assist: assistEnabled() });
});

ui.dialogue.addEventListener("click", advance);
addEventListener("keydown", (event) => {
  if (event.key === "F2") {
    event.preventDefault();
    ui.dev.hidden = !ui.dev.hidden;
    return;
  }
  if ((event.key === "Enter" || event.key === " ") && document.activeElement !== ui.input && !document.querySelector("dialog[open]")) advance();
});

// ───────── 게임 화면 진입 (진입 흐름 game-start 단계가 넘겨준 세션으로) ─────────
// 새 게임: 서진의 규칙 설명(서버 beats) → 조작법 튜토리얼 → 카드 뽑기 → 1라운드
async function enterScene(result, { tutorial = false } = {}) {
  game.sessionId = result.sessionId;
  game.state = result.state;
  game.assist = result.assist ?? null;
  game.log = [];
  game.zoom = 1;
  game.playerName = result.state.playerName;
  ui.playerName.textContent = game.playerName;
  show("scene");
  ui.card.hidden = true;
  applyCharacterTransform();
  positionTouchZones();
  await Promise.all([drawBackground(), showEmotion("neutral")]);
  ui.speaker.textContent = "";
  ui.line.textContent = "";
  saveSlot();
  if (tutorial) {
    game.phase = "presenting";
    game.briefing = true;
    render();
    await presentBeats(result.beats);
    ui.lineNext.hidden = false;
    await Promise.race([waitForAdvance(), sleep(4000)]);
    game.advanceWaiter = null;
    await playTutorial();
    game.briefing = false;
    game.phase = "ready";
    render();
  } else if (result.beats.length) await presentResult(result);
  else {
    game.phase = "ready";
    render();
    scheduleAuto();
  }
}

function openCollection() {
  const unlocked = collection.unlocked();
  const grid = ui.dialogs.collection.querySelector("#collection-grid");
  grid.replaceChildren(...game.pack.collection.map((item) => {
    const cell = document.createElement("li");
    if (unlocked.has(item.id)) {
      const image = document.createElement("img");
      setImage(image, item.source);
      image.alt = localized(item.title, game.locale);
      const label = document.createElement("span");
      label.textContent = `No.${item.id} ${localized(item.title, game.locale)}`;
      cell.append(image, label);
    } else {
      cell.dataset.locked = "true";
      cell.textContent = "?";
    }
    return cell;
  }));
  ui.dialogs.collection.querySelector("#collection-progress").textContent = `${unlocked.size} / ${game.pack.collection.length}`;
  ui.dialogs.collection.showModal();
  track("collection_opened", { unlocked: unlocked.size });
}

// 타이틀로: 저장 후 다시 불러온다. 언어(세션당 1회)·약관(버전 동일)은 건너뛰고 타이틀부터 다시 시작한다.
function backToTitle() {
  saveSlot();
  location.reload();
}

// ───────── 메뉴·다이얼로그 연결 ─────────
$("#btn-collection").addEventListener("click", openCollection);
$("#collection-close").addEventListener("click", () => ui.dialogs.collection.close());
$("#btn-help").addEventListener("click", () => ui.dialogs.help.showModal());
$("#help-tutorial").addEventListener("click", async () => {
  ui.dialogs.help.close();
  if (game.phase !== "ready" || !game.pack.tutorial) return;
  const cardWaiting = !ui.card.hidden;
  ui.card.hidden = true;
  game.phase = "presenting";
  await playTutorial();
  game.phase = "ready";
  if (cardWaiting) delete ui.card.dataset.state;
  render();
});
$("#btn-log").addEventListener("click", () => {
  const list = ui.dialogs.log.querySelector("#log-list");
  list.replaceChildren(...game.log.map((entry) => {
    const item = document.createElement("li");
    item.dataset.role = entry.role;
    if (entry.name) {
      const name = document.createElement("b");
      name.textContent = entry.name;
      item.append(name);
    }
    item.append(entry.text);
    return item;
  }));
  ui.dialogs.log.showModal();
  list.scrollTop = list.scrollHeight;
});
$("#log-close").addEventListener("click", () => ui.dialogs.log.close());
$("#ending-restart").addEventListener("click", backToTitle);
$("#opt-title").addEventListener("click", backToTitle);

function bindOptions() {
  const current = options.get();
  const master = $("#opt-master");
  const sfx = $("#opt-sfx");
  const pixel = $("#opt-pixel");
  const assist = $("#opt-assist");
  master.value = current.master;
  sfx.value = current.sfx;
  pixel.value = current.pixel;
  assist.value = current.assist;
  const apply = () => {
    const value = { master: Number(master.value), sfx: Number(sfx.value), pixel: pixel.value, assist: assist.value };
    options.set(value);
    setVolumes({ master: value.master / 100, sfx: value.sfx / 100 });
    redrawAll();
    if (game.state) render();
  };
  for (const element of [master, sfx, pixel, assist]) element.addEventListener("input", apply);
  apply();
  $("#btn-options").addEventListener("click", () => ui.dialogs.options.showModal());
}

function bindDevPanel() {
  const defaults = {
    bgMode: game.pack.presentation.pixel.background.mode,
    bgSize: game.pack.presentation.pixel.background.size,
    chMode: game.pack.presentation.pixel.character.mode,
    chSize: game.pack.presentation.pixel.character.size,
    scale: Math.round(game.pack.presentation.character.scale * 100),
    x: game.pack.presentation.character.x,
    y: game.pack.presentation.character.y,
    showZones: false,
  };
  game.dev = devSettings.get(defaults);
  for (const control of ui.dev.querySelectorAll("[data-dev]")) {
    const key = control.dataset.dev;
    if (control.type === "checkbox") control.checked = Boolean(game.dev[key]);
    else control.value = game.dev[key];
    control.addEventListener("input", () => {
      game.dev[key] = control.type === "checkbox" ? control.checked : control.type === "range" ? Number(control.value) : control.value;
      devSettings.set(game.dev);
      ui.stage.dataset.showZones = String(game.dev.showZones);
      applyCharacterTransform();
      redrawAll();
    });
  }
  ui.stage.dataset.showZones = String(game.dev.showZones);
  $("#dev-win").addEventListener("click", () => {
    if (game.state?.phase === "playing" && game.state.cardDrawn) void submit({ kind: "dev-win", text: "win" }, { silent: true });
    else toast("카드를 뽑은 플레이 중에만 쓸 수 있습니다.");
  });
  $("#dev-unlock").addEventListener("click", () => { collection.unlockAll(game.pack.collection); render(); toast("사진을 모두 해금했습니다."); });
  $("#dev-reset").addEventListener("click", () => { collection.reset(); render(); toast("사진첩을 초기화했습니다."); });
}

// ───────── 부팅 ─────────
async function boot() {
  show("entry");
  // 링크(아티팩트) 버전은 팩을 페이지 안 <script id="pack-data">에 담아 둔다.
  const embedded = document.getElementById("pack-data");
  game.pack = embedded ? JSON.parse(embedded.textContent) : await (await fetch("game-pack/pack.json", { cache: "no-cache" })).json();
  game.transport = createTransport(game.pack.transport);
  game.saves = createSaveStore(game.pack.id, { count: game.pack.entry.saveSlots?.count });
  bindDevPanel();
  bindOptions();

  // 진입 흐름: pack.entry.flow 순서대로 언어 → 로딩 → 약관 → 타이틀 → 세이브 → 이름 → 인트로 → 게임 시작
  const outcome = await runEntryFlow({ pack: game.pack, layer: ui.entryLayer, transport: game.transport, track });
  setLocaleCopy(outcome.locale);
  document.title = localized(game.pack.meta.title, game.locale);
  if (outcome.kind === "ending") {
    showEnding(outcome.ending);
    return;
  }
  game.slotId = outcome.slotId;
  const character = game.pack.characters[game.pack.heroine.id];
  void preload(character.emotions.map((emotion) => `${character.spriteDir}/${emotion}.webp`));
  await enterScene(outcome.result, { tutorial: outcome.mode === "new" });
}

boot().catch((error) => {
  console.error(error);
  toast(t("errLoad", { error: error.message }));
});
