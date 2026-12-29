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
