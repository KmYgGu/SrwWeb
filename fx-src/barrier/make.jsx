/* 배리어: 육각형 격자 방어막이 나타나고, 맞은 자리(가운데)에서 파문이 퍼진다. 밝은 하늘에서도 격자가 보이게 투명 배경·보통 합성 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'barrier', w: 256, h: 256, frames: 16, cols: 4, alpha: true, seed: 171 }, function () {
  var F = FX.F();
  var R = 13;
  var dx = Math.sqrt(3) * R;
  var dy = 1.5 * R;
  var l = FX.layer('hex');
  // 육각형 하나하나가 그룹. 밝기는 가운데에서 퍼지는 파문이 지나갈 때 올라간다
  for (var row = -6; row <= 6; row++) {
    for (var col = -6; col <= 6; col++) {
      var x = col * dx + (row % 2 ? dx / 2 : 0);
      var y = row * dy;
      var d = Math.sqrt(x * x + y * y);
      if (d > 98) continue;
      var c = FX.group(l);
      FX.star(c, 2, 6, R - 1.5);
      FX.fill(c, [0.4, 0.8, 1], 18);
      FX.stroke(c, [0.6, 0.9, 1], 1.6);
      FX.place(c, [x, y]);
      FX.gtr(c).property('ADBE Vector Group Opacity').expression =
        'var t=time-' + (d / 420).toFixed(4) + ';Math.min(100,30+90*Math.exp(-Math.pow((t-0.05)/0.06,2)))';
    }
  }
  FX.opacity(l, FX.kOut(0, F * 2, 2) + 'var a=k;time<' + F * 10 + '?100*a:linear(time,' + F * 10 + ',' + F * 15 + ',100,0)');
  FX.ring('wave', [0.8, 0.95, 1], 0, F * 8, 16, 214, 5, 1, F * 2);
  var dome = FX.layer('dome');
  var c2 = FX.group(dome);
  FX.ellipse(c2, [212, 212]);
  FX.stroke(c2, [0.55, 0.88, 1], 3);
  FX.fill(c2, [0.25, 0.6, 1], 10);
  FX.opacity(dome, FX.kOut(0, F * 2, 2) + 'var a=k;time<' + F * 10 + '?100*a:linear(time,' + F * 10 + ',' + F * 15 + ',100,0)');
  FX.disc('hit', [1, 1, 1], FX.grow2(0, F * 2, 10, 46, 2), FX.life(0, F, F * 4), 4);
  FX.glow(55, 10, 0.9);
});
