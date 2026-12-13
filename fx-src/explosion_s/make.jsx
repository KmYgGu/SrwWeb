/* 작은 폭발: 미사일이 맞을 때, 쏴서 떨어뜨릴 때, 격추 중 연쇄 폭발 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'explosion_s', w: 192, h: 192, frames: 14, cols: 4, alpha: true, seed: 21 }, function () {
  var F = FX.F();
  FX.disc('flash', [1, 1, 0.9], FX.grow2(0, F * 2, 10, 96, 2), FX.life(0, F, F * 3), 6);
  FX.fireball('fb', { n: 5, spread: 22, size: 72, t0: 0, peak: F * 4, end: F * 13, colors: [[0.9, 0.22, 0.05], [1, 0.55, 0.12], [1, 0.92, 0.55]], rise: 14 });
  FX.turbulentAll(18, 22, 300);
  FX.sparks(10, { t0: F, t1Min: 7, t1Max: 11, distMin: 40, distMax: 70, lenMin: 8, lenMax: 16, width: 3, colors: [[1, 0.85, 0.4], [1, 0.6, 0.2]], from: 10 });
  FX.ring('ring', [1, 0.7, 0.35], 0, F * 7, 20, 150, 6, 1, F * 2);
  FX.glow(65, 12, 0.8);
});
