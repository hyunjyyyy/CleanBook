// 느린 컴퓨터에서는 차단 목록을 읽기 전에 책이 먼저 나온다. 그때 검사를 끝낸 것으로 치면 끝까지 가려지지 않는다.
const { test, before, after } = require('node:test');
const { SENTINEL, launch, openFixture } = require('./harness');

let ext;
before(async () => { ext = await launch({ slowStorageMs: 500 }); });
after(async () => { await ext?.close(); });

const SITES = {
  교보문고: { url: 'https://search.kyobobook.co.kr/search?keyword=test', fixture: 'kyobo.html' },
  알라딘: { url: 'https://www.aladin.co.kr/search/wsearchresult.aspx?SearchWord=test', fixture: 'aladin.html' },
  Yes24: { url: 'https://www.yes24.com/product/search?query=test', fixture: 'yes24.html' },
};
for (const [name, site] of Object.entries(SITES)) {
  test(`${name}: 차단 목록을 늦게 읽어도 책을 가린다`, async () => {
    await ext.setBlocked([SENTINEL]);
    const page = await openFixture(ext, site);
    await page.evaluate(() => document.body.append(document.createElement('i'))); // 목록을 읽는 동안 페이지가 바뀐다
    await page.locator('[data-book="sentinel"] .cleanbook-overlay').waitFor({ timeout: 5000 });
  });
}
