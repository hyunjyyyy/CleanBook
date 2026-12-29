// content.js - 서점별 필터와 가림막

const IS_DEBUG = false;

const log = (...args) => {
    if (IS_DEBUG) console.log(...args);
};

const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

log(`[CleanBook] v${browserAPI.runtime.getManifest().version} 로드됨`);

const KYOBO_LIST_LINE = 'div.line-clamp-2.break-all, span.line-clamp-1.cursor-default';

const SITE_CONFIG = {
  kyobo: {
    hostname: 'kyobobook.co.kr',
    label: '교보문고',
    // [FIX] .prod_info는 저자/출판사가 아니라 도서 "제목"을 담고 있어 제거함
    // (예: "[국내도서] 수족관"). 남겨두면 제목에 우연히 키워드가 포함된
    // 무관한 책까지 차단됨. .prodDt_info, .prodDt_detail span은 교보 상품
    // 상세페이지 리뉴얼로 더 이상 매칭되는 요소가 없어(0건) 그대로 둠 —
    // 상세페이지용 셀렉터는 별도로 재설계 필요.
    // .prod_publish에는 출간일도 들어 있어 출판사 이름(.text)만 본다.
    // 뒤의 두 개는 베스트셀러/신상품/분야별 페이지의 "저자 · 출판사" 줄. 의미 있는 클래스가 없어 모양 클래스로 찾는다.
    targetSelector: '.prod_publish .text, .prod_author, .publish, .author, .prodDt_info, .prodDt_detail span, '
      + KYOBO_LIST_LINE,
    containerSelectors: ['.prod_item', '.prod_row', '.prod_area', 'li', '.prodDt_detail'],
    // .prodDt_detail은 책 카드 자체가 아니라 그 안의 상세 영역이라, 부모로 한 번 더 올라가야 함.
    resolveContainer: (container) => container.classList.contains('prodDt_detail') ? container.parentElement : container,
    findCard: findKyoboCard,
    splitNames: splitKyoboNames,
    color: '#474c98'
  },
  aladin: {
    hostname: 'aladin.co.kr',
    label: '알라딘',
    targetSelector: 'a[href*="PublisherSearch"], a[href*="AuthorSearch"]',
    containerSelectors: ['.ss_book_box', '.ss_book_list > li', '.v2_box_item', 'div[id^="bg_"]'],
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

// 교보 목록 페이지의 "정재승 외 · 어크로스 · 2026.10.15"에서 이름만: ["정재승", "어크로스"]
function splitKyoboNames(text) {
    return text.split(' · ')
        .filter(part => !/^\d{4}\.\d{2}\.\d{2}$/.test(part))
        .map(part => part.replace(/ 외$/, ''));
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

if (currentSiteKey) initSite(currentSiteKey);

// ========================================================
// 사이트 공통 로직 (교보문고 / 알라딘 / Yes24)
// ========================================================

function initSite(siteKey) {
    const config = SITE_CONFIG[siteKey];
    log(`[CleanBook] ${config.label} 모듈 시작`);
    const observer = new MutationObserver(debounceRAF(() => runSite(siteKey)));
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
}

function runSite(siteKey) {
    if (blockedListCache.length > 0) blockSite(siteKey);
}

// 교보 카드에는 이름 있는 클래스가 없어, 저자 줄에서 올라가며 표지 링크를 함께 가진 첫 요소를 찾는다.
// 저자 줄이 둘 이상이면 여러 책을 묶은 영역이므로 포기한다.
function findKyoboCard(target) {
    let card = target.parentElement;
    while (card && !card.querySelector('a[href*="/detail/"] > div')) card = card.parentElement;
    return card && card.querySelectorAll(KYOBO_LIST_LINE).length === 1 ? card : null;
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

        const cleanText = text.replace(/\s+/g, ' ').toLowerCase();
        const matchedKeyword = findBlockedMatch(blockedListCache, cleanText, config.splitNames);

        if (matchedKeyword) {
            const container = findContainer(target, config);
            if (container) {
                const finalContainer = config.resolveContainer ? config.resolveContainer(container) : container;
                blockItem(finalContainer, matchedKeyword, config.color);
            }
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

    overlay.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        removeOverlay(overlay);
    });

    element.appendChild(overlay);
}
