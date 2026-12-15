/**
 * 연출 데이터(scripts.json) 검사. 편집기 저장(vite.config.ts 의 fx-save)과 npm run check 가 같은 검사를 쓴다.
 * 부품 표(parts.ts)의 칸(fields) 정의를 기준으로 본다: 모르는 부품·모르는 칸·범위 밖 숫자·틀린 선택지는 거절한다.
 * 빠진 칸은 괜찮다(재생할 때 기본값으로 채운다).
 */
import type { RosterEntry } from '../core/types';
import { isPart, PARTS, type PartDef } from './parts';
import { checkPath } from './path';
import { isSeq, MUZZLE_RANGE, type Field, type FxItem, type FxStep, type ParamValue } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** 칸 하나의 값이 맞는지. 맞으면 null, 틀리면 이유 */
export function checkFieldValue(f: Field, v: unknown): string | null {
  switch (f.type) {
    case 'number': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return '숫자가 아닙니다';
      if (f.min !== undefined && v < f.min) return `${f.min} 보다 작습니다`;
      if (f.max !== undefined && v > f.max) return `${f.max} 보다 큽니다`;
      return null;
    }
    case 'bool':
      return typeof v === 'boolean' ? null : '참/거짓이 아닙니다';
    case 'select':
      return typeof v === 'string' && f.options.some(([o]) => o === v) ? null : '없는 선택지입니다';
    case 'color':
      return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? null : '색(#rrggbb)이 아닙니다';
    case 'text':
      return typeof v === 'string' ? null : '글자가 아닙니다';
    case 'path':
      return checkPath(v);
  }
}

/** 발사 지점 하나 검사. 맞으면 null, 틀리면 이유 */
export function checkMuzzle(m: unknown): string | null {
  if (!isObj(m)) return '발사 지점 모양이 맞지 않습니다';
  for (const k of Object.keys(m)) if (k !== 'x' && k !== 'y') return `모르는 칸 "${k}"`;
  for (const k of ['x', 'y'] as const) {
    const v = m[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${k} 가 숫자가 아닙니다`;
    const [lo, hi] = MUZZLE_RANGE[k];
    if (v < lo || v > hi) return `${k} 는 ${lo}~${hi} 사이여야 합니다 (${v})`;
  }
  return null;
}

/** 단계 하나 검사. 틀린 곳들의 설명을 돌려준다 */
export function checkStep(s: unknown): string[] {
  if (!isObj(s) || typeof s.part !== 'string') return ['부품 이름(part)이 없습니다'];
  if (!isPart(s.part)) return [`모르는 부품 "${s.part}"`];
  const def = PARTS[s.part] as PartDef;
  const errs: string[] = [];
  for (const [k, v] of Object.entries(s)) {
    if (k === 'part') continue;
    const f = def.fields.find((x) => x.key === k);
    if (!f) {
      errs.push(`${def.label}: 모르는 칸 "${k}"`);
      continue;
    }
    const e = checkFieldValue(f, v);
    if (e) errs.push(`${def.label}.${f.label}: ${e} (${JSON.stringify(v)})`);
  }
  return errs;
}

/**
 * 연출 데이터 전체 검사. roster 를 주면 유닛·무기 이름도 실제로 있는지 본다.
 * 문제가 없으면 빈 배열.
 */
export function checkFxData(data: unknown, roster?: readonly RosterEntry[]): string[] {
  if (!isObj(data)) return ['연출 데이터 모양이 맞지 않습니다'];
  const errs: string[] = [];
  for (const [uid, u] of Object.entries(data)) {
    const entry = roster?.find((r) => r.unit.id === uid);
    if (roster && !entry) errs.push(`없는 유닛 "${uid}"`);
    if (!isObj(u)) {
      errs.push(`${uid}: 모양이 맞지 않습니다`);
      continue;
    }
    for (const k of Object.keys(u)) if (k !== 'facing' && k !== 'weapons' && k !== 'muzzle' && k !== 'weaponMuzzle') errs.push(`${uid}: 모르는 항목 "${k}"`);
    if (u.facing !== undefined && u.facing !== 'left' && u.facing !== 'right') errs.push(`${uid}: 그림 방향은 left/right 만 됩니다`);
    if (u.muzzle !== undefined) {
      const e = checkMuzzle(u.muzzle);
      if (e) errs.push(`${uid}: 발사 지점 ${e}`);
    }
    if (u.weaponMuzzle !== undefined) {
      if (!isObj(u.weaponMuzzle)) errs.push(`${uid}: weaponMuzzle 모양이 맞지 않습니다`);
      else {
        for (const [wn, m] of Object.entries(u.weaponMuzzle)) {
          if (entry && !entry.unit.weapons.some((w) => w.name === wn)) errs.push(`${uid}: 없는 무기 "${wn}" 의 발사 지점`);
          const e = checkMuzzle(m);
          if (e) errs.push(`${uid}/${wn}: 발사 지점 ${e}`);
        }
      }
    }
    if (u.weapons === undefined) continue;
    if (!isObj(u.weapons)) {
      errs.push(`${uid}: weapons 모양이 맞지 않습니다`);
      continue;
    }
    for (const [wn, steps] of Object.entries(u.weapons)) {
      if (entry && !entry.unit.weapons.some((w) => w.name === wn)) errs.push(`${uid}: 없는 무기 "${wn}"`);
      if (!Array.isArray(steps)) {
        errs.push(`${uid}/${wn}: 단계 목록이 아닙니다`);
        continue;
      }
      steps.forEach((s, i) => {
        for (const e of checkItem(s)) errs.push(`${uid}/${wn} ${i + 1}번: ${e}`);
      });
    }
  }
  return errs;
}

/** 시퀀스 중첩 한도 */
export const MAX_SEQ_DEPTH = 8;

/** 목록의 항목 하나(부품 또는 시퀀스) 검사 */
export function checkItem(s: unknown, depth = 0): string[] {
  if (s && typeof s === 'object' && !Array.isArray(s) && 'seq' in (s as object)) {
    const o = s as Record<string, unknown>;
    const errs: string[] = [];
    for (const k of Object.keys(o)) if (k !== 'seq' && k !== 'steps') errs.push('시퀀스: 모르는 칸 "' + k + '"');
    if (typeof o.seq !== 'string') errs.push('시퀀스 이름은 글자여야 합니다');
    else if (o.seq.length > 60) errs.push('시퀀스 이름은 60자까지입니다');
    if (depth >= MAX_SEQ_DEPTH) errs.push('시퀀스는 ' + MAX_SEQ_DEPTH + ' 단계까지만 겹칠 수 있습니다');
    if (!Array.isArray(o.steps)) {
      errs.push('시퀀스 안의 단계 목록이 없습니다');
      return errs;
    }
    o.steps.forEach((x, i) => {
      for (const e of checkItem(x, depth + 1)) errs.push('시퀀스 ' + (i + 1) + '번: ' + e);
    });
    return errs;
  }
  return checkStep(s);
}

/** 부품 표에 없는 칸을 뺀 단계(편집기가 저장 전에 정리할 때 쓴다). 모르는 부품은 그대로 둔다 */
/** 부품 표에 없는 칸을 빼고, 시퀀스는 안까지 정리한다 */
export function knownItemsOnly(s: FxItem): FxItem {
  if (isSeq(s)) return { seq: s.seq, steps: s.steps.map(knownItemsOnly) };
  return knownFieldsOnly(s);
}

export function knownFieldsOnly(s: FxStep): FxStep {
  if (!isPart(s.part)) return s;
  const keys = new Set((PARTS[s.part] as PartDef).fields.map((f) => f.key));
  const out: FxStep = { part: s.part };
  for (const [k, v] of Object.entries(s) as [string, ParamValue][]) if (k !== 'part' && keys.has(k)) out[k] = v;
  return out;
}
