
/**
 * 그래프 궤적: 부품의 움직임을 점들로 직접 그린 길.
 * 저장 모양(글자 하나): "x,y;x,y;...|t,v;t,v;...|구간:cx,cy;...|속도구간:ct,cv;..."
 *  - 첫째: 길 위의 점들(차례대로 같은 시간 간격으로 지나간다). x 는 앞으로(+)/뒤로(-), y 는 위로(+)/아래로(-).
 *  - 둘째(| 다음, 없어도 됨): 속도 곡선. t 는 시간(0~1), v 는 길을 따라간 정도(0~1). 없으면 일정한 속도.
 *  - 셋째: 휘어진 구간. "구간 번호:조종점 x,y". 없으면 곧은 구간.
 *  - 넷째: 속도 곡선의 휘어진 구간. "구간 번호:조종점 t,v".
 * 셋째·넷째가 없는 예전 저장 값은 곧은 구간으로 읽는다.
 * 빈 글자("")면 부품의 기본 움직임을 쓴다.
 */
export interface PathPt {
  x: number;
  y: number;
}
export interface SpeedPt {
  t: number;
  v: number;
}
export interface MotionPath {
  pts: PathPt[];
  speed: SpeedPt[];
  /** 구간마다 조종점(2차 베지에). null 이면 곧은 구간. 없으면 모두 곧다 */
  curves?: (PathPt | null)[];
  speedCurves?: (SpeedPt | null)[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

const encCurves = <A extends object>(cs: (A | null)[] | undefined, k1: string, k2: string) =>
  (cs ?? [])
    .map((c, i) => (c ? i + ':' + r3((c as Record<string, number>)[k1]) + ',' + r3((c as Record<string, number>)[k2]) : ''))
    .filter(Boolean)
    .join(';');

export function encodePath(p: MotionPath): string {
  const a = p.pts.map((q) => r3(q.x) + ',' + r3(q.y)).join(';');
  const b = p.speed.map((q) => r3(q.t) + ',' + r3(q.v)).join(';');
  const c = encCurves(p.curves, 'x', 'y');
  const d = encCurves(p.speedCurves, 't', 'v');
  let s = a;
  if (b || c || d) s += '|' + b;
  if (c || d) s += '|' + c;
  if (d) s += '|' + d;
  return s;
}

function readPairs(part: string, k1: string, k2: string): Record<string, number>[] | null {
  if (!part.trim()) return [];
  const out: Record<string, number>[] = [];
  for (const seg of part.split(';')) {
    const xy = seg.split(',');
    if (xy.length !== 2) return null;
    const x = Number(xy[0]);
    const y = Number(xy[1]);
    if (xy[0].trim() === '' || xy[1].trim() === '' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    out.push({ [k1]: x, [k2]: y });
  }
  return out;
}

function readCurves<A>(part: string, k1: string, k2: string, segments: number): (A | null)[] | null {
  const out: (A | null)[] = new Array(Math.max(0, segments)).fill(null);
  if (!part.trim()) return out;
  for (const seg of part.split(';')) {
    const m = /^(\d+):([^:]+)$/.exec(seg.trim());
    if (!m) return null;
    const i = Number(m[1]);
    if (i >= segments) return null;
    const pr = readPairs(m[2], k1, k2);
    if (!pr || pr.length !== 1) return null;
    out[i] = pr[0] as A;
  }
  return out;
}

/** 저장된 글자를 읽는다. 모양이 틀리거나 점이 2개 미만이면 null */
export function decodePath(s: unknown): MotionPath | null {
  if (typeof s !== 'string' || !s.trim()) return null;
  const parts = s.split('|');
  if (parts.length > 4) return null;
  const [a, b = '', c = '', d = ''] = parts;
  const pts = readPairs(a, 'x', 'y') as PathPt[] | null;
  const speed = readPairs(b, 't', 'v') as SpeedPt[] | null;
  if (!pts || !speed || pts.length < 2) return null;
  if (speed.length === 1) return null;
  const curves = readCurves<PathPt>(c, 'x', 'y', pts.length - 1);
  const speedCurves = readCurves<SpeedPt>(d, 't', 'v', Math.max(0, speed.length - 1));
  if (!curves || !speedCurves) return null;
  const out: MotionPath = { pts, speed };
  if (curves.some(Boolean)) out.curves = curves;
  if (speedCurves.some(Boolean)) out.speedCurves = speedCurves;
  return out;
}

/** 검사: 맞으면 null, 틀리면 이유 */
export function checkPath(s: unknown): string | null {
  if (typeof s !== 'string') return '글자가 아닙니다';
  if (s === '') return null;
  if (s.length > 3000) return '너무 깁니다';
  const p = decodePath(s);
  if (!p) return '궤적 모양이 아닙니다';
  if (p.pts.length > 40) return '궤적 점은 40개까지입니다';
  if (p.speed.length > 40) return '속도 점은 40개까지입니다';
  for (const q of p.pts) if (Math.abs(q.x) > 1500 || Math.abs(q.y) > 1500) return '궤적 점은 -1500~1500 사이여야 합니다';
  for (const q of p.curves ?? []) if (q && (Math.abs(q.x) > 1500 || Math.abs(q.y) > 1500)) return '곡선 조종점은 -1500~1500 사이여야 합니다';
  let last = -Infinity;
  for (const q of p.speed) {
    if (q.t < 0 || q.t > 1 || q.v < -0.5 || q.v > 1.5) return '속도 점은 시간 0~1, 진행 -0.5~1.5 사이여야 합니다';
    if (q.t < last) return '속도 점은 시간 순서여야 합니다';
    last = q.t;
  }
  for (const q of p.speedCurves ?? []) if (q && (q.t < -0.5 || q.t > 1.5 || q.v < -1 || q.v > 2)) return '속도 곡선 조종점이 범위를 벗어났습니다';
  return null;
}

const q1 = <T extends object>(a: T, c: T, b: T, k: string, u: number) => {
  const A = (a as Record<string, number>)[k];
  const C = (c as Record<string, number>)[k];
  const B = (b as Record<string, number>)[k];
  return (1 - u) * (1 - u) * A + 2 * (1 - u) * u * C + u * u * B;
};

/** 2차 베지에 곡선 위의 점 */
export function bez(a: PathPt, c: PathPt, b: PathPt, u: number): PathPt {
  return { x: q1(a, c, b, 'x', u), y: q1(a, c, b, 'y', u) };
}

/** 시간 k(0~1) 에서의 진행 정도 */
export function speedAt(speed: SpeedPt[], k: number, curves?: (SpeedPt | null)[]): number {
  if (!speed.length) return k;
  const idx = speed.map((_, i) => i).sort((i, j) => speed[i].t - speed[j].t);
  const pts = idx.map((i) => speed[i]);
  const sorted = idx.every((v, i) => v === i);
  if (k <= pts[0].t) return pts[0].t <= 0 ? pts[0].v : (pts[0].v * k) / pts[0].t;
  for (let i = 1; i < pts.length; i++) {
    if (k <= pts[i].t) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = sorted ? curves?.[i - 1] : null;
      if (c && b.t > a.t) {
        // 가로(시간)가 k 가 되는 곡선 매개변수 u 를 찾는다
        let lo = 0;
        let hi = 1;
        for (let n = 0; n < 30; n++) {
          const mid = (lo + hi) / 2;
          if (q1(a, c, b, 't', mid) < k) lo = mid;
          else hi = mid;
        }
        return q1(a, c, b, 'v', (lo + hi) / 2);
      }
      const f = b.t === a.t ? 1 : (k - a.t) / (b.t - a.t);
      return a.v + (b.v - a.v) * f;
    }
  }
  const e = pts[pts.length - 1];
  return e.t >= 1 ? e.v : e.v + ((1 - e.v) * (k - e.t)) / (1 - e.t);
}

/** 길을 따라 u(0~1) 만큼 간 자리. 구간마다 같은 시간이 걸린다(같은 점이 이어지면 그 동안 멈춘다). 휜 구간은 곡선을 따라간다 */
export function pointAt(pts: PathPt[], u: number, curves?: (PathPt | null)[]): PathPt {
  if (pts.length === 1) return pts[0];
  const f = Math.min(1, Math.max(0, u)) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const q = f - i;
  const c = curves?.[i];
  if (c) return bez(pts[i], c, pts[i + 1], q);
  return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * q, y: pts[i].y + (pts[i + 1].y - pts[i].y) * q };
}

/** 시간 k 에서의 자리 */
export function pathAt(p: MotionPath, k: number): PathPt {
  return pointAt(p.pts, speedAt(p.speed, k, p.speedCurves), p.curves);
}

/**
 * 기본 움직임을 점들로 옮긴다(예전 방식: 여러 점을 고르게 찍는다).
 */
export function samplePath(at: (k: number) => PathPt, n = 8): MotionPath {
  const pts: PathPt[] = [];
  for (let i = 0; i <= n; i++) pts.push(at(i / n));
  return { pts, speed: [] };
}
