// Chrome 웹 스토어에 zip을 올리고 심사를 요청한다. release.yml에서만 실행한다.
// 사용법: node scripts/publish-chrome.js <zip>
const fs = require('node:fs');
const crypto = require('node:crypto');

const API = 'https://chromewebstore.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';

async function call(step, url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${step} 실패 (HTTP ${res.status}): ${text}`);
  return JSON.parse(text);
}

async function getToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat: now, exp: now + 3600,
  })}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url');
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` });
  return (await call('인증', key.token_uri, { method: 'POST', body })).access_token;
}

async function publish({ zip, key, publisherId, itemId, api = API, pollMs = 5000, pollMax = 60 }) {
  const headers = { Authorization: `Bearer ${await getToken(key)}` };
  const item = `v2/publishers/${publisherId}/items/${itemId}`;

  let { uploadState } = await call('업로드', `${api}/upload/${item}:upload`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/zip' }, body: zip,
  });
  for (let i = 0; uploadState === 'IN_PROGRESS' && i < pollMax; i += 1) {
    await new Promise((resolve) => { setTimeout(resolve, pollMs); });
    uploadState = (await call('상태 확인', `${api}/${item}:fetchStatus`, { headers })).lastAsyncUploadState;
  }
  if (uploadState !== 'SUCCEEDED') throw new Error(`업로드가 끝나지 않음: ${uploadState}`);

  const { state } = await call('심사 요청', `${api}/${item}:publish`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!['PENDING_REVIEW', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'].includes(state)) throw new Error(`심사 요청 결과가 예상과 다름: ${state}`);
  return state;
}

module.exports = { publish };

if (require.main === module) {
  const { CHROME_SERVICE_ACCOUNT_KEY, CHROME_PUBLISHER_ID, CHROME_ITEM_ID } = process.env;
  const missing = Object.entries({ CHROME_SERVICE_ACCOUNT_KEY, CHROME_PUBLISHER_ID, CHROME_ITEM_ID }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error(`설정이 없음: ${missing.join(', ')} (RELEASE.md 참고)`);
    process.exit(1);
  }
  publish({
    zip: fs.readFileSync(process.argv[2]),
    key: JSON.parse(CHROME_SERVICE_ACCOUNT_KEY),
    publisherId: CHROME_PUBLISHER_ID,
    itemId: CHROME_ITEM_ID,
  }).then((state) => console.log(`✓ Chrome 웹 스토어: ${state}`), (e) => {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  });
}
