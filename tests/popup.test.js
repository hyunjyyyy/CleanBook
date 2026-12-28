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

test('팝업: 문자열이 아닌 값이 섞인 백업을 복구해도 목록이 보인다', { todo: '숫자가 저장되면 localeCompare가 예외를 던진다' }, async () => {
  await importJson(['가출판', 123]);
  await ext.popup.reload();
  await items().first().waitFor({ timeout: 3000 });
});

test('팝업: 이름의 꺾쇠괄호를 글자 그대로 보여준다', { todo: 'innerHTML에 이름을 그대로 넣는다' }, async () => {
  await ext.setBlocked(['<i>출판</i>']);
  await ext.popup.reload();
  await items().first().waitFor({ timeout: 3000 });
  assert.equal(await items().first().textContent(), '<i>출판</i>');
});
