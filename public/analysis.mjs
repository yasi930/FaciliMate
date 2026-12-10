export const demoSetup = {
  name: '地域交流スペースの運営会議',
  purpose: '世代を問わず利用しやすい交流スペースの試行内容を決める',
  minutes: 30,
  agenda: '利用しやすい開館時間',
  agendaMinutes: 15,
  participants: '',
  issues: '平日夕方にスタッフを確保しにくい',
  opinions: '利用者の希望時間と運営側の負担',
  outcome: '試行期間と開館枠の決定',
  silence: 10,
  longSpeech: 180
};

export const demoLines = [
  '平日の午後は高齢の方が集まりやすいです。まず水曜日の午後を候補にしたいです。',
  '仕事帰りの人も利用できるように、金曜日は午後7時まで開けてはどうでしょうか。',
  '金曜夕方にスタッフを増やすのは難しいので、まずは月に2回の試行が現実的です。',
  '水曜午後と隔週金曜夕方で、1か月試行することで合意しました。',
  '利用者数とスタッフの負担を記録し、次回の会議で見直しましょう。担当は次回決めます。'
];

export function analyzeMeeting({ setup = {}, recent = [], phase, signals = {} }) {
  const last = recent.at(-1)?.trim();
  const lines = [...new Set(recent.map(line => line.trim()).filter(Boolean))];
  const subject = setup.agenda || '現在の議題';
  const agreement = lines.filter(line => /合意しました|決定しました/.test(line));
  const actions = lines.filter(line => /記録し|担当します/.test(line));
  let advice = last ? '直近の発言を短く言い換え、認識が合っているか確認しましょう。' : '会議の目的を共有してから、最初の意見を募りましょう。';
  if (signals.agendaOver && agreement.length) advice = '合意と持ち越す事項を確認して、次の議題に移りましょう。';
  else if (signals.silent) advice = '少し間を置き、まだ発言していない方にも意見を募りましょう。';
  else if (signals.longSpeech && last && recent.slice(0, -1).includes(last)) advice = '同じ意見が続いています。要点を確認し、別の方にも意見を募りましょう。';
  if (phase === 'wrap') advice = agreement.length ? '記録した合意と次の担当を照合しましょう。' : '次回は、結論と持ち越す論点を終了前に確認しましょう。';
  return {
    focus: subject,
    summary: phase === 'wrap' ? lines : lines.slice(-5),
    questions: phase === 'wrap' ? [] : [
      last ? '「' + last.slice(0, 55) + '」を実施するうえで、どんな条件が必要ですか？' : '「' + subject + '」で、まず何を決める必要がありますか？',
      (setup.outcome || setup.purpose) ? '「' + (setup.outcome || setup.purpose) + '」に向けて、ほかに検討すべき案はありますか？' : '異なる立場から見ると、どの点が気になりますか？'
    ],
    advice: phase === 'wrap' && !lines.length ? [] : [advice],
    agreements: agreement,
    unresolved: lines.filter(line => /次回決め|未定/.test(line)),
    actions
  };
}
