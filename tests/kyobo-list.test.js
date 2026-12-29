// 교보 베스트셀러, 신상품, 분야별 페이지. 저자와 출판사가 "저자 외 · 출판사 · 날짜" 한 줄로 나온다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { SENTINEL, launch, openFixture, blockedIds, uncovered } = require('./harness');

let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

async function blocked(names, exact = false) {
  await ext.setExact(exact);
  await ext.setBlocked([SENTINEL, ...names]);
  const page = await openFixture(ext, { url: 'https://store.kyobobook.co.kr/bestseller/online/weekly', fixture: 'kyobo-list.html' });
  await page.locator('[data-book="card-sentinel"] .cleanbook-overlay').waitFor({ timeout: 5000 });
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
