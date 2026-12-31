// 알라딘 메인은 저자만 표시한다. 상단 배너는 슬라이드 하나에 책이 여러 권 들어 있다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, blockedWith, blockedIds, uncovered, openBlockMenu } = require('./harness');

const site = { url: 'https://www.aladin.co.kr/home/welcome.aspx', fixture: 'aladin-main.html' };
let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

test('알라딘 메인: 제목과 소개글은 보지 않고 저자가 일치하는 책만 표지까지 가린다', async () => {
  const { page, ids } = await blockedWith(ext, site, ['김하나']);
  assert.deepEqual(ids, ['banner', 'one']);
  assert.deepEqual(await uncovered(page), []);
});

test('알라딘 메인: "정확히 일치"는 공저자와 역할을 나눠 비교한다', async () => {
  await ext.setExact(true);
  try {
    assert.deepEqual((await blockedWith(ext, site, ['이두리', '최네찌'])).ids, ['banner', 'many']);
    assert.deepEqual((await blockedWith(ext, site, ['박세찌', '지음'])).ids, []);
  } finally {
    await ext.setExact(false);
  }
});

test('알라딘 메인: 차단 메뉴에는 그 책의 저자만 나온다', async () => {
  const { page } = await blockedWith(ext, site, []);
  assert.deepEqual(await openBlockMenu(page, 'many'), ['이두리', '박세찌(필명)']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await openBlockMenu(page, 'banner'), ['김하나', '최네찌']);
});

test('알라딘 메인: 서점이 가려진 슬라이드를 복제해도 가림막을 클릭하면 책이 보인다', async () => {
  const { page } = await blockedWith(ext, site, ['김하나']);
  await page.evaluate(() => {
    const source = document.querySelector('[data-book="one"]');
    const copy = source.cloneNode(true);
    copy.dataset.book = 'copy';
    source.after(copy);
  });
  await page.locator('[data-book="copy"] .cleanbook-overlay').click();
  assert.deepEqual(await blockedIds(page), ['banner', 'one', 'sentinel']);
  assert.equal(page.url(), site.url);
});
