# 배포 방법

버전 태그를 올리면 `release` 워크플로가 검증하고, 승인을 받은 뒤 Chrome 웹 스토어와 Firefox Add-ons에 심사를 요청합니다. 사용자에게는 각 스토어의 심사를 통과한 뒤 배포됩니다.

## 매번 할 일

1. `manifest.json`의 `version`을 올려 main에 합칩니다.
2. `npm run live`로 실제 서점을, `npm run firefox`로 Firefox 동작을 확인합니다. 태그를 올릴 때의 자동 검증은 Chromium에서만 돌아갑니다.
3. main의 그 커밋에 같은 버전의 태그를 올립니다. 웹에서는 Releases > Draft a new release에서 새 태그(`v1.5`)와 대상 `main`을 고르고 **Publish release**를 누르면 됩니다. 터미널에서는 다음과 같습니다.
   ```bash
   git tag v1.5
   ```
   ```bash
   git push origin v1.5
   ```
4. GitHub의 Actions 탭에서 `store` 배포를 승인합니다.

한쪽 스토어만 실패하면 원인을 고친 뒤 **Re-run failed jobs**로 그쪽만 다시 돌립니다. 이미 올라간 버전 번호는 다시 쓸 수 없습니다.

Chrome은 이전 버전이 아직 심사 중이면 새 업로드를 거절할 수 있습니다. 심사가 끝난 뒤 다시 시도하거나 대시보드에서 기존 제출을 취소합니다.

두 스토어에 모두 제출되면 GitHub Release에 zip이 첨부됩니다. Release가 없으면 새로 만듭니다.

## 처음 한 번만 할 일

### 1. GitHub
저장소 Settings > Environments에서 `store` 환경을 만들고 **Required reviewers**에 자신을 추가합니다. **Prevent self-review**는 끕니다. 승인자가 없으면 워크플로가 중단됩니다.

아래 값은 모두 `store` 환경의 **Environment secrets**에 넣습니다.

| 이름 | 값 |
|---|---|
| `CHROME_SERVICE_ACCOUNT_KEY` | 서비스 계정 JSON 키 파일의 전체 내용 |
| `STORE_ID` | 개발자 대시보드 > Publisher > Settings의 게시자 ID |
| `AMO_API_KEY` | Mozilla API의 JWT issuer |
| `AMO_API_SECRET` | Mozilla API의 JWT secret |

### 2. Chrome ([공식 문서](https://developer.chrome.com/docs/webstore/service-accounts))
1. 게시에 쓰는 구글 계정에 2단계 인증을 켭니다.
2. Google Cloud 프로젝트에서 Chrome Web Store API를 켭니다.
3. IAM 및 관리자 > 서비스 계정에서 계정을 만듭니다(역할은 필요 없음). 만든 계정을 눌러 키 > 키 추가 > 새 키 만들기 > JSON을 고르면 파일이 내려받아집니다. 이 파일은 다시 받을 수 없으니 잃어버리면 새 키를 만듭니다.
4. 웹 스토어 개발자 대시보드의 Account에 서비스 계정 이메일을 등록합니다.

### 3. Firefox
[Mozilla API 키 페이지](https://addons.mozilla.org/developers/addon/api/key/)에서 키를 발급받습니다.

`Unknown JWT iss` 같은 인증 오류가 나면 붙여넣은 값 끝에 줄바꿈이 들어갔는지 먼저 확인합니다.

키는 저장소에 커밋하지 말고, GitHub에 넣은 뒤 내려받은 JSON 파일은 지웁니다.
