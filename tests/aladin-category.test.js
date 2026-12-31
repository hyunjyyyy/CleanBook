// 알라딘 분야별 페이지는 저자와 출판사를 "이두리.박세찌 지음, 최네찌 옮김 | 가나출판"처럼 링크 없이 한 줄로 표시한다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, blockedWith, uncovered, openBlockMenu } = require('./harness');

const site = { url: 'https://www.aladin.co.kr/shop/wbrowse.aspx?CID=1', fixture: 'aladin-category.html' };
let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

test('알라딘 분야별: "정확히 일치"를 켜도 역할과 공저자를 나눠서 찾는다', async () => {
  await ext.setExact(true);
  const cases = {
    김하나: ['one'], // "김하나비"와 제목의 "김하나"는 제외
    이두리: ['many'], // 소개글의 "이두리"는 제외
    박세찌: ['many'],
    최네찌: ['many'],
    'j.k. 도우': ['many'], // 머리글자의 마침표에서는 나누지 않는다
    정다서: ['etal'],
    강여서: ['etal'],
    'Doe, Jane': ['foreign'],
    'Sample & Sons (UK)': ['foreign'],
    사아출판: ['noauthor'],
    가나출판: ['many', 'one'], // "가나출판사"는 제외
    '마바 기획': ['etal'],
    한여덟: ['choice'],
    '자차 기획': ['choice'],
    자차: [],
    오열하나: ['left'],
  };
  const actual = {};
  for (const name of Object.keys(cases)) actual[name] = (await blockedWith(ext, site, [name])).ids;
  assert.deepEqual(actual, cases);
});

test('알라딘 분야별: "정확히 일치"를 끄면 일부만 같아도 가리지만, 역할과 출간일은 보지 않는다', async () => {
  await ext.setExact(false);
  assert.deepEqual((await blockedWith(ext, site, ['김하나'])).ids, ['one', 'similar']);
  assert.deepEqual((await blockedWith(ext, site, ['지음', '그림', '2026'])).ids, []);
});

test('알라딘 분야별: 목록과 추천 책 모두 표지까지 가린다', async () => {
  const { page, ids } = await blockedWith(ext, site, ['김하나', '한여덟', '오열하나']);
  assert.deepEqual(ids, ['choice', 'left', 'one', 'similar']);
  assert.deepEqual(await uncovered(page), []);
});

test('알라딘 분야별: 차단 메뉴에는 역할, "외", 출간일을 뺀 이름만 나온다', async () => {
  const { page } = await blockedWith(ext, site, []);
  const menus = {};
  for (const id of ['many', 'etal', 'foreign', 'choice', 'left']) {
    menus[id] = await openBlockMenu(page, id);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(menus, {
    many: ['이두리', '박세찌', '최네찌', 'J.K. 도우', '가나출판'],
    etal: ['정다서', '강여서', '마바 기획'],
    foreign: ['Doe, Jane', 'Sample & Sons (UK)'],
    choice: ['한여덟', '서아홉', '자차 기획'],
    left: ['오열하나'],
  });
});
