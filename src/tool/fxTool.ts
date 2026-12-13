/**
 * 연출 편집기. 유닛·무기를 고르고 공통 부품을 늘어놓아 연출을 만든 뒤, 바로 재생해 보고 저장한다.
 * 입력칸은 부품 표(fx/parts.ts)의 fields 에서 만들어지므로, 부품을 추가해도 이 파일은 고칠 필요가 없다.
 * 저장은 개발 서버(vite.config.ts 의 fx-save)가 src/fx/scripts.json 에 쓴다.
 */
import { ABILITIES } from '../core/abilities';
import { ROSTER, TERRAINS } from '../core/data';
import type { AbilityId, RosterEntry, TerrainId } from '../core/types';
import { isPart, newStep, PART_IDS, PARTS, type PartDef, type PartGroup } from '../fx/parts';
import type { ReactionInfo } from '../fx/reactions';
import { playBattle, type BattleHandle } from '../fx/scene';
import { defaultScript, facingOf, FX_DATA } from '../fx/scripts';
import type { ActorSetup, Place, SideKey } from '../fx/stage';
import type { Field, FxData, FxStep } from '../fx/types';
import './fxTool.css';

const data: FxData = structuredClone(FX_DATA);
let dirty = false;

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

// ---- 상태: 주소의 # 에 남겨서 저장 뒤 새로고침돼도 같은 화면으로 돌아온다 ----

const hash = new URLSearchParams(location.hash.slice(1));
const unitIds = ROSTER.map((r) => r.unit.id);
const pickId = (v: string | null, fallback: string) => (v && unitIds.includes(v) ? v : fallback);
const state = {
  unit: pickId(hash.get('unit'), unitIds[0]),
  weapon: Number(hash.get('w') ?? 0) || 0,
  foe: pickId(hash.get('foe'), unitIds[1] ?? unitIds[0]),
  reaction: hash.get('r') ?? 'hit',
  place: (hash.get('place') as Place) ?? 'plain',
  from: (hash.get('from') === 'L' ? 'L' : 'R') as SideKey,
};

const entryOf = (id: string): RosterEntry => ROSTER.find((r) => r.unit.id === id)!;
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
const custom = (): FxStep[] | null => data[state.unit]?.weapons?.[weapon().name] ?? null;
const shownSteps = () => custom() ?? defaultScript(weapon());

/** 고치기 시작하면 기본 연출을 복사해 이 무기만의 연출로 만든다 */
function editable(): FxStep[] {
  const u = (data[state.unit] ??= {});
  const ws = (u.weapons ??= {});
  return (ws[weapon().name] ??= structuredClone(defaultScript(weapon())));
}

// ---- 화면 ----

/** 재생 속도 고르기 */
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2];
/** 연속 재생에서 한 번 끝나고 다시 시작하기까지 */
const LOOP_GAP_MS = 600;

const root = document.querySelector<HTMLElement>('#tool')!;
root.innerHTML = `
  <header>
    <h1>연출 편집기</h1>
    <span id="dirty"></span>
    <button id="save" class="primary">저장</button>
  </header>
  <main>
    <section class="view">
      <div id="stage"></div>
      <ol id="flow" title="연출 흐름: 누르면 그 부품부터 재생"></ol>
      <div class="row">
        <label>맞는 쪽 반응 <select id="reaction"></select></label>
        <label>상대 <select id="foe"></select></label>
      </div>
      <div class="row">
        <label>배경 <select id="place"></select></label>
        <label>공격하는 쪽 <select id="from"><option value="R">오른쪽(아군)</option><option value="L">왼쪽(상대)</option></select></label>
      </div>
      <div class="row">
        <button id="play" class="primary" title="처음부터 재생">▶ 재생</button>
        <button id="pause" title="일시 정지 / 계속">⏸ 일시 정지</button>
        <button id="stop" title="멈추고 처음 장면으로">⏹ 정지</button>
        <label class="check"><input type="checkbox" id="loop" /> 연속 재생</label>
        <label>속도 <select id="speed">${SPEEDS.map((v) => `<option value="${v}"${v === 1 ? ' selected' : ''}>×${v}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="split" /> 화면 나눠 보기</label>
        <label class="check"><input type="checkbox" id="auto" checked /> 고치면 바로 재생</label>
      </div>
      <p class="note">재생 중 화면을 누르면 끝까지 건너뜁니다. 저장하면 게임의 "연출 켜기"에 바로 쓰입니다.</p>
    </section>
    <section class="edit">
      <div class="row">
        <label>유닛 <select id="unit"></select></label>
        <label>그림 방향 <select id="facing"><option value="right">오른쪽을 봄</option><option value="left">왼쪽을 봄</option></select></label>
      </div>
      <div class="row"><label>무기 <select id="weapon"></select></label></div>
      <p id="status" class="note"></p>
      <ol id="steps"></ol>
      <div class="row add">
        <select id="part"></select>
        <button id="add">부품 추가</button>
      </div>
      <p id="partDesc" class="note"></p>
      <button id="reset">이 무기를 기본 연출로 되돌리기</button>
    </section>
  </main>`;

const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const options = (items: [string, string][], sel: string) =>
  items.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');

const unitSel = $<HTMLSelectElement>('#unit');
const facingSel = $<HTMLSelectElement>('#facing');
const weaponSel = $<HTMLSelectElement>('#weapon');
const stepsEl = $<HTMLOListElement>('#steps');
const partSel = $<HTMLSelectElement>('#part');
const reactionSel = $<HTMLSelectElement>('#reaction');
const foeSel = $<HTMLSelectElement>('#foe');
const placeSel = $<HTMLSelectElement>('#place');
const fromSel = $<HTMLSelectElement>('#from');
const autoChk = $<HTMLInputElement>('#auto');
const loopChk = $<HTMLInputElement>('#loop');
const splitChk = $<HTMLInputElement>('#split');
const speedSel = $<HTMLSelectElement>('#speed');

/** 지금 재생 중인 부품을 하얗게 표시한다(흐름 띠와 오른쪽 카드 둘 다). null 이면 모두 끈다 */
function markPlaying(i: number | null) {
  for (const list of [$('#flow'), stepsEl]) {
    [...list.children].forEach((el, j) => el.classList.toggle('playing', j === i));
  }
}

unitSel.innerHTML = options(ROSTER.map((r) => [r.unit.id, r.unit.name]), state.unit);
foeSel.innerHTML = options(ROSTER.map((r) => [r.unit.id, r.unit.name]), state.foe);
reactionSel.innerHTML = options(REACTIONS.map((r) => [r.key, r.label]), state.reaction);
placeSel.innerHTML = options(PLACES, state.place);
fromSel.value = state.from;

// 부품 고르기: 묶음별로
const groups = new Map<PartGroup, string[]>();
for (const id of PART_IDS) {
  const g = (PARTS[id] as PartDef).group;
  groups.set(g, [...(groups.get(g) ?? []), `<option value="${id}" style="color:${(PARTS[id] as PartDef).tint}">● ${PARTS[id].label}</option>`]);
}
partSel.innerHTML = [...groups].map(([g, opts]) => `<optgroup label="${g}">${opts.join('')}</optgroup>`).join('');
const paintPartDesc = () => ($('#partDesc').textContent = isPart(partSel.value) ? PARTS[partSel.value].desc : '');
partSel.addEventListener('change', paintPartDesc);
paintPartDesc();

function paintWeapons() {
  weaponSel.innerHTML = options(
    unit().unit.weapons.map((w, i) => [String(i), `${w.name}${data[state.unit]?.weapons?.[w.name] ? ' (직접 만듦)' : ''}`]),
    String(state.weapon),
  );
}

function paintHeader() {
  $('#dirty').textContent = dirty ? '저장하지 않은 변경이 있습니다' : '';
  $('#status').textContent = custom()
    ? `${weapon().name}: 직접 만든 연출`
    : `${weapon().name}: 기본 연출(무기 종류로 정해짐). 고치면 이 무기만의 연출이 됩니다.`;
  facingSel.value = facingOf(data, state.unit);
}

function fieldInput(step: FxStep, f: Field): HTMLElement {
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
  const read = (): FxStep[string] | null => {
    if (f.type === 'number') {
      const n = Number((input as HTMLInputElement).value);
      return Number.isFinite(n) ? n : null;
    }
    if (f.type === 'bool') return (input as HTMLInputElement).checked;
    return input.value;
  };
  input.addEventListener(f.type === 'bool' || f.type === 'select' ? 'change' : 'input', () => {
    const val = read();
    if (val === null) return;
    // 기본 연출을 보고 있었다면 이 순간 이 무기만의 연출로 복사된다
    const steps = editable();
    const i = [...stepsEl.children].indexOf(label.closest('li')!);
    steps[i][f.key] = val;
    changed(false);
  });
  label.append(f.label, input);
  return label;
}

/** 미리보기 아래의 흐름 띠: 부품 색으로 순서를 한눈에 보인다 */
function paintFlow() {
  const flow = $<HTMLOListElement>('#flow');
  flow.innerHTML = '';
  shownSteps().forEach((step, i) => {
    const def = isPart(step.part) ? (PARTS[step.part] as PartDef) : null;
    const chip = document.createElement('li');
    chip.style.setProperty('--tint', def?.tint ?? '#ff4d4d');
    chip.innerHTML = `<i class="arrow up">▼</i>${def?.label ?? step.part}<i class="arrow down">▲</i>`;
    chip.addEventListener('click', () => {
      stepsEl.children[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      play({ from: i });
    });
    flow.appendChild(chip);
  });
}

function paintSteps() {
  paintFlow();
  stepsEl.innerHTML = '';
  shownSteps().forEach((step, i, all) => {
    const li = document.createElement('li');
    li.className = 'step';
    const def = isPart(step.part) ? (PARTS[step.part] as PartDef) : null;
    li.style.setProperty('--tint', def?.tint ?? '#ff4d4d');
    li.innerHTML = `<div class="head">
        <b>${i + 1}. ${def ? def.label : `알 수 없는 부품(${step.part})`}</b>
        <span class="grp">${def ? def.group : ''}</span>
        <button data-act="up" ${i === 0 ? 'disabled' : ''} title="위로">▲</button>
        <button data-act="down" ${i === all.length - 1 ? 'disabled' : ''} title="아래로">▼</button>
        <button data-act="dup" title="복제">복제</button>
        <button data-act="del" title="삭제">삭제</button>
      </div>`;
    const fields = document.createElement('div');
    fields.className = 'fields';
    for (const f of def?.fields ?? []) fields.appendChild(fieldInput(step, f));
    li.appendChild(fields);
    li.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const steps = editable();
        const act = b.dataset.act;
        if (act === 'up') [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
        else if (act === 'down') [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
        else if (act === 'dup') steps.splice(i + 1, 0, structuredClone(steps[i]));
        else steps.splice(i, 1);
        changed(true);
      }),
    );
    stepsEl.appendChild(li);
  });
}

function paintAll() {
  paintWeapons();
  paintHeader();
  paintSteps();
  saveHash();
}

/** 데이터가 바뀌었다. 목록 모양이 바뀐 경우에만 다시 그린다(입력 중인 칸이 사라지지 않게) */
function changed(relist: boolean) {
  dirty = true;
  if (relist) paintAll();
  else {
    paintWeapons();
    paintHeader();
  }
  if (autoChk.checked) schedulePlay();
}

// ---- 재생 ----

let handle: BattleHandle | null = null;
let timer = 0;
const stageEl = $('#stage');

const actorOf = (r: RosterEntry): ActorSetup => ({
  name: r.unit.name,
  image: `${import.meta.env.BASE_URL}units/${r.unit.id}.png`,
  portrait: `${import.meta.env.BASE_URL}portraits/${r.pilot.id}.png`,
  facing: facingOf(data, r.unit.id),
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
  clearTimeout(loopTimer);
  handle?.stop();
  paused = !!opts.paused;
  paintPause();
  stageEl.innerHTML = '';
  const host = document.createElement('div');
  stageEl.appendChild(host);
  const atk = actorOf(unit());
  const def = actorOf(entryOf(state.foe));
  const w = weapon();
  const opt = REACTIONS.find((r) => r.key === state.reaction) ?? REACTIONS[0];
  const reaction = opt.make(Math.round(def.maxHp * 0.3), def.hp);
  const atkSide = state.from;
  const left = atkSide === 'L' ? atk : def;
  const right = atkSide === 'L' ? def : atk;
  const enAfter = { L: left.en, R: right.en };
  enAfter[atkSide] = Math.max(0, atk.en - w.enCost);
  handle = playBattle(host, {
    left,
    right,
    place: state.place,
    preview: true,
    strikes: [{ from: atkSide, weapon: w.name, steps: shownSteps(), reaction }],
    enAfter,
    split: splitChk.checked,
    speed: Number(speedSel.value),
    onStep: (_, i) => markPlaying(i),
    startAt: { strike: 0, step: opts.from ?? 0 },
    paused,
    // 끝나도 마지막 장면을 남겨 미리보기 크기가 줄지 않게 한다
    keep: true,
  });
  const mine = handle;
  void mine.done.then(() => {
    // 끝날 때까지 다른 재생이 시작되지 않았을 때만 이어서 다시 재생한다
    if (handle === mine && loopChk.checked) loopTimer = window.setTimeout(() => play(), LOOP_GAP_MS);
  });
}

function schedulePlay() {
  clearTimeout(timer);
  timer = window.setTimeout(() => play(), 500);
}

// ---- 입력 ----

unitSel.addEventListener('change', () => {
  state.unit = unitSel.value;
  state.weapon = 0;
  paintAll();
  play();
});
weaponSel.addEventListener('change', () => {
  state.weapon = Number(weaponSel.value);
  paintAll();
  play();
});
facingSel.addEventListener('change', () => {
  (data[state.unit] ??= {}).facing = facingSel.value as 'left' | 'right';
  changed(false);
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
  editable().push(newStep(partSel.value));
  changed(true);
});
$('#reset').addEventListener('click', () => {
  const ws = data[state.unit]?.weapons;
  if (!ws?.[weapon().name]) return;
  delete ws[weapon().name];
  changed(true);
});
$('#play').addEventListener('click', () => play());
$('#pause').addEventListener('click', () => {
  paused = !paused;
  handle?.setPaused(paused);
  paintPause();
});
$('#stop').addEventListener('click', () => play({ paused: true }));
speedSel.addEventListener('change', () => handle?.setSpeed(Number(speedSel.value)));
splitChk.addEventListener('change', () => play());
loopChk.addEventListener('change', () => {
  if (loopChk.checked) play();
});

/** 빈 항목은 빼고 저장한다 */
function cleaned(): FxData {
  const out: FxData = {};
  for (const [id, u] of Object.entries(data)) {
    const weapons = u.weapons && Object.keys(u.weapons).length ? u.weapons : undefined;
    const facing = u.facing && u.facing !== 'right' ? u.facing : undefined;
    if (weapons || facing) out[id] = { ...(facing ? { facing } : {}), ...(weapons ? { weapons } : {}) };
  }
  return out;
}

$('#save').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('#save');
  btn.disabled = true;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}__fx/save`, { method: 'POST', body: JSON.stringify(cleaned()) });
    if (!res.ok) throw new Error(await res.text());
    // 저장한 파일이 바뀌면 개발 서버가 이 페이지를 새로 불러온다. 화면 상태는 주소의 # 로 돌아온다.
    dirty = false;
    paintHeader();
    $('#dirty').textContent = '저장했습니다';
  } catch (e) {
    $('#dirty').textContent = `저장 실패: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

paintAll();
play();
