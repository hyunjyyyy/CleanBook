// 실제 스토어 대신 로컬 가짜 서버로 요청 순서와 실패 처리를 확인한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { publish } = require('../scripts/publish-chrome');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

async function run(replies) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const step = req.url === '/token' ? 'token' : req.url.split(':').pop();
    calls.push({ step, method: req.method, url: req.url, auth: req.headers.authorization, body: Buffer.concat(chunks).toString() });
    const { status = 200, body } = step === 'token' ? { body: { access_token: 'T' } } : replies[step].shift();
    res.writeHead(status).end(JSON.stringify(body));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const api = `http://127.0.0.1:${server.address().port}`;
  const key = { client_email: 'bot@test', token_uri: `${api}/token`, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  try {
    return { calls, state: await publish({ zip: Buffer.from('ZIP'), key, publisherId: 'P', itemId: 'I', api, pollMs: 1, pollMax: 3 }) };
  } catch (error) {
    return { calls, error };
  } finally {
    server.close();
  }
}
const steps = (r) => r.calls.map((c) => c.step);

test('Chrome 배포: 서명한 토큰으로 업로드하고 처리를 기다린 뒤 심사를 요청한다', async () => {
  const r = await run({
    upload: [{ body: { uploadState: 'IN_PROGRESS' } }],
    fetchStatus: [{ body: { lastAsyncUploadState: 'IN_PROGRESS' } }, { body: { lastAsyncUploadState: 'SUCCEEDED' } }],
    publish: [{ body: { state: 'PENDING_REVIEW' } }],
  });
  assert.equal(r.state, 'PENDING_REVIEW');
  assert.deepEqual(steps(r), ['token', 'upload', 'fetchStatus', 'fetchStatus', 'publish']);
  const [token, upload, , , pub] = r.calls;
  const [head, claims, sig] = new URLSearchParams(token.body).get('assertion').split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(sig, 'base64url')));
  assert.equal(upload.url, '/upload/v2/publishers/P/items/I:upload');
  assert.equal(upload.body, 'ZIP');
  assert.equal(pub.url, '/v2/publishers/P/items/I:publish');
  assert.ok(r.calls.slice(1).every((c) => c.auth === 'Bearer T'));
});

test('Chrome 배포: 업로드가 실패하거나 끝나지 않으면 심사를 요청하지 않는다', async () => {
  const busy = { body: { lastAsyncUploadState: 'IN_PROGRESS' } };
  const cases = [
    { upload: [{ body: { uploadState: 'FAILED' } }] },
    { upload: [{ status: 400, body: { error: '버전이 같음' } }] },
    { upload: [{ body: { uploadState: 'IN_PROGRESS' } }], fetchStatus: [busy, busy, busy] },
  ];
  for (const replies of cases) {
    const r = await run(replies);
    assert.ok(r.error);
    assert.ok(!steps(r).includes('publish'));
  }
});

test('Chrome 배포: 심사 요청이 거절되면 실패로 끝난다', async () => {
  const r = await run({ upload: [{ body: { uploadState: 'SUCCEEDED' } }], publish: [{ body: { state: 'REJECTED' } }] });
  assert.match(r.error.message, /REJECTED/);
});
