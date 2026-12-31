# 📚 CleanBook

**CleanBook**은 교보문고, 알라딘, Yes24에서 원치 않는 출판사나 저자의 책을 검색 결과와 리스트에서 가려주는 Chrome / Firefox 확장 프로그램입니다.

👉 **[Chrome 웹 스토어 바로가기](https://chromewebstore.google.com/detail/aimjhnflkobjkaiahlaidmpailejaoki?utm_source=item-share-cb)**
👉 **[Firefox Add-ons 바로가기](https://addons.mozilla.org/addon/cleanbook-출판사-필터/)**

<br>

## 🧐 왜 필요한가요?

특정 키워드 검색 시, 양산형 도서나 원치 않는 출판사의 책이 페이지 전체를 뒤덮어 탐색을 방해하는 경우가 있습니다. CleanBook은 이러한 도서들을 시각적으로 차단하여 쾌적한 검색 환경을 만들어줍니다.

<details>
<summary><b>실제 차단 적용 화면 보기</b></summary>
<br>

![실제 차단 적용 화면](images/gemini_block.png)
*(실제 'gemini 3.0 pro'키워드가 차단 필터에 의해 가려진 모습)*
</details>
<br>

## 📸 실행 화면

### 1. 정밀 필터링 (Before & After)
책 제목이 아닌, **출판사와 저자명**만을 분석하여 정확하게 차단합니다.

| 적용 전 (Before) | 적용 후 (After) |
| :---: | :---: |
| <img src="images/yes24_before.png" width="100%"> | <img src="images/yes24_after.png" width="100%"> |

### 2. 관리자 팝업 (Popup UI)
차단할 이름을 추가/삭제/검색하고, 일치 방식을 고르고, 목록을 백업할 수 있습니다.

<img src="images/popup_ui.png" width="310">

<br>

## 📌 주요 기능

* **국내 3대 서점 지원:** 아래 [지원 범위](#지원-범위) 참고
* **오차단 방지:** 제목이나 소개글은 보지 않고 저자/출판사 영역만 검사
* **정확히 일치 옵션:** 기본은 이름의 일부만 같아도 차단하며, 켜면 이름 전체가 같을 때만 차단 (영문 대소문자는 구분하지 않음)
* **가림막 UI:** 아예 삭제하는 대신 가림막을 씌워, 클릭하면 그 책의 내용을 확인할 수 있음
* **책에서 바로 차단\*:** 책에 마우스를 올리면 나오는 '🚫 차단' 버튼에서 저자나 출판사를 골라 차단. 잘못 눌렀다면 바로 실행 취소
* **바로 반영:** 차단 목록이나 설정을 바꾸면 열려 있는 서점 페이지에 새로고침 없이 적용
* **백업과 복구:** 차단 목록을 JSON 파일로 저장하고, 복구할 때는 기존 목록에 합침
* **개인정보 보호:** 외부 서버로 데이터를 보내지 않으며, 목록과 설정은 브라우저 동기화 저장소에만 저장 ([개인정보처리방침](PRIVACY.md))

### 지원 범위

| 서점 | 차단하는 곳 |
| :--- | :--- |
| 교보문고 | 검색 결과(eBook 포함), 베스트셀러\*, 신상품\*, 분야별 페이지\*, 상세 페이지의 추천 목록\* |
| 알라딘 | 검색 결과(저자 검색 포함), 베스트셀러, 새로 나온 책, 분야별 페이지\*\*, 메인(저자만)\*\* |
| Yes24 | 검색 결과, 메인(상단 배너 포함), 베스트셀러, 스테디셀러, 신상품, 분야별 목록 |

\* v1.6.0부터 지원합니다. 교보문고 상세 페이지에서 지금 보고 있는 책은 가리지 않습니다.

\*\* 다음 버전부터 지원합니다. 알라딘 메인에는 출판사가 나오지 않아 저자 이름으로만 가리며, 저자도 표시되지 않는 '편집장의 선택'이나 'MD 추천도서' 등은 가리지 못합니다.

<br>

## 📂 개발 과정 & 기술 문서

이 프로젝트는 3일간의 집중 개발(Sprint)을 통해 완성되었으며, 이후 지속적인 업데이트를 통해 기능(Yes24, eBook 지원 등)을 확장했습니다. 
상세한 개발 과정과 기술적 의사결정 기록은 별도의 **dev-notes** 저장소에서 확인하실 수 있습니다.

> **[📄 dev-notes 저장소 바로가기](https://github.com/hyunjyyyy/dev-notes)**

* **01_context.md**: 프로젝트 기획 배경 및 목표
* **02_problem-observations.md**: 사이트별 구조적 문제 분석 (DOM 파편화 등)
* **03_decision-log.md**: MutationObserver 및 Bottom-Up 탐색 방식 도입 이유
* **04_tradeoffs.md**: 정밀도와 성능 사이의 트레이드오프
* **05_learnings.md**: 프로젝트 회고 및 배운 점

<br>

## 🛠 설치 및 사용 방법

1.  **설치:** [Chrome 웹 스토어](https://chromewebstore.google.com/detail/aimjhnflkobjkaiahlaidmpailejaoki?utm_source=item-share-cb) 또는 [Firefox Add-ons](https://addons.mozilla.org/addon/cleanbook-출판사-필터/)에서 추가 (Firefox는 128 이상)
2.  **설정:** 브라우저 우측 상단 🧩 아이콘 클릭 → CleanBook 실행
3.  **등록:** 차단하고 싶은 **출판사명** 또는 **저자명**을 2글자 이상 입력 후 엔터. 쉼표나 줄바꿈으로 여러 개를 한 번에 넣을 수 있습니다\*.
    * 서점에서 책에 마우스를 올리고 **🚫 차단** 버튼을 눌러도 등록됩니다\*.
4.  **확인:** 서점 페이지에 바로 적용됩니다. 설치 전에 열어 둔 페이지는 한 번 새로고침해 주세요.

<br>

## 🧪 개발

런타임 의존성과 빌드 단계가 없어, 저장소 폴더를 브라우저에 그대로 로드할 수 있습니다. 테스트에는 Node.js 22와 Playwright를 사용하고, Firefox 검사에는 Selenium을 사용합니다.

```bash
npm install
```
```bash
npx playwright install chromium
```

| 명령 | 하는 일 |
| :--- | :--- |
| `npm run verify` | 정적 규칙 검사와 테스트. 배포 파일을 실제 Chromium에 로드해 확인 |
| `npm run live -- <키워드>` | 실제 서점에서 차단 결과를 확인하고 `evidence/`에 기록 |
| `npm run firefox` | 배포 파일을 실제 Firefox에 설치해 차단, 실행 취소, 팝업을 확인 |
| `./build.sh` | 스토어용 ZIP을 `dist/`에 생성 |

* 로컬 설치와 패키징: [BUILD_ko.md](BUILD_ko.md) ([English](BUILD.md))
* 스토어 배포: [RELEASE.md](RELEASE.md)
* 버그 제보와 제안: [Issues](https://github.com/hyunjyyyy/CleanBook/issues)

<br>

## 🎨 License

* **Developer:** Hyunji Yu
* **Icons:** [Streamline](https://streamlinehq.com)
* Copyright © 2026 CleanBook. All rights reserved.
