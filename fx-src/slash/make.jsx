/*
 * 베기 궤적: 가운데가 두껍고 양끝이 가는 초승달 빛이 한쪽 끝에서 다른 끝으로 그어진다.
 * 같은 호를 굵을수록 짧게 여러 겹 겹쳐서 끝이 가늘어지게 한다. 게임이 돌리고 뒤집는다.
 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'slash', w: 256, h: 256, frames: 9, cols: 3, seed: 141 }, function () {
  var F = FX.F();
  var MID = 25; // 타원 둘레의 25% = 오른쪽 끝(호의 가운데)
  var HMAX = 18; // 가장 긴 겹의 반 길이(%)
  // 그어지는 머리 위치 P: 0~2.5장 동안 호의 한쪽 끝에서 반대쪽 끝까지
  var head = FX.kOut(0, F * 2.5, 2) + 'var P=' + (MID - HMAX) + '+' + 2 * HMAX + '*k;';
  function layerOf(name, rgb, half, width, blurAmt) {
    var l = FX.layer(name);
    var c = FX.group(l);
    FX.ellipse(c, [236, 130]);
    FX.stroke(c, rgb, FX.kIn(F * 3, F * 8, 1) + width + '*(1-0.75*k)');
    FX.trim(c, MID - half, head + 'Math.max(' + (MID - half) + ',Math.min(' + (MID + half) + ',P))', 0);
    FX.place(c, [-30, 0], -32);
    FX.opacity(l, FX.life(0, F * 4, F * 8.5));
    if (blurAmt) FX.blur(l, blurAmt);
  }
  // 굵을수록 짧게: 끝은 가는 선 하나만 남아 초승달처럼 보인다
  layerOf('glow', [0.3, 0.6, 1], 9, 18, 8);
  layerOf('w2', [0.55, 0.8, 1], 18, 2, 0);
  layerOf('w5', [0.75, 0.9, 1], 13, 5, 0);
  layerOf('w9', [0.92, 0.98, 1], 8, 9, 0);
  layerOf('w13', [1, 1, 1], 4, 13, 0);
  FX.sparks(7, { t0: F * 2, t1Min: 6, t1Max: 9, distMin: 20, distMax: 46, lenMin: 5, lenMax: 10, width: 2, colors: [[1, 1, 1], [0.7, 0.9, 1]], from: 60, ang0: -60, ang1: 40 });
  FX.glow(80, 8, 0.5);
});
