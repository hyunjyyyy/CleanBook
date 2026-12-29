// 배포 파일을 실제 Firefox에 임시로 설치해 검사한다. 서점 대신 tests/fixtures의 페이지를 쓴다.
// 사용법: npm run firefox   Firefox와 geckodriver가 없으면 Selenium이 내려받는다.
// 특정 버전으로 검사하려면 FIREFOX_BIN에 실행 파일 경로를 넣는다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Builder, By, Key, until } = require('selenium-webdriver');
const firefox = require('selenium-webdriver/firefox');
const { ROOT, shippedFiles } = require('../tests/harness');

const ADDON_ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).browser_specific_settings.gecko.id;
const UUID = '11111111-2222-4333-8444-555555555555'; // 팝업 주소를 알 수 있게 고정한다
const PAGES = [
  { name: '교보문고 검색', host: 'search.kyobobook.co.kr', fixture: 'kyobo.html', book: 'bad-publisher' },
  { name: '교보문고 목록', host: 'store.kyobobook.co.kr', fixture: 'kyobo-list.html', book: 'card-bad-publisher' },
  { name: '교보문고 상세', host: 'product.kyobobook.co.kr', fixture: 'kyobo-detail.html', book: 'best-publisher', names: ['박저자', '나쁜출판'] },
  { name: '알라딘', host: 'www.aladin.co.kr', fixture: 'aladin.html', book: 'bad-publisher' },
  { name: 'Yes24 검색', host: 'www.yes24.com', fixture: 'yes24.html', book: 'bad-publisher' },
  { name: 'Yes24 카드', host: 'm.yes24.com', fixture: 'yes24-cards.html', book: 'many', names: ['이두리', '박세찌', '가나출판'] },
];

// Firefox의 프록시로 동작해, 서점 주소로 온 요청에 fixture를 돌려준다. 그 밖의 요청은 밖으로 나가지 않는다.
async function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://unknown');
    const page = url.pathname === '/' && PAGES.find((p) => p.host === url.host);
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page ? fs.readFileSync(path.join(ROOT, 'tests/fixtures', page.fixture)) : '');
  });
  server.on('connect', (req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function startFirefox(port) {
  const options = new firefox.Options().addArguments('-headless', '--width=1280', '--height=1000');
  if (process.env.FIREFOX_BIN) {
    // 실행되지 않으면 Selenium이 말없이 최신 버전을 대신 쓰므로, 먼저 실행해 보고 안 되면 여기서 멈춘다.
    execFileSync(process.env.FIREFOX_BIN, ['--version']);
    options.setBinary(process.env.FIREFOX_BIN);
  }
  const prefs = {
    'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }),
    'network.proxy.type': 1,
    'network.proxy.http': '127.0.0.1',
    'network.proxy.http_port': port,
    'network.proxy.ssl': '127.0.0.1',
    'network.proxy.ssl_port': port,
    'dom.security.https_first': false,
    'network.stricttransportsecurity.preloadlist': false,
  };
  for (const [key, value] of Object.entries(prefs)) options.setPreference(key, value);
  // 팝업(moz-extension://)은 브라우저 권한으로만 열 수 있다.
  const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
  return new Builder().forBrowser('firefox').setFirefoxOptions(options).setFirefoxService(service).build();
}

const inPage = (driver, body, ...args) => driver.executeScript(`
  const quick = document.querySelector('#cleanbook-quick')?.shadowRoot;
  const undo = document.querySelector('#cleanbook-undo')?.shadowRoot;
  const blocked = () => [...document.querySelectorAll('.cleanbook-overlay')].map((o) => o.closest('[data-book]').dataset.book);
  ${body}`, ...args);
const waitFor = (driver, body, message, ...args) => driver.wait(() => inPage(driver, body, ...args), 8000, message);
const click = (driver, element) => driver.actions().move({ origin: element }).click().perform();

async function checkPage(driver, { host, book, names = ['김저자', '나쁜출판'] }) {
  const url = `http://${host}/`;
  await driver.get(url);
  await waitFor(driver, 'return !!quick', '확장이 페이지에서 실행되지 않음');
  const card = await driver.findElement(By.css(`[data-book="${book}"]`));
  await inPage(driver, "arguments[0].scrollIntoView({ block: 'center' })", card);
  await driver.actions().move({ origin: card }).perform();
  await waitFor(driver, 'return !quick.host.hidden', '차단 버튼이 뜨지 않음');

  await click(driver, await inPage(driver, "return quick.querySelector('.open')"));
  assert.deepEqual(await inPage(driver, "return [...quick.querySelectorAll('.name')].map((e) => e.textContent)"), names);
  await click(driver, await inPage(driver, "return [...quick.querySelectorAll('.name')].pop()"));
  await waitFor(driver, 'return blocked().includes(arguments[0])', '고른 책이 가려지지 않음', book);

  await click(driver, await waitFor(driver, "return undo?.querySelector('button')", '실행 취소가 뜨지 않음'));
  await waitFor(driver, 'return blocked().length === 0', '실행 취소해도 책이 다시 보이지 않음');
  assert.equal(await driver.getCurrentUrl(), url);
}

async function acceptAlert(driver, pattern) {
  const alert = await driver.wait(until.alertIsPresent(), 8000, `알림이 뜨지 않음: ${pattern}`);
  assert.match(await alert.getText(), pattern);
  await alert.accept();
}

async function checkPopup(driver) {
  const system = async (script, ...args) => {
    await driver.setContext(firefox.Context.CHROME);
    try {
      await driver.executeScript(script, ...args);
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  };
  const before = await driver.getAllWindowHandles();
  await system('gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0])', `moz-extension://${UUID}/popup.html`);
  const popup = await driver.wait(async () => (await driver.getAllWindowHandles()).find((h) => !before.includes(h)), 8000, '팝업이 열리지 않음');
  await driver.switchTo().window(popup);
  const input = await driver.wait(until.elementLocated(By.id('publisherInput')), 8000);
  const waitForList = (names) => driver.wait(async () => {
    const now = await driver.executeScript("return [...document.querySelectorAll('#blockList li span:first-child')].map((e) => e.textContent)");
    return now.join() === names.join();
  }, 8000, `목록이 [${names}]이 되지 않음`);

  await waitForList([]); // 앞에서 실행 취소한 이름이 남아 있지 않다
  await input.sendKeys('가출판, 나출판, 다', Key.ENTER);
  await acceptAlert(driver, /2자 이상/);
  await waitForList(['가출판', '나출판']);
  assert.equal(await input.getAttribute('value'), '다');

  await system("Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString('라출판\\n마출판')");
  await input.clear();
  await input.sendKeys(Key.chord(process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL, 'v'));
  assert.equal(await input.getAttribute('value'), '라출판, 마출판');
  await input.sendKeys(Key.ENTER);
  await waitForList(['가출판', '나출판', '라출판', '마출판']);

  const many = Array.from({ length: 900 }, (_, i) => `긴이름출판사${i}`).join(',');
  await driver.executeScript("document.querySelector('#publisherInput').value = arguments[0]; setTimeout(() => document.querySelector('#addBtn').click())", many);
  await acceptAlert(driver, /저장하지 못했습니다/);
  await waitForList(['가출판', '나출판', '라출판', '마출판']);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanbook-firefox-'));
  const server = await startServer();
  let driver;
  let failed = false;
  const check = async (name, run) => {
    try {
      await run();
      console.log(`✓ ${name}`);
    } catch (e) {
      failed = true;
      console.log(`✗ ${name}: ${e.message}`);
    }
  };
  try {
    driver = await startFirefox(server.address().port);
    console.log(`Firefox ${(await driver.getCapabilities()).getBrowserVersion()}`);
    const xpi = path.join(dir, 'cleanbook.xpi');
    execFileSync('zip', ['-qr', xpi, ...shippedFiles()], { cwd: ROOT });
    await driver.installAddon(xpi, true);
    for (const page of PAGES) await check(`${page.name}: 책에서 차단하고 실행 취소`, () => checkPage(driver, page));
    await check('팝업: 여러 이름 추가, 여러 줄 붙여넣기, 저장 한도 알림', () => checkPopup(driver));
  } finally {
    await driver?.quit();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (failed) process.exitCode = 1;
})();
