/* 중간 폭발: 강한 공격이 맞을 때. 불덩이가 두 번에 걸쳐 부풀고 파편이 튄다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'explosion_m', w: 256, h: 256, frames: 18, cols: 5, alpha: true, seed: 31 }, function () {
  var F = FX.F();
  var cols = [[0.9, 0.2, 0.05], [1, 0.52, 0.1], [1, 0.92, 0.55]];
  FX.disc('flash', [1, 1, 0.92], FX.grow2(0, F * 2, 20, 150, 2), FX.life(0, F, F * 4), 8);
  FX.fireball('fb', { n: 8, spread: 40, size: 100, t0: 0, peak: F * 5, end: F * 17, colors: cols, rise: 22 });
  FX.fireball('fb2', { n: 4, spread: 34, size: 74, t0: F * 3, peak: F * 7, end: F * 17, colors: cols, rise: 30 });
  FX.turbulentAll(25, 30, 300);
  FX.sparks(16, { t0: F, t1Min: 9, t1Max: 15, distMin: 60, distMax: 105, lenMin: 10, lenMax: 20, width: 3.5, colors: [[1, 0.9, 0.5], [1, 0.6, 0.2], [1, 1, 1]], from: 14 });
  FX.ring('ring', [1, 0.72, 0.4], 0, F * 9, 30, 232, 8, 1, F * 2);
  FX.glow(65, 16, 0.8);
});
