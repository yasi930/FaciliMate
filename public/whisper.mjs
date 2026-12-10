let worker;
let pending;
let progress;
let lastProgress;

function finish(error, result) {
  const current = pending;
  pending = undefined;
  if (error) {
    worker?.terminate();
    worker = undefined;
    current?.reject(error);
  } else {
    current?.resolve(result);
  }
}

function call(data, transfers = []) {
  if (pending) throw new Error('Whisper は処理中です。');
  if (!worker) {
    worker = new Worker(new URL('./whisper-worker.mjs', import.meta.url), { type: 'module' });
    worker.onerror = () => finish(new Error('Whisper の起動に失敗しました。ブラウザと配信ファイルを確認してください。'));
    worker.onmessageerror = () => finish(new Error('Whisper の結果を読み取れませんでした。'));
    worker.onmessage = ({ data: reply }) => {
      if ('progress' in reply) {
        const message = reply.file + ' ' + Math.floor(reply.progress / 10) * 10 + '%';
        if (lastProgress !== message) progress?.(message);
        lastProgress = message;
      } else {
        finish(reply.error ? new Error(reply.error) : null, reply);
      }
    };
  }
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    try { worker.postMessage(data, transfers); } catch (error) { finish(error); }
  });
}

export async function prepareWhisper(onProgress) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder ||
      !window.Worker || !window.WebAssembly || !window.OfflineAudioContext) {
    throw new Error('HTTPS で開き、マイクと WebAssembly に対応した最新版の Chrome または Edge を使ってください。');
  }
  progress = onProgress;
  try { await call({ type: 'prepare' }); }
  finally { progress = undefined; }
}

export async function transcribe(blob) {
  const started = performance.now();
  // decodeAudioData resamples the independently recorded clip to the context rate.
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  const samples = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const source = decoded.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) samples[i] += source[i] / decoded.numberOfChannels;
  }
  const result = await call({ type: 'transcribe', samples }, [samples.buffer]);
  return { text: result.text, latency: Math.round(performance.now() - started) };
}
