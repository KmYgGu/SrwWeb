/**
 * 이펙트 모아 보기(개발 서버 전용, fx-src/preview.html). 이펙트 표의 모든 그림을 게임과 같은 합성으로 반복 재생한다.
 * After Effects 로 다시 렌더한 뒤 새로 고침해서 확인한다.
 */
import { drawSprite, loadSprites, SHEETS, spriteMs, SPRITE_IDS, SPRITES, type SpriteId } from '../fx/sprites';

const CW = 200;
const CH = 150;
const PAUSE = 400;

const root = document.getElementById('gallery')!;
const speed = document.getElementById('speed') as HTMLInputElement;
const cards = SPRITE_IDS.map((id) => {
  const fig = document.createElement('figure');
  const sheet = SHEETS[id];
  const info = sheet ? `${sheet.frames}장 · ${sheet.cw}×${sheet.ch}${'loop' in SPRITES[id] ? ' · 반복' : ''}` : '시트 없음';
  fig.innerHTML = `<canvas></canvas><figcaption><b>${SPRITES[id].label}</b> <code>${id}</code><br>${info}</figcaption>`;
  root.appendChild(fig);
  return { id, canvas: fig.querySelector('canvas')! };
});

function backdrop(g: CanvasRenderingContext2D) {
  const sky = g.createLinearGradient(0, 0, 0, CH);
  sky.addColorStop(0, '#22345a');
  sky.addColorStop(1, '#58708f');
  g.fillStyle = sky;
  g.fillRect(0, 0, CW, CH);
  g.fillStyle = '#2b3a2c';
  g.fillRect(0, CH * 0.78, CW, CH * 0.22);
}

function draw(g: CanvasRenderingContext2D, id: SpriteId, t: number) {
  const d = SPRITES[id];
  const sheet = SHEETS[id];
  if (!sheet) return;
  // 칸 비율을 지키며 카드 안에 들어가게 줄인다
  const h0 = (d.size * sheet.ch) / sheet.cw;
  const fit = Math.min(1, (CW * 0.92) / d.size, (CH * 0.92) / h0);
  const local = 'loop' in d ? t : t % (spriteMs(id) + PAUSE);
  drawSprite(g, id, local, CW / 2, CH / 2, { w: d.size * fit });
}

let t = 0;
let last = performance.now();
function frame(now: number) {
  t += (now - last) * Number(speed.value);
  last = now;
  document.getElementById('sv')!.textContent = `${speed.value}×`;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of cards) {
    const w = Math.round(c.canvas.clientWidth * dpr);
    if (w && c.canvas.width !== w) {
      c.canvas.width = w;
      c.canvas.height = Math.round((w * CH) / CW);
    }
    const g = c.canvas.getContext('2d')!;
    g.setTransform(c.canvas.width / CW, 0, 0, c.canvas.height / CH, 0, 0);
    backdrop(g);
    draw(g, c.id, t);
  }
  requestAnimationFrame(frame);
}

void loadSprites().then(() => requestAnimationFrame(frame));
