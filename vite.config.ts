import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { ROSTER } from './src/core/data';
import { checkMap, type MapDef } from './src/core/mapRules';
import { checkFxData } from './src/fx/validate';

const FX_FILE = fileURLToPath(new URL('./src/fx/scripts.json', import.meta.url));
const MAP_FILE = fileURLToPath(new URL('./src/core/maps.json', import.meta.url));
/** 저장 직전 파일을 여기에 복사해 둔다(git 에는 안 올라감, .gitignore). 파일마다 최근 BACKUP_KEEP 개만 남긴다 */
const BACKUP_DIR = fileURLToPath(new URL('./.editor-backup/', import.meta.url));
const BACKUP_KEEP = 20;

function backup(file: string) {
  if (!existsSync(file)) return;
  mkdirSync(BACKUP_DIR, { recursive: true });
  const base = basename(file, '.json');
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}`;
  copyFileSync(file, join(BACKUP_DIR, `${base}-${stamp}.json`));
  const old = readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(`${base}-`) && f.endsWith('.json'))
    .sort();
  for (const f of old.slice(0, Math.max(0, old.length - BACKUP_KEEP))) rmSync(join(BACKUP_DIR, f));
}

/** 연출 데이터 검사(src/fx/validate.ts): 모르는 유닛·무기·부품·칸, 범위 밖 숫자는 저장하지 않는다 */
function checkFx(data: unknown): string | null {
  const errs = checkFxData(data, ROSTER);
  if (!errs.length) return null;
  return errs.length > 5 ? `${errs.slice(0, 5).join(' / ')} 외 ${errs.length - 5}건` : errs.join(' / ');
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


const CUTIN_DIR = fileURLToPath(new URL('./public/cutins/', import.meta.url));
/** 컷인 상반신 그림 목록: public/cutins/<유닛 id>.png 중 실제로 있는 것만 코드에 알려 준다(없는 그림을 요청해 404 가 나지 않게) */
const cutinList = (): Plugin => {
  const list = () => (existsSync(CUTIN_DIR) ? readdirSync(CUTIN_DIR).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)) : []);
  return {
    name: 'cutin-list',
    transform(code) {
      if (code.includes('__CUTIN_ART__')) return code.replaceAll('__CUTIN_ART__', JSON.stringify(list()));
      return null;
    },
    configureServer(server) {
      const refresh = (f: string) => {
        if (!f.startsWith(CUTIN_DIR)) return;
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.add(CUTIN_DIR);
      server.watcher.on('add', refresh);
      server.watcher.on('unlink', refresh);
    },
  };
};

/**
 * 편집기의 저장 버튼. 개발 서버에서만 있고 배포에는 들어가지 않는다.
 * POST {route} 로 받은 JSON 을 검사한 뒤, 지금 파일을 .editor-backup/ 에 복사해 두고 file 을 덮어쓴다.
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
          backup(file);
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
  // 백업 폴더가 바뀌어도 개발 서버가 반응하지 않게 한다
  server: { watch: { ignored: ['**/.editor-backup/**'] } },
  plugins: [
    cutinList(),
    jsonSave('fx-save', '/__fx/save', FX_FILE, checkFx),
    jsonSave('map-save', '/__map/save', MAP_FILE, checkMaps),
  ],
});
