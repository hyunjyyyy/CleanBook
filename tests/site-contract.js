// 세 서점이 똑같이 지켜야 하는 동작. 서점별 테스트 파일은 url/fixture만 넘긴다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, blockedWith, blockedIds } = require('./harness');

module.exports = function siteContract(site) {
  let ext;
  before(async () => { ext = await launch(); });
  after(async () => { await ext?.close(); });

  test(`${site.name}: 출판사가 일치하는 책만 가린다`, async () => {
    const { ids } = await blockedWith(ext, site, ['나쁜출판']);
    assert.deepEqual(ids, ['bad-publisher']);
  });

  test(`${site.name}: 저자가 일치하는 책만 가린다 (대소문자 무시)`, async () => {
    const { ids } = await blockedWith(ext, site, ['gemini']);
    assert.ok(ids.includes('bad-author'), `저자 책이 가려지지 않음: ${ids}`);
    assert.ok(!ids.includes('clean'));
  });

  // knownBug가 있으면 todo로 실행된다. 결과는 계속 보고되며, 고친 뒤 knownBug를 지우면 정식 관문이 된다.
  test(`${site.name}: 제목에만 키워드가 있는 책은 가리지 않는다`, { todo: site.knownBug }, async () => {
    const { ids } = await blockedWith(ext, site, ['gemini']);
    assert.ok(!ids.includes('title-only'), '제목 때문에 오차단됨');
  });

  test(`${site.name}: 가림막을 클릭하면 이동 없이 그 책만 보인다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    const before = page.url();
    await page.locator('[data-book="bad-publisher"] .cleanbook-overlay').click();
    assert.deepEqual(await blockedIds(page), ['sentinel']);
    assert.equal(page.url(), before);
  });

  test(`${site.name}: 나중에 추가된 책도 가린다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    await page.evaluate(() => {
      const source = document.querySelector('[data-book="bad-publisher"]');
      const copy = source.cloneNode(true);
      copy.dataset.book = 'late';
      copy.querySelectorAll('.cleanbook-overlay').forEach((e) => e.remove());
      copy.querySelectorAll('[data-checked]').forEach((e) => e.removeAttribute('data-checked'));
      source.parentElement.appendChild(copy);
    });
    await page.locator('[data-book="late"] .cleanbook-overlay').waitFor({ timeout: 10000 });
  });

  test(`${site.name}: 저장 목록에 숫자가 섞여 있어도 차단이 동작한다`, async () => {
    const { ids } = await blockedWith(ext, site, [123, '나쁜출판']);
    assert.deepEqual(ids, ['bad-publisher']);
  });

  test(`${site.name}: 가림막은 이름을 HTML로 해석하지 않는다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    const name = '<i>출판</i>';
    await ext.setBlocked([name]);
    await page.evaluate((n) => {
      const source = document.querySelector('[data-book="bad-publisher"]');
      const copy = source.cloneNode(true);
      copy.dataset.book = 'markup';
      copy.querySelectorAll('.cleanbook-overlay').forEach((e) => e.remove());
      copy.querySelectorAll('[data-checked]').forEach((e) => e.removeAttribute('data-checked'));
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) walker.currentNode.data = walker.currentNode.data.replace('나쁜출판', n);
      source.parentElement.appendChild(copy);
    }, name);
    const overlay = page.locator('[data-book="markup"] .cleanbook-overlay');
    await overlay.waitFor({ timeout: 10000 });
    assert.ok((await overlay.textContent()).includes(name));
  });
};
