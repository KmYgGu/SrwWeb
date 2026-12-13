/* 연기: 폭발 뒤에 피어올라 흩어진다. 빛이 아니라서 투명 배경으로 뽑고 게임에서 보통 합성으로 그린다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'smoke', w: 192, h: 192, frames: 20, cols: 5, alpha: true, seed: 51 }, function () {
  var F = FX.F();
  FX.fireball('puff', { n: 9, spread: 40, size: 80, t0: 0, peak: F * 8, end: F * 19, colors: [[0.2, 0.2, 0.22], [0.3, 0.29, 0.31], [0.4, 0.39, 0.41]], rise: 36 });
  FX.turbulentAll(32, 20, 200);
  FX.blur(FX.adjust('soft'), 6);
});
