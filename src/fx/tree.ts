/**
 * 시퀀스가 들어 있는 연출 목록을 다루는 도구. 재생기는 시퀀스를 풀어서(flatten) 부품만 차례로 재생한다.
 * 편집기는 경로(path: 각 단계의 목록 안 번호)로 항목을 가리킨다.
 */
import { isSeq, type FxItem, type FxSeq, type FxStep } from './types';

/** 시퀀스를 모두 풀어 부품만 늘어놓는다 */
export function flattenItems(items: readonly FxItem[]): FxStep[] {
  const out: FxStep[] = [];
  for (const it of items) {
    if (isSeq(it)) out.push(...flattenItems(it.steps));
    else out.push(it);
  }
  return out;
}

/** 부품마다, 그 부품이 들어 있는 위치의 경로(뿌리 목록 기준) */
export function leafPaths(items: readonly FxItem[], base: number[] = []): number[][] {
  const out: number[][] = [];
  items.forEach((it, i) => {
    if (isSeq(it)) out.push(...leafPaths(it.steps, [...base, i]));
    else out.push([...base, i]);
  });
  return out;
}

/** 경로가 가리키는 목록(그 경로의 항목들이 들어 있는 배열). 없으면 null */
export function listAt(root: FxItem[], path: readonly number[]): FxItem[] | null {
  let list = root;
  for (const i of path) {
    const it = list[i];
    if (!it || !isSeq(it)) return null;
    list = it.steps;
  }
  return list;
}

export function itemAt(root: FxItem[], path: readonly number[]): FxItem | null {
  if (!path.length) return null;
  const list = listAt(root, path.slice(0, -1));
  return list ? (list[path[path.length - 1]] ?? null) : null;
}

export const seqAt = (root: FxItem[], path: readonly number[]): FxSeq | null => {
  const it = itemAt(root, path);
  return it && isSeq(it) ? it : null;
};

/** 목록 안의 부품 수(시퀀스 안까지) */
export const countLeaves = (items: readonly FxItem[]): number => flattenItems(items).length;
