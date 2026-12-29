// 교보 베스트셀러, 신상품, 분야별 페이지와 상세 페이지의 추천 목록. 저자와 출판사가 "저자 외 · 출판사 · 날짜" 한 줄로 나온다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { SENTINEL, launch, openFixture, blockedIds, uncovered, openBlockMenu } = require('./harness');

let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

const LIST = { url: 'https://store.kyobobook.co.kr/bestseller/online/weekly', fixture: 'kyobo-list.html', first: 'card-sentinel' };
const DETAIL = { url: 'https://product.kyobobook.co.kr/detail/S0', fixture: 'kyobo-detail.html', first: 'sentinel' };

async function blocked(names, exact = false, site = LIST) {
  await ext.setExact(exact);
  await ext.setBlocked([SENTINEL, ...names]);
  const page = await openFixture(ext, site);
  await page.locator(`[data-book="${site.first}"] .cleanbook-overlay`).waitFor({ timeout: 5000 });
  assert.deepEqual(await uncovered(page), []);
  return (await blockedIds(page)).filter((id) => !id.endsWith('sentinel'));
}
const both = (...ids) => [...ids.map((id) => `best-${id}`), ...ids.map((id) => `card-${id}`)];

test('교보 목록: 저자와 출판사가 일치하는 책을 표지까지 가린다', async () => {
  assert.deepEqual(await blocked(['나쁜출판']), both('bad-publisher', 'similar'));
  assert.deepEqual(await blocked(['gemini']), both('bad-author')); // 제목의 Gemini는 제외
});

test('교보 목록: 출간일은 검사하지 않는다', async () => {
  assert.deepEqual(await blocked(['2026', '10.15']), []);
});

test('교보 목록: "정확히 일치"는 저자와 출판사를 나눠 비교한다', async () => {
  assert.deepEqual(await blocked(['김저자'], true), both('bad-publisher'));
  assert.deepEqual(await blocked(['나쁜출판'], true), both('bad-publisher'));
  assert.deepEqual(await blocked(['gemini'], true), both('bad-author')); // "Gemini 외"
});

test('교보 목록: 책 하나를 구분하지 못하면 여러 책을 통째로 가리지 않는다', async () => {
  assert.deepEqual(await blocked(['무명출판']), []);
});

// 상세 페이지에서는 추천 목록만 가린다. 직접 찾아 들어온 책과 상품이 아닌 콘텐츠(인터뷰)는 그대로 둔다.
test('교보 상세: 추천 목록의 책만 가리고 지금 보는 책과 인터뷰는 그대로 둔다', async () => {
  assert.deepEqual(await blocked(['나쁜출판'], false, DETAIL), ['best-publisher']);
  assert.deepEqual(await blocked(['김저자'], false, DETAIL), ['ai-co-author', 'best-author']);
});

test('교보 상세: "정확히 일치"는 공저자를 나눠 비교한다', async () => {
  assert.deepEqual(await blocked(['김저자'], true, DETAIL), ['ai-co-author', 'best-author']);
  assert.deepEqual(await blocked(['데이비드 J. 리버만'], true, DETAIL), ['ai-initial']);
});

test('교보 목록: 차단 메뉴에는 "외"와 출간일을 뺀 이름만 나온다', async () => {
  await ext.setBlocked([]);
  const page = await openFixture(ext, LIST);
  assert.deepEqual(await openBlockMenu(page, 'best-bad-author'), ['Gemini', '좋은출판']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await openBlockMenu(page, 'card-bad-author'), ['Gemini', '좋은출판']);
});

test('교보 상세: 차단 메뉴는 공저자를 나누되 이름 속 마침표에서는 나누지 않는다', async () => {
  await ext.setBlocked([]);
  const page = await openFixture(ext, DETAIL);
  assert.deepEqual(await openBlockMenu(page, 'ai-co-author'), ['이첫째', '김저자', '박역자']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await openBlockMenu(page, 'ai-initial'), ['데이비드 J. 리버만']);
});
