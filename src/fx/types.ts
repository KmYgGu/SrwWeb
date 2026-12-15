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

/**
 * 시퀀스: 여러 단계를 하나로 묶은 것. 재생할 때는 풀어서 안의 단계를 차례로 보여 주므로 묶기 전과 똑같이 재생된다.
 * 편집기에서는 부품 카드 하나처럼 보이고, 들어가서 안을 고친다. 시퀀스 안에 시퀀스를 넣을 수도 있다.
 */
export interface FxSeq {
  seq: string;
  steps: FxItem[];
}

/** 연출 목록의 한 항목: 부품 하나 또는 시퀀스 */
export type FxItem = FxStep | FxSeq;

export const isSeq = (x: unknown): x is FxSeq =>
  !!x && typeof x === 'object' && typeof (x as FxSeq).seq === 'string' && Array.isArray((x as FxSeq).steps);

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
    /** graph path (path.ts text form); empty = default motion */
    | { type: 'path'; default: string }
  );

/**
 * 발사 지점: 공격 이펙트(총구 섬광·탄·빔·"앞면" 이펙트)가 나오는 자리.
 * x = 몸 가운데에서 상대 쪽으로 얼마나 나가는가, y = 발밑에서 얼마나 높은가. 둘 다 유닛 그림 칸(FIG)에 대한 비율이고,
 * 그림이 상대를 보도록 뒤집히는 것과 상관없이 x 는 늘 "상대 쪽"이 +다.
 */
export interface Muzzle {
  x: number;
  y: number;
}
/** 기본값: 예전의 고정 위치(앞면 0.32, 몸 중심 높이 0.45)와 같다 */
export const DEFAULT_MUZZLE: Readonly<Muzzle> = { x: 0.32, y: 0.45 };
/** 편집기·검사가 받아 주는 범위 */
export const MUZZLE_RANGE = { x: [-1, 1.5], y: [-0.2, 1.5] } as const;

/** 유닛 하나의 연출. 무기 이름마다 단계 목록을 둔다. 없는 무기는 무기 종류에 맞는 기본 연출을 쓴다 */
export interface UnitFx {
  /** 유닛 그림이 바라보는 방향. 상대를 보도록 화면이 알아서 뒤집는다 */
  facing?: 'left' | 'right';
  /** 이 유닛의 발사 지점. 없으면 기본값 */
  muzzle?: Muzzle;
  /** 무기 이름별 발사 지점(이 무기만 다를 때). 없으면 유닛의 발사 지점 */
  weaponMuzzle?: Record<string, Muzzle>;
  weapons?: Record<string, FxItem[]>;
}

export type FxData = Record<string, UnitFx>;
