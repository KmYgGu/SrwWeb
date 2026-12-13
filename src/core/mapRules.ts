/**
 * 맵의 모양과 검사 규칙. 위쪽 7줄(마지막 줄이 가운데 줄)만 적으면 나머지는 180도 회전해서 만든다.
 * 어느 쪽에서 시작해도 불리하지 않다. 한 칸은 한 글자고, 글자와 지형의 짝은 TERRAIN_CHAR 한 곳에서 정한다.
 * 이 파일은 maps.json 을 읽지 않는다(vite.config.ts 가 저장 검사에 쓰는데, json 을 읽으면 저장할 때마다 개발 서버가 재시작된다).
 */
import { GRID_H, GRID_W, TERRAINS } from './data';
import { reachable, tileKey } from './map';
import type { Pos, TerrainId } from './types';

export interface MapDef {
  id: string;
  name: string;
  top: string[];
  /** [0번 쪽(아래), 1번 쪽(위)] 시작 칸 */
  spawns: [Pos, Pos];
}

/** 위쪽 절반의 줄 수(가운데 줄 포함) */
export const HALF_ROWS = (GRID_H + 1) / 2;

/** 맵 파일에서 지형을 나타내는 글자. 지형을 늘리면 여기에도 글자를 하나 정해야 한다(빠뜨리면 타입 오류) */
export const TERRAIN_CHAR: Record<TerrainId, string> = {
  plain: '.',
  forest: 'f',
  mountain: 'm',
  city: 'c',
  sea: '~',
};

const CHAR_TERRAIN = Object.fromEntries(Object.entries(TERRAIN_CHAR).map(([id, ch]) => [ch, id as TerrainId])) as Record<
  string,
  TerrainId
>;

/** 180도 회전한 맞은편 칸. 가운데 줄은 같은 줄 안에서 좌우가 뒤집힌다 */
export const mirrorPos = (p: Pos): Pos => ({ x: GRID_W - 1 - p.x, y: GRID_H - 1 - p.y });

export interface MapCheck {
  /** 있으면 쓸 수 없는 맵 */
  errors: string[];
  /** 쓸 수는 있지만 의도와 다를 수 있는 점 */
  warnings: string[];
}

/** 글자 줄을 지형 칸으로 바꾼다. 줄 수·길이·글자가 틀리면 errors 에 적고 null 을 돌려준다 */
function parseGrid(map: MapDef, errors: string[]): TerrainId[][] | null {
  if (!Array.isArray(map.top) || map.top.length !== HALF_ROWS) {
    errors.push(`위쪽 절반은 ${HALF_ROWS}줄이어야 합니다`);
    return null;
  }
  const rows = [...map.top];
  for (let i = HALF_ROWS - 2; i >= 0; i--) rows.push([...map.top[i]].reverse().join(''));
  let ok = true;
  const grid = rows.map((r, y) => {
    if (typeof r !== 'string' || r.length !== GRID_W) {
      errors.push(`${y + 1}번째 줄 길이가 ${GRID_W}칸이 아닙니다`);
      ok = false;
      return [];
    }
    return [...r].map((ch) => {
      const t = CHAR_TERRAIN[ch];
      if (!t) {
        errors.push(`${y + 1}번째 줄에 알 수 없는 글자 '${ch}'`);
        ok = false;
      }
      return t ?? 'plain';
    });
  });
  return ok ? grid : null;
}

/**
 * 맵을 쓸 수 있는지 본다. 맵 편집기·저장(vite.config.ts)·규칙 확인(npm run check)이 모두 이 검사 하나를 쓴다.
 * all 은 id 가 겹치는지 볼 전체 맵 목록이다.
 */
export function checkMap(map: MapDef, all: MapDef[]): MapCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!/^[a-z0-9-]+$/.test(map.id ?? '')) errors.push('id 는 영어 소문자·숫자·- 만 쓸 수 있습니다');
  if (all.filter((m) => m.id === map.id).length > 1) errors.push(`id '${map.id}' 가 겹칩니다`);
  if (!map.name?.trim()) errors.push('이름이 비어 있습니다');

  const grid = parseGrid(map, errors);
  if (!grid) return { errors, warnings };

  const mid = map.top[HALF_ROWS - 1];
  if (mid !== [...mid].reverse().join('')) warnings.push('가운데 줄이 좌우 대칭이 아닙니다(양쪽이 조금 다를 수 있음)');

  const sp = map.spawns;
  if (!Array.isArray(sp) || sp.length !== 2) {
    errors.push('시작 칸은 두 개여야 합니다');
    return { errors, warnings };
  }
  const inside = sp.every((p) => p && p.x >= 0 && p.y >= 0 && p.x < GRID_W && p.y < GRID_H);
  if (!inside) {
    errors.push('시작 칸이 맵 밖에 있습니다');
    return { errors, warnings };
  }
  if (sp[0].x === sp[1].x && sp[0].y === sp[1].y) errors.push('두 시작 칸이 같은 칸입니다');
  for (const [i, p] of sp.entries()) {
    const t = TERRAINS[grid[p.y][p.x]];
    if (!t.groundPass) errors.push(`${i === 0 ? '아래' : '위'}쪽 시작 칸이 지상 유닛이 설 수 없는 ${t.name}입니다`);
  }
  const m = mirrorPos(sp[0]);
  if (m.x !== sp[1].x || m.y !== sp[1].y) warnings.push('두 시작 칸이 서로 맞은편(180도)이 아닙니다');
  if (errors.length === 0) {
    const reach = reachable(grid, 'ground', sp[0], Infinity, null);
    if (!reach.has(tileKey(sp[1].x, sp[1].y))) errors.push('지상 유닛이 상대 시작 칸까지 걸어갈 수 없습니다');
  }
  return { errors, warnings };
}

export function buildGrid(map: MapDef): TerrainId[][] {
  const errors: string[] = [];
  const grid = parseGrid(map, errors);
  if (!grid) throw new Error(`map ${map.id}: ${errors.join(', ')}`);
  return grid;
}
