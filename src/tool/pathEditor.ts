
/**
 * 그래프 궤적 편집기: 부품 카드 안에서 이동 길을 점 끌기로, 속도(시간→진행)를 곡선 끌기로 고친다.
 * 터치에서도 되도록 점을 크게 잡는다.
 *  - 처음 켜면 기본 움직임을 최소한의 점(과 곡선)으로 보여 준다.
 *  - "점 추가"는 고른 구간 가운데에 점을 넣고, "곡선 추가"는 고른 구간을 휘게 한다(조종점을 끌어 모양을 바꾼다). "직선으로"는 되돌린다.
 *  - 뒤에 보이는 전투 화면 크기(화면)와 시작 자리를 같은 비율로 그린다.
 */
import { bez, decodePath, encodePath, pathAt, speedAt, type MotionPath, type PathPt, type SpeedPt } from '../fx/path';

export interface ScreenFrame {
  /** 화면 네모(그래프 좌표: 앞으로, 위로) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 시작 자리 */
  sx: number;
  sy: number;
}

export interface PathEditorOpts {
  /** 저장된 값("" 이면 기본 움직임) */
  value: string;
  /** 기본 움직임을 시간 k 에서의 자리(앞으로, 위로)로 */
  defaultAt: (k: number) => PathPt;
  /** 처음 켤 때와 "기본값으로"에 쓸 최소한의 점. 없으면 defaultAt 을 여러 점 찍는다 */
  defaultPath?: () => MotionPath;
  /** 화면 네모와 시작 자리 */
  frame?: () => ScreenFrame | null;
  /** 컷인처럼 화면 기준이면 x 이름 */
  axisX?: string;
  onChange: (value: string, commit: boolean) => void;
}

const SAMPLES = 12;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function defaultMotion(at: (k: number) => PathPt): MotionPath {
  const pts: PathPt[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const q = at(i / SAMPLES);
    pts.push({ x: r3(q.x), y: r3(q.y) });
  }
  return { pts, speed: [] };
}

const editors = new Set<() => void>();
/** 미리보기가 부품 시작 자리를 새로 적은 뒤, 화면 틀을 다시 그리게 한다 */
export function repaintPathEditors() {
  for (const f of editors) f();
}

export function pathEditor(o: PathEditorOpts): HTMLElement {
  const box = document.createElement('div');
  box.className = 'pathed';
  let cur: MotionPath | null = decodePath(o.value);
  let mode: 'path' | 'speed' = 'path';

  const bar = document.createElement('div');
  bar.className = 'pathed-bar';
  const mkBtn = (text: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    return b;
  };
  const toggle = mkBtn('');
  const bPath = mkBtn('궤적');
  const bSpeed = mkBtn('속도');
  const bAdd = mkBtn('점 추가');
  const bCurve = mkBtn('곡선 추가');
  const bDel = mkBtn('점 빼기');
  const bReset = mkBtn('기본값으로');
  bar.append(toggle, bPath, bSpeed, bAdd, bCurve, bDel, bReset);
  const cv = document.createElement('canvas');
  cv.className = 'pathed-cv';
  cv.width = 320;
  cv.height = 200;
  const hint = document.createElement('div');
  hint.className = 'pathed-hint';
  box.append(bar, cv, hint);

  /** 고른 점 */
  let sel = -1;
  /** 고른 조종점(구간 번호). 없으면 -1 */
  let selH = -1;
  const snapUnit = (v: number, sc: number) => (sc > 40 ? r3(v) : Math.round(v));

  const commit = (c: boolean) => o.onChange(cur ? encodePath(cur) : '', c);
  const fresh = () => (o.defaultPath ? o.defaultPath() : defaultMotion(o.defaultAt));

  // ---- 지금 보고 있는 쪽(궤적/속도)의 점과 구간 ----
  type P = { a: number; b: number };
  const nodes = (): P[] => (!cur ? [] : mode === 'path' ? cur.pts.map((q) => ({ a: q.x, b: q.y })) : cur.speed.map((q) => ({ a: q.t, b: q.v })));
  const curves = (): (P | null)[] => {
    if (!cur) return [];
    const n = Math.max(0, nodes().length - 1);
    const src = mode === 'path' ? cur.curves : cur.speedCurves;
    return Array.from({ length: n }, (_, i) => {
      const c = src?.[i];
      if (!c) return null;
      return mode === 'path' ? { a: (c as PathPt).x, b: (c as PathPt).y } : { a: (c as SpeedPt).t, b: (c as SpeedPt).v };
    });
  };
  const setNode = (i: number, p: P) => {
    if (!cur) return;
    if (mode === 'path') cur.pts[i] = { x: p.a, y: p.b };
    else cur.speed[i] = { t: p.a, v: p.b };
  };
  const setCurve = (i: number, p: P | null) => {
    if (!cur) return;
    const n = Math.max(0, nodes().length - 1);
    if (mode === 'path') {
      const cs = Array.from({ length: n }, (_, k) => cur!.curves?.[k] ?? null);
      cs[i] = p ? { x: p.a, y: p.b } : null;
      cur.curves = cs.some(Boolean) ? cs : undefined;
    } else {
      const cs = Array.from({ length: n }, (_, k) => cur!.speedCurves?.[k] ?? null);
      cs[i] = p ? { t: p.a, v: p.b } : null;
      cur.speedCurves = cs.some(Boolean) ? cs : undefined;
    }
  };
  const insertNode = (i: number, p: P) => {
    if (!cur) return;
    if (mode === 'path') cur.pts.splice(i, 0, { x: p.a, y: p.b });
    else cur.speed.splice(i, 0, { t: p.a, v: p.b });
  };
  const removeNode = (i: number) => {
    if (!cur) return;
    if (mode === 'path') cur.pts.splice(i, 1);
    else cur.speed.splice(i, 1);
  };
  const setCurvesAll = (cs: (P | null)[]) => {
    if (!cur) return;
    if (mode === 'path') cur.curves = cs.some(Boolean) ? cs.map((c) => (c ? { x: c.a, y: c.b } : null)) : undefined;
    else cur.speedCurves = cs.some(Boolean) ? cs.map((c) => (c ? { t: c.a, v: c.b } : null)) : undefined;
  };

  /** 고른 점이 속한 구간: 그 점에서 시작하는 구간, 끝점이면 마지막 구간 */
  const segOfSel = () => {
    const n = nodes().length;
    if (n < 2) return -1;
    if (selH >= 0) return selH;
    if (sel < 0) return n - 2;
    return Math.min(sel, n - 2);
  };

  const bezP = (a: P, c: P, b: P, u: number): P => ({ a: (1 - u) * (1 - u) * a.a + 2 * (1 - u) * u * c.a + u * u * b.a, b: (1 - u) * (1 - u) * a.b + 2 * (1 - u) * u * c.b + u * u * b.b });
  const mid = (a: P, b: P): P => ({ a: (a.a + b.a) / 2, b: (a.b + b.b) / 2 });

  function paint() {
    const on = !!cur;
    toggle.textContent = on ? '그래프 궤적: 켬' : '그래프 궤적: 끔(기본 움직임)';
    toggle.classList.toggle('on', on);
    for (const b of [bPath, bSpeed, bAdd, bCurve, bDel, bReset]) b.disabled = !on;
    bPath.classList.toggle('on', mode === 'path');
    bSpeed.classList.toggle('on', mode === 'speed');
    const sg = on ? segOfSel() : -1;
    const curved = sg >= 0 && !!curves()[sg];
    bCurve.textContent = curved ? '직선으로' : '곡선 추가';
    cv.hidden = !on;
    hint.hidden = !on;
    hint.textContent =
      mode === 'path'
        ? '점을 끌어 길을 바꿉니다. 빈 곳을 누르면 점이 늘어납니다. 작은 점은 곡선 조종점입니다. 구간마다 같은 시간이 걸립니다. 가로: ' + (o.axisX ?? '앞으로(+)') + ', 세로: 위로(+)'
        : '점을 끌어 속도를 바꿉니다. 가로: 시간, 세로: 길을 따라간 정도. 작은 점은 곡선 조종점입니다.';
    if (!on || !cur) return;
    const g = cv.getContext('2d')!;
    const w = cv.width;
    const h = cv.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#0e1322';
    g.fillRect(0, 0, w, h);
    if (mode === 'path') {
      const m = mapPath(cur);
      painted = m;
      // 보이는 전투 화면
      const fr = o.frame?.();
      if (fr) {
        const X0 = m.X(Math.min(fr.x0, fr.x1));
        const X1 = m.X(Math.max(fr.x0, fr.x1));
        const Y0 = m.Y(Math.max(fr.y0, fr.y1));
        const Y1 = m.Y(Math.min(fr.y0, fr.y1));
        g.fillStyle = 'rgba(120,160,255,0.07)';
        g.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
        g.strokeStyle = '#6f86c9';
        g.lineWidth = 1.5;
        g.setLineDash([5, 4]);
        g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
        g.setLineDash([]);
        g.fillStyle = '#9fb2e6';
        g.font = 'bold 11px sans-serif';
        g.textAlign = 'left';
        g.textBaseline = 'top';
        g.fillText('화면', X0 + 4, Y0 + 3);
        // 시작 자리
        const sx = m.X(fr.sx);
        const sy = m.Y(fr.sy);
        g.strokeStyle = '#9fe0a0';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(sx - 7, sy);
        g.lineTo(sx + 7, sy);
        g.moveTo(sx, sy - 7);
        g.lineTo(sx, sy + 7);
        g.stroke();
      }
      g.strokeStyle = '#2a3350';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(m.X(0), 0);
      g.lineTo(m.X(0), h);
      g.moveTo(0, m.Y(0));
      g.lineTo(w, m.Y(0));
      g.stroke();
      g.strokeStyle = '#7fd0ff';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i <= 160; i++) {
        const q = pathAt(cur, i / 160);
        if (i) g.lineTo(m.X(q.x), m.Y(q.y));
        else g.moveTo(m.X(q.x), m.Y(q.y));
      }
      g.stroke();
      // 곡선 조종점
      const cs = curves();
      cs.forEach((c, i) => {
        if (!c) return;
        const a = cur!.pts[i];
        const b = cur!.pts[i + 1];
        g.strokeStyle = '#c08cff';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(m.X(a.x), m.Y(a.y));
        g.lineTo(m.X(c.a), m.Y(c.b));
        g.lineTo(m.X(b.x), m.Y(b.y));
        g.stroke();
        g.beginPath();
        g.arc(m.X(c.a), m.Y(c.b), i === selH ? 7 : 5, 0, Math.PI * 2);
        g.fillStyle = '#c08cff';
        g.fill();
        if (i === selH) {
          g.strokeStyle = '#fff';
          g.lineWidth = 2;
          g.stroke();
        }
      });
      cur.pts.forEach((q, i) => {
        g.beginPath();
        g.arc(m.X(q.x), m.Y(q.y), i === sel && selH < 0 ? 9 : 7, 0, Math.PI * 2);
        g.fillStyle = i === 0 ? '#9fe0a0' : i === cur!.pts.length - 1 ? '#ff9f9f' : '#ffd24a';
        g.fill();
        if (i === sel && selH < 0) {
          g.strokeStyle = '#fff';
          g.lineWidth = 2;
          g.stroke();
        }
      });
    } else {
      const m = speedMap();
      if (!cur.speed.length) {
        // 속도 곡선이 없으면 일정한 속도로 보여 준다
      }
      g.strokeStyle = '#2a3350';
      g.strokeRect(m.X(0), m.Y(1.2), m.X(1) - m.X(0), m.Y(-0.2) - m.Y(1.2));
      g.strokeStyle = '#3a4568';
      g.beginPath();
      g.moveTo(m.X(0), m.Y(0));
      g.lineTo(m.X(1), m.Y(0));
      g.moveTo(m.X(0), m.Y(1));
      g.lineTo(m.X(1), m.Y(1));
      g.stroke();
      g.strokeStyle = '#ffb86b';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const v = speedAt(cur.speed, t, cur.speedCurves);
        if (i) g.lineTo(m.X(t), m.Y(v));
        else g.moveTo(m.X(t), m.Y(v));
      }
      g.stroke();
      const sp = cur.speed.length ? cur.speed : [{ t: 0, v: 0 }, { t: 1, v: 1 }];
      if (cur.speed.length) {
        curves().forEach((c, i) => {
          if (!c) return;
          g.strokeStyle = '#c08cff';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(m.X(sp[i].t), m.Y(sp[i].v));
          g.lineTo(m.X(c.a), m.Y(c.b));
          g.lineTo(m.X(sp[i + 1].t), m.Y(sp[i + 1].v));
          g.stroke();
          g.beginPath();
          g.arc(m.X(c.a), m.Y(c.b), i === selH ? 7 : 5, 0, Math.PI * 2);
          g.fillStyle = '#c08cff';
          g.fill();
          if (i === selH) {
            g.strokeStyle = '#fff';
            g.lineWidth = 2;
            g.stroke();
          }
        });
      }
      sp.forEach((q, i) => {
        g.beginPath();
        g.arc(m.X(q.t), m.Y(q.v), i === sel && selH < 0 ? 9 : 7, 0, Math.PI * 2);
        g.fillStyle = '#ffd24a';
        g.fill();
      });
    }
  }

  function mapPath(p: MotionPath) {
    const xs = p.pts.map((q) => q.x);
    const ys = p.pts.map((q) => q.y);
    for (const c of p.curves ?? []) if (c) {
      xs.push(c.x);
      ys.push(c.y);
    }
    const fr = o.frame?.();
    if (fr) {
      xs.push(fr.x0, fr.x1, fr.sx);
      ys.push(fr.y0, fr.y1, fr.sy);
    }
    let minX = Math.min(0, ...xs);
    let maxX = Math.max(0, ...xs);
    let minY = Math.min(0, ...ys);
    let maxY = Math.max(0, ...ys);
    const pad = Math.max(4, Math.max(maxX - minX, maxY - minY) * 0.08);
    minX -= pad;
    maxX += pad;
    minY -= pad;
    maxY += pad;
    const w = cv.width;
    const h = cv.height;
    const sc = Math.min(w / (maxX - minX), h / (maxY - minY));
    const ox = (w - (maxX - minX) * sc) / 2;
    const oy = (h - (maxY - minY) * sc) / 2;
    return {
      sc,
      X: (x: number) => ox + (x - minX) * sc,
      Y: (y: number) => h - oy - (y - minY) * sc,
      ix: (px: number) => minX + (px - ox) / sc,
      iy: (py: number) => minY + (h - oy - py) / sc,
    };
  }
  let locked: ReturnType<typeof mapPath> | null = null;
  /** 마지막으로 그린 좌표 변환. 누를 때 이것을 써야 보이는 그림과 집는 자리가 맞는다(미리보기가 다시 돌면 화면 틀 계산이 잠깐 달라질 수 있다) */
  let painted: ReturnType<typeof mapPath> | null = null;

  const pos = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * cv.width) / r.width, y: ((e.clientY - r.top) * cv.height) / r.height };
  };
  const speedMap = () => {
    const pad = 16;
    const w = cv.width;
    const h = cv.height;
    return {
      X: (t: number) => pad + t * (w - pad * 2),
      Y: (v: number) => h - pad - ((v + 0.2) / 1.4) * (h - pad * 2),
      it: (px: number) => (px - pad) / (w - pad * 2),
      iv: (py: number) => (h - pad - py) / (h - pad * 2) * 1.4 - 0.2,
    };
  };
  /** 화면 좌표로 바꾸는 함수 */
  const toScreen = (p: P): { x: number; y: number } => {
    if (mode === 'path' && locked) return { x: locked.X(p.a), y: locked.Y(p.b) };
    const m = speedMap();
    return { x: m.X(p.a), y: m.Y(p.b) };
  };

  let dragging = false;
  let moved = false;
  cv.addEventListener('pointerdown', (e) => {
    if (!cur) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const p = pos(e);
    if (mode === 'path') locked = painted ?? mapPath(cur);
    if (mode === 'speed' && !cur.speed.length) cur.speed = [{ t: 0, v: 0 }, { t: 1, v: 1 }];
    // 조종점 먼저(작아서 점보다 먼저 본다)
    let bh = -1;
    let bhd = 16;
    curves().forEach((c, i) => {
      if (!c) return;
      const s = toScreen(c);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bhd) {
        bhd = d;
        bh = i;
      }
    });
    let best = -1;
    let bd = 18;
    nodes().forEach((q, i) => {
      const s = toScreen(q);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0 && (bh < 0 || bd <= bhd)) {
      sel = best;
      selH = -1;
    } else if (bh >= 0) {
      selH = bh;
      sel = -1;
    } else if (mode === 'path' && cur.pts.length < 40 && locked) {
      // 빈 곳: 가장 가까운 구간 가운데에 새 점
      const x = locked.ix(p.x);
      const y = locked.iy(p.y);
      let at = 0;
      let sd = Infinity;
      const ns = nodes();
      const cs = curves();
      for (let i = 0; i < ns.length - 1; i++) {
        const mm = cs[i] ? bezP(ns[i], cs[i]!, ns[i + 1], 0.5) : mid(ns[i], ns[i + 1]);
        const s = toScreen(mm);
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        if (d < sd) {
          sd = d;
          at = i;
        }
      }
      splitInsert(at, { a: x, b: y });
      sel = at + 1;
      selH = -1;
      commit(true);
    } else if (mode === 'speed' && cur.speed.length < 40) {
      const m = speedMap();
      const t = Math.min(1, Math.max(0, m.it(p.x)));
      const v = Math.min(1.2, Math.max(-0.2, m.iv(p.y)));
      const cs = curves();
      let at = 0;
      for (let i = 0; i < cur.speed.length; i++) if (cur.speed[i].t <= t) at = i;
      at = Math.min(at, cur.speed.length - 2);
      cur.speed.splice(at + 1, 0, { t, v });
      cs.splice(at, 1, null, null);
      setCurvesAll(cs);
      sel = at + 1;
      selH = -1;
      commit(true);
    }
    dragging = true;
    moved = false;
    paint();
  });

  /** 구간 i 에 점을 넣는다. 휜 구간이면 곡선을 둘로 나눠 모양을 지킨다 */
  function splitInsert(i: number, p: P) {
    const ns = nodes();
    const cs = curves();
    const c = cs[i];
    insertNode(i + 1, p);
    if (c) {
      // 넣은 점이 곡선 위가 아니어도 되도록, 넣은 자리를 지나게 조종점을 다시 잡지는 않고 원래 곡선을 나눈 조종점을 쓴 뒤 점을 그 자리로
      const q0 = mid(ns[i], c);
      const q1 = mid(c, ns[i + 1]);
      cs.splice(i, 1, q0, q1);
    } else cs.splice(i, 1, null, null);
    setCurvesAll(cs);
    if (c) setNode(i + 1, p);
  }

  cv.addEventListener('pointermove', (e) => {
    if (!dragging || !cur) return;
    e.preventDefault();
    const p = pos(e);
    moved = true;
    if (selH >= 0) {
      if (mode === 'path' && locked) setCurve(selH, { a: snapUnit(locked.ix(p.x), locked.sc), b: snapUnit(locked.iy(p.y), locked.sc) });
      else {
        const m = speedMap();
        setCurve(selH, { a: r3(Math.min(1, Math.max(0, m.it(p.x)))), b: Math.round(Math.min(1.2, Math.max(-0.2, m.iv(p.y))) * 100) / 100 });
      }
    } else if (sel >= 0 && mode === 'path' && locked) {
      cur.pts[sel] = { x: snapUnit(locked.ix(p.x), locked.sc), y: snapUnit(locked.iy(p.y), locked.sc) };
    } else if (sel >= 0 && mode === 'speed') {
      const m = speedMap();
      const q = cur.speed[sel];
      const end = sel === 0 || sel === cur.speed.length - 1;
      const lo = sel > 0 ? cur.speed[sel - 1].t : 0;
      const hi = sel < cur.speed.length - 1 ? cur.speed[sel + 1].t : 1;
      q.t = end ? q.t : Math.min(hi, Math.max(lo, m.it(p.x)));
      q.v = Math.round(Math.min(1.2, Math.max(-0.2, m.iv(p.y))) * 100) / 100;
    }
    commit(false);
    paint();
  });
  const up = () => {
    if (!dragging) return;
    dragging = false;
    if (moved) commit(true);
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);

  const reveal = () => {
    // 아래 추가 줄에 가리지 않게 그래프를 보이는 곳으로 넘긴다
    requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  toggle.addEventListener('click', () => {
    cur = cur ? null : fresh();
    sel = -1;
    selH = -1;
    commit(true);
    paint();
    if (cur) reveal();
  });
  bPath.addEventListener('click', () => {
    mode = 'path';
    sel = -1;
    selH = -1;
    paint();
  });
  bSpeed.addEventListener('click', () => {
    mode = 'speed';
    sel = -1;
    selH = -1;
    paint();
  });
  bReset.addEventListener('click', () => {
    cur = fresh();
    sel = -1;
    selH = -1;
    commit(true);
    paint();
  });
  bAdd.addEventListener('click', () => {
    if (!cur) return;
    if (mode === 'speed' && !cur.speed.length) cur.speed = [{ t: 0, v: 0 }, { t: 1, v: 1 }];
    if (nodes().length >= 40) return;
    const i = segOfSel();
    if (i < 0) return;
    const ns = nodes();
    const c = curves()[i];
    const p = c ? bezP(ns[i], c, ns[i + 1], 0.5) : mid(ns[i], ns[i + 1]);
    splitInsert(i, p);
    sel = i + 1;
    selH = -1;
    commit(true);
    paint();
  });
  bCurve.addEventListener('click', () => {
    if (!cur) return;
    if (mode === 'speed' && !cur.speed.length) cur.speed = [{ t: 0, v: 0 }, { t: 1, v: 1 }];
    const i = segOfSel();
    if (i < 0) return;
    const ns = nodes();
    if (curves()[i]) {
      setCurve(i, null);
      selH = -1;
      sel = i;
    } else {
      setCurve(i, mid(ns[i], ns[i + 1]));
      selH = i;
      sel = -1;
    }
    commit(true);
    paint();
  });
  bDel.addEventListener('click', () => {
    if (!cur) return;
    if (selH >= 0) {
      setCurve(selH, null);
      selH = -1;
      commit(true);
      paint();
      return;
    }
    if (sel < 0) return;
    const cs = curves();
    if (mode === 'path') {
      if (cur.pts.length <= 2 || sel === 0 || sel === cur.pts.length - 1) return;
      cs.splice(sel - 1, 2, null);
      removeNode(sel);
    } else {
      if (sel === 0 || sel === cur.speed.length - 1) return;
      cs.splice(sel - 1, 2, null);
      removeNode(sel);
    }
    setCurvesAll(cs);
    sel = -1;
    commit(true);
    paint();
  });
  paint();
  editors.add(paint);
  return box;
}

export { bez };
