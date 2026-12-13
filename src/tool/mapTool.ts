/**
 * 맵 편집기. 지형을 칠하고 시작 칸을 놓은 뒤 저장한다.
 * 위쪽 절반만 데이터로 남고 아래쪽은 180도 회전이므로, 어느 칸을 칠해도 맞은편 칸이 같이 바뀐다.
 * 팔레트는 지형 표(core/data.ts 의 TERRAINS)에서 만들어지므로 지형을 늘려도 이 파일은 고칠 필요가 없다.
 * 검사는 게임·저장과 같은 checkMap 하나를 쓴다. 저장은 개발 서버(vite.config.ts 의 map-save)가 src/core/maps.json 에 쓴다.
 */
import { GRID_H, GRID_W, TERRAINS } from '../core/data';
import { buildGrid, checkMap, HALF_ROWS, mirrorPos, TERRAIN_CHAR, type MapDef } from '../core/mapRules';
import { MAPS } from '../core/maps';
import type { Pos, TerrainId } from '../core/types';
import './mapTool.css';

type Tool = 'paint' | 'rect' | 'spawn';

const data: MapDef[] = structuredClone(MAPS);
const terrainIds = Object.keys(TERRAINS) as TerrainId[];
const MID = HALF_ROWS - 1;

const hash = new URLSearchParams(location.hash.slice(1));
const state = {
  index: Math.max(0, data.findIndex((m) => m.id === hash.get('map'))),
  tool: 'paint' as Tool,
  brush: 'forest' as TerrainId,
};
let dirty = false;

const cur = () => data[state.index];
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);

function markDirty() {
  dirty = true;
  $('#dirty').textContent = '저장하지 않은 변경이 있습니다';
}

// ---- 데이터 고치기: 모든 변경은 위쪽 절반(top)에만 들어간다 ----

/** 칸 하나를 칠한다. 맞은편은 데이터가 같으므로 저절로 같이 바뀐다. 가운데 줄은 좌우 두 칸을 같이 칠한다 */
function paintCell(p: Pos, t: TerrainId) {
  const m = cur();
  const q = p.y > MID ? mirrorPos(p) : p;
  const row = [...m.top[q.y]];
  row[q.x] = TERRAIN_CHAR[t];
  if (q.y === MID) row[GRID_W - 1 - q.x] = TERRAIN_CHAR[t];
  m.top[q.y] = row.join('');
}

/** 시작 칸. 누른 칸이 위쪽이면 위(1번) 쪽, 아래쪽이면 아래(0번) 쪽이고, 다른 쪽은 맞은편 칸이 된다 */
function placeSpawn(p: Pos) {
  const top = p.y <= MID ? p : mirrorPos(p);
  cur().spawns = [mirrorPos(top), { ...top }];
}

function uniqueId(base: string) {
  let id = base;
  for (let n = 2; data.some((m) => m.id === id); n++) id = `${base}-${n}`;
  return id;
}

// ---- 화면 ----

document.querySelector('#tool')!.innerHTML = `
  <header>
    <h1>맵 편집기</h1>
    <select id="mapSel"></select>
    <button id="add">새 맵</button>
    <button id="copy">복사</button>
    <button id="del">삭제</button>
    <button id="up" title="타이틀 화면에서 앞으로">◀</button>
    <button id="down" title="타이틀 화면에서 뒤로">▶</button>
    <span id="dirty"></span>
    <button id="save" class="primary">저장</button>
  </header>
  <main>
    <div class="board-wrap"><div id="board" style="--w:${GRID_W};--h:${GRID_H}"></div></div>
    <div class="side">
      <section>
        <h2>맵 정보</h2>
        <div class="row"><label>이름 <input id="name" class="wide" /></label></div>
        <div class="row"><label>id <input id="mapId" class="wide" /></label></div>
        <p class="note">id 는 저장 파일과 주소에 쓰입니다. 영어 소문자·숫자·- 만 됩니다.</p>
      </section>
      <section>
        <h2>도구</h2>
        <div class="tools">
          <button data-tool="paint">칠하기</button>
          <button data-tool="rect">사각형 채우기</button>
          <button data-tool="spawn">시작 칸</button>
        </div>
        <p class="note" id="toolNote"></p>
        <div class="pal" id="pal"></div>
      </section>
      <section>
        <h2>검사</h2>
        <ul id="problems"></ul>
      </section>
    </div>
  </main>
`;

const board = $('#board');
const cells: HTMLDivElement[] = [];
for (let y = 0; y < GRID_H; y++) {
  for (let x = 0; x < GRID_W; x++) {
    const c = document.createElement('div');
    c.className = `cell${y > MID ? ' mirror' : ''}${y === MID ? ' mid' : ''}`;
    c.dataset.x = String(x);
    c.dataset.y = String(y);
    board.append(c);
    cells.push(c);
  }
}
const cellAt = (p: Pos) => cells[p.y * GRID_W + p.x];

$('#pal').innerHTML = terrainIds
  .map((id) => {
    const t = TERRAINS[id];
    const info = [`이동 ${t.groundPass ? t.cost : '불가'}`, `EN ${t.enCost}`, t.eva ? `회피 +${t.eva}` : '', t.armor ? `장갑 +${Math.round(t.armor * 100)}%` : '']
      .filter(Boolean)
      .join(' · ');
    return `<button data-t="${id}" style="--c:${t.color}"><span class="sw"></span><span>${esc(t.name)} <span class="ch">${esc(TERRAIN_CHAR[id])}</span></span><span class="info">${info}</span></button>`;
  })
  .join('');

const TOOL_NOTE: Record<Tool, string> = {
  paint: '누르거나 끌어서 칠합니다. 맞은편(점선) 칸도 같이 바뀝니다.',
  rect: '끌어서 사각형을 고른 뒤 손을 떼면 채웁니다. 맞은편도 같이 채워집니다.',
  spawn: '누른 칸이 그쪽 시작 칸이 되고, 상대 시작 칸은 맞은편에 놓입니다.',
};

function paintBoard() {
  const grid = buildGrid(cur());
  const [s0, s1] = cur().spawns;
  for (const c of cells) {
    const x = Number(c.dataset.x);
    const y = Number(c.dataset.y);
    const t = TERRAINS[grid[y][x]];
    c.style.setProperty('--c', t.color);
    const spawn = x === s0.x && y === s0.y ? '<span class="spawn s0">아래</span>' : x === s1.x && y === s1.y ? '<span class="spawn s1">위</span>' : '';
    c.innerHTML = `${esc(t.name.slice(0, 1))}${spawn}`;
  }
}

function paintProblems() {
  const { errors, warnings } = checkMap(cur(), data);
  const items = [...errors.map((e) => `<li class="err">${esc(e)}</li>`), ...warnings.map((w) => `<li class="warn">${esc(w)}</li>`)];
  $('#problems').innerHTML = items.length ? items.join('') : '<li class="ok">문제 없음</li>';
}

function paintSide() {
  const sel = $<HTMLSelectElement>('#mapSel');
  sel.innerHTML = data.map((m, i) => `<option value="${i}">${esc(m.name || '(이름 없음)')} · ${esc(m.id)}</option>`).join('');
  sel.value = String(state.index);
  $<HTMLInputElement>('#name').value = cur().name;
  $<HTMLInputElement>('#mapId').value = cur().id;
  $<HTMLButtonElement>('#del').disabled = data.length < 2;
  $<HTMLButtonElement>('#up').disabled = state.index === 0;
  $<HTMLButtonElement>('#down').disabled = state.index === data.length - 1;
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === state.tool));
  document.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === state.brush);
    b.disabled = state.tool === 'spawn';
  });
  $('#toolNote').textContent = TOOL_NOTE[state.tool];
  history.replaceState(null, '', `#${new URLSearchParams({ map: cur().id })}`);
}

function paintAll() {
  paintBoard();
  paintProblems();
  paintSide();
}

// ---- 맵 위 조작: 마우스·터치 모두 pointer 로 받는다 ----

let drag: { start: Pos; last: Pos } | null = null;

function posFromEvent(e: PointerEvent): Pos | null {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const c = el instanceof HTMLElement ? el.closest<HTMLElement>('.cell') : null;
  return c ? { x: Number(c.dataset.x), y: Number(c.dataset.y) } : null;
}

function rectOf(a: Pos, b: Pos): Pos[] {
  const out: Pos[] = [];
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push({ x, y });
  }
  return out;
}

/** 지금 가리키는 칸과 맞은편 칸, 사각형 도구는 고른 범위를 표시한다 */
function paintHover(p: Pos | null) {
  for (const c of cells) c.classList.remove('hover', 'twin', 'pick');
  if (drag && state.tool === 'rect') {
    for (const q of rectOf(drag.start, drag.last)) {
      cellAt(q).classList.add('pick');
      cellAt(mirrorPos(q)).classList.add('pick');
    }
    return;
  }
  if (!p) return;
  cellAt(p).classList.add('hover');
  const m = mirrorPos(p);
  if (m.x !== p.x || m.y !== p.y) cellAt(m).classList.add('twin');
}

board.addEventListener('pointerdown', (e) => {
  const p = posFromEvent(e);
  if (!p) return;
  board.setPointerCapture(e.pointerId);
  drag = { start: p, last: p };
  if (state.tool === 'paint') {
    paintCell(p, state.brush);
    markDirty();
    paintBoard();
    paintProblems();
  } else if (state.tool === 'spawn') {
    placeSpawn(p);
    markDirty();
    paintBoard();
    paintProblems();
  }
  paintHover(p);
});

board.addEventListener('pointermove', (e) => {
  const p = posFromEvent(e);
  if (drag && p && (p.x !== drag.last.x || p.y !== drag.last.y)) {
    drag.last = p;
    if (state.tool === 'paint') {
      paintCell(p, state.brush);
      paintBoard();
      paintProblems();
    }
  }
  paintHover(p);
});

function endDrag(e: PointerEvent) {
  if (!drag) return;
  if (state.tool === 'rect') {
    for (const q of rectOf(drag.start, drag.last)) paintCell(q, state.brush);
    markDirty();
    paintBoard();
    paintProblems();
  }
  drag = null;
  paintHover(posFromEvent(e));
}
board.addEventListener('pointerup', endDrag);
board.addEventListener('pointercancel', endDrag);
board.addEventListener('pointerleave', () => {
  if (!drag) paintHover(null);
});

// ---- 옆 패널 ----

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
  b.addEventListener('click', () => {
    state.tool = b.dataset.tool as Tool;
    paintSide();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) =>
  b.addEventListener('click', () => {
    state.brush = b.dataset.t as TerrainId;
    if (state.tool === 'spawn') state.tool = 'paint';
    paintSide();
  }),
);

$<HTMLInputElement>('#name').addEventListener('input', (e) => {
  cur().name = (e.target as HTMLInputElement).value;
  markDirty();
  paintProblems();
  const opt = $<HTMLSelectElement>('#mapSel').options[state.index];
  opt.textContent = `${cur().name || '(이름 없음)'} · ${cur().id}`;
});
$<HTMLInputElement>('#mapId').addEventListener('input', (e) => {
  cur().id = (e.target as HTMLInputElement).value.trim();
  markDirty();
  paintProblems();
  const opt = $<HTMLSelectElement>('#mapSel').options[state.index];
  opt.textContent = `${cur().name || '(이름 없음)'} · ${cur().id}`;
});

$<HTMLSelectElement>('#mapSel').addEventListener('change', (e) => {
  state.index = Number((e.target as HTMLSelectElement).value);
  paintAll();
});

$('#add').addEventListener('click', () => {
  const blank = TERRAIN_CHAR.plain.repeat(GRID_W);
  const top = { x: Math.floor(GRID_W / 2), y: 1 };
  data.push({ id: uniqueId('map'), name: '새 맵', top: Array.from({ length: HALF_ROWS }, () => blank), spawns: [mirrorPos(top), top] });
  state.index = data.length - 1;
  markDirty();
  paintAll();
});
$('#copy').addEventListener('click', () => {
  const src = cur();
  data.splice(state.index + 1, 0, { ...structuredClone(src), id: uniqueId(`${src.id}-copy`), name: `${src.name} 사본` });
  state.index++;
  markDirty();
  paintAll();
});
$('#del').addEventListener('click', () => {
  if (data.length < 2 || !confirm(`'${cur().name}' 맵을 지울까요? (저장하기 전까지는 파일에 반영되지 않습니다)`)) return;
  data.splice(state.index, 1);
  state.index = Math.min(state.index, data.length - 1);
  markDirty();
  paintAll();
});
function move(step: number) {
  const to = state.index + step;
  if (to < 0 || to >= data.length) return;
  [data[state.index], data[to]] = [data[to], data[state.index]];
  state.index = to;
  markDirty();
  paintAll();
}
$('#up').addEventListener('click', () => move(-1));
$('#down').addEventListener('click', () => move(1));

$('#save').addEventListener('click', async () => {
  const bad = data.map((m, i) => ({ i, errors: checkMap(m, data).errors })).find((r) => r.errors.length);
  if (bad) {
    state.index = bad.i;
    paintAll();
    $('#dirty').textContent = `저장할 수 없습니다: '${data[bad.i].name}' 맵에 문제가 있습니다`;
    return;
  }
  const btn = $<HTMLButtonElement>('#save');
  btn.disabled = true;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}__map/save`, { method: 'POST', body: JSON.stringify(data) });
    if (!res.ok) throw new Error(await res.text());
    // 저장한 파일이 바뀌면 개발 서버가 이 페이지를 새로 불러온다. 고르던 맵은 주소의 # 로 돌아온다.
    dirty = false;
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
