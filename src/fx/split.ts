/**
 * 부품 "나누기": 여러 가지 일을 한꺼번에 하는 부품을, 같은 모습·같은 박자로 재생되는 더 작은 부품들로 바꾼다.
 * 결과는 원래 부품 이름의 시퀀스로 묶어서 돌려준다. 나눌 수 없는(이미 하나뿐인) 부품은 null.
 *
 * 박자를 맞추는 방법: 원래 부품이 스스로 기다리던 시간은 "대기" 부품으로 따로 떼어 낸다.
 * 기다리지 않고 바로 다음으로 넘어가는 부품(탄 한 발, 빔 쏘기, 베기 한 번, 대사 표시)을 새로 두어,
 * 탄이 날아가는 동안 다음 탄을 쏘는 것처럼 겹치는 동작도 그대로 재현한다.
 */
import { newStep, withDefaults } from './parts';
import { spriteMs, isSprite, SPRITES } from './sprites';
import type { FxItem, FxSeq, FxStep } from './types';

type Params = Record<string, string | number | boolean>;
const num = (p: Params, k: string) => Number(p[k]);
const str = (p: Params, k: string) => String(p[k]);
const bool = (p: Params, k: string) => p[k] === true;

const wait = (ms: number): FxStep => newStep('wait', { ms });
const impact = (): FxStep => newStep('impact');

/** 나누기 결과(시퀀스로 묶기 전의 부품들). 나눌 수 없으면 null */
export function splitParts(step: FxStep): FxItem[] | null {
  const p = withDefaults(step) as Params;
  switch (step.part) {
    case 'line':
      // 대사 표시 + 보여 주는 시간
      return [newStep('say', { text: str(p, 'text') }), wait(num(p, 'ms'))];

    case 'screenFlash':
      // 기다리지 않는 섬광은 이미 하나뿐. 기다리는 섬광은 섬광 + 대기
      return bool(p, 'wait') ? [newStep('screenFlash', { color: str(p, 'color'), ms: num(p, 'ms'), wait: false }), wait(num(p, 'ms'))] : null;

    case 'effect': {
      // 끝날 때까지 기다리는 이펙트만 나눈다: 이펙트(기다리지 않음) + 그 길이만큼 대기
      if (!bool(p, 'wait')) return null;
      const id = str(p, 'sprite');
      if (!isSprite(id)) return null;
      const dur = effectMs(id, num(p, 'ms'));
      return [newStep('effect', { ...p, wait: false }), wait(dur)];
    }

    case 'glow': {
      // 번쩍임 n 번을 한 번씩 나눈다(한 번의 길이는 전체 시간 / 횟수)
      const n = Math.max(1, Math.floor(num(p, 'times')));
      if (n < 2) return null;
      const each = num(p, 'ms') / n;
      const out: FxItem[] = [];
      for (let i = 0; i < n; i++) out.push(newStep('glowPulse', { ms: each, more: i < n - 1 }));
      return out;
    }

    case 'projectile': {
      const n = Math.max(1, Math.floor(num(p, 'count')));
      const out: FxItem[] = [];
      for (let i = 0; i < n; i++) {
        out.push(newStep('shot', { kind: str(p, 'kind'), ms: num(p, 'ms'), odd: i % 2 === 1, lead: i === 0, camera: str(p, 'camera'), hit: n >= 2 && i < n - 1 }));
        if (i < n - 1) out.push(wait(num(p, 'gap')));
      }
      // 마지막 탄이 닿을 때까지
      out.push(wait(num(p, 'ms')));
      out.push(newStep('camTarget', { camera: str(p, 'camera') }));
      if (bool(p, 'impact')) out.push(impact());
      return out;
    }

    case 'beam': {
      const total = num(p, 'ms');
      const out: FxItem[] = [
        newStep('beamStart', { scale: num(p, 'scale'), ms: total, camera: str(p, 'camera') }),
        wait(total * 0.3),
        newStep('camTarget', { camera: str(p, 'camera') }),
      ];
      if (bool(p, 'impact')) out.push(impact());
      return out;
    }

    case 'slash': {
      const out: FxItem[] = [];
      if (str(p, 'style') === 'finish') {
        out.push(newStep('stroke', { style: 'finish' }), newStep('shake', { strength: 4, ms: 220 }), wait(Math.max(num(p, 'ms'), 260)));
      } else {
        const n = Math.max(1, Math.floor(num(p, 'count')));
        for (let i = 0; i < n; i++) {
          out.push(newStep('stroke', { style: 'normal', odd: i % 2 === 1 }));
          out.push(wait(num(p, 'ms')));
        }
      }
      if (bool(p, 'impact')) out.push(impact());
      return out;
    }
    default:
      return null;
  }
}

/** 이펙트가 재생되는 시간: 반복 이펙트는 칸의 시간, 나머지는 그림의 길이 */
function effectMs(id: string, ms: number): number {
  // sprites 표의 loop 여부는 parts 의 재생과 같게 판단한다
  return LOOPING.has(id) ? ms : spriteMs(id as never);
}
const LOOPING = new Set(Object.entries(SPRITES).filter(([, s]) => 'loop' in s).map(([id]) => id));

/** 나눌 수 있는 부품인가 */
export const canSplit = (step: FxStep): boolean => splitParts(step) !== null;

/** 나눈 결과를 원래 부품 이름의 시퀀스로 묶어서 돌려준다 */
export function splitToSequence(step: FxStep, name: string): FxSeq | null {
  const parts = splitParts(step);
  return parts ? { seq: name, steps: parts } : null;
}
