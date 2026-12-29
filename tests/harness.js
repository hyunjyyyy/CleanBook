// 배포 파일만 임시 폴더에 복사해 실제 Chromium에 확장으로 로드한다.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');

function shippedFiles() {
  const build = fs.readFileSync(path.join(ROOT, 'build.sh'), 'utf8');
  return build.match(/^FILES="(.+)"$/m)[1].split(' ');
}

// slowStorageMs: content.js가 저장소를 읽는 데 걸리는 시간을 늘린다. 배포 파일은 그대로 두고 앞에 파일 하나만 끼운다.
function slowDownStorage(dir, ms) {
  const file = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.content_scripts[0].js.unshift('slow-storage.js');
  fs.writeFileSync(file, JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'slow-storage.js'), `{
    const get = chrome.storage.sync.get.bind(chrome.storage.sync);
    chrome.storage.sync.get = (keys, done) => setTimeout(() => get(keys, done), ${ms});
  }`);
}

async function launch({ slowStorageMs } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanbook-'));
  for (const f of shippedFiles()) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  if (slowStorageMs) slowDownStorage(dir, slowStorageMs);

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  const popup = await context.newPage();
  await popup.goto('chrome://extensions');
  const id = await popup.evaluate(() => new Promise((resolve) => {
    chrome.developerPrivate.getExtensionsInfo({}, (all) => resolve(all[0].id));
  }));
  await popup.goto(`chrome-extension://${id}/popup.html`);

  return {
    context,
    popup,
    setBlocked: (list) => popup.evaluate((l) => chrome.storage.sync.set({ blockedPublishers: l }), list),
    setExact: (on) => popup.evaluate((v) => chrome.storage.sync.set({ exactMatch: v }), on),
    getBlocked: () => popup.evaluate(async () => (await chrome.storage.sync.get('blockedPublishers')).blockedPublishers || []),
    async close() {
      await context.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// 실제 서점 주소로 접속하되 응답만 fixture로 바꿔, manifest의 matches까지 함께 검증한다.
async function openFixture(ext, { url, fixture }) {
  const page = await ext.context.newPage();
  await page.route('**/*', (route) => (route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8') })
    : route.abort()));
  await page.goto(url);
  return page;
}

const blockedIds = (page) => page.evaluate(() => [...document.querySelectorAll('.cleanbook-overlay')]
  .map((o) => o.closest('[data-book]').dataset.book).sort());

// 가림막보다 책 카드가 더 큰 책의 id. 테두리 두께만큼의 차이는 허용한다.
const uncovered = (page) => page.evaluate(() => [...document.querySelectorAll('.cleanbook-overlay')].filter((o) => {
  const cover = o.getBoundingClientRect();
  const book = o.closest('[data-book]').getBoundingClientRect();
  return cover.width < book.width - 4 || cover.height < book.height - 4;
}).map((o) => o.closest('[data-book]').dataset.book));

// fixture의 "sentinel" 책은 모든 테스트에서 차단된다. 이 책이 가려지면 필터가 한 바퀴 돌았다는 뜻이라
// "차단되지 않았다"를 시간 대기 없이 판정할 수 있다.
const SENTINEL = '센티널출판';
async function blockedWith(ext, site, keywords) {
  await ext.setBlocked([SENTINEL, ...keywords]);
  const page = await openFixture(ext, site);
  await page.locator('[data-book="sentinel"] .cleanbook-overlay').waitFor({ timeout: 10000 });
  const ids = (await blockedIds(page)).filter((id) => id !== 'sentinel');
  return { page, ids };
}

// 책에 마우스를 올려 "차단" 메뉴를 열고, 고를 수 있는 이름을 돌려준다.
async function openBlockMenu(page, id) {
  await page.locator(`[data-book="${id}"]`).hover();
  await page.locator('#cleanbook-quick .open').click();
  return page.locator('#cleanbook-quick .name').allTextContents();
}

module.exports = { ROOT, openBlockMenu, SENTINEL, launch, shippedFiles, openFixture, blockedWith, blockedIds, uncovered };
