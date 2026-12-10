export async function microphoneInput({ elapsed, agendaIndex, onVoice, onQuiet, onAudio }) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('マイクを使える HTTPS 環境と対応ブラウザが必要です。');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
  try {
    const audio = new AudioContext();
    await audio.resume();
    const meter = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(meter);
    const samples = new Float32Array(meter.fftSize);
    const format = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
    if (!format) throw new Error('このブラウザの録音形式に対応していません。');
    let recorder;
    let timer;
    let voiced;
    let stopped;
    let active = false;
    const meterTimer = setInterval(() => {
      if (!active) return;
      meter.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      const seconds = elapsed();
      if (level >= 0.012) {
        voiced = true;
        onVoice(seconds);
      } else {
        onQuiet(seconds);
      }
    }, 100);
    function segment() {
      const start = elapsed();
      const agenda = agendaIndex();
      const pieces = [];
      voiced = false;
      recorder = new MediaRecorder(stream, { mimeType: format });
      recorder.ondataavailable = event => { if (event.data.size) pieces.push(event.data); };
      stopped = new Promise(resolve => recorder.onstop = () => {
        if (voiced && pieces.length) {
          onAudio({ blob: new Blob(pieces, { type: recorder.mimeType }), start, end: elapsed(), agenda });
        }
        resolve();
      });
      recorder.start();
      timer = setTimeout(async () => {
        await stopSegment();
        if (active) segment();
      }, 8000);
    }
    async function stopSegment() {
      clearTimeout(timer);
      if (!recorder) return;
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
    }
    function resume() {
      stream.getAudioTracks().forEach(track => { track.enabled = true; });
      active = true;
      segment();
    }
    async function pause() {
      active = false;
      await stopSegment();
      stream.getAudioTracks().forEach(track => { track.enabled = false; });
    }
    async function close() {
      await pause();
      clearInterval(meterTimer);
      stream.getTracks().forEach(track => track.stop());
      await audio.close();
    }
    return { resume, pause, close };
  } catch (error) {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
}

