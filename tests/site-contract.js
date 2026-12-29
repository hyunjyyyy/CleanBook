// 세 서점이 똑같이 지켜야 하는 동작. 서점별 테스트 파일은 url/fixture만 넘긴다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { SENTINEL, launch, blockedWith, blockedIds, uncovered } = require('./harness');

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

  test(`${site.name}: 가림막이 책 전체를 덮는다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    assert.deepEqual(await uncovered(page), []);
  });

  test(`${site.name}: 가림막이 서점의 고정 메뉴를 덮지 않는다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    const top = await page.evaluate(() => {
      const menu = document.createElement('div');
      menu.id = 'menu';
      menu.style.cssText = 'position:fixed;inset:0;z-index:10';
      document.body.prepend(menu);
      const box = document.querySelector('[data-book="bad-publisher"] .cleanbook-overlay').getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2).id;
    });
    assert.equal(top, 'menu');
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
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) walker.currentNode.data = walker.currentNode.data.replace('나쁜출판', n);
      source.parentElement.appendChild(copy);
    }, name);
    const overlay = page.locator('[data-book="markup"] .cleanbook-overlay');
    await overlay.waitFor({ timeout: 10000 });
    assert.ok((await overlay.textContent()).includes(name));
  });

  test(`${site.name}: "정확히 일치"를 켜면 이름이 완전히 같은 책만 가린다`, async () => {
    await ext.setExact(true);
    try {
      const part = await blockedWith(ext, site, ['나쁜', 'gem']);
      assert.deepEqual(part.ids, []);
      const full = await blockedWith(ext, site, ['나쁜출판', 'gemini']);
      assert.deepEqual(full.ids, ['bad-author', 'bad-publisher']);
    } finally {
      await ext.setExact(false);
    }
  });

  test(`${site.name}: 한 글자 이름은 무시한다`, async () => {
    const { ids } = await blockedWith(ext, site, ['출']);
    assert.deepEqual(ids, []);
  });

  test(`${site.name}: 목록에 추가하면 새로고침 없이 바로 가린다`, async () => {
    const { page } = await blockedWith(ext, site, []);
    await ext.setBlocked(['나쁜출판']);
    await page.locator('[data-book="bad-publisher"] .cleanbook-overlay').waitFor({ timeout: 10000 });
  });

  const waitForIds = (page, ids) => page.waitForFunction((want) => {
    const now = [...document.querySelectorAll('.cleanbook-overlay')].map((o) => o.closest('[data-book]').dataset.book);
    return now.sort().join() === want;
  }, [...ids].sort().join(), { timeout: 5000 });

  test(`${site.name}: 목록에서 지우면 새로고침 없이 그 책만 다시 보인다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜출판']);
    await ext.setBlocked([SENTINEL]);
    await waitForIds(page, ['sentinel']);
    await ext.setBlocked([]);
    await waitForIds(page, []);
  });

  test(`${site.name}: "정확히 일치"를 켜고 끄면 새로고침 없이 반영된다`, async () => {
    const { page } = await blockedWith(ext, site, ['나쁜']);
    try {
      await ext.setExact(true);
      await waitForIds(page, ['sentinel']);
      await ext.setExact(false);
      await waitForIds(page, ['bad-publisher', 'sentinel']);
    } finally {
      await ext.setExact(false);
    }
  });
};
