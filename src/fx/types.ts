/**
 * 전투 연출 데이터의 모양. 연출은 "부품을 순서대로 늘어놓은 목록"이고,
 * 각 부품의 값은 부품 표(parts.ts)가 정한 칸(Field)에 맞춰 들어간다.
 */
export type ParamValue = string | number | boolean;

/** 연출 한 단계. part 는 부품 이름, 나머지는 그 부품의 값이다 */
export interface FxStep {
  part: string;
  [key: string]: ParamValue;
}

interface FieldBase {
  key: string;
  label: string;
  hint?: string;
}

export type Field = FieldBase &
  (
    | { type: 'number'; default: number; min?: number; max?: number; step?: number }
    | { type: 'text'; default: string }
    | { type: 'color'; default: string }
    | { type: 'bool'; default: boolean }
    | { type: 'select'; default: string; options: [value: string, label: string][] }
  );

/** 유닛 하나의 연출. 무기 이름마다 단계 목록을 둔다. 없는 무기는 무기 종류에 맞는 기본 연출을 쓴다 */
export interface UnitFx {
  /** 유닛 그림이 바라보는 방향. 상대를 보도록 화면이 알아서 뒤집는다 */
  facing?: 'left' | 'right';
  weapons?: Record<string, FxStep[]>;
}

export type FxData = Record<string, UnitFx>;
