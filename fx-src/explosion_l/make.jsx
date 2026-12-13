/* 큰 폭발: 필살기 마무리와 격추 마지막. 화면을 크게 덮는다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'explosion_l', w: 320, h: 320, frames: 22, cols: 5, alpha: true, seed: 41 }, function () {
  var F = FX.F();
  var cols = [[0.88, 0.18, 0.05], [1, 0.5, 0.1], [1, 0.93, 0.6]];
  FX.fireball('fb', { n: 12, spread: 60, size: 140, t0: 0, peak: F * 6, end: F * 21, colors: cols, rise: 30 });
  FX.fireball('fb2', { n: 6, spread: 72, size: 100, t0: F * 4, peak: F * 9, end: F * 21, colors: cols, rise: 40 });
  FX.turbulentAll(32, 40, 260);
  FX.sparks(24, { t0: F, t1Min: 11, t1Max: 19, distMin: 80, distMax: 145, lenMin: 12, lenMax: 26, width: 4, colors: [[1, 0.9, 0.5], [1, 0.6, 0.2], [1, 1, 1]], from: 20 });
  FX.ring('ring', [1, 0.75, 0.45], 0, F * 11, 40, 300, 10, 1, F * 3);
  FX.ring('ring2', [1, 0.95, 0.8], F * 3, F * 13, 30, 260, 5, 0.5, F * 5);
  FX.disc('flash', [1, 1, 0.95], FX.grow2(0, F * 2, 40, 250, 2), FX.life(0, F, F * 4), 14);
  FX.glow(65, 22, 0.8);
});
