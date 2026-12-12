import { createHash, timingSafeEqual } from 'node:crypto';

const formats = new Map([['audio/webm', 'webm'], ['audio/mp4', 'mp4']]);
const digest = value => createHash('sha256').update(value).digest();

export async function handleTranscription(request, response, path, { key, password, fetchAudio }) {
  const reply = (code, data) => {
    response.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  };
  const enabled = Boolean(key && password);
  if (path === '/api/status' && request.method === 'GET') return reply(200, { enabled });
  if (request.method !== 'POST' || !['/api/access', '/api/transcribe'].includes(path)) {
    return reply(405, { error: '未対応の操作です。' });
  }
  if (!enabled) return reply(503, { error: 'Render の API キーと利用パスワードを設定してください。' });
  const expected = 'Bearer ' + encodeURIComponent(password);
  if (!timingSafeEqual(digest(request.headers.authorization || ''), digest(expected))) {
    return reply(401, { error: '利用パスワードを確認してください。' });
  }
  if (path === '/api/access') return reply(200, { ok: true });
  const type = request.headers['content-type']?.split(';')[0];
  if (!formats.has(type)) return reply(415, { error: '録音形式が未対応です。Chrome または Edge を使用してください。' });

  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) return reply(413, { error: '音声区間が大きすぎます。' });
      chunks.push(chunk);
    }
    if (!size) return reply(400, { error: '音声が空です。' });
    const form = new FormData();
    form.set('file', new Blob(chunks, { type }), 'meeting.' + formats.get(type));
    form.set('model', 'gpt-4o-transcribe');
    form.set('language', 'ja');
    const result = await fetchAudio('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key },
      body: form, signal: AbortSignal.timeout(45000), redirect: 'error'
    });
    if (!result.ok) {
      const reason = { 401: 'API キーを確認してください。', 429: '利用枠またはリクエスト上限を確認してください。' };
      return reply(502, { error: 'OpenAI エラー（' + result.status + '）。' + (reason[result.status] || '') });
    }
    const { text } = await result.json();
    if (typeof text !== 'string') throw new Error();
    reply(200, { text });
  } catch {
    reply(502, { error: 'OpenAI から文字起こしを取得できませんでした。' });
  }
}
