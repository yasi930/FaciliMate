import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../server.mjs';
import { analyzeMeeting, demoLines, demoSetup } from '../public/analysis.mjs';

test('demo ties its questions and meeting report to the transcript', () => {
  const analysis = analyzeMeeting({ setup: demoSetup, recent: demoLines });
  assert.ok(analysis.questions[0].includes('利用者数'));
  assert.equal(analysis.questions.length + analysis.advice.length, 3);
  assert.deepEqual(analysis.agreements, [demoLines[3]]);
  assert.deepEqual(analysis.unresolved, [demoLines[4]]);
});

test('analyzes the full agenda locally, including decisions made early', () => {
  const recent = ['午後の開催に決定しました。', ...Array.from({ length: 40 }, (_, i) => '意見 ' + i)];
  const report = analyzeMeeting({ setup: { agenda: '日程' }, recent, phase: 'wrap' });
  assert.deepEqual(report.agreements, [recent[0]]);
  assert.deepEqual(report.questions, []);
  assert.deepEqual(analyzeMeeting({ phase: 'wrap' }).agreements, []);
});

test('static server serves the microphone workflow without a paid API', async () => {
  const app = createApp({ key: '', password: '' }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const url = 'http://127.0.0.1:' + app.address().port;
  try {
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /ライブ会議を開始/);
    for (const path of ['/app.mjs', '/audio.mjs', '/whisper-worker.mjs', '/whisper.mjs']) {
      const module = await fetch(url + path);
      assert.equal(module.status, 200);
      assert.match(module.headers.get('content-type'), /javascript/);
    }
    const response = await fetch(url + '/api/transcribe', { method: 'POST', body: 'audio' });
    assert.equal(response.status, 503);
  } finally {
    await new Promise(resolve => app.close(resolve));
  }
});

test('only authorized audio reaches Japanese GPT-4o transcription', async t => {
  let calls = 0;
  const app = createApp({
    key: 'mock-key', password: 'test-only',
    fetchAudio: async (url, { headers, body }) => {
      calls++;
      assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
      assert.equal(headers.Authorization, 'Bearer mock-key');
      assert.deepEqual([...body.keys()], ['file', 'model', 'language']);
      assert.equal(body.get('model'), 'gpt-4o-transcribe');
      assert.equal(body.get('language'), 'ja');
      assert.equal(await body.get('file').text(), 'clip');
      return Response.json({ text: '会議を始めます。' });
    }
  }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const url = 'http://127.0.0.1:' + app.address().port + '/api/';
  const headers = { Authorization: 'Bearer test-only', 'Content-Type': 'audio/webm;codecs=opus' };
  const post = (path, headers) => fetch(url + path, { method: 'POST', headers, body: 'clip' });
  assert.deepEqual(await (await fetch(url + 'status')).json(), { enabled: true });
  assert.equal((await post('transcribe', {})).status, 401);
  assert.equal((await post('access', { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await post('access', headers)).status, 200);
  assert.equal((await post('transcribe', { ...headers, 'Content-Type': 'text/plain' })).status, 415);
  assert.equal(calls, 0);
  assert.deepEqual(await (await post('transcribe', headers)).json(), { text: '会議を始めます。' });
  assert.equal(calls, 1);
});
