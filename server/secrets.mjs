// 스무고개 정답 풀. 데이터는 server/content/answers.json(TQ Studio의 '정답 카드' 탭에서 편집).
// attributes는 Mock 모드(키 없이 플레이)에서 예/아니오를 판정하는 데 쓰고, LLM 모드에서는 판단 근거로 프롬프트에 넘긴다.
// names: 언어별 표시 이름 / aliases: 정답으로 인정하는 표현(한·영·일 모두) / easy: 앞 라운드용 쉬운 정답
import ANSWERS_DATA from "./content/answers-data.mjs";
const readFileSync = () => JSON.stringify(ANSWERS_DATA);

const ANSWERS_FILE = new URL("./content/answers.json", import.meta.url);

function buildSecret(answer) {
  return Object.freeze({
    id: answer.id,
    name: answer.names["ko-KR"],
    names: Object.freeze({ ...answer.names }),
    aliases: Object.freeze([...answer.aliases]),
    attributes: Object.freeze({ ...answer.attributes }),
    easy: Boolean(answer.easy),
  });
}

// 스튜디오가 answers.json을 저장하면 reloadSecrets()로 다시 읽는다. export let이라 가져다 쓰는 모듈에도 바로 반영된다.
export let SECRETS = Object.freeze([]);
export let EASY_SECRET_IDS = Object.freeze([]);
let BY_ID = new Map();
// 지운 정답도 진행 중인 세션이 계속 돌 수 있게 기억해 둔다.
const RETIRED = new Map();

export function reloadSecrets() {
  const data = JSON.parse(readFileSync(ANSWERS_FILE, "utf8"));
  for (const secret of SECRETS) RETIRED.set(secret.id, secret);
  SECRETS = Object.freeze((data.answers ?? []).map(buildSecret));
  EASY_SECRET_IDS = Object.freeze(SECRETS.filter((secret) => secret.easy).map((secret) => secret.id));
  BY_ID = new Map(SECRETS.map((secret) => [secret.id, secret]));
  return SECRETS;
}
reloadSecrets();

export function secretById(id) {
  const secret = BY_ID.get(id) ?? RETIRED.get(id);
  if (!secret) throw new Error(`알 수 없는 정답 ID: ${id}`);
  return secret;
}

export function secretName(secret, locale = "ko-KR") {
  return secret.names[locale] ?? secret.name;
}

// 난이도 곡선: 앞 라운드(EASY_ROUNDS)는 떠올리기 쉬운 정답(easy)에서, 이후는 나머지 전체에서 뽑는다.
export const EASY_ROUNDS = 2;

function shuffle(list, random) {
  const pool = list.slice();
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return pool;
}

export function drawDeck(count, random = Math.random) {
  const easy = shuffle(EASY_SECRET_IDS, random).slice(0, Math.min(EASY_ROUNDS, count));
  const rest = shuffle(SECRETS.map((secret) => secret.id).filter((id) => !easy.includes(id)), random);
  return [...easy, ...rest].slice(0, count);
}

const compactOf = (text) => String(text).replace(/\s+/g, "").toLowerCase();
const LATIN = /^[a-z][a-z ]*$/i;
// 한 글자 정답(별·책·폰·本·星·傘·猫…)은 문장 속 우연한 포함을 막기 위해 '정답 표현'과 함께일 때만 인정한다.
const SINGLE_PREFIX = "(^|정답은?|답은?|答えは|正解は|は)";
const SINGLE_SUFFIX = "(이야|야|이지|지|인가|이에요|예요|입니다|だ|です|でしょ|か|$|\\?|？|!|！)";

function aliasMatches(text, alias) {
  if (LATIN.test(alias)) {
    // 영어는 단어 경계로 찾는다(cat이 category에 걸리지 않게).
    const pattern = alias.trim().toLowerCase().replace(/\s+/g, "\\s*");
    return new RegExp(`\\b${pattern}s?\\b`, "i").test(text);
  }
  const compact = compactOf(text);
  const target = compactOf(alias);
  if (Array.from(target).length === 1) return new RegExp(`${SINGLE_PREFIX}${target}${SINGLE_SUFFIX}`).test(compact);
  return compact.includes(target);
}

export function mentionsSecret(text, secret) {
  return secret.aliases.some((alias) => aliasMatches(text, alias));
}

export function mentionedSecretIds(text) {
  return SECRETS.filter((secret) => mentionsSecret(text, secret)).map((secret) => secret.id);
}

// 질문 문장에서 속성을 찾아내는 Mock 전용 사전(한·영·일). 앞쪽 규칙이 우선한다.
export const ATTRIBUTE_LEXICON = Object.freeze([
  ["longEars", /귀가?\s*(길|긴)|긴\s*귀|\blong ears|耳が長|長い耳/i],
  ["rain", /비\s*(올|오는|와|가\s*오)|비가|\brain|雨/i],
  ["animal", /동물|짐승|포유류|새(야|인가|예요|에요)|\banimal|\bmammal|\bbird\b|動物|哺乳類|鳥/i],
  ["alive", /살아|생물|생명|숨\s*쉬|\balive|\bliving|\bbreathe|生き|生物|命/i],
  ["drink", /마시|음료|마실|\bdrink|\bbeverage|飲/i],
  ["food", /음식|먹(을|는|어|으)|먹을\s*수|맛(이|있)|\beat|\bedible|\bfood|\btaste|食べ|食べ物|味/i],
  ["sweet", /달(아|콤|다|고|아요)|단\s*맛|단거|단\s*거|\bsweet|甘/i],
  ["cold", /차가|차갑|얼음|겨울|추운|시원|\bcold|\bice\b|\bwinter|\bchilly|冷た|寒|氷|冬/i],
  ["electronic", /전자|전기|배터리|충전|기계|전원|\belectr|\bbatter|\bcharg|\bmachine|\bpower|電気|電池|充電|機械|電源/i],
  ["vehicle", /탈\s*것|타(는|고|서)|교통|\bride\b|\bvehicle|\btransport|\bdrive|乗り物|乗る|乗れ/i],
  ["fly", /날(아|수|개|다)|하늘|날개|\bfly|\bflies|\bsky\b|\bwing|飛|空|翼/i],
  ["music", /음악|악기|연주|소리(가|를)?\s*(나|내)|\bmusic|\binstrument|\bsound|音楽|楽器|演奏|音/i],
  ["wear", /입(는|어|을)|신(는|어|을)|착용|옷|패션|\bwear|\bclothes|\bclothing|着る|着|履|服/i],
  ["read", /읽|\bread|読/i],
  ["light", /빛|밝|반짝|비(추|춰)|\bshin|\bbright|\bglow|光|明る|輝/i],
  ["water", /물|바다|수영|젖|\bwater|\bsea\b|\bocean|\bswim|\bwet|水|海|泳|濡/i],
  ["round", /둥글|동그|원형|공\s*모양|\bround|\bcircle|\bsphere|丸|円/i],
  ["legs", /다리|\blegs?\b|足|脚/i],
  ["bigger", /사람보다\s*(커|크)|크(기가|니|나|죠|지|요)|커(요|\?|다)|큰\s*(거|것|편)|거대|\bbigger|\blarge|\bhuge|\bbig\b|大き/i],
  ["handheld", /손(에|으로)|들\s*수|들고|가벼|작(아|은|니|나|죠)|\bhold|\bin (your|my|one) hand|\bsmall|\blightweight|\bcarry|手に|持て|小さ|軽/i],
  ["indoor", /집\s*안|실내|방(에|안)|집에|\binside|\bindoor|\bat home|室内|家の中|部屋|屋内/i],
  ["outdoor", /밖(에|에서)|야외|실외|바깥|\boutside|\boutdoor|外|屋外/i],
  ["natural", /자연|원래\s*있|\bnatur|自然/i],
  ["artificial", /사람이\s*만|인공|만든|공장|제품|물건|\bman-?made|\bartificial|\bmade by|\bfactory|\bproduct|人工|作った|作られ|工場|製品/i],
]);

export function attributeForQuestion(text) {
  for (const [attribute, pattern] of ATTRIBUTE_LEXICON) {
    if (pattern.test(text)) return attribute;
  }
  return null;
}
