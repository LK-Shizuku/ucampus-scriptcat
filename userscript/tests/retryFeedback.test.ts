import { describe, expect, it } from 'vitest';

import {
  MAX_RETRY_FEEDBACK_CHARS,
  buildRetryFeedback,
  formatAttemptAnswerLine,
  formatAttemptAnswers,
  type AttemptAnswerEntry,
} from '../src/core/retryFeedback';

const entries: AttemptAnswerEntry[] = [
  { label: '第1题', type: 'SINGLE_CHOICE', stem: 'Pick the best answer.', answer: 'B' },
  { label: '第2题', type: 'FILL_IN', stem: 'Complete the passage.', answer: '1.go 2.to' },
];

describe('retryFeedback · 低分重做时把上次答案反馈给 AI', () => {
  it('把题号、题型、题干摘要与上次答案拼成一行，并清理换行和空白', () => {
    const line = formatAttemptAnswerLine({
      label: '第 3 题',
      type: 'true_false',
      stem: 'The   statement\nis true.',
      answer: ' T\n ',
    });
    expect(line).toBe('第 3 题 [TRUE_FALSE] 「The statement is true.」 上次答案：T');
    expect(formatAttemptAnswerLine({ label: '第4题', answer: '   ' })).toBe('');
  });

  it('汇总上次答案，并标注被省略的题目数量', () => {
    const text = formatAttemptAnswers(entries);
    expect(text).toContain('第1题 [SINGLE_CHOICE] 「Pick the best answer.」 上次答案：B');
    expect(text).toContain('第2题 [FILL_IN] 「Complete the passage.」 上次答案：1.go 2.to');

    const many = Array.from({ length: 30 }, (_, index) => ({
      label: `第${index + 1}题`,
      answer: `answer-${index + 1}`,
    }));
    const clipped = formatAttemptAnswers(many, 400);
    expect(clipped).toContain('上次答案：answer-1');
    expect(clipped).toContain('因长度省略');
  });

  it('重做反馈包含：未达标提示、上次答案、禁止原样复读、平台解析优先', () => {
    const feedback = buildRetryFeedback({
      attempt: 1,
      score: 60,
      threshold: 80,
      entries,
      analysis: '第1题正确答案是 A；第2题第二空应为 goes。',
    });
    expect(feedback).toContain('重做反馈');
    expect(feedback).toContain('第 1 次提交得分 60 分');
    expect(feedback).toContain('目标至少 80 分');
    expect(feedback).toContain('上次你的答案');
    expect(feedback).toContain('上次答案：B');
    expect(feedback).toContain('上次答案：1.go 2.to');
    expect(feedback).toContain('不是参考答案');
    expect(feedback).toContain('禁止原样照抄上次答案');
    expect(feedback).toContain('平台答案解析');
    expect(feedback).toContain('第1题正确答案是 A');
    // 不应当要求模型把上次所有答案都改掉（上次也可能有对的）
    expect(feedback).not.toContain('所有上次答案都必须修改');
  });

  it('第三次重做会同时带上本次新反馈与更早反馈，新反馈在前', () => {
    const first = buildRetryFeedback({
      attempt: 1,
      score: 60,
      entries: [{ label: '第1题', answer: 'B' }],
      analysis: '正确答案 A',
    });
    const second = buildRetryFeedback({
      attempt: 2,
      score: 70,
      entries: [{ label: '第1题', answer: 'C' }],
      analysis: '正确答案 A',
      previousFeedback: first,
    });
    expect(second.indexOf('上次答案：C')).toBeLessThan(second.indexOf('上次答案：B'));
    expect(second).toContain('更早的重做反馈');
    expect(second).toContain('第 2 次提交得分 70 分');
    expect(second).toContain('正确答案 A');
  });

  it('逐题判定：明确告诉 AI 哪些题错了要改、哪些题对了保持不动', () => {
    const lineWrong = formatAttemptAnswerLine({
      label: '第1题',
      type: 'SINGLE_CHOICE',
      stem: 'Pick one',
      answer: 'B',
      wrong: true,
      correctAnswer: 'A',
    });
    const lineRight = formatAttemptAnswerLine({
      label: '第2题',
      type: 'TRUE_FALSE',
      stem: 'The statement is true.',
      answer: 'T',
      wrong: false,
    });
    expect(lineWrong).toContain('【平台判定：错误】');
    expect(lineWrong).toContain('平台正确答案：A');
    expect(lineRight).toContain('【平台判定：正确】');

    const feedback = buildRetryFeedback({
      attempt: 1,
      score: 40,
      threshold: 80,
      entries: [
        {
          label: '第1题',
          type: 'SINGLE_CHOICE',
          stem: 'Pick one',
          answer: 'B',
          wrong: true,
          correctAnswer: 'A',
        },
        {
          label: '第2题',
          type: 'TRUE_FALSE',
          stem: 'The statement is true.',
          answer: 'T',
          wrong: false,
        },
      ],
      analysis: '第1题正确答案是 A',
    });
    expect(feedback).toContain('错误 1 题，正确 1 题');
    expect(feedback).toContain('必须原样保留上次答案，禁止重写或改选');
    expect(feedback).toContain('必须按平台正确答案 / 解析改正');
    expect(feedback).toContain('平台正确答案：A');
  });

  it('没有上次答案也没有平台解析时返回空串；只有平台解析也能生成反馈', () => {
    expect(buildRetryFeedback({ attempt: 1, score: 50, entries: [], analysis: '' })).toBe('');
    const onlyAnalysis = buildRetryFeedback({
      attempt: 1,
      score: 50,
      entries: [],
      analysis: '平台解析：选 A',
    });
    expect(onlyAnalysis).toContain('未能读取到具体答案');
    expect(onlyAnalysis).toContain('平台解析：选 A');
  });

  it('总长度有上限，避免重做反馈挤爆 prompt', () => {
    const longEntries = Array.from({ length: 80 }, (_, index) => ({
      label: `第${index + 1}题`,
      stem: 'A very long question stem '.repeat(5),
      answer: 'A'.repeat(500),
    }));
    const longAnalysis = '解析内容 '.repeat(1000);
    const feedback = buildRetryFeedback({
      attempt: 2,
      score: 10,
      entries: longEntries,
      analysis: longAnalysis,
      previousFeedback: '更早反馈 '.repeat(2000),
    });
    expect(feedback.length).toBeLessThanOrEqual(MAX_RETRY_FEEDBACK_CHARS);
    expect(feedback).toContain('已截断');
    // 新一次的上次答案必须优先保留在截断之前
    expect(feedback).toContain('上次答案：A');
  });
});
