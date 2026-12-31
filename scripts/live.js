// 실제 서점에서 확장을 돌려 증거(스크린샷 + 책별 판정)를 evidence/에 남긴다.
// 사용법: npm run live -- [키워드]   로그인, 봇 차단 우회는 하지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, launch } = require('../tests/harness');

const keyword = process.argv[2] || 'gemini';
const q = encodeURIComponent(keyword);
const out = path.join(ROOT, 'evidence');

// people: 저자/출판사 요소. content.js와 따로 적어야 선택자 실수를 잡을 수 있다.
const SITES = {
  kyobo: { url: `https://search.kyobobook.co.kr/search?keyword=${q}`, item: '.prod_item', people: '.prod_author_info .author, .prod_publish .text' },
  aladin: { url: `https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=All&SearchWord=${q}`, item: '.ss_book_box', people: 'a[href*="AuthorSearch"], a[href*="PublisherSearch"]' },
  // 검색 주소로 바로 들어가면 메인으로 돌려보내므로, 메인의 검색창에서 검색한다.
  yes24: { url: 'https://www.yes24.com/main/default.aspx', open: searchYes24, item: '#yesSchList > li', people: '.info_auth, .info_pub' },
};

async function searchYes24(page) {
  const box = page.locator('#query');
  await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  await box.click(); // 포커스를 받으면 검색창이 비워지므로 클릭한 뒤에 입력한다
  await page.waitForTimeout(500);
  await page.keyboard.type(keyword, { delay: 50 });
  const moved = page.waitForURL(/product\/search/i, { timeout: 15000, waitUntil: 'domcontentloaded' });
  await page.locator('.schBtn button').click();
  await moved;
}

// 목록 페이지. 페이지에 나온 저자와 출판사를 골라 차단하고, 화면 좌표로 저자 줄과 표지가 덮였는지 본다.
const LISTS = {
  'kyobo-best': 'https://store.kyobobook.co.kr/bestseller/online/weekly',
  'kyobo-new': 'https://store.kyobobook.co.kr/new/md/domestic',
  'kyobo-category': 'https://store.kyobobook.co.kr/category/domestic/33/home',
  'aladin-main': 'https://www.aladin.co.kr/home/welcome.aspx',
  'aladin-best': 'https://www.aladin.co.kr/shop/common/wbest.aspx',
  'aladin-new': 'https://www.aladin.co.kr/shop/common/wnew.aspx',
  'aladin-category': 'https://www.aladin.co.kr/shop/wbrowse.aspx?CID=1',
  'aladin-category-kids': 'https://www.aladin.co.kr/shop/wbrowse.aspx?CID=13789',
  'yes24-best': 'https://www.yes24.com/product/category/bestseller',
  'yes24-steady': 'https://www.yes24.com/product/category/steadyseller',
  'yes24-new': 'https://www.yes24.com/product/category/newproduct',
};

// 알라딘과 Yes24 목록의 책과 이름 요소. 없는 페이지(교보)는 readLines로 읽는다.
const LIST_BOOKS = {
  'aladin-main': { item: '.w_booklist_type .swiper-slide, .welcome_top_bn .book_type > div', people: '.author' },
  'aladin-best': SITES.aladin,
  'aladin-new': SITES.aladin,
  'aladin-category': { item: 'li, dl', people: '.b-author' },
  'aladin-category-kids': { item: 'li, dl', people: '.b-author' },
  'yes24-best': { item: '.itemUnit', people: '.info_auth a, .info_pub a' },
  'yes24-steady': { item: '.itemUnit', people: '.info_auth a, .info_pub a' },
  'yes24-new': { item: '.itemUnit', people: '.info_auth a, .info_pub a' },
};

const readBooks = (page, { item, people }, names) => page.evaluate(({ item, people, kws }) => {
  const rect = (e) => e.getBoundingClientRect();
  const overlays = [...document.querySelectorAll('.cleanbook-overlay')];
  return [...document.querySelectorAll(item)].filter((el) => el.offsetWidth && el.querySelector(people)).map((el) => {
    // 이름만 남긴다: "이두리 지음, 최네찌 옮김 | 가나출판" → 이두리, 최네찌, 가나출판
    const who = [...el.querySelectorAll(people)].flatMap((e) => e.innerText.split(/[|,]/))
      .map((n) => n.trim().replace(/( 외)? \(?(지음|지은이|옮김|옮긴이|엮음|그림|글|글\.그림|감수|원작)\)?$/, '')).filter((n) => n && !/^\d{4}년/.test(n));
    // 카드 바깥이나 안쪽 어디에 있든, 이 책 위에 놓인 가림막을 센다.
    const over = overlays.filter((o) => el.contains(o) || o.parentElement.contains(el)).map(rect);
    const covers = [...el.querySelectorAll('a img')].filter((i) => i.offsetWidth > 40).map(rect);
    const inside = (o, b) => o.left <= b.left + 4 && o.top <= b.top + 4 && o.right >= b.right - 4 && o.bottom >= b.bottom - 4;
    return { text: el.innerText.replace(/\s+/g, ' ').slice(0, 90), names: who,
      expected: who.some((n) => kws.some((k) => n.toLowerCase().includes(k.toLowerCase()))),
      blocked: over.length > 0, covered: covers.length > 0 && over.some((o) => inside(o, covers[0])) };
  });
}, { item, people, kws: names });

const readList = (name, page, names) => (LIST_BOOKS[name] ? readBooks(page, LIST_BOOKS[name], names) : readLines(page, names));

const readLines = (page, names) => page.evaluate((kws) => {
  const text = (e) => e.innerText.replace(/\s+/g, ' ').trim();
  const rect = (e) => e.getBoundingClientRect();
  const lines = [...document.querySelectorAll('div, span')].filter((e) => e.offsetWidth && !e.closest('a, .cleanbook-overlay')
    && /^[^·]+ · [^·]+( · [\d.]+)?$/.test(text(e)) && !/리뷰/.test(text(e))
    && ![...e.children].some((c) => / · /.test(text(c))));
  const overlays = [...document.querySelectorAll('.cleanbook-overlay')].map(rect);
  const inside = (o, b) => o.left <= b.left + 4 && o.top <= b.top + 4 && o.right >= b.right - 4 && o.bottom >= b.bottom - 4;
  return lines.map((line) => {
    let card = line;
    while (card && !card.querySelector('a[href*="/detail/"] img')) card = card.parentElement;
    const cover = card && card.querySelector('a[href*="/detail/"] img').closest('a');
    const over = overlays.filter((o) => inside(o, rect(line)));
    const who = text(line).split(' · ').slice(0, 2).map((n) => n.replace(/ 외$/, ''));
    return { text: text(line), names: who, expected: who.some((n) => kws.some((k) => n.toLowerCase().includes(k.toLowerCase()))),
      blocked: over.length > 0, covered: !!cover && over.some((o) => inside(o, rect(cover))) };
  });
}, names);

function judge(name, books, extra) {
  const wrong = books.filter((b) => b.blocked && !b.expected);
  const missed = books.filter((b) => !b.blocked && b.expected);
  const partial = books.filter((b) => b.blocked && !b.covered);
  return { name, status: wrong.length || missed.length || partial.length ? '실패' : '통과', total: books.length, blocked: books.filter((b) => b.blocked).length, wrong, missed, partial, ...extra };
}

async function openList(ext, name, url) {
  const page = await ext.context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.locator(LIST_BOOKS[name] ? LIST_BOOKS[name].people : 'a[href*="/detail/"] img').first().waitFor({ state: 'attached', timeout: 15000 });
  await page.waitForTimeout(3000);
  return { name, page, lines: await readList(name, page, []) };
}

async function inspectLists(ext) {
  const opened = await Promise.all(Object.entries(LISTS).map(([name, url]) => openList(ext, name, url)
    .catch((e) => ({ name, reason: e.message.split('\n')[0] }))));
  const picks = [...new Set(opened.flatMap(({ lines }) => (lines && lines.length ? [lines[0].names[0], lines[Math.floor(lines.length / 2)].names.at(-1)] : [])))];
  await ext.setBlocked(picks);
  return Promise.all(opened.map(async ({ name, page, lines, reason }) => {
    if (!lines || !lines.length) return { name, status: '판정 불가', reason: reason || '저자 줄을 찾지 못함' };
    await page.bringToFront();
    await page.waitForTimeout(1500);
    const books = await readList(name, page, picks);
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    return judge(name, books, { picks });
  }));
}

// 교보 상세 페이지. 추천 목록만 가려야 하고, 지금 보는 책은 그대로 보여야 한다.
// 주소로 바로 들어가면 빈 화면이 나오므로 베스트셀러에서 책을 눌러 들어간다.
async function inspectDetail(ext) {
  const name = 'kyobo-detail';
  const page = await ext.context.newPage();
  await page.goto(LISTS['kyobo-best'], { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);
  await page.locator('li a[href*="/detail/"]:not([target])').filter({ has: page.locator('img') }).nth(4).click();
  await page.waitForURL(/product\.kyobobook/, { timeout: 15000 });
  for (let y = 0; y < 16000; y += 800) {
    await page.evaluate((v) => scrollTo(0, v), y);
    await page.waitForTimeout(200);
  }
  // 추천 책마다 제목, 가격 등을 뺀 나머지 줄을 저자/출판사로 읽는다.
  const read = (kws) => page.evaluate((names) => {
    const id = (a) => (a.getAttribute('href').match(/^(?:https:\/\/product\.kyobobook\.co\.kr)?\/detail\/(\w+)/) || [])[1];
    const ids = (el) => new Set([...el.querySelectorAll('a[href*="/detail/"]')].map(id).filter(Boolean));
    const overlays = [...document.querySelectorAll('.cleanbook-overlay')];
    const self = location.pathname.split('/').pop();
    const books = [];
    for (const img of document.querySelectorAll('a[href*="/detail/"] img')) {
      const link = img.closest('a');
      if (!id(link) || id(link) === self || !img.offsetWidth) continue;
      let card = link;
      while (card.parentElement && ids(card.parentElement).size <= 1) card = card.parentElement;
      const copy = card.cloneNode(true);
      copy.querySelectorAll('.cleanbook-overlay').forEach((o) => o.remove());
      const leaf = [...copy.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => e.textContent.trim());
      const people = leaf.filter((t) => t && t !== img.alt && !/^(국내도서|외국도서|eBook|무료배송|[\d,.%P원]+)$/.test(t));
      books.push({ text: img.alt, names: people, expected: people.some((t) => names.some((n) => t.includes(n))),
        blocked: overlays.some((o) => card.contains(o)), covered: overlays.some((o) => o.parentElement.contains(link)) });
    }
    // 책 카드 하나에 속하지 않은 가림막은 지금 보는 책이나 인터뷰를 가린 것이므로 오차단이다.
    const stray = overlays.filter((o) => ids(o.parentElement).size !== 1 || o.parentElement.contains(document.querySelector('h1')));
    return [...books, ...stray.map((o) => ({ text: o.parentElement.innerText.slice(0, 60), names: [], expected: false, blocked: true, covered: true }))];
  }, kws);
  const lines = (await read([])).flatMap((b) => b.names);
  // 지금 보는 책의 저자와 출판사도 넣어 그 책이 가려지지 않는지 본다.
  const own = await page.locator('a[href*="chrcCode="]').first().innerText({ timeout: 5000 }).catch(() => '');
  // 목록마다 표시 방식이 달라, "저자. 역자" 줄과 "저자 · 출판사" 줄에서 모두 고른다.
  const last = (mark) => lines.filter((t) => t.includes(mark)).map((t) => t.split(mark).pop());
  const authors = last('. ').filter((t) => !t.includes(' · '));
  const publishers = last(' · ');
  const picks = [...new Set([own, ...authors.slice(0, 3), ...publishers])].filter((t) => t.length > 1);
  if (!authors.length || !publishers.length) return { name, status: '판정 불가', reason: '추천 목록의 저자 줄을 찾지 못함' };
  await ext.setBlocked(picks);
  await page.waitForTimeout(1500);
  const books = await read(picks);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  return judge(name, books, { picks });
}

async function inspect(ext, name, site) {
  const page = await ext.context.newPage();
  await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (site.open) await site.open(page);
  const found = await page.locator(site.item).first().waitFor({ state: 'attached', timeout: 10000 }).then(() => true, () => false);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  if (!found) return { name, status: '판정 불가', reason: `검색 결과를 찾지 못함 (도착: ${page.url()})` };

  const books = await page.evaluate(({ item, people, kw }) => [...document.querySelectorAll(item)].map((el) => {
    const names = [...el.querySelectorAll(people)].map((e) => e.innerText.trim()).filter(Boolean);
    return {
      text: el.innerText.replace(/\s+/g, ' ').slice(0, 90),
      names,
      expected: names.some((n) => n.toLowerCase().includes(kw)),
      blocked: !!el.querySelector('.cleanbook-overlay'),
      covered: [...el.querySelectorAll('.cleanbook-overlay')].every((o) => o.offsetWidth * o.offsetHeight > el.offsetWidth * el.offsetHeight * 0.9),
    };
  }), { item: site.item, people: site.people, kw: keyword.toLowerCase() });

  if (!books.some((b) => b.names.length)) return { name, status: '판정 불가', reason: '저자/출판사 요소를 찾지 못함' };
  return judge(name, books);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const ext = await launch();
  try {
    await ext.setBlocked([keyword]);
    const results = await Promise.all(Object.entries(SITES).map(([name, site]) => inspect(ext, name, site)
      .catch((e) => ({ name, status: '판정 불가', reason: e.message.split('\n')[0] }))));
    results.push(...await inspectLists(ext));
    results.push(await inspectDetail(ext).catch((e) => ({ name: 'kyobo-detail', status: '판정 불가', reason: e.message.split('\n')[0] })));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ keyword, at: new Date().toISOString(), results }, null, 2));
    for (const r of results) {
      console.log(`${r.name}: ${r.status} ${r.reason || `(책 ${r.total}, 차단 ${r.blocked}, 오차단 ${r.wrong.length}, 누락 ${r.missed.length}, 일부만 가림 ${r.partial.length})`}`);
      for (const b of r.wrong || []) console.log(`  오차단: ${b.names.join(', ')} | ${b.text}`);
      for (const b of r.partial || []) console.log(`  일부만 가림: ${b.names.join(', ')} | ${b.text}`);
      for (const b of r.missed || []) console.log(`  누락: ${b.names.join(', ')} | ${b.text}`);
    }
    // 0 통과, 1 실패, 2 판정 불가. 확인하지 못한 것을 통과로 처리하지 않는다.
    const has = (s) => results.some((r) => r.status === s);
    process.exitCode = has('실패') ? 1 : has('판정 불가') ? 2 : 0;
  } finally {
    await ext.close();
  }
})();
