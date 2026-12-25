/**
 * 从提交后的批改页面提取「逐题对错」与平台正确答案。
 *
 * 目标：低分重做时，把“哪一题错了、哪一题对了、正确答案是什么”明确写给 AI，
 * 让 AI 只改错题，不要重写已经正确的题。
 *
 * 解析策略保持保守：
 * 1. 只从明确的批改/解析容器或明确的对错状态类、状态文案中判断；
 * 2. 不把题干/选项里的“正确 / 错误”（判断题正文）当成批改结果；
 * 3. 只有拿到明确的「正确答案 / 参考答案」时才与上次答案比较；
 * 4. 无法判断的题保持未知，不强行打标签。
 */

import type { AttemptAnswerEntry } from '../core/retryFeedback';
import { isReallyVisible } from './domUtils';

const RESULT_BLOCK_SELECTOR = [
  '[class*="q-answer-and-analysis"]',
  '[class*="answersBlockView"]',
  '[class*="analysis"]',
  '[class*="answer-detail"]',
  '[class*="correct-answer"]',
  '.answer-content',
  '[class*="answerResult"]',
  '[class*="answer-result"]',
  '[class*="questionResult"]',
  '[class*="judgeResult"]',
].join(', ');

const WRONG_TEXT_RE =
  /(?:回答|作答|答案|本题|此题|你的答案|你的作答|该题)\s*(?:错误|不正确|不对|有误)|答错|未答对|未回答|未作答|错误答案/;

const CORRECT_TEXT_RE =
  /(?:回答|作答|答案|本题|此题|你的答案|你的作答|该题)\s*(?:正确|完全正确|正确无误)|答对|回答完全正确|答案正确|作答正确/;

export interface AttemptReviewResult {
  /** true = 平台明确判错；false = 平台明确判对；undefined = 未读取到明确结果。 */
  wrong?: boolean;
  /** 平台显示的正确答案 / 参考答案（短文本）。 */
  correctAnswer?: string;
}

function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 取某个容器内最外层的批改 / 解析块，避免同一个解析被嵌套块重复读取。 */
export function collectResultBlocks(root: Element | Document | null | undefined): Element[] {
  if (!root) return [];
  const all = [...root.querySelectorAll(RESULT_BLOCK_SELECTOR)].filter((element) =>
    isReallyVisible(element),
  );
  return all.filter(
    (element) => !all.some((other) => other !== element && other.contains(element)),
  );
}

function classVerdict(element: Element): boolean | undefined {
  const tokens = String(element.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter(Boolean);
  for (const token of tokens) {
    if (/wrong|incorrect/i.test(token)) return true;
    if (/(?:isCorrect|answerCorrect|isRight|answerRight|correctFlag|rightFlag)/i.test(token)) {
      return false;
    }
  }
  return undefined;
}

/** 从批改文字中提取「正确答案 / 参考答案 / 标准答案」后面的短答案。 */
export function extractCorrectAnswerFromText(text: string): string {
  // 先移除“我的答案 / 你的答案”片段，防止把用户自己的答案当成正确答案。
  const cleaned = String(text ?? '').replace(
    /(?:我的答案|你的答案|你的作答|你的回答|学生答案)[\s\S]*?(?=(?:正确答案|参考答案|标准答案|答案解析|整题解析|解析)|$)/g,
    ' ',
  );
  const match = cleaned.match(
    /(?:正确答案|参考答案|标准答案)\s*[：:]?\s*([\s\S]{1,240})/,
  );
  if (!match) return '';
  let answer = String(match[1]).split(/\n/)[0] ?? '';
  answer = answer
    .split(
      /(?:我的答案|你的答案|你的作答|你的回答|学生答案|答案解析|整题解析|解析|因为|由于|理由|得分)/,
    )[0]!
    .trim();
  answer = answer.replace(/^[：:\s]+/, '').trim();
  return answer.slice(0, 240);
}

function normalizeForCompare(value: unknown): string {
  let text = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(?:多选题?|单选题?|判断题?|填空题?|答案|answer)\s*[：:]\s*/i, '');
  text = text
    .replace(/\s+/g, '')
    .replace(/[，,。.;；:：、'"“”‘’()（）\[\]【】]/g, '');
  if (['正确', '对', 'true', 't', '√', '✓'].includes(text)) return 't';
  if (['错误', '错', 'false', 'f', '×', '✗'].includes(text)) return 'f';
  return text;
}

/** 比较上次答案与平台正确答案；任一方为空时返回 undefined。 */
export function compareAttemptAnswer(attempted: unknown, correct: unknown): boolean | undefined {
  const left = normalizeForCompare(attempted);
  const right = normalizeForCompare(correct);
  if (!left || !right) return undefined;
  return left === right;
}

/**
 * 读取一个题目的批改结果。`fallbackEl` 用于题组级 / 页面级的解析块：
 * 当解析不在小题节点内部时，由调用方按题目顺序传入对应解析块。
 */
export function extractAttemptReview(
  questionEl: Element | null | undefined,
  attemptedAnswer: string,
  fallbackEl?: Element | null,
): AttemptReviewResult {
  const roots = [questionEl, fallbackEl].filter((item): item is Element => Boolean(item));
  if (!roots.length) return {};

  let wrong: boolean | undefined;
  let correctAnswer = '';
  const resultTexts: string[] = [];

  for (const root of roots) {
    if (!isReallyVisible(root)) continue;

    const classTargets = [root, ...root.querySelectorAll('[class]')];
    for (const element of classTargets) {
      const verdict = classVerdict(element);
      if (verdict === true) wrong = true;
      else if (verdict === false && wrong !== true) wrong = false;
    }

    const blocks = collectResultBlocks(root);
    if (root.matches?.(RESULT_BLOCK_SELECTOR)) blocks.unshift(root);
    const seen = new Set<Element>();
    for (const block of blocks) {
      if (seen.has(block)) continue;
      seen.add(block);
      const text = cleanText(block.textContent ?? '');
      if (text) resultTexts.push(text);
    }
  }

  for (const text of resultTexts) {
    if (WRONG_TEXT_RE.test(text)) {
      wrong = true;
    } else if (CORRECT_TEXT_RE.test(text) && wrong !== true) {
      wrong = false;
    }
    if (!correctAnswer) {
      const found = extractCorrectAnswerFromText(text);
      if (found) correctAnswer = found;
    }
  }

  if (correctAnswer) {
    const same = compareAttemptAnswer(attemptedAnswer, correctAnswer);
    if (same === true) {
      if (wrong === undefined) wrong = false;
    } else if (same === false) {
      wrong = true;
    }
  }

  return {
    ...(wrong !== undefined ? { wrong } : {}),
    ...(correctAnswer ? { correctAnswer } : {}),
  };
}

/**
 * 把批改结果写回本次作答条目。
 *
 * - `questionElements` 与 `entries` 按“有答案的题”顺序对应；若条目带 `questionId` 则优先按 id 匹配；
 * - `fallbackBlocks` 只有数量与条目完全一致时才按顺序兜底，防止把解析错配给别的题。
 */
export function annotateAttemptEntriesFromElements(
  entries: AttemptAnswerEntry[],
  questionElements: readonly (Element | null | undefined)[],
  fallbackBlocks: readonly (Element | null | undefined)[] = [],
): void {
  const byId = new Map<string, Element>();
  for (const element of questionElements) {
    const id = String(element?.getAttribute?.('data-question-id') ?? '').trim();
    if (id && element && !byId.has(id)) byId.set(id, element);
  }
  const usableFallback =
    fallbackBlocks.length === entries.length ? fallbackBlocks : [];
  entries.forEach((entry, index) => {
    const byQuestionId = entry.questionId ? byId.get(entry.questionId) : undefined;
    const element = byQuestionId ?? questionElements[index] ?? null;
    const fallback = usableFallback[index] ?? null;
    if (!element && !fallback) return;
    const review = extractAttemptReview(element, entry.answer, fallback);
    if (review.wrong !== undefined) entry.wrong = review.wrong;
    if (review.correctAnswer) entry.correctAnswer = review.correctAnswer;
  });
}
