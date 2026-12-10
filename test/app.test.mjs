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
  const app = createApp().listen(0, '127.0.0.1');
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
    assert.equal(response.status, 405);
  } finally {
    await new Promise(resolve => app.close(resolve));
  }
});
