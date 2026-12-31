// Yes24 메인과 분야별 목록은 저자를 "이두리,박세찌 공저", "A 저/B 역"처럼 한 덩어리로 표시한다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, blockedWith, uncovered, openBlockMenu } = require('./harness');

const site = { url: 'https://www.yes24.com/main/default.aspx', fixture: 'yes24-cards.html' };
let ext;
before(async () => { ext = await launch(); });
after(async () => { await ext?.close(); });

test('Yes24 카드: "정확히 일치"를 켜도 역할과 공저자를 나눠서 찾는다', async () => {
  await ext.setExact(true);
  const cases = {
    김하나: ['one'], // "김하나비"와 제목의 "김하나"는 제외
    이두리: ['many'],
    박세찌: ['many'],
    '제인 도(Jane Doe)': ['roles'],
    최네찌: ['roles'],
    강여서: ['etal'],
    '나라 편집부': ['norole'],
    윤일곱: ['title'],
    가나출판: ['etal', 'many', 'norole', 'one', 'roles'], // "가나출판사"는 제외
    편집부: [],
    마바: [], // 출판사 "마바 기획"에서 기획을 떼면 안 된다
    '외 13명': [],
  };
  const actual = {};
  for (const name of Object.keys(cases)) actual[name] = (await blockedWith(ext, site, [name])).ids;
  assert.deepEqual(actual, cases);
});

test('Yes24 카드: "정확히 일치"를 끄면 일부만 같아도 가린다', async () => {
  await ext.setExact(false);
  assert.deepEqual((await blockedWith(ext, site, ['김하나'])).ids, ['one', 'similar']);
});

test('Yes24 카드: 상단 배너에서도 표지까지 가린다', async () => {
  const { page, ids } = await blockedWith(ext, site, ['한여덟']);
  assert.deepEqual(ids, ['banner']);
  assert.deepEqual(await uncovered(page), []);
});

test('Yes24 카드: 차단 메뉴에는 역할과 "외 N명"을 뺀 이름만 나온다', async () => {
  const { page } = await blockedWith(ext, site, []);
  const menus = {};
  for (const id of ['many', 'roles', 'etal', 'norole', 'role-publisher']) {
    menus[id] = await openBlockMenu(page, id);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(menus, {
    many: ['이두리', '박세찌', '가나출판'],
    roles: ['제인 도(Jane Doe)', '최네찌', '가나출판'],
    etal: ['정다서', '강여서', '가나출판'],
    norole: ['나라 편집부', '가나출판'],
    'role-publisher': ['서아홉', '마바 기획'], // 출판사 이름의 "기획"은 역할이 아니다
  });
});
