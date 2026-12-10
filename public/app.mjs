import { microphoneInput } from './audio.mjs';
import { demoSetup, demoLines, analyzeDemo } from './analysis.mjs';

const $ = id => document.getElementById(id);
const form = $('config');
let meeting;
let microphone;
let available = false;
let busy = false;

function status(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

async function request(path, body, type = 'application/json') {
  const response = await fetch('/api/' + path, {
    method: 'POST', headers: { 'Content-Type': type },
    body: type === 'application/json' ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(55_000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function readSetup() {
  const values = Object.fromEntries(new FormData(form));
  for (const key of ['name', 'purpose', 'agenda']) values[key] = values[key].trim();
  if (!values.name || !values.purpose || !values.agenda) throw new Error('会議名、目的、議題を入力してください。');
  const names = values.agenda.split('\n').map(value => value.trim()).filter(Boolean);
  const times = values.agendaMinutes.trim().split('\n').map(Number);
  if (names.length !== times.length || times.some(value => !Number.isInteger(value) || value < 1 || value > 720)) {
    throw new Error('議題ごとに1〜720分の整数を1行ずつ入力してください。');
  }
  delete values.consent;
  return { ...values, agendas: names.map((name, i) => ({ name, minutes: times[i] })) };
}

function elapsed() {
  return Math.max(0, Math.floor((Date.now() - meeting.start) / 1000));
}

function time(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
}

function list(id, lines, empty) {
  $(id).replaceChildren(...(lines.length ? lines : [empty]).map(line => {
    const li = document.createElement('li');
    li.textContent = line;
    return li;
  }));
}

function renderAnalysis(analysis) {
  $('focus').textContent = analysis.focus;
  list('questions', analysis.questions, '発言が加わると質問を更新します。');
  list('advice', analysis.advice, '現在の助言はありません。');
  list('points', analysis.summary.slice(-5), '記録された要点はまだありません。');
}

function metrics() {
  $('metrics').textContent = '文字起こし ' + (meeting.transcribeLatency ?? '—') + ' ms　分析 ' +
    (meeting.analysisLatency ?? '—') + ' ms　推定利用料 $' + meeting.cost.toFixed(4);
}

function tick() {
  const seconds = elapsed();
  const remaining = Number(meeting.setup.minutes) * 60 - seconds;
  $('clock').textContent = time(seconds) + ' / ' + (remaining < 0 ? '超過 ' : '') + time(Math.abs(remaining));
  const silent = !meeting.demo && !meeting.paused && meeting.speechStart === null && seconds - meeting.lastSpeech >= Number(meeting.setup.silence);
  const agendaOver = seconds - meeting.agendaStart >= currentAgenda().minutes * 60;
  const longSpeech = meeting.speechStart !== null && seconds - meeting.speechStart >= Number(meeting.setup.longSpeech);
  if ((silent && !meeting.signals.silent) || (agendaOver && !meeting.signals.agendaOver) || (longSpeech && !meeting.signals.longSpeech)) {
    meeting.signals = { silent, agendaOver, longSpeech };
    queueAnalysis();
  }
  meeting.signals = { silent, agendaOver, longSpeech };
}

function currentAgenda() {
  return meeting.setup.agendas[meeting.index];
}

function updateAgenda() {
  $('agenda').textContent = currentAgenda().name;
  $('nextAgenda').disabled = meeting.index === meeting.setup.agendas.length - 1 || busy || meeting.ending;
}

function start(setup, demo) {
  meeting = {
    setup, demo, start: Date.now(), index: 0, agendaStart: 0, lastSpeech: 0, speechStart: null,
    cost: 0, lines: [], pending: [], notes: [], edits: [], signals: {}, demoIndex: 0, revision: 0
  };
  status();
  $('setup').hidden = true;
  $('finished').hidden = true;
  $('meeting').hidden = false;
  $('mode').textContent = demo ? 'デモ会議' : 'ライブ会議';
  $('title').textContent = setup.name;
  $('purpose').textContent = setup.purpose;
  $('capture').textContent = demo ? '架空の会議データ' : '● 録音中';
  $('nextDemo').hidden = !demo;
  $('nextDemo').disabled = false;
  $('pause').hidden = demo;
  $('pause').textContent = '録音を一時停止';
  $('lines').replaceChildren();
  updateAgenda();
  tick();
  metrics();
  meeting.timer = setInterval(tick, 1000);
  renderAnalysis(analyzeDemo({ setup: { ...setup, agenda: currentAgenda().name }, recent: [] }));
}

function addLine(text, start, end, agenda) {
  if (!text.trim()) return;
  const line = { text: text.trim(), start, end, agenda };
  meeting.lines.push(line);
  const label = document.createElement('label');
  label.textContent = time(start) + ' – ' + time(end) + ' · ' + meeting.setup.agendas[agenda].name;
  const input = document.createElement('textarea');
  input.value = line.text;
  input.maxLength = 1000;
  input.addEventListener('input', () => { line.text = input.value; });
  input.addEventListener('change', () => {
    meeting.notes[agenda] = undefined;
    meeting.edits[agenda] = (meeting.edits[agenda] || 0) + 1;
    if (agenda === meeting.index) queueAnalysis();
  });
  label.append(input);
  $('lines').prepend(label);
  queueAnalysis();
}

function queueAnalysis() {
  meeting.revision++;
  clearTimeout(meeting.wait);
  if (!meeting.ending) meeting.wait = setTimeout(updateAnalysis, meeting.demo ? 100 : 2200);
}

async function updateAnalysis() {
  if (meeting.inFlight) return;
  const revision = meeting.revision;
  const index = meeting.index;
  meeting.inFlight = analyze('live', index);
  try {
    const result = await meeting.inFlight;
    if (result && index === meeting.index && !meeting.ending) renderAnalysis(result);
  } catch (error) {
    if (!meeting.ending) status('分析を更新できませんでした。発言記録は保持されています。' + error.message);
  } finally {
    meeting.inFlight = null;
    if (revision !== meeting.revision && !meeting.ending) queueAnalysis();
  }
}

async function analyze(phase, index) {
  const agenda = meeting.setup.agendas[index].name;
  const lines = meeting.lines.filter(line => line.agenda === index);
  const edit = meeting.edits[index];
  const { participants, ...settings } = meeting.setup;
  const prior = meeting.notes[index];
  const input = {
    phase, demo: meeting.demo, setup: { ...settings, agenda },
    recent: lines.slice(phase === 'wrap' && !prior ? -35 : -8).map(line => line.text.slice(0, 1000)),
    previous: prior,
    signals: { ...meeting.signals, continuousSpeechSeconds: meeting.speechStart === null ? 0 : elapsed() - meeting.speechStart }
  };
  const result = meeting.demo
    ? { analysis: analyzeDemo(input), latency: 0, cost: 0 }
    : await request('analyze', input);
  if (edit !== meeting.edits[index]) return;
  meeting.notes[index] = result.analysis;
  meeting.analysisLatency = result.latency;
  meeting.cost += result.cost;
  metrics();
  return result.analysis;
}

async function sendAudio() {
  if (meeting.sending) return meeting.sending;
  meeting.sending = (async () => {
    while (meeting.pending.length) {
      const { blob, start, end, agenda } = meeting.pending[0];
      try {
        const result = await request('transcribe', blob, blob.type);
        meeting.pending.shift();
        meeting.transcribeLatency = result.latency;
        meeting.cost += ((end - start) / 60) * 0.003;
        if (typeof result.text === 'string') addLine(result.text, start, end, agenda);
        metrics();
      } catch (error) {
        status('文字起こしを一時保留しました。' + error.message + ' 未送信の音声はこの画面のメモリに保持しています。');
        return;
      }
    }
  })();
  try { await meeting.sending; } finally { meeting.sending = null; }
}

function finishReport() {
  const rows = ['# ' + meeting.setup.name, '', '目的：' + meeting.setup.purpose, '所要時間：' + time(meeting.duration), '',
    '以下は自動整理です。実際の発言は文字起こしを参照してください。'];
  for (const [index, agenda] of meeting.setup.agendas.entries()) {
    const note = meeting.notes[index];
    rows.push('', '## ' + agenda.name);
    if (!note) { rows.push('自動整理を取得できませんでした。文字起こしに記録を残しています。'); continue; }
    for (const [label, field] of Object.entries({ '主な意見': 'summary', '合意事項': 'agreements', '未解決・今後の検討': 'unresolved', '対応事項': 'actions', '振り返り（提案）': 'advice' })) {
      rows.push('', '### ' + label, ...(note[field].length ? note[field].map(line => '- ' + line) : ['記録なし']));
    }
  }
  $('report').textContent = rows.join('\n');
  $('meeting').hidden = true;
  $('finished').hidden = false;
  $('mode').textContent = '会議終了';
}

function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('demo').onclick = () => {
  if (busy) return;
  start({ ...demoSetup, agendas: [{ name: demoSetup.agenda, minutes: demoSetup.agendaMinutes }] }, true);
  $('nextDemo').click();
};
$('nextDemo').onclick = () => {
  const text = demoLines[meeting.demoIndex++];
  addLine(text, elapsed(), elapsed(), meeting.index);
  $('nextDemo').disabled = meeting.demoIndex >= demoLines.length;
};
form.onsubmit = async event => {
  event.preventDefault();
  if (busy || !available) return;
  try {
    const setup = readSetup();
    if (!form.elements.consent.checked) throw new Error('参加者の同意と所属組織の規程を確認してください。');
    busy = true;
    microphone = await microphoneInput({
      elapsed,
      agendaIndex: () => meeting.index,
      onVoice: seconds => {
        meeting.lastSpeech = seconds;
        meeting.speechStart ??= seconds;
      },
      onQuiet: seconds => {
        if (seconds - meeting.lastSpeech >= 2) meeting.speechStart = null;
      },
      onAudio: segment => {
        meeting.pending.push(segment);
        void sendAudio();
      }
    });
    start(setup, false);
    microphone.resume();
  } catch (error) { status(error.message); }
  finally { busy = false; if (meeting) updateAgenda(); }
};
$('prepare').onclick = async () => {
  if (!form.reportValidity() || busy) return;
  if (!form.elements.consent.checked) return status('外部APIへの送信に同意してから事前質問を生成してください。');
  busy = true;
  try {
    const { participants, ...setup } = readSetup();
    const result = await request('analyze', { setup, recent: [], phase: 'prepare' });
    list('preQuestions', result.analysis.questions, '質問がありません。');
    $('preQuestions').hidden = false;
    status();
  } catch (error) { status(error.message); }
  finally { busy = false; }
};
$('pause').onclick = async () => {
  if (busy) return;
  busy = true;
  try {
    meeting.paused = !meeting.paused;
    if (meeting.paused) {
      await microphone.pause();
      meeting.speechStart = null;
    } else {
      meeting.lastSpeech = elapsed();
      microphone.resume();
    }
    $('capture').textContent = meeting.paused ? '一時停止中' : '● 録音中';
    $('pause').textContent = meeting.paused ? '録音を再開' : '録音を一時停止';
  } catch (error) { status(error.message); }
  finally { busy = false; }
};
$('nextAgenda').onclick = async () => {
  if (busy || meeting.ending) return;
  busy = true;
  try {
    if (microphone && !meeting.paused) await microphone.pause();
    meeting.index++;
    meeting.agendaStart = elapsed();
    meeting.signals = {};
    renderAnalysis(analyzeDemo({ setup: { agenda: currentAgenda().name }, recent: [] }));
    if (microphone && !meeting.paused) microphone.resume();
    queueAnalysis();
  } catch (error) { status(error.message); }
  finally { busy = false; updateAgenda(); }
};
$('end').onclick = async () => {
  if (busy) return;
  busy = true;
  $('end').disabled = true;
  meeting.ending = true;
  meeting.duration ??= elapsed();
  updateAgenda();
  clearInterval(meeting.timer);
  clearTimeout(meeting.wait);
  try {
    if (microphone) {
      await microphone.close();
      microphone = null;
      $('capture').textContent = '録音終了';
      await sendAudio();
      if (meeting.pending.length) await sendAudio();
      if (meeting.pending.length) {
        status('未文字起こしの音声が残っています。通信を確認し「会議を終了」を押すと再試行できます。');
        return;
      }
    } else if (meeting.pending.length) {
      await sendAudio();
      if (meeting.pending.length) return;
    }
    await meeting.inFlight?.catch(() => {});
    status('議事概要を生成しています。');
    const failures = [];
    for (const [index, agenda] of meeting.setup.agendas.entries()) {
      try { await analyze('wrap', index); } catch { failures.push(agenda.name); }
    }
    finishReport();
    status(failures.length ? '終了時の再分析に失敗した議題：' + failures.join('、') : '');
  } catch (error) { status(error.message); }
  finally {
    busy = false;
    $('end').disabled = false;
    if (!microphone) $('pause').hidden = true;
  }
};
$('exportReport').onclick = () => download('facilimate-summary.md', $('report').textContent);
$('exportText').onclick = () => download('facilimate-transcript.txt', meeting.lines.map(line =>
  '[' + time(line.start) + '–' + time(line.end) + '] ' + meeting.setup.agendas[line.agenda].name + '\n' + line.text).join('\n\n'));
$('delete').onclick = () => {
  if (!confirm('この画面上の会議記録を削除しますか？')) return;
  meeting = null;
  $('lines').replaceChildren();
  $('report').textContent = '';
  $('finished').hidden = true;
  $('setup').hidden = false;
  $('mode').textContent = '会議の準備';
  status();
};
window.addEventListener('beforeunload', event => {
  if (meeting?.lines.length || meeting?.pending.length || microphone) event.preventDefault();
});
try {
  const response = await fetch('/api/status');
  available = (await response.json()).live;
  $('live').disabled = $('prepare').disabled = !available;
  if (!available) status('デモはすぐに試せます。ライブ会議にはサーバー側の OpenAI API キーが必要です。');
} catch {
  status('サーバーの状態を確認できませんでした。デモ会議は利用できます。');
}
