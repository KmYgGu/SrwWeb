/**
 * 연타 데미지 배분. 연타(베기 여러 번)는 체력바를 한 번에 깎지 않고 타마다 깎되, 뒤로 갈수록 크게 깎는다.
 * 규칙 엔진이 정한 피해량(total)은 그대로이고, 보이는 방식만 나눈다. 게임과 편집기가 같은 함수를 쓴다.
 *
 * i 번째(1부터) 몫 = floor(total * i / (1+2+…+n)), 마지막 몫 = total − 앞의 합(남는 것은 전부 마지막이 받는다).
 * 예) total 5000, n 3 → [833, 1666, 2501](약 17% / 33% / 50%), 합은 정확히 5000.
 */
export function rampSplit(total: number, n: number): number[] {
  const count = Math.max(1, Math.floor(n));
  const t = Math.max(0, Math.round(total));
  if (count === 1) return [t];
  const sum = (count * (count + 1)) / 2;
  const parts: number[] = [];
  let used = 0;
  for (let i = 1; i < count; i++) {
    const p = Math.floor((t * i) / sum);
    parts.push(p);
    used += p;
  }
  parts.push(t - used);
  return parts;
}
