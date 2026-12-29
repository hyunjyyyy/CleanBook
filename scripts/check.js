// 말로 부탁하지 않고 기계가 막는 규칙. 실패 메시지에 고치는 방법을 적는다.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT, shippedFiles } = require('../tests/harness');

const errors = [];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const manifest = JSON.parse(read('manifest.json'));
const shipped = shippedFiles();

// 1. 권한: 늘리면 기존 사용자에게 재동의 창이 뜨고 PRIVACY.md의 약속도 달라진다.
if (!same(manifest.permissions, ['storage']) || manifest.host_permissions || manifest.optional_permissions) {
  errors.push('manifest.json: 권한은 storage만 허용. 정말 필요하면 사람이 결정하고 PRIVACY.md와 이 검사를 함께 바꾼다.');
}
const hosts = ['*://*.kyobobook.co.kr/*', '*://*.aladin.co.kr/*', '*://*.yes24.com/*'];
if (!same(manifest.content_scripts.flatMap((c) => c.matches), hosts)) {
  errors.push('manifest.json: 대상 사이트가 바뀌었다. 새 서점이면 tests/에 fixture와 테스트를 추가하고 이 목록을 갱신한다.');
}

for (const host of hosts.map((h) => h.split('*.')[1].split('/')[0])) {
  if (!read('PRIVACY.md').includes(host)) errors.push(`PRIVACY.md: 접근하는 사이트 ${host}가 빠져 있다.`);
}

// Firefox 121 이하는 data_collection_permissions를 몰라 설치를 거부한다. 128부터 동작을 확인했다(npm run firefox).
const { gecko } = manifest.browser_specific_settings;
if (gecko.data_collection_permissions && !(parseInt(gecko.strict_min_version, 10) >= 128)) {
  errors.push('manifest.json: strict_min_version은 128.0 이상이어야 한다. 더 낮추려면 그 버전에서 FIREFOX_BIN으로 npm run firefox를 통과시킨다.');
}

// 2. manifest가 쓰는 파일은 실제로 있고 배포 zip에 들어가야 한다.
const used = [manifest.action.default_popup, ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon), ...manifest.content_scripts.flatMap((c) => c.js)];
for (const f of new Set(used)) {
  if (!fs.existsSync(path.join(ROOT, f))) errors.push(`${f}: manifest가 참조하지만 파일이 없다.`);
  if (!shipped.some((s) => f === s || f.startsWith(`${s}/`))) errors.push(`${f}: build.sh의 FILES에 없어 배포에서 빠진다.`);
}

// 3. 소스 규칙.
for (const f of shipped.filter((s) => s.endsWith('.js'))) {
  const src = read(f);
  const syntax = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
  if (syntax.status !== 0) errors.push(`${f}: 문법 오류\n${syntax.stderr}`);

  const banned = src.match(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval)\b/);
  if (banned) errors.push(`${f}: ${banned[1]} 금지. PRIVACY.md에서 데이터를 외부로 보내지 않는다고 약속했다.`);

  const count = (src.match(/\.innerHTML\s*=\s*`[^`]*\$\{/g) || []).length;
  if (count) errors.push(`${f}: 변수를 넣은 innerHTML ${count}개. 이름이 HTML로 해석되니 textContent나 createElement를 쓴다.`);
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  process.exit(1);
}
console.log('✓ 정적 규칙 통과');
