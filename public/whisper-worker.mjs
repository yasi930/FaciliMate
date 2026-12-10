// Inference runs off the UI thread. Only model assets are fetched remotely.
import { env, pipeline } from './vendor/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', self.location.href).href;

let recognizer;
self.onmessage = async ({ data }) => {
  try {
    if (!recognizer) {
      recognizer = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
        quantized: true,
        progress_callback(event) {
          if (event.status === 'progress' && Number.isFinite(event.progress)) {
            self.postMessage({ progress: Math.floor(event.progress), file: event.file });
          }
        }
      });
    }
    if (data.type === 'prepare') return self.postMessage({ ready: true });
    const result = await recognizer(data.samples, { language: 'japanese', task: 'transcribe', do_sample: false });
    self.postMessage({ text: result.text });
  } catch (error) {
    self.postMessage({ error: error.message || 'Whisper の処理に失敗しました。' });
  }
};
