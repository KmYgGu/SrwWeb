/**
 * 연출 편집기. 유닛·무기를 고르고 공통 부품을 늘어놓아 연출을 만든 뒤, 바로 재생해 보고 저장한다.
 * 입력칸은 부품 표(fx/parts.ts)의 fields 에서 만들어지므로, 부품을 추가해도 이 파일은 고칠 필요가 없다.
 * 저장은 개발 서버(vite.config.ts 의 fx-save)가 src/fx/scripts.json 에 쓴다(쓰기 전에 .editor-backup/ 에 백업).
 */
import { ABILITIES } from '../core/abilities';
import { ROSTER, TERRAINS } from '../core/data';
import type { AbilityId, RosterEntry, TerrainId } from '../core/types';
import { isPart, newStep, withDefaults, PART_GROUPS, PART_IDS, PARTS, type PartDef, type PartGroup } from '../fx/parts';
import { canSplit, splitToSequence } from '../fx/split';
import { countLeaves, flattenItems, leafPaths, listAt } from '../fx/tree';
import type { ReactionInfo } from '../fx/reactions';
import { playBattle, type BattleHandle } from '../fx/scene';
import { defaultScript, facingOf, FX_DATA, muzzleOf, weaponMuzzleOf } from '../fx/scripts';
import { H, W, EASES, type ActorSetup, type Place, type SideKey } from '../fx/stage';
import { DEFAULT_MUZZLE, isSeq, MUZZLE_RANGE, type Field, type FxData, type FxItem, type FxStep, type Muzzle } from '../fx/types';
import { knownItemsOnly } from '../fx/validate';
import { pathEditor, repaintPathEditors } from './pathEditor';
import { REL_PATH_PARTS, relDefaultAt, relEnd, relLen, stepPose } from '../fx/parts';
import type { MotionPath } from '../fx/path';



import './fxTool.css';

const data: FxData = structuredClone(FX_DATA);

/** 빈 항목과 부품 표에 없는 칸은 빼고 저장한다(저장 모양 = 비교 기준) */
function cleaned(src: FxData = data): FxData {
  const out: FxData = {};
  for (const [id, u] of Object.entries(src)) {
    const weapons =
      u.weapons && Object.keys(u.weapons).length
        ? Object.fromEntries(Object.entries(u.weapons).map(([w, steps]) => [w, steps.map(knownItemsOnly)]))
        : undefined;
    const facing = u.facing && u.facing !== 'right' ? u.facing : undefined;
    // 기본값과 같은 발사 지점은 저장하지 않는다(안 건드린 것과 같게)
    const muzzle = u.muzzle && !(u.muzzle.x === DEFAULT_MUZZLE.x && u.muzzle.y === DEFAULT_MUZZLE.y) ? { x: u.muzzle.x, y: u.muzzle.y } : undefined;
    const weaponMuzzle =
      u.weaponMuzzle && Object.keys(u.weaponMuzzle).length
        ? Object.fromEntries(Object.entries(u.weaponMuzzle).map(([w, m]) => [w, { x: m.x, y: m.y }]))
        : undefined;
    if (weapons || facing || muzzle || weaponMuzzle) {
      out[id] = { ...(facing ? { facing } : {}), ...(muzzle ? { muzzle } : {}), ...(weaponMuzzle ? { weaponMuzzle } : {}), ...(weapons ? { weapons } : {}) };
    }
  }
  return out;
}

/** 마지막으로 저장된(또는 처음 불러온) 모양. 이것과 다를 때만 "저장하지 않은 변경"이다 */
let savedJson = JSON.stringify(cleaned(FX_DATA));
let dirty = false;
/** 머리줄 알림(저장했습니다 / 저장 실패). 다음 변경 때 지운다 */
let notice = '';

// ---- 미리보기의 맞는 쪽 반응: 능력 표에서 만든다 ----

interface ReactionOpt {
  key: string;
  label: string;
  make: (dmg: number, hp: number) => ReactionInfo;
}

const abilityIds = Object.keys(ABILITIES) as AbilityId[];
const REACTIONS: ReactionOpt[] = [
  { key: 'hit', label: '명중', make: (dmg, hp) => ({ result: 'hit', dmg, hpAfter: Math.max(1, hp - dmg) }) },
  { key: 'kill', label: '명중 + 격추', make: (_, hp) => ({ result: 'hit', dmg: hp, hpAfter: 0 }) },
  { key: 'miss', label: '빗나감', make: (_, hp) => ({ result: 'miss', dmg: 0, hpAfter: hp }) },
  { key: 'flash', label: '섬광(정신 커맨드)', make: (_, hp) => ({ result: 'flash', dmg: 0, hpAfter: hp }) },
  ...abilityIds
    .filter((id) => ABILITIES[id].dodge || ABILITIES[id].absorb)
    .map((id): ReactionOpt => ({
      key: `neg:${id}`,
      label: `${ABILITIES[id].name}(무효화)`,
      make: (_, hp) => ({ result: 'negated', dmg: 0, ability: id, hpAfter: hp }),
    })),
  ...abilityIds
    .filter((id) => ABILITIES[id].reduce)
    .map((id): ReactionOpt => ({
      key: `red:${id}`,
      label: `명중 + ${ABILITIES[id].name}`,
      make: (dmg, hp) => ({ result: 'hit', dmg, reducedBy: id, hpAfter: Math.max(1, hp - dmg) }),
    })),
];

const PLACES: [Place, string][] = [...(Object.keys(TERRAINS) as TerrainId[]).map((id): [Place, string] => [id, TERRAINS[id].name]), ['air', '공중']];

// ---- 편집기 설정(연속 재생·속도·나눠 보기·바로 재생): 브라우저에 남겨 새로고침 뒤에도 그대로 ----

/** 재생 속도 고르기 */
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const PREFS_KEY = 'srw.fxTool.prefs';
interface Prefs {
  loop: boolean;
  speed: number;
  split: boolean;
  auto: boolean;
}
function loadPrefs(): Prefs {
  const p: Prefs = { loop: false, speed: 1, split: false, auto: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
    if (typeof raw.loop === 'boolean') p.loop = raw.loop;
    if (typeof raw.split === 'boolean') p.split = raw.split;
    if (typeof raw.auto === 'boolean') p.auto = raw.auto;
    if (typeof raw.speed === 'number' && SPEEDS.includes(raw.speed)) p.speed = raw.speed;
  } catch {
    // 저장소를 못 쓰면 기본값
  }
  return p;
}
const prefs = loadPrefs();

/** 저장 뒤 개발 서버가 페이지를 새로 불러와도 "저장했습니다"를 보여 주기 위한 표시 */
const SAVED_KEY = 'srw.fxTool.saved';
const SAVED_SHOW_MS = 10000;

// ---- 상태: 주소의 # 에 남겨서 저장 뒤 새로고침돼도 같은 화면으로 돌아온다. 틀린 값은 기본값으로 ----

const hash = new URLSearchParams(location.hash.slice(1));
const unitIds = ROSTER.map((r) => r.unit.id);
const entryOf = (id: string): RosterEntry => ROSTER.find((r) => r.unit.id === id)!;
const pickId = (v: string | null, fallback: string) => (v && unitIds.includes(v) ? v : fallback);
/** 자기 자신이 아닌 상대(가능하면 원하는 쪽) */
const foeFor = (unitId: string, want?: string | null) =>
  want && want !== unitId && unitIds.includes(want) ? want : (unitIds.find((id) => id !== unitId) ?? unitId);
const unitInit = pickId(hash.get('unit'), unitIds[0]);
const wRaw = Number(hash.get('w') ?? 0);
const placeRaw = hash.get('place');
const reactionRaw = hash.get('r');
const state = {
  unit: unitInit,
  weapon: Number.isInteger(wRaw) && wRaw >= 0 && wRaw < entryOf(unitInit).unit.weapons.length ? wRaw : 0,
  foe: foeFor(unitInit, hash.get('foe')),
  reaction: reactionRaw && REACTIONS.some((r) => r.key === reactionRaw) ? reactionRaw : 'hit',
  place: (PLACES.some(([id]) => id === placeRaw) ? placeRaw : 'plain') as Place,
  from: (hash.get('from') === 'L' ? 'L' : 'R') as SideKey,
};

const unit = () => entryOf(state.unit);
const weapon = () => unit().unit.weapons[state.weapon] ?? unit().unit.weapons[0];

function saveHash() {
  const p = new URLSearchParams({
    unit: state.unit,
    w: String(state.weapon),
    foe: state.foe,
    r: state.reaction,
    place: state.place,
    from: state.from,
  });
  history.replaceState(null, '', `#${p}`);
}

/** 지금 무기의 저장된 연출. 없으면 null(기본 연출을 쓰는 중) */
const custom = (): FxItem[] | null => data[state.unit]?.weapons?.[weapon().name] ?? null;
const shownSteps = (): FxItem[] => custom() ?? defaultScript(weapon());

// ---- 시퀀스 안으로 들어가 보기 ----
/** 지금 보고 있는 목록의 위치. 빈 배열이면 전체, [2] 면 3번째 시퀀스 안, [2, 0] 이면 그 안의 첫 시퀀스 안 */
let viewPath: number[] = [];
/** 고른 카드 번호들(지금 보고 있는 목록 기준). "시퀀스로 묶기"에 쓴다 */
const selected = new Set<number>();

/** 경로가 아직 살아 있는지 확인하고, 아니면 전체로 돌아간다 */
function fixViewPath() {
  if (!listAt(shownSteps(), viewPath)) viewPath = [];
}
/** 지금 보고 있는 목록 */
const viewList = (): FxItem[] => listAt(shownSteps(), viewPath) ?? shownSteps();
/** 고칠 수 있는 지금 목록(기본 연출이면 복사해서 이 무기만의 연출로 만든다) */
function editList(): FxItem[] {
  const root = editable();
  fixViewPath();
  return listAt(root, viewPath) ?? root;
}
/** 재생용: 부품만 늘어놓은 목록 */
const flatSteps = (): FxStep[] => flattenItems(shownSteps());
/** 재생용 부품 번호 → 그 부품의 경로 */
const flatPaths = (): number[][] => leafPaths(shownSteps());
/** 지금 목록의 i 번째 항목이 재생에서 시작하는 부품 번호 */
function flatIndexOf(i: number): number {
  const list = viewList();
  let n = 0;
  // 앞쪽 항목들의 부품 수 + 이 항목 앞에 있는 것
  const before = leafPaths(shownSteps()).filter((p) => {
    if (p.length <= viewPath.length) return false;
    for (let k = 0; k < viewPath.length; k++) if (p[k] !== viewPath[k]) return false;
    return p[viewPath.length] < i;
  }).length;
  void list;
  n = before;
  return n;
}
/** 재생 중인 부품 번호를 지금 목록의 카드 번호로 바꾼다. 지금 목록 밖의 부품이면 null */
function cardIndexOfFlat(flat: number): number | null {
  const p = flatPaths()[flat];
  if (!p || p.length <= viewPath.length) return null;
  for (let k = 0; k < viewPath.length; k++) if (p[k] !== viewPath[k]) return null;
  return p[viewPath.length];
}

/** 고치기 시작하면 기본 연출을 복사해 이 무기만의 연출로 만든다 */
function editable(): FxItem[] {
  const u = (data[state.unit] ??= {});
  const ws = (u.weapons ??= {});
  return (ws[weapon().name] ??= structuredClone(defaultScript(weapon())));
}

// ---- 되돌리기: 바꾸기 직전의 전체 데이터를 쌓아 둔다 ----

const UNDO_MAX = 100;
const undoStack: string[] = [];
const redoStack: string[] = [];
const snap = () => JSON.stringify(data);

/** 바꾸기 직전에 부른다(before: 미리 떠 둔 모양. 입력칸은 처음 고칠 때의 모양을 쓴다) */
function record(before = snap()) {
  undoStack.push(before);
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  redoStack.length = 0;
  paintUndo();
}

function restore(json: string) {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, JSON.parse(json) as FxData);
}

function undo() {
  const s = undoStack.pop();
  if (s === undefined) return;
  redoStack.push(snap());
  restore(s);
  changed(true, 0);
}

function redo() {
  const s = redoStack.pop();
  if (s === undefined) return;
  undoStack.push(snap());
  restore(s);
  changed(true, 0);
}

// ---- 화면 ----

/** 연속 재생에서 한 번 끝나고 다시 시작하기까지 */
const LOOP_GAP_MS = 600;
/** 재생 중 표시(흰색)를 최소한 이만큼은 보인다. 기다리지 않는 부품(흔들림·섬광·배경)도 보이게 */
const MIN_MARK_MS = 220;
/** 고친 뒤 바로 재생할 때, 고친 부품의 몇 개 앞부터 보여 줄지 */
const REPLAY_LEAD = 1;

const root = document.querySelector<HTMLElement>('#tool')!;
root.innerHTML = `
  <header>
    <h1>연출 편집기</h1>
    <span id="dirty"></span>
    <button id="undo" title="되돌리기 (Ctrl+Z)">↶ 되돌리기</button>
    <button id="redo" title="다시 하기 (Ctrl+Y / Ctrl+Shift+Z)">↷ 다시</button>
    <button id="save" class="primary" title="저장하면 게임의 &quot;연출 켜기&quot;에 바로 쓰입니다">저장</button>
  </header>
  <main>
    <section class="view">
      <div id="stage" title="재생 중 화면을 누르면 끝까지 건너뜁니다"></div>
      <ol id="flow" title="연출 흐름: 누르면 그 부품부터 재생"></ol>
      <div class="row">
        <button id="play" class="primary" title="처음부터 재생">▶ 재생</button>
        <button id="pause" title="일시 정지 / 계속">⏸ 일시 정지</button>
        <button id="stop" title="멈추고 처음 장면으로">⏹ 정지</button>
        <label>속도 <select id="speed">${SPEEDS.map((v) => `<option value="${v}"${v === prefs.speed ? ' selected' : ''}>×${v}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="loop"${prefs.loop ? ' checked' : ''} /> 연속 재생</label>
        <label class="check"><input type="checkbox" id="split"${prefs.split ? ' checked' : ''} /> 화면 나눠 보기</label>
        <label class="check" title="고친 부품 바로 앞부터 다시 재생합니다"><input type="checkbox" id="auto"${prefs.auto ? ' checked' : ''} /> 고치면 바로 재생</label>
      </div>
      <div class="row">
        <label>맞는 쪽 반응 <select id="reaction"></select></label>
        <label>상대 <select id="foe"></select></label>
        <label>배경 <select id="place"></select></label>
        <label>공격하는 쪽 <select id="from"><option value="R">오른쪽(아군)</option><option value="L">왼쪽(상대)</option></select></label>
      </div>
    </section>
    <section class="edit">
      <div class="row">
        <label>유닛 <select id="unit"></select></label>
        <label>그림 방향 <select id="facing"><option value="right">오른쪽을 봄</option><option value="left">왼쪽을 봄</option></select></label>
      </div>
      <div class="row muzzle">
        <b title="총구·빔·탄이 나오는 자리. 유닛 그림 칸 크기에 대한 비율입니다">발사 지점</b>
        <label title="몸 가운데에서 상대 쪽으로 얼마나(+). 뒤쪽은 −">앞으로 <input id="mx" type="number" step="0.01" min="${MUZZLE_RANGE.x[0]}" max="${MUZZLE_RANGE.x[1]}" /></label>
        <label title="발밑에서 얼마나 위로. 몸 가운데는 0.45">높이 <input id="my" type="number" step="0.01" min="${MUZZLE_RANGE.y[0]}" max="${MUZZLE_RANGE.y[1]}" /></label>
        <label class="check" title="켜면 이 무기만 따로 정합니다. 끄면 이 유닛의 모든 무기가 같은 발사 지점을 씁니다"><input type="checkbox" id="mw" /> 이 무기만 다르게</label>
        <button id="mpick" title="미리보기 위의 십자 표시를 끌어서 정합니다">◎ 미리보기에서 찍기</button>
        <button id="mdef" title="기본 위치(앞 0.32 · 높이 0.45)로">기본값</button>
      </div>
      <div class="row">
        <label>무기 <select id="weapon"></select></label>
        <button id="reset" title="이 무기의 직접 만든 연출을 지우고 기본 연출로 되돌립니다">기본 연출로 되돌리기</button>
      </div>
      <p id="status" class="note"></p>
      <nav id="crumb" class="crumb" hidden></nav>
      <div id="selbar" class="selbar" hidden>
        <span id="selCount"></span>
        <button id="group" class="primary">▣ 시퀀스로 묶기</button>
        <button id="selNone">선택 해제</button>
      </div>
      <ol id="steps"></ol>
      <div class="addbar">
        <div class="row add">
          <select id="part"></select>
          <button id="add" class="primary">＋ 부품 추가</button>
        </div>
        <p id="partDesc" class="note"></p>
      </div>
    </section>
  </main>`;

const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const options = (items: [string, string][], sel: string, disabled?: string) =>
  items.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}${v === disabled ? ' disabled' : ''}>${l}</option>`).join('');

const unitSel = $<HTMLSelectElement>('#unit');
const facingSel = $<HTMLSelectElement>('#facing');
const weaponSel = $<HTMLSelectElement>('#weapon');
const stepsEl = $<HTMLOListElement>('#steps');
const partSel = $<HTMLSelectElement>('#part');
const addbar = $('.addbar');
// 카드가 화면에 들어오도록 넘길 때 아래 추가 줄에 가려지지 않게, 줄 높이만큼 비워 둔다
new ResizeObserver(() => root.style.setProperty('--addbar-h', `${Math.ceil(addbar.getBoundingClientRect().height) + 12}px`)).observe(addbar);
const reactionSel = $<HTMLSelectElement>('#reaction');
const foeSel = $<HTMLSelectElement>('#foe');
const placeSel = $<HTMLSelectElement>('#place');
const fromSel = $<HTMLSelectElement>('#from');
const autoChk = $<HTMLInputElement>('#auto');
const loopChk = $<HTMLInputElement>('#loop');
const splitChk = $<HTMLInputElement>('#split');
const speedSel = $<HTMLSelectElement>('#speed');

function savePrefs() {
  prefs.loop = loopChk.checked;
  prefs.split = splitChk.checked;
  prefs.auto = autoChk.checked;
  prefs.speed = Number(speedSel.value);
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 저장은 편의일 뿐
  }
}

// ---- 재생 중 표시 ----

let markAt = 0;
let markTimers: number[] = [];

/** 지금 재생 중인 부품을 하얗게 표시한다(흐름 띠와 오른쪽 카드 둘 다). null 이면 모두 끈다 */
function applyMark(i: number | null) {
  for (const list of [$('#flow'), stepsEl]) {
    [...list.children].forEach((el, j) => el.classList.toggle('playing', j === i));
  }
}

/** 표시가 너무 빨리 지나가지 않게, 앞 표시가 MIN_MARK_MS 동안 보인 뒤에 바꾼다 */
function markPlaying(i: number | null) {
  const now = performance.now();
  const at = Math.max(now, markAt + MIN_MARK_MS);
  markAt = at;
  if (at <= now) applyMark(i);
  else markTimers.push(window.setTimeout(() => applyMark(i), at - now));
}

function resetMarks() {
  markTimers.forEach((t) => clearTimeout(t));
  markTimers = [];
  markAt = 0;
  applyMark(null);
}

/** 상대 고르기: 지금 유닛(자기 자신)은 고를 수 없다 */
function paintFoe() {
  foeSel.innerHTML = options(
    ROSTER.map((r) => [r.unit.id, r.unit.name]),
    state.foe,
    state.unit,
  );
}

unitSel.innerHTML = options(ROSTER.map((r) => [r.unit.id, r.unit.name]), state.unit);
paintFoe();
reactionSel.innerHTML = options(REACTIONS.map((r) => [r.key, r.label]), state.reaction);
placeSel.innerHTML = options(PLACES, state.place);
fromSel.value = state.from;

// 부품 고르기: 묶음별로
const groups = new Map<PartGroup, string[]>();
for (const id of PART_IDS) {
  const g = (PARTS[id] as PartDef).group;
  groups.set(g, [...(groups.get(g) ?? []), `<option value="${id}" style="color:${(PARTS[id] as PartDef).tint}">● ${PARTS[id].label}</option>`]);
}
partSel.innerHTML = PART_GROUPS.filter((g) => groups.has(g))
  .map((g) => `<optgroup label="${g}">${groups.get(g)!.join('')}</optgroup>`)
  .join('');
const paintPartDesc = () => ($('#partDesc').textContent = isPart(partSel.value) ? PARTS[partSel.value].desc : '');
partSel.addEventListener('change', paintPartDesc);
paintPartDesc();

function paintWeapons() {
  weaponSel.innerHTML = options(
    unit().unit.weapons.map((w, i) => [String(i), `${w.name}${data[state.unit]?.weapons?.[w.name] ? ' (직접 만듦)' : ''}`]),
    String(state.weapon),
  );
}

function paintUndo() {
  $<HTMLButtonElement>('#undo').disabled = !undoStack.length;
  $<HTMLButtonElement>('#redo').disabled = !redoStack.length;
}

function paintHeader() {
  $('#dirty').textContent = notice || (dirty ? '저장하지 않은 변경이 있습니다' : '');
  $('#status').textContent = custom()
    ? `${weapon().name}: 직접 만든 연출`
    : `${weapon().name}: 기본 연출(무기 종류로 정해짐). 고치면 이 무기만의 연출이 됩니다.`;
  facingSel.value = facingOf(data, state.unit);
  paintMuzzle();
  paintUndo();
}

/** 숫자 칸: 칸의 범위로 자르고, 간격(step)이 정수면 정수로 */
function fitNumber(f: Extract<Field, { type: 'number' }>, n: number) {
  let v = f.step !== undefined && Number.isInteger(f.step) ? Math.round(n) : n;
  if (f.min !== undefined) v = Math.max(f.min, v);
  if (f.max !== undefined) v = Math.min(f.max, v);
  return v;
}

/** 카드(li)가 지금 몇 번째인지 */
const indexOf = (el: Element) => [...stepsEl.children].indexOf(el.closest('li')!);

function fieldInput(step: FxStep, f: Field): HTMLElement {
  if (f.type === 'path') {
    const wrap = document.createElement('div');
    wrap.className = 'field path';
    const partId = step.part;
    const d = withDefaults(step);
    const ease = (k: string, fb: string) => EASES[String(d[k] ?? fb)] ?? EASES.linear;
    const defaultAt = (k: number) => {
      if (REL_PATH_PARTS.has(partId)) {
        // 돌진·뛰어들기·화면 밖으로·복귀: 이 부품이 시작될 때의 실제 자리로 기본 움직임을 비율로 그린다
        const pose = stepPose(0, flatIndexOf(indexOf(wrap)));
        return relDefaultAt(partId, d, pose, state.from === 'L' ? 1 : -1, k);
      }
      const n = (key: string) => Number(d[key] ?? 0);
      switch (partId) {
        case 'move': {
          const e = ease('ease', 'out')(k);
          return { x: n('dx') * e, y: n('dy') * e };
        }
        case 'hop':
          return { x: n('dx') * k, y: n('height') * 4 * k * (1 - k) };
        case 'enter': {
          const e = EASES.out(k);
          return { x: 300 * n('dist') * e, y: n('height') * 4 * k * (1 - k) };
        }
        case 'dash': {
          const e = ease('ease', 'in')(k);
          return { x: 220 * n('dist') * e, y: 0 };
        }
        case 'exit': {
          const e = ease('ease', 'in')(k);
          const way = String(d.way ?? 'forward');
          return way === 'up' ? { x: 0, y: 260 * e } : { x: (way === 'back' ? -1 : 1) * 320 * e, y: 0 };
        }
        case 'back':
          return { x: -120 * EASES.out(k), y: 0 };
        case 'cutin': {
          // 화면 기준: 오른쪽이 +. 기본은 들어온 쪽에서 머물다 반대쪽으로 나간다
          const inK = Math.min(1, k / 0.2);
          const outK = Math.max(0, (k - 0.85) / 0.15);
          const dir = state.from === 'L' ? 1 : -1;
          return { x: (1 - EASES.out(inK)) * W * dir * -1 + EASES.in(outK) * W * dir, y: 0 };
        }
        default:
          return { x: 100 * k, y: 0 };
      }
    };
    const dir = state.from === 'L' ? 1 : -1;
    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    const poseNow = () => stepPose(0, flatIndexOf(indexOf(wrap)));
    // 처음 켤 때: 기본 움직임을 최소한의 점과 곡선으로
    const defaultPath = (): MotionPath => {
      const n = (key: string) => Number(d[key] ?? 0);
      const eName = String(d.ease ?? '');
      const sp = (e: string): Pick<MotionPath, 'speed' | 'speedCurves'> => {
        if (e === 'in') return { speed: [{ t: 0, v: 0 }, { t: 1, v: 1 }], speedCurves: [{ t: 0.5, v: 0 }] };
        if (e === 'out') return { speed: [{ t: 0, v: 0 }, { t: 1, v: 1 }], speedCurves: [{ t: 0.5, v: 1 }] };
        if (e === 'inOut') return { speed: [{ t: 0, v: 0 }, { t: 0.5, v: 0.5 }, { t: 1, v: 1 }], speedCurves: [{ t: 0.25, v: 0 }, { t: 0.75, v: 1 }] };
        return { speed: [] };
      };
      const line = (ex: number, ey: number, e: string): MotionPath => ({ pts: [{ x: 0, y: 0 }, { x: r3(ex), y: r3(ey) }], ...sp(e) });
      switch (partId) {
        case 'move':
          return line(n('dx'), n('dy'), eName || 'out');
        case 'hop': {
          // 시작·끝 두 점과 곡선 하나(꼭대기 높이 = 높이)
          const dx = n('dx');
          return { pts: [{ x: 0, y: 0 }, { x: dx, y: 0 }], speed: [], curves: [{ x: r3(dx / 2), y: r3(2 * n('height')) }] };
        }
        case 'dash':
        case 'exit':
        case 'back':
        case 'enter': {
          const pose = poseNow();
          const b = pose ? { ...pose, dir } : null;
          let ex = 1;
          let ey = 0;
          let L = 1;
          if (b) {
            const e = relEnd(partId, d, b);
            L = relLen(partId, d, b);
            ex = e.x / L;
            ey = e.y / L;
          } else {
            const e = defaultAt(1);
            ex = e.x;
            ey = e.y;
          }
          if (partId === 'enter') {
            const hgt = n('height');
            // 가로는 빠르게 시작해 느려지고(out), 높이는 포물선: 곡선의 꼭대기가 높이에 맞게
            return { pts: [{ x: 0, y: 0 }, { x: r3(ex), y: r3(ey) }], curves: [{ x: r3(ex), y: r3((2 * hgt) / L) }], speed: [] };
          }
          if (partId === 'back') return line(ex, ey, 'out');
          return line(ex, ey, eName || 'in');
        }
        case 'cutin': {
          // 들어옴 → 머묾 시작 → 머묾 끝 → 나감. 들어온 쪽에서 머물다 반대쪽으로 나간다
          const a = -W * dir;
          const z = W * dir;
          return {
            pts: [{ x: a, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: z, y: 0 }],
            speed: [{ t: 0, v: 0 }, { t: 0.2, v: 1 / 3 }, { t: 0.85, v: 2 / 3 }, { t: 1, v: 1 }],
            speedCurves: [{ t: 0.1, v: 1 / 3 }, null, { t: 0.925, v: 2 / 3 }],
          };
        }
        default:
          return { pts: [{ x: 0, y: 0 }, defaultAt(1)], speed: [] };
      }
    };
    // 보이는 전투 화면 네모와 시작 자리(그래프 좌표)
    const frame = () => {
      if (partId === 'cutin') return { x0: -W / 2, x1: W / 2, y0: -H / 2, y1: H / 2, sx: -W * dir, sy: 0 };
      const pose = poseNow();
      if (!pose) return null;
      let ax = pose.ax;
      let ay = pose.ay;
      if (partId === 'enter') {
        ax = pose.camX - dir * (W / 2 + 60);
        ay = pose.dy;
      }
      let k = 1;
      if (REL_PATH_PARTS.has(partId)) k = 1 / relLen(partId, d, { ...pose, dir });
      const left = pose.camX - W / 2;
      const right = pose.camX + W / 2;
      const fa = (left - ax) * dir * k;
      const fb = (right - ax) * dir * k;
      return { x0: Math.min(fa, fb), x1: Math.max(fa, fb), y0: -(H - ay) * k, y1: ay * k, sx: 0, sy: 0 };
    };
    let before: string | null = null;
    const ed = pathEditor({
      value: String(step[f.key] ?? ''),
      defaultAt,
      defaultPath,
      frame,
      axisX: partId === 'cutin' ? '오른쪽(+)' : undefined,
      onChange: (val, commit) => {
        const steps = editList();
        const i = indexOf(wrap);
        const target = steps[i];
        if (!target || isSeq(target)) return;
        if ((target[f.key] ?? '') === val) {
          // 끄는 동안 이미 반영된 값이면, 손을 뗄 때 되돌리기 기록만 남긴다
          if (commit && before !== null) {
            record(before);
            before = null;
            changed(false, flatIndexOf(i) - REPLAY_LEAD);
          }
          return;
        }
        if (before === null) before = snap();
        target[f.key] = val;
        if (commit) {
          record(before);
          before = null;
          changed(false, flatIndexOf(i) - REPLAY_LEAD);
        } else changed(false, flatIndexOf(i) - REPLAY_LEAD, true);
      },
    });
    wrap.append(ed);
    return wrap;
  }
  const label = document.createElement('label');
  label.className = `field ${f.type}`;
  label.title = f.hint ?? '';
  const v = step[f.key] ?? f.default;
  let input: HTMLInputElement | HTMLSelectElement;
  if (f.type === 'select') {
    input = document.createElement('select');
    input.innerHTML = options(f.options, String(v));
  } else {
    input = document.createElement('input');
    if (f.type === 'number') {
      input.type = 'number';
      if (f.min !== undefined) input.min = String(f.min);
      if (f.max !== undefined) input.max = String(f.max);
      if (f.step !== undefined) input.step = String(f.step);
      input.value = String(v);
    } else if (f.type === 'bool') {
      input.type = 'checkbox';
      input.checked = v === true;
    } else {
      input.type = f.type === 'color' ? 'color' : 'text';
      input.value = String(v);
    }
  }
  /** 데이터에 들어 있는 지금 값 */
  const current = () => {
    const it = viewList()[indexOf(label)];
    return (it && !isSeq(it) ? it[f.key] : undefined) ?? f.default;
  };
  /** 입력칸의 값. 비었거나 숫자가 아니면 null(데이터는 그대로 둔다) */
  const read = (): FxStep[string] | null => {
    if (f.type === 'number') {
      const raw = (input as HTMLInputElement).value.trim();
      if (raw === '') return null;
      const n = Number(raw);
      return Number.isFinite(n) ? fitNumber(f, n) : null;
    }
    if (f.type === 'bool') return (input as HTMLInputElement).checked;
    return input.value;
  };
  // 글자·숫자·색 칸은 한 번 들어가 고치는 동안을 되돌리기 한 번으로 묶는다(들어갈 때의 모양을 떠 둔다)
  const typed = f.type === 'number' || f.type === 'text' || f.type === 'color';
  let before: string | null = null;
  let recorded = false;
  input.addEventListener('focus', () => {
    before = snap();
    recorded = false;
  });
  input.addEventListener('blur', () => {
    before = null;
    recorded = false;
  });
  input.addEventListener(f.type === 'bool' || f.type === 'select' ? 'change' : 'input', () => {
    const val = read();
    // 값이 실제로 바뀔 때만 데이터를 고친다(같은 값이면 기본 연출이 복사되지도, 변경 표시가 뜨지도 않는다)
    if (val === null || val === current()) return;
    if (!typed) record();
    else if (!recorded && !scrubQuiet) {
      // 끌어서 조절하는 동안은 기록하지 않는다(손을 뗄 때 끌기 하나에 한 번만 기록)
      record(before ?? snap());
      recorded = true;
    }
    // 기본 연출을 보고 있었다면 이 순간 이 무기만의 연출로 복사된다
    const steps = editList();
    const i = indexOf(label);
    const target = steps[i];
    if (!target || isSeq(target)) return;
    target[f.key] = val;
    // 끌어서 조절하는 동안은 조용히 반영하고, 손을 뗄 때 한 번만 다시 재생한다
    changed(false, flatIndexOf(i) - REPLAY_LEAD, scrubQuiet);
  });
  if (f.type === 'number') {
    // 다 고친 뒤(엔터·칸 나감)에는 칸에 실제로 들어간 값(잘린 값, 비웠으면 이전 값)을 보인다
    input.addEventListener('change', () => {
      (input as HTMLInputElement).value = String(current());
    });
  }
  label.append(f.label, input);
  return label;
}

const SEQ_TINT = '#9fd3ff';
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** 시퀀스 카드의 요약: 부품 수 */
const seqSummary = (s: { steps: FxItem[] }) => '부품 ' + countLeaves(s.steps) + '개';

/** 미리보기 아래의 흐름 띠: 부품 색으로 순서를 한눈에 보인다. 시퀀스는 칩 하나 */
function paintFlow() {
  const flow = $<HTMLOListElement>('#flow');
  flow.innerHTML = '';
  fixViewPath();
  viewList().forEach((step, i) => {
    const chip = document.createElement('li');
    if (isSeq(step)) {
      chip.style.setProperty('--tint', SEQ_TINT);
      chip.classList.add('seqchip');
      chip.innerHTML = '<i class="arrow up">▼</i>▣ ' + esc(step.seq) + '<i class="arrow down">▲</i>';
    } else {
      const def = isPart(step.part) ? (PARTS[step.part] as PartDef) : null;
      chip.style.setProperty('--tint', def?.tint ?? '#ff4d4d');
      chip.innerHTML = '<i class="arrow up">▼</i>' + esc(def?.label ?? step.part) + '<i class="arrow down">▲</i>';
    }
    chip.addEventListener('click', () => {
      stepsEl.children[i]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      play({ from: flatIndexOf(i) });
    });
    flow.appendChild(chip);
  });
}

/** 시퀀스 위치를 보여 주는 길잡이: 전체 › 시퀀스 1 › … */
function paintCrumb() {
  const el = $('#crumb');
  fixViewPath();
  if (!viewPath.length) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  let html = '<button data-depth="0">전체</button>';
  let list = shownSteps();
  viewPath.forEach((idx, d) => {
    const it = list[idx];
    const name = it && isSeq(it) ? it.seq : '?';
    html += '<span>›</span>' + (d === viewPath.length - 1 ? '<b>' + esc(name) + '</b>' : '<button data-depth="' + (d + 1) + '">' + esc(name) + '</button>');
    if (it && isSeq(it)) list = it.steps;
  });
  html += '<button class="up" data-depth="' + (viewPath.length - 1) + '">↑ 나가기</button>';
  el.innerHTML = html;
  el.querySelectorAll<HTMLButtonElement>('button[data-depth]').forEach((b) =>
    b.addEventListener('click', () => {
      viewPath = viewPath.slice(0, Number(b.dataset.depth));
      selected.clear();
      paintAll();
    }),
  );
}

function paintSelBar() {
  const bar = $('#selbar');
  const n = selected.size;
  bar.hidden = n === 0;
  $('#selCount').textContent = n + '개 선택';
}

function paintSteps() {
  paintFlow();
  paintCrumb();
  stepsEl.innerHTML = '';
  fixViewPath();
  const list = viewList();
  for (const k of [...selected]) if (k >= list.length) selected.delete(k);
  list.forEach((step, i) => {
    const li = document.createElement('li');
    li.className = 'step';
    const seq = isSeq(step);
    const def = !seq && isPart(step.part) ? (PARTS[step.part] as PartDef) : null;
    li.style.setProperty('--tint', seq ? SEQ_TINT : (def?.tint ?? '#ff4d4d'));
    if (seq) li.classList.add('seq');
    if (selected.has(i)) li.classList.add('selected');
    const title = seq ? '▣ ' + esc(step.seq) : def ? def.label : '알 수 없는 부품(' + esc(step.part) + ')';
    const canSplitHere = !seq && canSplit(step);
    li.innerHTML = '<div class="head">'
      + '<span class="grip" title="끌어서 순서 바꾸기 (터치는 꾹 누른 뒤 끌기)">⠿</span>'
      + '<label class="pick" title="시퀀스로 묶을 부품 고르기"><input type="checkbox" data-act="pick"' + (selected.has(i) ? ' checked' : '') + ' /></label>'
      + '<b>' + (i + 1) + '. ' + title + '</b>'
      + '<span class="grp">' + (seq ? '시퀀스 · ' + seqSummary(step) : def ? def.group : '') + '</span>'
      + (canSplitHere ? '<button data-act="split" title="이 부품을 더 작은 부품들로 나누고 시퀀스로 묶습니다">나누기</button>' : '')
      + (seq ? '<button data-act="enter" title="시퀀스 안의 부품을 봅니다">들어가기</button><button data-act="ungroup" title="시퀀스를 풀어 안의 부품을 이 자리에 늘어놓습니다">풀기</button>' : '')
      + '<button data-act="dup" title="복제">복제</button>'
      + '<button data-act="del" title="삭제">삭제</button>'
      + '</div>';
    const fields = document.createElement('div');
    fields.className = 'fields';
    if (seq) {
      const label = document.createElement('label');
      label.className = 'field text';
      label.append('이름');
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 60;
      input.value = step.seq;
      let before: string | null = null;
      let recorded = false;
      input.addEventListener('focus', () => {
        before = snap();
        recorded = false;
      });
      input.addEventListener('input', () => {
        const target = editList()[i];
        if (!target || !isSeq(target) || target.seq === input.value) return;
        if (!recorded) {
          record(before ?? snap());
          recorded = true;
        }
        target.seq = input.value;
        changed(false, 0, true);
        paintFlow();
        paintCrumb();
        const b = li.querySelector('b');
        if (b) b.textContent = i + 1 + '. ▣ ' + input.value;
      });
      label.append(input);
      fields.appendChild(label);
      const sum = document.createElement('span');
      sum.className = 'seqsum';
      const names = flattenItems(step.steps).map((s) => (isPart(s.part) ? PARTS[s.part].label : s.part));
      sum.textContent = names.length ? names.join(' · ') : '(비어 있음)';
      fields.appendChild(sum);
      li.addEventListener('dblclick', (e) => {
        if ((e.target as HTMLElement).closest('input,button,label,.grip')) return;
        enterSeq(i);
      });
    } else {
      for (const f of def?.fields ?? []) fields.appendChild(fieldInput(step, f));
    }
    li.appendChild(fields);
    li.querySelector<HTMLInputElement>('input[data-act="pick"]')!.addEventListener('change', (e) => {
      if ((e.target as HTMLInputElement).checked) selected.add(i);
      else selected.delete(i);
      li.classList.toggle('selected', selected.has(i));
      paintSelBar();
    });
    li.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'enter') {
          enterSeq(i);
          return;
        }
        record();
        const steps = editList();
        // 고친 부품이 가게 된 자리(바로 재생은 그 앞부터)
        let at = i;
        if (act === 'dup') {
          steps.splice(i + 1, 0, structuredClone(steps[i]));
          at = i + 1;
        } else if (act === 'split') {
          const it = steps[i];
          const sq = it && !isSeq(it) ? splitToSequence(it, isPart(it.part) ? PARTS[it.part].label : it.part) : null;
          if (sq) steps[i] = sq;
        } else if (act === 'ungroup') {
          const it = steps[i];
          if (it && isSeq(it)) steps.splice(i, 1, ...it.steps);
        } else steps.splice(i, 1);
        selected.clear();
        changed(true, flatIndexOf(Math.min(at, Math.max(0, editList().length - 1))) - REPLAY_LEAD);
      }),
    );
    stepsEl.appendChild(li);
  });
  paintSelBar();
}

function enterSeq(i: number) {
  const it = viewList()[i];
  if (!it || !isSeq(it)) return;
  viewPath = [...viewPath, i];
  selected.clear();
  paintAll();
  window.scrollTo({ top: 0 });
}

/** 고른 카드들을 시퀀스 하나로 묶는다. 떨어져 있으면 가장 앞의 자리에 순서대로 모은다 */
function groupSelected() {
  const idx = [...selected].sort((a, b) => a - b);
  if (!idx.length) return;
  record();
  const steps = editList();
  const items = idx.map((i) => steps[i]);
  const at = idx[0];
  for (const i of [...idx].reverse()) steps.splice(i, 1);
  let n = 1;
  const names = new Set<string>();
  const walk = (l: FxItem[]) => l.forEach((x) => {
    if (isSeq(x)) {
      names.add(x.seq);
      walk(x.steps);
    }
  });
  walk(shownSteps());
  while (names.has('시퀀스 ' + n)) n++;
  steps.splice(at, 0, { seq: '시퀀스 ' + n, steps: items });
  selected.clear();
  changed(true, flatIndexOf(at) - REPLAY_LEAD);
}

function paintAll() {
  paintWeapons();
  paintHeader();
  paintSteps();
  saveHash();
}

/**
 * 데이터가 바뀌었다. 목록 모양이 바뀐 경우에만 다시 그린다(입력 중인 칸이 사라지지 않게).
 * from: 바로 재생할 때 이 부품부터(앞은 빨리 감기)
 */
function changed(relist: boolean, from = 0, quiet = false) {
  dirty = JSON.stringify(cleaned()) !== savedJson;
  notice = '';
  if (relist) paintAll();
  else {
    paintWeapons();
    paintHeader();
  }
  // 발사 지점을 찍는 중에는 고칠 때마다 다시 재생하지 않는다(quiet). 그 밖의 변경은 첫 장면에서 멈춘 채로 다시 보여 준다
  if (quiet) return;
  if (autoChk.checked || pick) schedulePlay(from);
}

// ---- 발사 지점 ----

/** 미리보기에서 십자 표시를 끌어 정하는 중 */
let pick = false;
/** 지금 화면이 첫 장면에서 멈춰 있다(이때만 십자 표시가 맞는 자리에 있다) */
let atStart = false;

const mxIn = $<HTMLInputElement>('#mx');
const myIn = $<HTMLInputElement>('#my');
const mwChk = $<HTMLInputElement>('#mw');
const pickBtn = $<HTMLButtonElement>('#mpick');

const clampMz = (k: 'x' | 'y', v: number) => Math.round(Math.min(MUZZLE_RANGE[k][1], Math.max(MUZZLE_RANGE[k][0], v)) * 100) / 100;
const hasWeaponMuzzle = () => !!data[state.unit]?.weaponMuzzle?.[weapon().name];
const curMuzzle = (): Muzzle => weaponMuzzleOf(data, state.unit, weapon().name) ?? muzzleOf(data, state.unit);

/** 지금 고르고 있는 곳(무기만 다르게가 켜져 있으면 이 무기, 아니면 유닛)에 쓴다 */
function writeMuzzle(m: Muzzle) {
  const u = (data[state.unit] ??= {});
  const v = { x: clampMz('x', m.x), y: clampMz('y', m.y) };
  if (hasWeaponMuzzle()) u.weaponMuzzle![weapon().name] = v;
  else u.muzzle = v;
}

function paintMuzzle() {
  const m = curMuzzle();
  // 입력 중인 칸은 건드리지 않는다
  if (document.activeElement !== mxIn) mxIn.value = String(m.x);
  if (document.activeElement !== myIn) myIn.value = String(m.y);
  mwChk.checked = hasWeaponMuzzle();
  pickBtn.classList.toggle('on', pick);
  pickBtn.textContent = pick ? '◎ 찍는 중 (끄기)' : '◎ 미리보기에서 찍기';
  placeMarker();
}

/** 미리보기 위의 십자 표시를 만들고 제자리에 둔다. 찍는 중이고 첫 장면에서 멈춰 있을 때만 보인다 */
function placeMarker() {
  const main = stageEl.querySelector<HTMLElement>('.fx-views .main');
  let layer = main?.querySelector<HTMLElement>('.muzzle-layer') ?? null;
  const a = pick && paused && atStart ? handle?.anchor() ?? null : null;
  if (!main || !a) {
    layer?.remove();
    return;
  }
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'muzzle-layer';
    layer.innerHTML = '<div class="muzzle-mark"><i></i><span>발사 지점</span></div>';
    // 화면을 누르면 연출을 건너뛰는 동작이 있으므로, 이 층에서 끊는다
    layer.addEventListener('click', (e) => e.stopPropagation());
    layer.addEventListener('pointerdown', onMarkerDown);
    main.appendChild(layer);
  }
  const m = curMuzzle();
  const mark = layer.firstElementChild as HTMLElement;
  mark.style.left = `${((a.x + a.dir * a.fig * m.x) / W) * 100}%`;
  mark.style.top = `${((a.y - a.fig * m.y) / H) * 100}%`;
}

let markerDrag: { id: number; before: string; moved: boolean } | null = null;

function moveMarkerTo(e: PointerEvent, layer: HTMLElement) {
  const a = handle?.anchor();
  if (!a) return;
  const r = layer.getBoundingClientRect();
  const lx = ((e.clientX - r.left) / r.width) * W;
  const ly = ((e.clientY - r.top) / r.height) * H;
  const next = { x: (lx - a.x) * a.dir / a.fig, y: (a.y - ly) / a.fig };
  const cur = curMuzzle();
  const v = { x: clampMz('x', next.x), y: clampMz('y', next.y) };
  if (v.x === cur.x && v.y === cur.y) return;
  writeMuzzle(v);
  if (markerDrag) markerDrag.moved = true;
  paintMuzzle();
}

function onMarkerDown(e: PointerEvent) {
  const layer = e.currentTarget as HTMLElement;
  if (markerDrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  markerDrag = { id: e.pointerId, before: snap(), moved: false };
  layer.setPointerCapture(e.pointerId);
  layer.classList.add('dragging');
  moveMarkerTo(e, layer);
  const move = (ev: PointerEvent) => ev.pointerId === markerDrag?.id && moveMarkerTo(ev, layer);
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== markerDrag?.id) return;
    const d = markerDrag;
    markerDrag = null;
    layer.classList.remove('dragging');
    layer.removeEventListener('pointermove', move);
    layer.removeEventListener('pointerup', end);
    layer.removeEventListener('pointercancel', end);
    if (d.moved) {
      record(d.before);
      changed(false, 0, true);
    }
  };
  layer.addEventListener('pointermove', move);
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);
}

function setPick(on: boolean) {
  pick = on;
  if (on) play({ paused: true });
  else placeMarker();
  paintMuzzle();
}

// ---- 미리보기 크기: 미리보기 + 흐름 띠 + 재생 단추가 한 화면에 들어가게 ----

const stageEl = $('#stage');
const viewEl = $('.view');
const narrow = window.matchMedia('(max-width: 900px)');
/** 미리보기가 이보다 작아지지는 않게(아주 낮은 창) */
const MIN_SCENE_W = 300;

function fitPreview() {
  const scene = stageEl.querySelector<HTMLElement>('.fx-scene');
  const views = scene?.querySelector<HTMLElement>('.fx-views');
  // 다시 재생하느라 높이를 잡아 둔 동안에는 재지 않는다
  if (!scene || !views || stageEl.style.minHeight) return;
  if (narrow.matches) {
    root.style.removeProperty('--scene-max');
    return;
  }
  const header = root.querySelector('header')!.getBoundingClientRect().height;
  const main = getComputedStyle($('main'));
  const avail = window.innerHeight - header - parseFloat(main.paddingTop) - parseFloat(main.paddingBottom);
  const sceneW = scene.getBoundingClientRect().width;
  const viewsH = views.getBoundingClientRect().height;
  if (!sceneW || !viewsH) return;
  // 캔버스 부분만 폭에 비례하고 나머지(정보창·흐름 띠·단추)는 그대로다
  const rest = viewEl.getBoundingClientRect().height - viewsH;
  const target = Math.max(MIN_SCENE_W, Math.floor(((avail - rest) * sceneW) / viewsH));
  const cur = parseFloat(root.style.getPropertyValue('--scene-max'));
  if (!(Math.abs(cur - target) <= 1)) root.style.setProperty('--scene-max', `${target}px`);
}

let fitFrame = 0;
const scheduleFit = () => {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(fitPreview);
};
new ResizeObserver(scheduleFit).observe(viewEl);
window.addEventListener('resize', scheduleFit);
narrow.addEventListener('change', scheduleFit);

// ---- 재생 ----

let handle: BattleHandle | null = null;
let timer = 0;
let playGen = 0;

const actorOf = (r: RosterEntry): ActorSetup => ({
  name: r.unit.name,
  image: `${import.meta.env.BASE_URL}units/${r.unit.id}.png`,
  portrait: `${import.meta.env.BASE_URL}portraits/${r.pilot.id}.png`,
  unitId: r.unit.id,
  facing: facingOf(data, r.unit.id),
  muzzle: muzzleOf(data, r.unit.id),
  air: r.unit.moveClass === 'air',
  hp: r.unit.hp,
  maxHp: r.unit.hp,
  en: r.unit.en,
  maxEn: r.unit.en,
});

let loopTimer = 0;
let paused = false;

function paintPause() {
  $('#pause').textContent = paused ? '▶ 계속' : '⏸ 일시 정지';
}

/** from: 이 부품부터 재생(앞은 빨리 감기). paused: 첫 장면에서 멈춘 채로 둔다(정지) */
function play(opts: { from?: number; paused?: boolean } = {}) {
  // 발사 지점을 찍는 중에는 늘 첫 장면에서 멈춘 채로 보여 준다
  if (pick) opts = { paused: true };
  clearTimeout(loopTimer);
  clearTimeout(timer);
  handle?.stop();
  const gen = ++playGen;
  resetMarks();
  paused = !!opts.paused;
  atStart = paused;
  paintPause();
  // 새 화면이 뜰 때까지 지금 높이를 잡아 둔다(잠깐 줄어들어 스크롤이 위로 튀지 않게)
  const keep = stageEl.offsetHeight;
  if (keep) stageEl.style.minHeight = `${keep}px`;
  stageEl.innerHTML = '';
  const host = document.createElement('div');
  stageEl.appendChild(host);
  const release = new MutationObserver(() => {
    if (!host.firstChild) return;
    release.disconnect();
    requestAnimationFrame(() => {
      if (gen !== playGen) return;
      stageEl.style.minHeight = '';
      scheduleFit();
      placeMarker();
    });
  });
  release.observe(host, { childList: true });
  const atk = actorOf(unit());
  const def = actorOf(entryOf(state.foe));
  const w = weapon();
  const steps = flatSteps();
  const opt = REACTIONS.find((r) => r.key === state.reaction) ?? REACTIONS[0];
  const reaction = opt.make(Math.round(def.maxHp * 0.3), def.hp);
  const atkSide = state.from;
  const left = atkSide === 'L' ? atk : def;
  const right = atkSide === 'L' ? def : atk;
  const enAfter = { L: left.en, R: right.en };
  enAfter[atkSide] = Math.max(0, atk.en - w.enCost);
  const from = Math.max(0, Math.min(steps.length - 1, Math.floor(opts.from ?? 0)));
  handle = playBattle(host, {
    left,
    right,
    place: state.place,
    preview: true,
    strikes: [{ from: atkSide, weapon: w.name, steps, reaction, muzzle: weaponMuzzleOf(data, state.unit, w.name) }],
    enAfter,
    split: splitChk.checked,
    speed: Number(speedSel.value),
    onStep: (strike, i) => {
      if (gen !== playGen) return;
      // 연출이 끝났으면(건너뛰기 포함) 밀려 있는 표시를 버리고 바로 끈다
      if (strike < 0) resetMarks();
      else markPlaying(i === null ? null : cardIndexOfFlat(i));
      if (i === null) repaintPathEditors();
    },
    startAt: { strike: 0, step: from },
    paused,
    // 끝나도 마지막 장면을 남겨 미리보기 크기가 줄지 않게 한다
    keep: true,
  });
  const mine = handle;
  void mine.done.then(() => {
    // 끝날 때까지 다른 재생이 시작되지 않았고 연속 재생이 켜져 있을 때만 다시 재생한다(기다리는 사이 꺼도 멈춘다)
    if (handle !== mine || !loopChk.checked) return;
    loopTimer = window.setTimeout(() => {
      if (handle === mine && loopChk.checked) play();
    }, LOOP_GAP_MS);
  });
}

function schedulePlay(from = 0) {
  clearTimeout(timer);
  timer = window.setTimeout(() => play({ from }), 500);
}

// ---- 끌어 옮기기(마우스·터치 공통, Pointer Events): 카드 왼쪽 손잡이(⠿)를 끌어 순서를 바꾼다 ----

/** 마우스는 이만큼 움직여야 끌기로 본다(살짝 눌러도 끌기로 오해하지 않게) */
const DRAG_START_PX = 4;
/** 터치는 손잡이를 누르고 이 시간 동안 가만히 있어야 끌기가 시작된다(그 전에 움직이면 화면 넘기기로 본다) */
const TOUCH_HOLD_MS = 180;
/** 창 위아래 이 거리 안에 포인터가 오면 화면이 따라 넘어간다 */
const AUTO_SCROLL_EDGE = 70;
const AUTO_SCROLL_MAX = 18;

interface Drag {
  pointerId: number;
  grip: HTMLElement;
  card: HTMLElement;
  from: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  active: boolean;
  holdTimer: number;
  raf: number;
  /** 놓을 자리(0 = 맨 앞, n = 맨 뒤) */
  slot: number;
  line: HTMLElement;
}

let drag: Drag | null = null;

function startDrag(d: Drag) {
  if (d.active) return;
  d.active = true;
  clearTimeout(d.holdTimer);
  d.card.classList.add('dragging');
  document.body.classList.add('fx-dragging');
  d.line = document.createElement('div');
  d.line.className = 'drop-line';
  document.body.appendChild(d.line);
  try {
    d.grip.setPointerCapture(d.pointerId);
  } catch {
    // 이미 손을 뗐으면 곧 pointerup 이 온다
  }
  const tick = () => {
    if (!drag?.active) return;
    autoScroll(drag.y);
    updateSlot(drag);
    drag.raf = requestAnimationFrame(tick);
  };
  d.raf = requestAnimationFrame(tick);
}

function autoScroll(y: number) {
  // 화면 아래에 붙은 '부품 추가' 줄은 카드를 가리므로, 그 줄 위쪽 끝을 화면 아래 끝으로 본다(줄 위에서도 최대 속도로 넘어간다)
  const bar = addbar.getBoundingClientRect();
  const h = bar.top > 0 && bar.top < window.innerHeight ? bar.top : window.innerHeight;
  let dy = 0;
  if (y < AUTO_SCROLL_EDGE) dy = -AUTO_SCROLL_MAX * (1 - Math.max(0, y) / AUTO_SCROLL_EDGE);
  else if (y > h - AUTO_SCROLL_EDGE) dy = AUTO_SCROLL_MAX * Math.min(1, 1 - (h - y) / AUTO_SCROLL_EDGE);
  if (dy) window.scrollBy(0, dy);
}

/** 포인터 높이로 놓을 자리를 정하고 표시선을 옮긴다 */
function updateSlot(d: Drag) {
  const cards = [...stepsEl.children] as HTMLElement[];
  let slot = cards.length;
  for (const [j, el] of cards.entries()) {
    const r = el.getBoundingClientRect();
    if (d.y < r.top + r.height / 2) {
      slot = j;
      break;
    }
  }
  d.slot = slot;
  const list = stepsEl.getBoundingClientRect();
  let top: number;
  if (!cards.length) top = list.top;
  else if (slot === 0) top = cards[0].getBoundingClientRect().top - 4;
  else if (slot === cards.length) top = cards[cards.length - 1].getBoundingClientRect().bottom + 4;
  else top = (cards[slot - 1].getBoundingClientRect().bottom + cards[slot].getBoundingClientRect().top) / 2;
  Object.assign(d.line.style, { left: `${list.left}px`, width: `${list.width}px`, top: `${top}px` });
}

function endDrag(commit: boolean) {
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.holdTimer);
  cancelAnimationFrame(d.raf);
  if (!d.active) return;
  d.line.remove();
  d.card.classList.remove('dragging');
  document.body.classList.remove('fx-dragging');
  if (!commit) return;
  const to = d.slot > d.from ? d.slot - 1 : d.slot;
  if (to === d.from || to < 0) return;
  record();
  const steps = editList();
  const [moved] = steps.splice(d.from, 1);
  steps.splice(to, 0, moved);
  selected.clear();
  changed(true, flatIndexOf(to) - REPLAY_LEAD);
  // 옮긴 카드가 보이게
  (stepsEl.children[to] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
}

stepsEl.addEventListener('pointerdown', (e) => {
  const grip = (e.target as HTMLElement).closest<HTMLElement>('.grip');
  if (!grip || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const card = grip.closest<HTMLElement>('li.step');
  if (!card) return;
  const d: Drag = {
    pointerId: e.pointerId,
    grip,
    card,
    from: [...stepsEl.children].indexOf(card),
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    active: false,
    holdTimer: 0,
    raf: 0,
    slot: -1,
    line: document.createElement('div'),
  };
  drag = d;
  if (e.pointerType !== 'mouse') d.holdTimer = window.setTimeout(() => drag === d && startDrag(d), TOUCH_HOLD_MS);
});

window.addEventListener('pointermove', (e) => {
  const d = drag;
  if (!d || e.pointerId !== d.pointerId) return;
  d.x = e.clientX;
  d.y = e.clientY;
  const moved = Math.hypot(d.x - d.x0, d.y - d.y0);
  if (!d.active) {
    if (e.pointerType === 'mouse') {
      if (moved >= DRAG_START_PX) startDrag(d);
    } else if (moved > 10) {
      // 꾹 누르기 전에 손가락이 움직이면 화면 넘기기다
      endDrag(false);
    }
    return;
  }
  e.preventDefault();
});

window.addEventListener('pointerup', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(true);
});
window.addEventListener('pointercancel', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(false);
});
// 터치로 끄는 동안 화면이 같이 넘어가지 않게
document.addEventListener(
  'touchmove',
  (e) => {
    if (drag?.active) e.preventDefault();
  },
  { passive: false },
);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drag) endDrag(false);
});

// ---- 입력 ----

unitSel.addEventListener('change', () => {
  state.unit = unitSel.value;
  state.weapon = 0;
  // 상대는 자기 자신이 될 수 없다
  state.foe = foeFor(state.unit, state.foe);
  viewPath = [];
  selected.clear();
  paintFoe();
  paintAll();
  play();
});
weaponSel.addEventListener('change', () => {
  state.weapon = Number(weaponSel.value);
  viewPath = [];
  selected.clear();
  paintAll();
  play();
});
facingSel.addEventListener('change', () => {
  const v = facingSel.value as 'left' | 'right';
  if (v === facingOf(data, state.unit)) return;
  record();
  (data[state.unit] ??= {}).facing = v;
  changed(false, 0);
});
for (const [el, key] of [
  [reactionSel, 'reaction'],
  [foeSel, 'foe'],
  [placeSel, 'place'],
  [fromSel, 'from'],
] as const) {
  el.addEventListener('change', () => {
    (state as Record<string, string | number>)[key] = el.value;
    saveHash();
    play();
  });
}
$('#add').addEventListener('click', () => {
  if (!isPart(partSel.value)) return;
  record();
  const steps = editList();
  steps.push(newStep(partSel.value));
  changed(true, flatIndexOf(steps.length - 1) - REPLAY_LEAD);
  // 아래에 붙어 있는 추가 줄에 가리지 않게, 새 카드가 줄 위에 보이도록 넘긴다(카드의 scroll-margin 이 줄 높이만큼 비워 둔다)
  stepsEl.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('#reset').addEventListener('click', () => {
  const ws = data[state.unit]?.weapons;
  if (!ws?.[weapon().name]) return;
  if (!window.confirm(`"${weapon().name}" 연출을 기본 연출로 되돌릴까요?\n(되돌리기 단추나 Ctrl+Z 로 다시 살릴 수 있습니다)`)) return;
  record();
  delete ws[weapon().name];
  changed(true, 0);
});
// 발사 지점 입력
for (const el of [mxIn, myIn]) {
  el.addEventListener('change', () => {
    const x = Number(mxIn.value);
    const y = Number(myIn.value);
    if (mxIn.value.trim() === '' || myIn.value.trim() === '' || !Number.isFinite(x) || !Number.isFinite(y)) {
      paintMuzzle();
      return;
    }
    const cur = curMuzzle();
    if (clampMz('x', x) === cur.x && clampMz('y', y) === cur.y) {
      paintMuzzle();
      return;
    }
    record();
    writeMuzzle({ x, y });
    el.blur();
    paintMuzzle();
    changed(false, 0, pick);
  });
}
mwChk.addEventListener('change', () => {
  record();
  const u = (data[state.unit] ??= {});
  if (mwChk.checked) {
    (u.weaponMuzzle ??= {})[weapon().name] = { ...curMuzzle() };
  } else {
    delete u.weaponMuzzle?.[weapon().name];
    if (u.weaponMuzzle && !Object.keys(u.weaponMuzzle).length) delete u.weaponMuzzle;
  }
  paintMuzzle();
  changed(false, 0, true);
});
$('#mdef').addEventListener('click', () => {
  const cur = curMuzzle();
  if (cur.x === DEFAULT_MUZZLE.x && cur.y === DEFAULT_MUZZLE.y) return;
  record();
  writeMuzzle(DEFAULT_MUZZLE);
  paintMuzzle();
  changed(false, 0, true);
});
pickBtn.addEventListener('click', () => setPick(!pick));
$('#undo').addEventListener('click', undo);
$('#group').addEventListener('click', groupSelected);
$('#selNone').addEventListener('click', () => {
  selected.clear();
  paintSteps();
});
$('#redo').addEventListener('click', redo);
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  // 글자를 치는 칸에서는 브라우저의 글자 되돌리기를 그대로 쓴다
  const t = e.target;
  if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type !== 'checkbox')) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
    e.preventDefault();
    redo();
  }
});
$('#play').addEventListener('click', () => {
  // 재생을 누르면 찍기를 끝내고 실제로 쏴 본다
  if (pick) setPick(false);
  play();
});
$('#pause').addEventListener('click', () => {
  if (pick) setPick(false);
  atStart = false;
  paused = !paused;
  handle?.setPaused(paused);
  paintPause();
});
$('#stop').addEventListener('click', () => play({ paused: true }));
speedSel.addEventListener('change', () => {
  savePrefs();
  handle?.setSpeed(Number(speedSel.value));
});
splitChk.addEventListener('change', () => {
  savePrefs();
  play();
});
autoChk.addEventListener('change', savePrefs);
loopChk.addEventListener('change', () => {
  savePrefs();
  if (loopChk.checked) play();
  else clearTimeout(loopTimer);
});

$('#save').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('#save');
  btn.disabled = true;
  const body = cleaned();
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}__fx/save`, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    savedJson = JSON.stringify(body);
    dirty = false;
    notice = '저장했습니다';
    // 저장한 파일이 바뀌면 개발 서버가 이 페이지를 새로 불러온다. 새로 뜬 페이지가 이 표시를 보고 알린다.
    try {
      sessionStorage.setItem(SAVED_KEY, String(Date.now()));
      window.setTimeout(() => sessionStorage.removeItem(SAVED_KEY), SAVED_SHOW_MS);
    } catch {
      // 알림만 못 남길 뿐
    }
  } catch (e) {
    notice = `저장 실패: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    paintHeader();
    btn.disabled = false;
  }
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

// 방금 저장하고 새로 불러온 페이지면 알린다
try {
  const t = Number(sessionStorage.getItem(SAVED_KEY));
  if (t && Date.now() - t < SAVED_SHOW_MS) notice = '저장했습니다';
  sessionStorage.removeItem(SAVED_KEY);
} catch {
  // 저장소를 못 쓰면 알림 없이
}

paintAll();
play();

// ---- 숫자 칸을 끌어서 조절하기(좌우로 끌면 값이 바뀐다) ----
// 화살표 단추는 CSS 로 숨긴다. 4px 넘게 움직이지 않은 누름/톡은 지금처럼 칸에 들어가 글자로 친다.
// 터치는 가로로 먼저 움직여야 끌기로 보고, 세로로 먼저 움직이면 화면 넘기기로 둔다.

/** 이만큼(px) 넘게 움직이면 끌기로 본다 */
const SCRUB_START_PX = 4;
/** 값 한 칸(step)을 바꾸는 데 필요한 가로 거리(px): 범위 전체를 약 SCRUB_RANGE_PX 에 훑도록 정하고 2~12px 로 자른다 */
const SCRUB_RANGE_PX = 280;
/** 끌어서 조절하는 동안 true. 칸의 입력 처리가 조용히(다시 재생하지 않고) 반영하게 한다 */
let scrubQuiet = false;

interface Scrub {
  input: HTMLInputElement;
  pointerId: number;
  touch: boolean;
  x0: number;
  y0: number;
  active: boolean;
  before: string;
  start: number;
  step: number;
  min: number;
  max: number;
  decimals: number;
  pxPerStep: number;
  last: number;
  replayFrom: number;
}
let scrub: Scrub | null = null;

const attrNum = (el: HTMLInputElement, k: 'min' | 'max' | 'step') => {
  const raw = el.getAttribute(k);
  const n = raw === null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? n : undefined;
};
const decimalsOf = (step: number) => {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
};

function beginScrub(s: Scrub) {
  s.active = true;
  s.before = snap();
  try {
    s.input.setPointerCapture(s.pointerId);
  } catch {
    // 이미 손을 뗐으면 곧 pointerup 이 온다
  }
  s.input.classList.add('scrubbing');
  document.body.classList.add('fx-scrubbing');
}

function scrubTo(s: Scrub, e: PointerEvent) {
  const dx = e.clientX - s.x0;
  // Shift: 곱게(4배 느리게), Ctrl/Cmd: 크게(4배 빠르게)
  const px = s.pxPerStep * (e.shiftKey ? 4 : e.ctrlKey || e.metaKey ? 0.25 : 1);
  const stepsMoved = Math.trunc(dx / px);
  let v = s.start + stepsMoved * s.step;
  v = Math.min(s.max, Math.max(s.min, v));
  v = Number(v.toFixed(s.decimals));
  if (v === s.last) return;
  s.last = v;
  s.input.value = String(v);
  scrubQuiet = true;
  try {
    if (s.input === mxIn || s.input === myIn) {
      const x = Number(mxIn.value);
      const y = Number(myIn.value);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const cur = curMuzzle();
        const nx = clampMz('x', x);
        const ny = clampMz('y', y);
        if (nx !== cur.x || ny !== cur.y) {
          writeMuzzle({ x: nx, y: ny });
          paintMuzzle();
          changed(false, 0, true);
        }
      }
    } else {
      s.input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  } finally {
    scrubQuiet = false;
  }
}

function endScrub(s: Scrub, commit: boolean) {
  scrub = null;
  if (!s.active) return;
  s.input.classList.remove('scrubbing');
  document.body.classList.remove('fx-scrubbing');
  if (!commit) {
    // 취소: 끌기 전으로
    restore(s.before);
    changed(true, 0, true);
    return;
  }
  const changedNow = snap() !== s.before;
  if (changedNow) record(s.before);
  // 칸에서 포커스를 빼서 보여 주는 값이 데이터와 맞게 하고, 다음 편집이 새 되돌리기 묶음이 되게 한다
  s.input.blur();
  if (s.input === mxIn || s.input === myIn) paintMuzzle();
  if (changedNow && (autoChk.checked || pick)) schedulePlay(s.replayFrom);
}

root.addEventListener('pointerdown', (e) => {
  const input = (e.target as HTMLElement).closest?.('input[type="number"]') as HTMLInputElement | null;
  if (!input || scrub || input.disabled || input.readOnly) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const step = attrNum(input, 'step') ?? 1;
  const min = attrNum(input, 'min') ?? -Infinity;
  const max = attrNum(input, 'max') ?? Infinity;
  const count = Number.isFinite(min) && Number.isFinite(max) && max > min ? (max - min) / step : 100;
  const pxPerStep = Math.min(12, Math.max(2, SCRUB_RANGE_PX / Math.max(1, count)));
  const cur = Number(input.value);
  const card = input.closest('li');
  scrub = {
    input,
    pointerId: e.pointerId,
    touch: e.pointerType !== 'mouse',
    x0: e.clientX,
    y0: e.clientY,
    active: false,
    before: '',
    start: Number.isFinite(cur) ? cur : 0,
    step,
    min,
    max,
    decimals: decimalsOf(step),
    pxPerStep,
    last: Number.isFinite(cur) ? cur : 0,
    replayFrom: card ? flatIndexOf([...stepsEl.children].indexOf(card)) - REPLAY_LEAD : 0,
  };
});

window.addEventListener('pointermove', (e) => {
  const s = scrub;
  if (!s || e.pointerId !== s.pointerId) return;
  if (!s.active) {
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (s.touch) {
      // 세로로 먼저 움직이면 화면 넘기기다
      if (Math.abs(dy) > SCRUB_START_PX && Math.abs(dy) >= Math.abs(dx)) {
        scrub = null;
        return;
      }
      if (Math.abs(dx) <= SCRUB_START_PX || Math.abs(dx) <= Math.abs(dy)) return;
    } else if (Math.hypot(dx, dy) <= SCRUB_START_PX) return;
    beginScrub(s);
  }
  e.preventDefault();
  scrubTo(s, e);
});

window.addEventListener('pointerup', (e) => {
  if (scrub && e.pointerId === scrub.pointerId) endScrub(scrub, true);
});
window.addEventListener('pointercancel', (e) => {
  if (scrub && e.pointerId === scrub.pointerId) endScrub(scrub, false);
});
document.addEventListener(
  'touchmove',
  (e) => {
    if (scrub?.active) e.preventDefault();
  },
  { passive: false },
);
