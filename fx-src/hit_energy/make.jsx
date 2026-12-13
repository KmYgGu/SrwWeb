/* 에너지 피격: 빔·플라즈마가 맞았을 때. 하얀 섬광 → 파란 충격파 고리와 가시 → 잔광 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'hit_energy', w: 256, h: 256, frames: 13, cols: 4 }, function () {
  var F = FX.F();
  FX.sparks(18, { t0: F, t1Min: 8, t1Max: 13, distMin: 50, distMax: 90, lenMin: 16, lenMax: 32, width: 3, colors: [[1, 1, 1], [0.6, 0.9, 1], [1, 0.9, 0.55]] });
  FX.ring('ring_outer', [0.35, 0.75, 1], F, F * 12, 30, 204, 12, 1.5, F * 5);
  FX.ring('ring_inner', [0.85, 0.95, 1], 0, F * 8, 20, 128, 6, 0.5, F * 2);
  FX.spikes('spikes_a', [0.5, 0.82, 1], 12, 7, 0, F * 5, 20, 112, 6, F * 2, F * 8);
  FX.spikes('spikes_b', [1, 1, 1], 8, 29, 0, F * 6, 14, 84, 4, F * 3, F * 9);
  FX.disc('core_glow', [0.15, 0.5, 1], FX.kOut(0, F * 3, 3) + 'var g=k;' + FX.kOut(F * 3, F * 12, 2) + 'var s=110*g-70*k;[s,s]', 'linear(time,' + F * 3 + ',' + F * 12 + ',70,0)', 18);
  FX.disc('core_white', [1, 1, 1], FX.kOut(0, F * 2, 3) + 'var g=k;' + FX.kOut(F * 2, F * 10, 2) + 'var s=52*g-52*k;[s,s]', FX.life(0, F * 4, F * 10), 3);
  FX.glow(60, 14, 0.9);
  FX.glow(70, 40, 0.5);
});
