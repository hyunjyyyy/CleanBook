// 세 서점이 똑같이 지켜야 하는 동작. 서점별 테스트 파일은 url/fixture만 넘긴다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { SENTINEL, launch, blockedWith, blockedIds, uncovered, openFixture, openBlockMenu } = require('./harness');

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

  test(`${site.name}: 목록이 비어 있어도 책에서 이름을 골라 바로 차단한다`, async () => {
    await ext.setBlocked([]);
    const page = await openFixture(ext, site);
    assert.deepEqual(await openBlockMenu(page, 'bad-publisher'), ['김저자', '나쁜출판']);
    await page.locator('#cleanbook-quick .name', { hasText: '나쁜출판' }).click();
    await waitForIds(page, ['bad-publisher']);
    assert.deepEqual(await ext.getBlocked(), ['나쁜출판']);
    // 메뉴가 닫히면 마우스 아래에 있던 다음 책의 버튼이 뜰 수 있으므로, 가려진 책 위로 옮겨서 본다.
    await page.locator('#cleanbook-quick .name').first().waitFor({ state: 'hidden' });
    await page.locator('[data-book="bad-publisher"]').hover();
    await page.locator('#cleanbook-quick .open').waitFor({ state: 'hidden' });
    assert.equal(page.url(), site.url);
  });

  test(`${site.name}: 차단 버튼은 책 위에서만 보이고, 가려진 책에는 뜨지 않는다`, async () => {
    const { page } = await blockedWith(ext, site, []);
    const button = page.locator('#cleanbook-quick .open');
    await page.locator('[data-book="clean"]').hover();
    await button.waitFor();
    await page.locator('[data-book="sentinel"]').hover();
    await button.waitFor({ state: 'hidden' });
    await page.locator('[data-book="clean"]').hover();
    await button.waitFor();
    await page.mouse.move(1270, 990);
    await button.waitFor({ state: 'hidden' });
  });

  test(`${site.name}: 차단 메뉴는 Esc나 바깥 클릭으로 닫히고 아무것도 저장하지 않는다`, async () => {
    const { page } = await blockedWith(ext, site, []);
    const menu = page.locator('#cleanbook-quick .name').first();
    await openBlockMenu(page, 'clean');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    await page.mouse.move(1270, 990);
    await openBlockMenu(page, 'clean');
    await page.mouse.click(1270, 990);
    await menu.waitFor({ state: 'hidden' });
    assert.deepEqual(await ext.getBlocked(), [SENTINEL]);
  });

  test(`${site.name}: 차단 버튼은 카드 모서리의 장바구니 버튼과 저자 줄을 덮지 않는다`, async () => {
    const { page } = await blockedWith(ext, site, []);
    await page.locator('[data-book="clean"]').hover();
    await page.locator('#cleanbook-quick .open').waitFor();
    const { button, card, name } = await page.evaluate(() => {
      const book = document.querySelector('[data-book="clean"]');
      const link = [...book.querySelectorAll('a')].find((a) => a.textContent === '초록출판');
      const rect = (e) => e.getBoundingClientRect().toJSON();
      return { button: rect(document.querySelector('#cleanbook-quick').shadowRoot.querySelector('.open')), card: rect(book), name: rect(link) };
    });
    assert.ok(button.left >= name.right, '저자 줄을 덮음');
    assert.ok(button.right < card.right - 150, '카드 오른쪽의 장바구니 자리를 덮음');
    assert.ok(button.top < name.bottom && button.bottom > name.top, '저자 줄 옆이 아님');
  });

  test(`${site.name}: 책에서 차단한 직후 실행 취소하면 그 이름만 목록에서 빠진다`, async () => {
    const { page } = await blockedWith(ext, site, []);
    await openBlockMenu(page, 'bad-publisher');
    await page.locator('#cleanbook-quick .name', { hasText: '나쁜출판' }).click();
    await waitForIds(page, ['bad-publisher', 'sentinel']);
    const toast = page.locator('#cleanbook-undo .toast');
    assert.match(await toast.textContent(), /나쁜출판/);
    await toast.locator('button').click();
    await waitForIds(page, ['sentinel']);
    await toast.waitFor({ state: 'hidden' });
    assert.deepEqual(await ext.getBlocked(), [SENTINEL]);
    assert.equal(page.url(), site.url);
  });
};
