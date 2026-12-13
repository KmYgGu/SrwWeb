/* 막기 불꽃: 실드나 칼로 공격을 받아낼 때 쇠끼리 부딪쳐 한쪽(오른쪽)으로 튀는 불꽃. 게임이 공격하는 쪽을 향해 뒤집는다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'guard', w: 160, h: 160, frames: 8, cols: 4, seed: 181 }, function () {
  var F = FX.F();
  FX.sparks(16, { t0: 0, t1Min: 5, t1Max: 8, distMin: 30, distMax: 66, lenMin: 8, lenMax: 18, width: 2.5, colors: [[1, 1, 1], [1, 0.92, 0.6], [1, 0.75, 0.35]], from: 4, ang0: -75, ang1: 75 });
  FX.spikes('star', [1, 0.95, 0.75], 4, 45, 0, F * 2, 8, 40, 3, F, F * 4);
  FX.disc('flash', [1, 1, 0.9], FX.kOut(0, F, 2) + 'var g=k;' + FX.kOut(F, F * 4, 2) + 'var s=40*g-40*k;[s,s]', FX.life(0, F * 1.5, F * 4), 3);
  FX.glow(55, 8, 1);
});
