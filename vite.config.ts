import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { checkMap, type MapDef } from './src/core/mapRules';

const FX_FILE = fileURLToPath(new URL('./src/fx/scripts.json', import.meta.url));
const MAP_FILE = fileURLToPath(new URL('./src/core/maps.json', import.meta.url));

/** 연출 데이터 모양이 맞는지만 본다. 틀린 데이터가 파일을 덮어쓰지 않게 한다 */
function checkFx(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '연출 데이터 모양이 맞지 않습니다';
  const ok = Object.values(data).every((u) => {
    if (!u || typeof u !== 'object') return false;
    const { facing, weapons } = u as { facing?: unknown; weapons?: unknown };
    if (facing !== undefined && facing !== 'left' && facing !== 'right') return false;
    if (weapons === undefined) return true;
    if (!weapons || typeof weapons !== 'object') return false;
    return Object.values(weapons).every(
      (steps) => Array.isArray(steps) && steps.every((s) => s && typeof s === 'object' && typeof (s as { part?: unknown }).part === 'string'),
    );
  });
  return ok ? null : '연출 데이터 모양이 맞지 않습니다';
}

/** 맵은 게임과 같은 검사(checkMap)를 통과해야 저장한다 */
function checkMaps(data: unknown): string | null {
  if (!Array.isArray(data) || data.length === 0) return '맵이 하나 이상 있어야 합니다';
  const maps = data as MapDef[];
  for (const m of maps) {
    if (!m || typeof m !== 'object') return '맵 데이터 모양이 맞지 않습니다';
    const { errors } = checkMap(m, maps);
    if (errors.length) return `${m.name || m.id}: ${errors.join(', ')}`;
  }
  return null;
}

/**
 * 편집기의 저장 버튼. 개발 서버에서만 있고 배포에는 들어가지 않는다.
 * POST {route} 로 받은 JSON 을 검사한 뒤 file 을 덮어쓴다.
 */
const jsonSave = (name: string, route: string, file: string, check: (data: unknown) => string | null): Plugin => ({
  name,
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.endsWith(route)) return next();
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end();
        return;
      }
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const data: unknown = JSON.parse(body);
          const problem = check(data);
          if (problem) throw new Error(problem);
          writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
          res.end('ok');
        } catch (e) {
          res.statusCode = 400;
          res.end(e instanceof Error ? e.message : String(e));
        }
      });
    });
  },
});

// GitHub Pages 프로젝트 사이트는 https://<계정>.github.io/SrwWeb/ 아래에 올라간다.
// 빌드는 index.html 만 넣으므로 fx-tool.html(연출 편집기)·map-tool.html(맵 편집기)은 배포되지 않는다.
export default defineConfig({
  base: '/SrwWeb/',
  plugins: [
    jsonSave('fx-save', '/__fx/save', FX_FILE, checkFx),
    jsonSave('map-save', '/__map/save', MAP_FILE, checkMaps),
  ],
});
