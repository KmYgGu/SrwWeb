/* 빔 탄: 빔 라이플·플라즈마 건의 한 발. 머리가 오른쪽. 날아가는 동안 반복 재생한다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'bolt', w: 160, h: 48, frames: 4, cols: 4, seed: 81 }, function () {
  function capsule(name, rgb, size, x, op) {
    var l = FX.layer(name);
    var c = FX.group(l);
    FX.rect(c, size, size[1] / 2, [x, 0]);
    FX.fill(c, rgb);
    FX.opacity(l, op);
    return l;
  }
  FX.blur(capsule('halo', [0.2, 0.6, 1], [128, 22], 0, FX.flicker(55, 75, 1)), 6);
  capsule('body', [0.45, 0.85, 1], [116, 13], 2, FX.flicker(85, 100, 2));
  capsule('core', [1, 1, 1], [92, 5], 8, 100);
  var head = FX.layer('head');
  var c = FX.group(head);
  FX.ellipse(c, 'seedRandom(Math.floor(time*24)+3,true);var s=random(20,26);[s,s*0.62]');
  FX.fill(c, [0.9, 0.98, 1]);
  FX.place(c, [52, 0]);
  FX.glow(45, 10, 1.1);
});
