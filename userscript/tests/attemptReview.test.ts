import { beforeEach, describe, expect, it } from 'vitest';

import { PromptBuilder } from '../src/api/aiClient';
import {
  annotateAttemptEntriesFromElements,
  compareAttemptAnswer,
  extractAttemptReview,
  extractCorrectAnswerFromText,
} from '../src/browser/attemptReview';
import type { AttemptAnswerEntry } from '../src/core/retryFeedback';
import { PublishQuestionParser } from '../src/solvers/v3Parser';
import type { Question } from '../src/types/models';

function mount(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

describe('attemptReview · 逐题批改结果提取', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('提取明确的错误判定与平台正确答案', () => {
    const root = mount(`
      <div data-question-id="q1">
        <div class="editor-content">Pick one</div>
        <div class="q-answer-and-analysis_answersBlockView__x">
          回答错误
          正确答案：A
          你的答案：B
        </div>
      </div>
    `);
    const question = root.querySelector('[data-question-id="q1"]')!;
    expect(extractAttemptReview(question, 'B')).toMatchObject({
      wrong: true,
      correctAnswer: 'A',
    });
  });

  it('上次答案与平台正确答案一致时判定为正确', () => {
    const root = mount(`
      <div data-question-id="q1">
        <div class="editor-content">Pick one</div>
        <div class="analysis">正确答案：B 你的答案：B</div>
      </div>
    `);
    const question = root.querySelector('[data-question-id="q1"]')!;
    expect(extractAttemptReview(question, 'B')).toEqual({
      wrong: false,
      correctAnswer: 'B',
    });
  });

  it('明确显示「回答正确」时判定为正确，不把判断题题干里的“正确/错误”当结果', () => {
    const root = mount(`
      <div data-question-id="q1">
        <div class="editor-content">判断：这句话是正确的还是错误的？</div>
        <div class="analysis">回答正确</div>
      </div>
    `);
    const question = root.querySelector('[data-question-id="q1"]')!;
    expect(extractAttemptReview(question, 'T')).toEqual({ wrong: false });

    document.body.innerHTML = '';
    const stemOnly = mount(`
      <div data-question-id="q2">
        <div class="editor-content">判断：这句话是正确的。</div>
        <div class="options">正确 / 错误</div>
      </div>
    `);
    expect(
      extractAttemptReview(stemOnly.querySelector('[data-question-id="q2"]')!, 'T'),
    ).toEqual({});
  });

  it('只有泛化的「答案：B」而没有「正确答案」标记时，不臆测对错', () => {
    const root = mount(`
      <div data-question-id="q1">
        <div class="answersBlockView">答案：B</div>
      </div>
    `);
    const question = root.querySelector('[data-question-id="q1"]')!;
    expect(extractAttemptReview(question, 'B')).toEqual({});
  });

  it('比较答案时忽略常见格式差异并兼容 T/F', () => {
    expect(compareAttemptAnswer('多选题: A,C', 'AC')).toBe(true);
    expect(compareAttemptAnswer('1. do 2. make', '1. do 2. make')).toBe(true);
    expect(compareAttemptAnswer('T', '正确')).toBe(true);
    expect(compareAttemptAnswer('F', '错误')).toBe(true);
    expect(compareAttemptAnswer('A', 'B')).toBe(false);
  });

  it('提取正确答案时剥离“你的答案”和解析文字', () => {
    expect(
      extractCorrectAnswerFromText('你的答案：B 正确答案：A 解析：上下文提示'),
    ).toBe('A');
    expect(extractCorrectAnswerFromText('正确答案：B\n我的答案：A')).toBe('B');
  });

  it('按 questionId 与兜底解析块回填两题的判定，不串题', () => {
    const root = mount(`
      <div data-question-id="q1"><div class="analysis">回答错误 正确答案：A</div></div>
      <div data-question-id="q2"><div class="analysis">回答正确</div></div>
    `);
    const q1 = root.querySelector('[data-question-id="q1"]')!;
    const q2 = root.querySelector('[data-question-id="q2"]')!;
    const entries: AttemptAnswerEntry[] = [
      { label: '第1组·第1题', answer: 'B', questionId: 'q2' },
      { label: '第1组·第2题', answer: 'A', questionId: 'q1' },
    ];
    annotateAttemptEntriesFromElements(entries, [q1, q2]);
    expect(entries[0]).toMatchObject({ questionId: 'q2', wrong: false });
    expect(entries[1]).toMatchObject({
      questionId: 'q1',
      wrong: true,
      correctAnswer: 'A',
    });
  });
});

describe('完整题干 · 不再把长题干截断后交给 AI', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('v3Parser.stemText 默认不截断超长题干', () => {
    const longStem = `Read the passage and answer. ${'paragraph '.repeat(900)}`;
    const root = mount(`<div class="editor-content">${longStem}</div>`);
    const parser = new PublishQuestionParser({ doc: document, win: window });
    const text = parser.stemText(root);
    expect(longStem.length).toBeGreaterThan(8000);
    expect(text.length).toBeGreaterThanOrEqual(longStem.length - 20);
    expect(text).toContain('paragraph paragraph paragraph');
  });

  it('PromptBuilder 保留完整简答题题干', () => {
    const longStem = `Translate the whole passage:\n${'sentence '.repeat(1200)}`;
    const question: Question = {
      number: 1,
      text: longStem,
      q_type: 'TEXT',
      inputs: [{}],
      blank_count: 1,
    };
    const prompt = new PromptBuilder().build([question], '');
    expect(prompt).toContain(longStem);
    expect(prompt.length).toBeGreaterThan(10000);
  });

  it('PromptBuilder 的选词填空保留完整全文而不是 1800 字片段', () => {
    const longMaterial = `【全文】${'context '.repeat(500)}\nSECOND_PARAGRAPH_MARKER THE_END_MARKER`;
    const question: Question = {
      number: 1,
      text: longMaterial,
      q_type: 'BANKED_CLOZE',
      banked_options: ['alpha', 'beta'],
      banked_blanks: [{ index: 0, context: 'A sentence with ____.' }],
      blank_count: 1,
    };
    const prompt = new PromptBuilder().build([question], '');
    expect(prompt).toContain('SECOND_PARAGRAPH_MARKER');
    expect(prompt).toContain('THE_END_MARKER');
    expect(prompt).toContain('context '.repeat(500).trim());
  });
});
