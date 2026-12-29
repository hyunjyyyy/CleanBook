const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('publisherInput');
  const addBtn = document.getElementById('addBtn');
  const list = document.getElementById('blockList');
  const searchInput = document.getElementById('searchInput');

  const githubLink = document.getElementById('githubLink');
  const donateToggleBtn = document.getElementById('donateToggleBtn');
  const qrContainer = document.getElementById('qrContainer');

  const exportBtn = document.getElementById('exportBtn');
  const importBtn = document.getElementById('importBtn');
  const importInput = document.getElementById('importInput');
  const exactMatchToggle = document.getElementById('exactMatchToggle');

  const MIN_KEYWORD_LENGTH = 2;

  loadList();

  browserAPI.storage.sync.get(['exactMatch'], (result) => {
      exactMatchToggle.checked = !!result.exactMatch;
  });

  exactMatchToggle.addEventListener('change', () => {
      browserAPI.storage.sync.set({ exactMatch: exactMatchToggle.checked });
  });

  addBtn.addEventListener('click', () => {
    const names = [...new Set(input.value.split(',').map(name => name.trim()).filter(Boolean))];
    const short = names.filter(name => name.length < MIN_KEYWORD_LENGTH);
    addNames(names.filter(name => name.length >= MIN_KEYWORD_LENGTH), short);
    if (short.length > 0) {
        alert(`${MIN_KEYWORD_LENGTH}자 이상 입력해주세요. 1글자는 오차단 위험이 커서 차단되지 않습니다.`);
    }
  });

  // 한 줄 입력칸은 줄바꿈을 지워 이름이 붙어버리므로, 쉼표로 바꿔 넣는다.
  input.addEventListener('paste', (e) => {
      const text = e.clipboardData.getData('text');
      if (!/[\r\n]/.test(text)) return;
      e.preventDefault();
      const names = text.split(/[\r\n]+/).map(line => line.trim()).filter(Boolean).join(', ');
      input.setRangeText(names, input.selectionStart, input.selectionEnd, 'end');
  });

  input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) addBtn.click();
  });

  searchInput.addEventListener('input', loadList);

  if (githubLink) {
      githubLink.addEventListener('click', () => {
          browserAPI.tabs.create({ url: 'https://github.com/hyunjyyyy/CleanBook' });
      });
  }

  if (donateToggleBtn) {
      donateToggleBtn.addEventListener('click', () => {
          qrContainer.style.display = (qrContainer.style.display === 'block') ? 'none' : 'block';
      });
  }

  if (exportBtn) {
      exportBtn.addEventListener('click', () => {
          browserAPI.storage.sync.get(['blockedPublishers'], (result) => {
              const blocked = result.blockedPublishers || [];
              if (blocked.length === 0) {
                  alert('백업할 데이터가 없습니다.');
                  return;
              }

              const dataStr = JSON.stringify(blocked, null, 2);
              const blob = new Blob([dataStr], { type: "application/json" });
              const url = URL.createObjectURL(blob);

              const a = document.createElement('a');
              a.href = url;
              a.download = `CleanBook_Backup_${new Date().toISOString().slice(0,10)}.json`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
          });
      });
  }

  if (importBtn && importInput) {
      importBtn.addEventListener('click', () => {
          importInput.click();
      });

      importInput.addEventListener('change', (e) => {
          const file = e.target.files[0];
          if (!file) return;

          const reader = new FileReader();
          reader.onload = (event) => {
              try {
                  const importedData = JSON.parse(event.target.result);

                  if (!Array.isArray(importedData)) {
                      alert('올바르지 않은 백업 파일입니다.');
                      return;
                  }

                  browserAPI.storage.sync.get(['blockedPublishers'], (result) => {
                      const currentBlocked = result.blockedPublishers || [];
                      const newSet = new Set([...currentBlocked, ...importedData].filter(isName));
                      const mergedList = Array.from(newSet);

                      browserAPI.storage.sync.set({ blockedPublishers: mergedList }, () => {
                          importInput.value = '';
                          if (saveFailed()) return;
                          alert(`복구 완료! 총 ${mergedList.length}개의 차단 목록이 설정되었습니다.`);
                          loadList();
                      });
                  });

              } catch (err) {
                  alert('파일을 읽는 중 오류가 발생했습니다.');
                  console.error(err);
              }
          };
          reader.readAsText(file);
      });
  }


  // 추가하지 못한 이름(rest)은 고칠 수 있게 입력칸에 남긴다.
  function addNames(names, rest) {
    if (names.length === 0) return;
    browserAPI.storage.sync.get(['blockedPublishers'], (result) => {
      const blocked = [...new Set([...(result.blockedPublishers || []), ...names])];
      browserAPI.storage.sync.set({ blockedPublishers: blocked }, () => {
        if (saveFailed()) return;
        input.value = rest.join(', ');
        loadList();
      });
    });
  }

  function saveFailed() {
    if (!browserAPI.runtime.lastError) return false;
    alert('저장하지 못했습니다. 목록이 저장 한도를 넘었을 수 있으니 이름을 줄여서 다시 시도해주세요.');
    return true;
  }

  function isName(value) {
    return typeof value === 'string' && value.trim() !== '';
  }

  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function loadList() {
    browserAPI.storage.sync.get(['blockedPublishers'], (result) => {
      let blocked = (result.blockedPublishers || []).filter(isName);

      blocked.sort((a, b) => a.localeCompare(b, 'ko'));

      const keyword = searchInput.value.trim();
      if (keyword) {
          blocked = blocked.filter(pub => pub.toLowerCase().includes(keyword.toLowerCase()));
      }

      list.innerHTML = '';

      if (blocked.length === 0) {
          const msg = keyword ? '검색 결과가 없습니다.' : '목록이 비어있습니다.';
          const empty = document.createElement('li');
          empty.style.cssText = 'justify-content:center; color:#999; background:none; box-shadow:none;';
          empty.textContent = msg;
          list.appendChild(empty);
          return;
      }

      blocked.forEach(pub => {
        const li = document.createElement('li');

        const name = document.createElement('span');
        // 괄호로 묶은 정규식으로 나누면 홀수 번째 조각이 검색어와 일치한 부분이다
        const parts = keyword ? pub.split(new RegExp(`(${escapeRegExp(keyword)})`, 'gi')) : [pub];
        parts.forEach((part, i) => {
          if (i % 2 === 0) {
            name.append(part);
            return;
          }
          const match = document.createElement('b');
          match.style.color = '#474c98';
          match.textContent = part;
          name.append(match);
        });

        const del = document.createElement('span');
        del.className = 'del';
        del.textContent = 'X';
        li.append(name, ' ', del);

        del.addEventListener('click', () => {
          browserAPI.storage.sync.get(['blockedPublishers'], (res) => {
              const currentList = res.blockedPublishers || [];
              const newList = currentList.filter(t => t !== pub);
              browserAPI.storage.sync.set({ blockedPublishers: newList }, loadList);
          });
        });
        list.appendChild(li);
      });
    });
  }
});
