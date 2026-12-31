// content.js - 차단 목록 읽기, 검사, 가림막. sites.js와 quick-block.js 다음에 로드되어 시작한다.

const IS_DEBUG = false;

const log = (...args) => {
    if (IS_DEBUG) console.log(...args);
};

const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

log(`[CleanBook] v${browserAPI.runtime.getManifest().version} 로드됨`);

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
