// content.js - 서점별 필터와 가림막

const IS_DEBUG = false;

const log = (...args) => {
    if (IS_DEBUG) console.log(...args);
};

const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

log(`[CleanBook] v${browserAPI.runtime.getManifest().version} 로드됨`);

// 교보 베스트셀러/신상품/분야별 페이지와 상세 페이지 추천 목록의 "저자 · 출판사" 줄.
// 의미 있는 클래스가 없어 모양 클래스로 찾는다. 상세 페이지에서 지금 보는 책은 일부러 가리지 않는다.
const KYOBO_LIST_LINE = 'div.line-clamp-2.break-all, span.max-w-full.cursor-default';

// 카드의 표지. 인터뷰(casting)와 이벤트도 /detail/을 쓰므로, 상품 주소인 것만 책으로 본다.
const KYOBO_COVER = 'a[href*="/detail/"] > div';
const KYOBO_PRODUCT = 'a[href^="/detail/"] > div, a[href*="//product.kyobobook.co.kr/detail/"] > div';

const SITE_CONFIG = {
  kyobo: {
    hostname: 'kyobobook.co.kr',
    label: '교보문고',
    // [FIX] .prod_info는 저자/출판사가 아니라 도서 "제목"을 담고 있어 제거함
    // (예: "[국내도서] 수족관"). 남겨두면 제목에 우연히 키워드가 포함된
    // 무관한 책까지 차단됨.
    // .prod_publish에는 출간일도 들어 있어 출판사 이름(.text)만 본다.
    targetSelector: '.prod_publish .text, .prod_author, .publish, .author, ' + KYOBO_LIST_LINE,
    containerSelectors: ['.prod_item', '.prod_row', '.prod_area', 'li'],
    findCard: findKyoboCard,
    splitNames: splitKyoboNames,
    color: '#474c98'
  },
  aladin: {
    hostname: 'aladin.co.kr',
    label: '알라딘',
    // 분야별 페이지의 .b-author는 "저자 지음 | 출판사" 한 줄이며, 대부분 링크가 없다.
    // 메인의 .author에는 저자만 있다. 상단 배너는 슬라이드 하나에 책이 여러 권이라 책마다 따로 가린다.
    targetSelector: 'a[href*="PublisherSearch"], a[href*="AuthorSearch"], .b-author, .w_booklist_type .author, .welcome_top_bn .author',
    containerSelectors: ['.welcome_top_bn .book_type > div', '.w_booklist_type .swiper-slide', '.ss_book_box', '.ss_book_list > li', '.v2_box_item', 'div[id^="bg_"]', 'li:has(.b-author)', 'dl:has(.b-author)'],
    splitNames: splitAladinNames,
    singleName: 'a',
    color: '#eb3b94'
  },
  yes24: {
    hostname: 'yes24.com',
    label: 'Yes24',
    // [FIX] 사용자 제보 구조 반영: 제목/소개글 등 불순물 클래스 전면 삭제
    // 오직 <span class="authPub info_auth"> 와 <span class="authPub info_pub"> 만 잡습니다.
    // (.goods_auth, .goods_pub은 타일형 뷰 호환성을 위해 남김 - 제목은 포함 안 함)
    targetSelector: '.info_auth, .info_pub, .goods_auth, .goods_pub, .authPub a',
    containerSelectors: ['li', 'tr', '.goods_grp', '.itemUnit', 'div[class*="item"]'],
    splitNames: splitYes24Names,
    // 이름 하나만 담은 요소. "마바 기획"의 기획을 역할로 보고 떼지 않게, 나누지 않는다.
    singleName: '.info_pub, .goods_pub, .authPub a',
    color: '#0089FF'
  }
};

const hostname = window.location.hostname;
const currentSiteKey = Object.keys(SITE_CONFIG).find(key => hostname.includes(SITE_CONFIG[key].hostname));

// 차단 목록 메모리 캐시. MutationObserver 콜백마다 storage.sync.get을
// 부르는 대신 이 캐시를 읽고, storage.onChanged로만 갱신한다.
let blockedListCache = [];

// dataset.checked(영구 DOM 속성) 대신 WeakSet으로 검사 여부를 추적.
// 페이지 DOM에 흔적을 남기지 않고, 목록이 바뀌면 새 WeakSet으로 교체해
// 전체 재검사를 유도한다.
function createCheckedSets() {
    const sets = {};
    Object.keys(SITE_CONFIG).forEach(key => { sets[key] = new WeakSet(); });
    return sets;
}
let checkedSets = createCheckedSets();

// 책 카드 → 그 안의 저자/출판사 요소. 차단 버튼이 어느 책의 이름을 보여줄지 찾는 데 쓴다.
const cardTargets = new WeakMap();

// 정확히 일치 모드: 켜지면 cleanText === keyword일 때만 매칭.
// 꺼져있으면(기본) 기존처럼 부분일치(includes)로 매칭.
let exactMatchMode = false;

// 1글자 키워드는 거의 모든 페이지를 오차단하므로 매칭 대상에서 제외.
const MIN_KEYWORD_LENGTH = 2;

// Yes24 메인과 분야별 목록은 "이두리,박세찌 저/최네찌 역 외 2명"처럼 한 덩어리로 표시한다.
// 원래 글자와 함께 이름을 나눠서 돌려준다: ["이두리", "박세찌", "최네찌"]
function splitYes24Names(text) {
    const role = /\s+(?:공저|편저|원저|저|글그림|글|그림|공역|편역|역|편|감수|기획|사진|해설|엮음|옮김|지음)$/;
    const names = text.replace(/\s외 \d+명.*$/, '').split(/[,/]/).map(part => part.trim().replace(role, ''));
    return [text, ...names];
}

// 교보 목록의 "정재승 외 · 어크로스 · 2026.10.15"에서 이름만: ["정재승", "어크로스"]
// 상세 페이지의 "AI 연관 추천"은 출판사 없이 "저자. 저자. 역자"로 표시한다.
// "데이비드 J. 리버만"처럼 머리글자 뒤의 마침표에서는 나누지 않는다. 나누기 전 글자도 함께 돌려준다.
function splitKyoboNames(text) {
    if (!text.includes(' · ')) return [text, ...text.split(/(?<!\b[a-z])\. /i)];
    return text.split(' · ')
        .filter(part => !/^\d{4}\.\d{2}\.\d{2}$/.test(part))
        .map(part => part.replace(/ 외( \d+명)?$/, ''));
}

// 알라딘 분야별 페이지의 "이두리.박세찌 지음, 최네찌 외 옮김 | 가나출판 | 2026년 12월"에서 이름만:
// ["이두리", "박세찌", "최네찌", "가나출판"]
// "J.K. 롤링"은 나누지 않게 한글 사이의 마침표만 보고, "Doe, Jane"은 한 사람이므로 한글이 없으면 나누지 않는다.
const ALADIN_ROLE = /\s+\(?(?:지음|지은이|옮김|옮긴이|엮음|엮은이|글[.·]?그림|글|그림|사진|감수|원작|원안|기획|구성|디자인|캐릭터|저자|편역|편저|해제|해설|각색|각본|삽화|일러스트|정리|추천)\)?$/;
function splitAladinNames(text) {
    const [people, ...rest] = text.split('|').map(part => part.trim());
    const authors = /[가-힣]/.test(people) ? people.split(',').flatMap(part => part.trim()
        .replace(ALADIN_ROLE, '')
        .replace(/ 외( \d+명)?$/, '')
        .split(/(?<=[가-힣])\.(?=[가-힣])/)) : [people];
    return [...authors, ...rest.filter(part => !/^\d{4}년/.test(part))].filter(Boolean);
}

// 이름 하나만 담은 요소는 나누지 않는다.
function splitterFor(target, config) {
    return config.singleName && target.matches(config.singleName) ? null : config.splitNames;
}

function findBlockedMatch(blockedList, cleanText, splitNames) {
    const names = splitNames ? splitNames(cleanText) : [cleanText];
    return blockedList.find(blocked => {
        if (typeof blocked !== 'string') return false;
        const keyword = blocked.toLowerCase().trim();
        if (keyword.length < MIN_KEYWORD_LENGTH) return false;
        return exactMatchMode ? names.includes(keyword) : names.some(name => name.includes(keyword));
    });
}

function debounceRAF(fn) {
    let scheduled = false;
    return (...args) => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            fn(...args);
        });
    };
}

browserAPI.storage.sync.get(['blockedPublishers', 'exactMatch'], (result) => {
    blockedListCache = result.blockedPublishers || [];
    exactMatchMode = !!result.exactMatch;
    // 목록을 읽은 뒤에 시작한다. 먼저 시작하면 빈 목록으로 검사를 끝낸 책이 끝까지 가려지지 않는다.
    if (currentSiteKey) initSite(currentSiteKey);
    runCurrentSite();
});

browserAPI.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync') return;
    if (!changes.blockedPublishers && !changes.exactMatch) return;

    if (changes.blockedPublishers) blockedListCache = changes.blockedPublishers.newValue || [];
    if (changes.exactMatch) exactMatchMode = !!changes.exactMatch.newValue;

    // 가림막을 모두 걷고 새 목록으로 다시 검사한다. 한 번에 처리되어 화면이 깜빡이지 않는다.
    document.querySelectorAll('.cleanbook-overlay').forEach(removeOverlay);
    checkedSets = createCheckedSets();
    runCurrentSite();
});

function runCurrentSite() {
    if (currentSiteKey) runSite(currentSiteKey);
}

// ========================================================
// 사이트 공통 로직 (교보문고 / 알라딘 / Yes24)
// ========================================================

function initSite(siteKey) {
    const config = SITE_CONFIG[siteKey];
    log(`[CleanBook] ${config.label} 모듈 시작`);
    initQuickBlock(config);
    // 슬라이드처럼 서점이 책을 통째로 복제하면 가림막도 함께 복제되므로, 가림막마다가 아니라 문서에서 클릭을 받는다.
    document.addEventListener('click', (e) => {
        const overlay = e.target.closest('.cleanbook-overlay');
        if (!overlay) return;
        e.stopPropagation();
        e.preventDefault();
        removeOverlay(overlay);
    }, true);
    const observer = new MutationObserver(debounceRAF(() => runSite(siteKey)));
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
}

function runSite(siteKey) {
    blockSite(siteKey);
}

// 교보 카드에는 이름 있는 클래스가 없어, 저자 줄에서 올라가며 표지 링크를 함께 가진 첫 요소를 찾는다.
// 책이 아닌 카드이거나, 저자 줄이 둘 이상이라 여러 책을 묶은 영역이면 포기한다.
function findKyoboCard(target) {
    let card = target.parentElement;
    while (card && !card.querySelector(KYOBO_COVER)) card = card.parentElement;
    return card && card.querySelector(KYOBO_COVER).matches(KYOBO_PRODUCT) && card.querySelectorAll(KYOBO_LIST_LINE).length === 1 ? card : null;
}

function findContainer(target, config) {
    for (const selector of config.containerSelectors) {
        const container = target.closest(selector);
        if (container) return container;
    }
    return config.findCard ? config.findCard(target) : null;
}

function blockSite(siteKey) {
    const config = SITE_CONFIG[siteKey];
    const checkedSet = checkedSets[siteKey];
    const targets = document.querySelectorAll(config.targetSelector);

    targets.forEach(target => {
        if (checkedSet.has(target)) return;

        const text = target.innerText.trim();
        if (text.length < 1) return;

        const container = findContainer(target, config);
        if (container) {
            if (!cardTargets.has(container)) cardTargets.set(container, new Set());
            cardTargets.get(container).add(target);

            const cleanText = text.replace(/\s+/g, ' ').toLowerCase();
            const matchedKeyword = findBlockedMatch(blockedListCache, cleanText, splitterFor(target, config));
            if (matchedKeyword) blockItem(container, matchedKeyword, config.color);
        }
        checkedSet.add(target);
    });
}

function removeOverlay(overlay) {
    const element = overlay.parentElement;
    overlay.remove();
    if (element.tagName.toLowerCase() === 'tr') {
        element.style.transform = '';
    }
}

function blockItem(element, name, color) {
    if (element.querySelector('.cleanbook-overlay')) return;

    if (element.tagName.toLowerCase() === 'tr') {
        element.style.transform = 'scale(1)';
    } else {
        const style = window.getComputedStyle(element);
        if (style.position === 'static') {
            element.style.position = 'relative';
        }
    }

    // 가림막의 z-index가 책 안에서만 통하게 해, 서점의 고정 메뉴를 덮지 않게 한다.
    element.style.isolation = 'isolate';

    const overlay = document.createElement('div');
    overlay.className = 'cleanbook-overlay';
    const finalColor = color || 'red';

    overlay.innerHTML = `
      <div style="
        background:white;
        border:2px solid;
        padding:10px;
        border-radius:6px;
        text-align:center;
        font-weight:bold;
        color:#333;
        font-size: 13px;
        width:90%;
        box-shadow: 0 2px 5px rgba(0,0,0,0.1);
        z-index: 1001;
        white-space: normal !important;
        line-height: 1.5 !important;
        word-break: keep-all !important;
      ">
        🚫 <span class="cleanbook-name"></span><br>
        <span style="font-size:11px; color:#999; font-weight:normal;">클릭하여 보기</span>
      </div>
    `;
    overlay.firstElementChild.style.borderColor = finalColor;
    overlay.querySelector('.cleanbook-name').textContent = name;

    overlay.style.position = 'absolute';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100%';
    overlay.style.height = '100%';
    overlay.style.backgroundColor = 'rgba(255, 255, 255, 0.95)';
    overlay.style.zIndex = '1000';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.cursor = 'pointer';

    element.appendChild(overlay);
}

// ========================================================
// 책에서 바로 차단: 마우스를 올리면 버튼이 뜨고, 누르면 이름을 고른다
// ========================================================

const BUTTON_SPACE = 76; // 버튼 너비와 여백
const MENU_SPACE = 210;  // 메뉴 너비와 여백. 왼쪽 끝의 카드에서도 메뉴가 화면을 벗어나지 않는다.
const QUICK_STYLE = `
  :host { all: initial; position: absolute; z-index: 2147483647; font: 12px/1.4 sans-serif; }
  :host([hidden]) { display: none; }
  button { display: block; box-sizing: border-box; border: 0; cursor: pointer; font: inherit; color: #333; background: white; }
  button:focus-visible { outline: 2px solid #333; outline-offset: -2px; }
  .open { position: absolute; top: 4px; right: 4px; padding: 4px 8px; border: 1px solid #bbb; border-radius: 6px; line-height: 18px;
    white-space: nowrap; box-shadow: 0 1px 4px rgba(0,0,0,0.2); }
  .menu { position: absolute; top: 32px; right: 4px; width: 200px; max-height: 240px; overflow-y: auto; background: white;
    border: 1px solid #bbb; border-radius: 6px; box-shadow: 0 2px 8px rgba(0,0,0,0.25); }
  .menu[hidden] { display: none; }
  .title { padding: 8px 10px 4px; color: #767676; font-size: 11px; }
  .name { width: 100%; padding: 7px 10px; text-align: left; word-break: break-all; }
  .name:hover { background: #f1f1f1; }
`;

// 카드의 저자/출판사 요소. Yes24처럼 겹쳐 있으면 이름만 담은 안쪽 링크를 쓴다.
function cardLines(card) {
    const targets = [...cardTargets.get(card)].filter(target => card.contains(target));
    return targets.filter(target => !targets.some(other => other !== target && target.contains(other)));
}

// 출판사가 있는 줄이 끝나는 자리. 날짜처럼 같은 줄에 이어지는 글자까지 포함한다.
function lineEnd(card) {
    const range = document.createRange();
    const measure = (element) => {
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
    };
    let element = cardLines(card).pop();
    let box = measure(element);
    const maxHeight = box.height * 1.5;
    while (element !== card && measure(element.parentElement).height <= maxHeight) {
        element = element.parentElement;
        box = measure(element);
    }
    return box;
}

// 메뉴에 보여줄 이름. 역할, "외 N명", 출간일을 뺀 이름만 남기고, 이미 목록에 있는 이름은 뺀다.
function cardNames(card, config) {
    const names = cardLines(card).flatMap(target => {
        const text = target.innerText.trim().replace(/\s+/g, ' ');
        const splitNames = splitterFor(target, config);
        if (!splitNames) return [text];
        const parts = splitNames(text).filter(name => name !== text);
        return parts.length > 0 ? parts : [text];
    });
    return [...new Set(names)].filter(name => name.length >= MIN_KEYWORD_LENGTH && !blockedListCache.includes(name));
}

function initQuickBlock(config) {
    // 서점의 스타일과 섞이지 않게 shadow DOM에 넣고, 책 링크가 눌리지 않게 카드 바깥(html)에 띄운다.
    const host = document.createElement('div');
    host.id = 'cleanbook-quick';
    host.hidden = true;
    const root = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = QUICK_STYLE;
    const open = document.createElement('button');
    open.className = 'open';
    open.textContent = '🚫 차단';
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.hidden = true;
    root.append(style, open, menu);
    document.documentElement.appendChild(host);

    let card = null;
    const hide = () => {
        card = null;
        host.hidden = true;
        menu.hidden = true;
    };

    document.addEventListener('mouseover', (e) => {
        if (e.target === host || !menu.hidden) return;
        let next = e.target;
        while (next && !cardTargets.has(next)) next = next.parentElement;
        if (!next || next.querySelector('.cleanbook-overlay') || cardNames(next, config).length === 0) return hide();

        card = next;
        // 저자 줄 옆에 둔다. 자리가 없는 좁은 카드에서는 표지 모서리에 둔다.
        // 넓은 카드의 모서리에는 서점의 장바구니 버튼이 있어 덮으면 안 된다.
        const box = card.getBoundingClientRect();
        const line = lineEnd(card);
        const beside = line.right + BUTTON_SPACE <= box.right;
        const right = beside ? line.right + BUTTON_SPACE : Math.min(box.right, document.documentElement.clientWidth);
        host.style.left = `${Math.max(MENU_SPACE, right) + window.scrollX}px`;
        host.style.top = `${(beside ? line.top + line.height / 2 - 18 : box.top) + window.scrollY}px`;
        host.hidden = false;
    });

    document.documentElement.addEventListener('mouseleave', () => { if (menu.hidden) hide(); });
    document.addEventListener('click', (e) => { if (e.target !== host && !menu.hidden) hide(); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) hide(); }, true);

    const showTitle = (text) => {
        const title = document.createElement('div');
        title.className = 'title';
        title.textContent = text;
        menu.replaceChildren(title);
    };

    open.addEventListener('click', () => {
        if (!menu.hidden) return hide();
        showTitle('차단할 이름을 고르세요');
        cardNames(card, config).forEach(name => {
            const button = document.createElement('button');
            button.className = 'name';
            button.textContent = name;
            button.addEventListener('click', () => addBlocked(name, (failed) => {
                if (failed) showTitle('저장하지 못했습니다. 차단 목록이 저장 한도를 넘었을 수 있습니다.');
                else {
                    hide();
                    showUndo(name);
                }
            }));
            menu.append(button);
        });
        menu.hidden = false;
    });
}

// 저장하면 storage.onChanged가 화면을 다시 검사해 책을 가리거나 다시 보여준다.
function updateBlocked(change, done) {
    browserAPI.storage.sync.get(['blockedPublishers'], (result) => {
        const blocked = change(result.blockedPublishers || []);
        browserAPI.storage.sync.set({ blockedPublishers: blocked }, () => done(!!browserAPI.runtime.lastError));
    });
}

const addBlocked = (name, done) => updateBlocked(list => [...new Set([...list, name])], done);
const removeBlocked = (name, done) => updateBlocked(list => list.filter(item => item !== name), done);

// ========================================================
// 실행 취소: 책에서 차단한 직후 잠깐 띄우는 알림
// ========================================================

const UNDO_MS = 6000;
const UNDO_STYLE = `
  :host { all: initial; position: fixed; left: 0; right: 0; bottom: 24px; z-index: 2147483647; pointer-events: none;
    display: flex; justify-content: center; font: 14px/1.4 sans-serif; }
  .toast { pointer-events: auto; display: flex; align-items: center; gap: 12px; max-width: 80%; padding: 10px 12px 10px 16px;
    background: #333; color: white; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.3); }
  .text { word-break: break-all; }
  button { flex: none; padding: 6px 10px; border: 1px solid #aaa; border-radius: 6px; background: none; color: white;
    font: inherit; font-weight: bold; cursor: pointer; }
  button:hover { background: #555; }
  button:focus-visible { outline: 2px solid white; outline-offset: 2px; }
`;

function showUndo(name) {
    document.getElementById('cleanbook-undo')?.remove();

    const host = document.createElement('div');
    host.id = 'cleanbook-undo';
    const style = document.createElement('style');
    style.textContent = UNDO_STYLE;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.className = 'text';
    text.textContent = `'${name}' 차단됨`;
    const undo = document.createElement('button');
    undo.textContent = '실행 취소';
    toast.append(text, undo);
    host.attachShadow({ mode: 'open' }).append(style, toast);
    document.documentElement.appendChild(host);

    // 누르려는 순간 사라지지 않게, 마우스를 올린 동안에는 시간을 재지 않는다.
    let timer;
    const start = () => { timer = setTimeout(() => host.remove(), UNDO_MS); };
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', start);
    start();

    undo.addEventListener('click', () => removeBlocked(name, (failed) => {
        if (failed) text.textContent = '취소하지 못했습니다. 다시 시도해주세요.';
        else host.remove();
    }));
}
