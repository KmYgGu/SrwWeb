/**
 * 맵 목록. maps.json 은 맵 편집기(map-tool.html)가 저장한다. 맵의 모양·검사 규칙은 mapRules.ts 에 있다.
 */
import raw from './maps.json';
import type { MapDef } from './mapRules';

export { buildGrid, checkMap, type MapDef } from './mapRules';

export const MAPS = raw as unknown as MapDef[];

export const mapById = (id: string): MapDef => MAPS.find((m) => m.id === id) ?? MAPS[0];
