const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { launch } = require('./harness');

let ext;
let alerts;
before(async () => {
  ext = await launch();
  ext.popup.on('dialog', (d) => { alerts.push(d.message()); d.accept(); });
});
after(async () => { await ext?.close(); });
beforeEach(async () => {
  alerts = [];
  await ext.setBlocked([]);
  await ext.popup.reload();
});

const items = () => ext.popup.locator('#blockList li span:first-child');

async function importJson(data) {
  const dialog = ext.popup.waitForEvent('dialog');
  await ext.popup.setInputFiles('#importInput', {
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await dialog;
}

test('팝업: 추가하면 저장되고, 중복은 무시하고, X로 삭제된다', async () => {
  for (const name of ['나쁜출판', '나쁜출판']) {
    await ext.popup.fill('#publisherInput', name);
    await ext.popup.press('#publisherInput', 'Enter');
    await ext.popup.waitForFunction(() => document.querySelector('#publisherInput').value === '');
  }
  assert.deepEqual(await ext.getBlocked(), ['나쁜출판']);
  await ext.popup.locator('.del').click();
  await ext.popup.getByText('목록이 비어있습니다.').waitFor();
  assert.deepEqual(await ext.getBlocked(), []);
});

test('팝업: 백업한 파일로 목록이 그대로 복구된다', async () => {
  await ext.setBlocked(['가출판', '나출판']);
  const download = ext.popup.waitForEvent('download');
  await ext.popup.click('#exportBtn');
  const saved = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
  await ext.setBlocked(['다출판']);
  await importJson(saved);
  assert.deepEqual((await ext.getBlocked()).sort(), ['가출판', '나출판', '다출판']);
});

test('팝업: 배열이 아닌 백업 파일은 거부한다', async () => {
  await ext.setBlocked(['가출판']);
  await importJson({ a: 1 });
  assert.deepEqual(alerts, ['올바르지 않은 백업 파일입니다.']);
  assert.deepEqual(await ext.getBlocked(), ['가출판']);
});

test('팝업: 문자열이 아닌 값이 섞인 백업을 복구해도 목록이 보인다', async () => {
  await importJson(['가출판', 123, null]);
  assert.deepEqual(await ext.getBlocked(), ['가출판']);
  await ext.popup.reload();
  await items().first().waitFor({ timeout: 3000 });
});

test('팝업: 이름의 꺾쇠괄호를 글자 그대로 보여준다', async () => {
  await ext.setBlocked(['<i>출판</i>']);
  await ext.popup.reload();
  await items().first().waitFor({ timeout: 3000 });
  assert.equal(await items().first().textContent(), '<i>출판</i>');
});

test('팝업: 이미 숫자가 저장된 사용자도 목록을 볼 수 있다', async () => {
  await ext.setBlocked([123, '가출판']);
  await ext.popup.reload();
  await items().first().waitFor({ timeout: 3000 });
  assert.deepEqual(await items().allTextContents(), ['가출판']);
});

test('팝업: 목록 검색은 일치하는 이름만 남기고 일치한 글자를 강조한다', async () => {
  await ext.setBlocked(['ABC출판', 'a<b>북스', '다른곳']);
  await ext.popup.reload();
  await ext.popup.fill('#searchInput', 'b');
  await ext.popup.waitForFunction(() => document.querySelectorAll('#blockList li').length === 2);
  assert.deepEqual((await items().allTextContents()).sort(), ['ABC출판', 'a<b>북스'].sort());
  assert.deepEqual((await ext.popup.locator('#blockList b').allTextContents()).sort(), ['B', 'b']);
});

test('팝업: 한 글자 이름은 이유를 알리고 추가하지 않는다', async () => {
  await ext.popup.fill('#publisherInput', '출');
  await ext.popup.click('#addBtn');
  assert.match(alerts[0], /2자 이상/);
  assert.deepEqual(await ext.getBlocked(), []);
});

test('팝업: 한글 조합 중의 Enter로는 추가하지 않는다', async () => {
  await ext.popup.fill('#publisherInput', '나쁜출판');
  await ext.popup.evaluate(() => document.querySelector('#publisherInput')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true })));
  assert.equal(await ext.popup.inputValue('#publisherInput'), '나쁜출판');
  assert.deepEqual(await ext.getBlocked(), []);
});

test('팝업: "정확히 일치" 설정이 저장되고 다시 열어도 유지된다', async () => {
  await ext.popup.check('#exactMatchToggle');
  await ext.popup.waitForFunction(async () => (await chrome.storage.sync.get('exactMatch')).exactMatch === true);
  await ext.popup.reload();
  await ext.popup.waitForFunction(() => document.querySelector('#exactMatchToggle').checked);
});

test('팝업: 쉼표로 나눠 여러 이름을 한 번에 추가한다', async () => {
  await ext.setBlocked(['가출판']);
  await ext.popup.fill('#publisherInput', ' 나출판, 가출판,,다출판 ,나출판');
  await ext.popup.click('#addBtn');
  await ext.popup.waitForFunction(() => document.querySelector('#publisherInput').value === '');
  assert.deepEqual(await ext.getBlocked(), ['가출판', '나출판', '다출판']);
  assert.deepEqual(alerts, []);
});

test('팝업: 여러 줄을 붙여넣으면 줄마다 다른 이름으로 추가한다', async () => {
  await ext.popup.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '가출판\r\n나출판\n\n다출판\n');
    document.querySelector('#publisherInput')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  assert.equal(await ext.popup.inputValue('#publisherInput'), '가출판, 나출판, 다출판');
  await ext.popup.click('#addBtn');
  await ext.popup.waitForFunction(() => document.querySelector('#publisherInput').value === '');
  assert.deepEqual(await ext.getBlocked(), ['가출판', '나출판', '다출판']);
});

test('팝업: 여러 이름 중 한 글자만 추가하지 않고 입력칸에 남긴다', async () => {
  await ext.popup.fill('#publisherInput', '가출판, 출, 나출판');
  await ext.popup.click('#addBtn');
  await ext.popup.waitForFunction(() => document.querySelector('#publisherInput').value === '출');
  assert.match(alerts[0], /2자 이상/);
  assert.deepEqual(await ext.getBlocked(), ['가출판', '나출판']);
});

test('팝업: 저장 한도를 넘으면 알리고 입력과 기존 목록을 지킨다', async () => {
  await ext.setBlocked(['가출판']);
  const many = Array.from({ length: 900 }, (_, i) => `긴이름출판사${i}`).join(',');
  await ext.popup.fill('#publisherInput', many);
  const dialog = ext.popup.waitForEvent('dialog');
  await ext.popup.click('#addBtn');
  assert.match((await dialog).message(), /저장하지 못했습니다/);
  assert.equal(await ext.popup.inputValue('#publisherInput'), many);
  assert.deepEqual(await ext.getBlocked(), ['가출판']);
});
