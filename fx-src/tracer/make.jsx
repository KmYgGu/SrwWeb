/* 예광탄: 발칸·기관포 탄 하나. 머리가 오른쪽. 날아가는 동안 반복 재생한다(깜빡임) */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'tracer', w: 128, h: 32, frames: 4, cols: 4, seed: 71 }, function () {
  function bar(name, rgb, size, x, op) {
    var l = FX.layer(name);
    var c = FX.group(l);
    FX.rect(c, size, size[1] / 2, [x, 0]);
    FX.fill(c, rgb);
    FX.opacity(l, op);
  }
  bar('tail', [1, 0.72, 0.3], [96, 2.5], 0, FX.flicker(45, 80, 1));
  bar('mid', [1, 0.9, 0.55], [46, 4], 24, FX.flicker(80, 100, 2));
  var head = FX.layer('head');
  var c = FX.group(head);
  FX.ellipse(c, [12, 7]);
  FX.fill(c, [1, 1, 0.92]);
  FX.place(c, [46, 0]);
  FX.glow(50, 6, 1);
});
