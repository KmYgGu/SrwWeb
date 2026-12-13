/* 총구 섬광: 사격의 시작. 총구는 왼쪽(x=24)이고 오른쪽으로 뿜는다(게임이 방향에 맞게 뒤집는다) */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'muzzle', w: 128, h: 128, frames: 5, cols: 5, seed: 61 }, function () {
  var F = FX.F();
  var X = 24;
  var Y = 64;
  // 앞으로 뻗었다가 줄어드는 길이 L
  var len = function (max, min) {
    return FX.kOut(0, F, 2) + 'var g=k;' + FX.kIn(F, F * 4, 2) + 'var L=16+' + (max - 16) + '*g-' + (max - min) + '*k;';
  };
  function flame(name, rgb, max, min, h) {
    var l = FX.layer(name, X, Y);
    var c = FX.group(l);
    FX.ellipse(c, len(max, min) + '[L,' + h + '*(1-0.5*k)]');
    FX.fill(c, rgb);
    FX.place(c, len(max, min) + '[L/2,0]');
    FX.opacity(l, FX.life(0, F * 2, F * 4.5));
    return l;
  }
  flame('outer', [1, 0.6, 0.2], 92, 40, 26);
  flame('mid', [1, 0.86, 0.45], 70, 30, 16);
  flame('core', [1, 1, 0.9], 46, 18, 8);
  FX.disc('flash', [1, 0.95, 0.75], FX.grow2(0, F, 10, 40, 2), FX.life(0, F, F * 3), 4, X, Y);
  FX.glow(55, 10, 1);
});
