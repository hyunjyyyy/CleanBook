// quick-block.js - 책에 뜨는 차단 버튼과 메뉴, 실행 취소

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
