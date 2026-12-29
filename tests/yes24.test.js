require('./site-contract')({
  name: 'Yes24',
  url: 'https://www.yes24.com/product/search?query=test',
  fixture: 'yes24.html',
});

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openFixture, openBlockMenu } = require('./harness');
let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

test('Yes24: 차단 메뉴는 "저(AI활용)" 같은 꼬리표 없이 이름만 보여준다', async () => {
  const page = await openFixture(ext, { url: 'https://www.yes24.com/product/search?query=test', fixture: 'yes24.html' });
  assert.deepEqual(await openBlockMenu(page, 'bad-author'), ['Gemini', '좋은출판']);
});

test('책에서 바로 차단: 실행 취소 알림은 마우스를 올린 동안 남고, 떼면 저절로 사라진다', async () => {
  await ext.setBlocked([]);
  const page = await openFixture(ext, { url: 'https://www.yes24.com/product/search?query=test', fixture: 'yes24.html' });
  await openBlockMenu(page, 'bad-publisher');
  await page.locator('#cleanbook-quick .name', { hasText: '나쁜출판' }).click();
  const toast = page.locator('#cleanbook-undo .toast');
  await toast.hover();
  await page.waitForTimeout(7000);
  assert.ok(await toast.isVisible());
  await page.mouse.move(5, 5);
  await toast.waitFor({ state: 'hidden', timeout: 10000 });
  assert.deepEqual(await ext.getBlocked(), ['나쁜출판']);
});
