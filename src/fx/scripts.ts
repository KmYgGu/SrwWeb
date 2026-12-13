/**
 * 유닛·무기별 연출 데이터. scripts.json 은 연출 편집기(fx-tool.html)가 저장한다.
 * 데이터가 없는 무기는 무기 종류에 맞는 기본 연출을 쓰므로, 어떤 유닛이든 연출 없이 비는 일은 없다.
 */
import type { WeaponDef } from '../core/types';
import { newStep } from './parts';
import raw from './scripts.json';
import type { FxData, FxStep } from './types';

export const FX_DATA = raw as unknown as FxData;

/**
 * 무기 종류만 보고 만드는 기본 연출. 필살기(기력 제한)에는 컷인이 붙는다.
 *  - 사격: 자기만 보이는 화면에서 쏜다 → 탄이 화면 밖으로 나가면 맞는 쪽 화면으로 전환 → 맞거나 피한다.
 *          필살기는 에너지를 모아 굵은 빔을 쏜다
 *  - 격투: 자기만 보이는 화면에서 화면 밖으로 돌진 → 전환 → 상대에게 뛰어들어 베고 뒤로 물러난다.
 *          필살기는 연속으로 벤 뒤 일섬으로 끝낸다
 */
export function defaultScript(w: WeaponDef): FxStep[] {
  const steps: FxStep[] = [];
  if (w.minMorale) steps.push(newStep('cutin'));
  steps.push(newStep('line'));
  const finisher = !!w.minMorale;
  if (w.kind === 'melee') {
    steps.push(newStep('exit'), newStep('camera'), newStep('enter'));
    if (finisher) steps.push(newStep('slash', { count: 3, impact: false }), newStep('slash', { style: 'finish' }));
    else steps.push(newStep('slash'));
    steps.push(newStep('move', { dx: -60, ms: 220 }));
  } else if (finisher) {
    steps.push(newStep('effect', { sprite: 'charge' }), newStep('beam', { scale: 1.3 }));
  } else {
    steps.push(newStep('projectile'));
  }
  return steps;
}

export function scriptFor(data: FxData, unitId: string, w: WeaponDef): FxStep[] {
  return data[unitId]?.weapons?.[w.name] ?? defaultScript(w);
}

export const facingOf = (data: FxData, unitId: string) => data[unitId]?.facing ?? 'right';
