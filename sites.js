// sites.js - 서점별 선택자, 이름 나누기, 책 카드 찾기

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
