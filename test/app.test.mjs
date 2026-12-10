import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../server.mjs';
import { analyzeDemo, demoLines, demoSetup } from '../public/analysis.mjs';

test('demo ties its questions and meeting report to the transcript', () => {
  const analysis = analyzeDemo({ setup: demoSetup, recent: demoLines });
  assert.ok(analysis.questions[0].includes('利用者数'));
  assert.equal(analysis.questions.length + analysis.advice.length, 3);
  assert.deepEqual(analysis.agreements, [demoLines[3]]);
  assert.deepEqual(analysis.unresolved, [demoLines[4]]);
});

test('server serves the app and analyzes demo data without OpenAI', async () => {
  const app = createApp().listen(0, '127.0.0.1');
  await once(app, 'listening');
  const url = 'http://127.0.0.1:' + app.address().port;
  try {
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /デモ会議を試す/);
    assert.equal((await fetch(url + '/audio.mjs')).status, 200);
    const response = await fetch(url + '/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demo: true, setup: demoSetup, recent: demoLines, phase: 'wrap' })
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.analysis.agreements, [demoLines[3]]);
    assert.equal(result.cost, 0);
    const invalid = await fetch(url + '/api/analyze', { method: 'POST', body: 'null' });
    assert.equal(invalid.status, 400);
  } finally {
    await new Promise(resolve => app.close(resolve));
  }
});
