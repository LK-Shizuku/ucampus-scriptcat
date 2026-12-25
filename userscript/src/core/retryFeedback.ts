/**
 * 低分重做反馈：把上一次提交的答案（以及平台解析）整理成给 AI 的纠错上下文。
 *
 * 背景：U校园 低分重做时页面会重新加载/重新渲染，新的 AI 会话并不知道上一次写了什么，
 * 于是模型容易再次给出同一组错误答案。这里把“上次答案”持久化到 retryHint，
 * 在重做时的每个 AI prompt 后追加，要求模型逐题核对、纠正错误而不是原样复读。
 */

/** AI prompt 里重做反馈的总上限（字符）；超过后截断，避免把正常题目挤出上下文窗口。 */
export const MAX_RETRY_FEEDBACK_CHARS = 7200;
const MAX_ANSWERS_BLOCK_CHARS = 3600;
const MAX_ANSWER_CHARS = 240;
const MAX_STEM_CHARS = 56;
const MAX_ANALYSIS_CHARS = 2400;

export interface AttemptAnswerEntry {
  /** 题号标签，例如「第1题」「第2页·第3题」「第1组·第2题」。 */
  label: string;
  /** 上一次实际填写 / 提交的答案（可能包含多个空，如 `1.do 2.make`）。 */
  answer: string;
  /** 题型枚举值（可选，仅用于帮助模型定位）。 */
  type?: string;
  /** 题干摘要（可选，帮助模型把答案对应回题目）。 */
  stem?: string;
  /** 平台 DOM 的题目 id（v3 批改回填时用于精确对应题目）。 */
  questionId?: string;
  /** 平台是否明确判定上次答案错误（true）或正确（false）；无法判断时省略。 */
  wrong?: boolean;
  /** 平台显示的正确答案 / 参考答案（若能读取到）。 */
  correctAnswer?: string;
}

export interface BuildRetryFeedbackParams {
  /** 这是第几次提交（1 = 首次提交失败后的第一次重做反馈）。 */
  attempt?: number;
  score?: number | null;
  /** 目标分数阈值（只用于提示，不参与计算）。 */
  threshold?: number | null;
  /** 上一次提交的答案列表。 */
  entries?: readonly AttemptAnswerEntry[];
  /** 平台给出的答案解析（可能为空）。 */
  analysis?: string;
  /** 更早之前的重做反馈（用于第三次及以后的重做）。 */
  previousFeedback?: string;
}

function oneLine(value: unknown, maxChars: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}

function multiLine(value: unknown, maxChars: number): string {
  const text = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}

/** 单条答案行：题号 + 题型 + 题干摘要 + 平台判定 + 上次答案（+ 正确答案）。 */
export function formatAttemptAnswerLine(entry: AttemptAnswerEntry): string {
  const answer = oneLine(entry.answer, MAX_ANSWER_CHARS);
  if (!answer) return '';
  const label = oneLine(entry.label, 32) || '题目';
  const type = oneLine(entry.type, 32).toUpperCase();
  const stem = oneLine(entry.stem, MAX_STEM_CHARS);
  const parts = [label];
  if (type) parts.push(`[${type}]`);
  if (stem) parts.push(`「${stem}」`);
  if (entry.wrong === true) parts.push('【平台判定：错误】');
  else if (entry.wrong === false) parts.push('【平台判定：正确】');
  parts.push(`上次答案：${answer}`);
  const correct = oneLine(entry.correctAnswer, 240);
  if (correct) parts.push(`平台正确答案：${correct}`);
  return parts.join(' ');
}

/** 把上次所有非空答案拼成多行；超长时优先保留靠前的题目并标注省略数量。 */
export function formatAttemptAnswers(
  entries: readonly AttemptAnswerEntry[] | null | undefined,
  maxChars = MAX_ANSWERS_BLOCK_CHARS,
): string {
  const limit = Math.max(200, Math.trunc(Number(maxChars) || MAX_ANSWERS_BLOCK_CHARS));
  const lines: string[] = [];
  let used = 0;
  let omitted = 0;
  let seen = 0;

  for (const entry of entries ?? []) {
    const line = formatAttemptAnswerLine(entry);
    if (!line) continue;
    seen += 1;
    if (used + line.length + 1 > limit) {
      omitted += 1;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
  }
  if (omitted > 0) {
    lines.push(`…另有 ${omitted} 题的上次答案因长度省略（共读取到 ${seen} 题）`);
  }
  return lines.join('\n');
}

/**
 * 生成重做反馈。没有上次答案、平台解析和历史反馈时返回空串，调用方沿用旧行为。
 *
 * 注意不要写“所有上次答案都必须改掉”：上次也可能有答对的题。
 * 这里要求模型保留有把握的正确答案、重点纠正错误，并禁止对没把握的题原样照抄。
 */
export function buildRetryFeedback(params: BuildRetryFeedbackParams): string {
  const blocks: string[] = [];
  const entriesText = formatAttemptAnswers(params.entries);
  const analysis = multiLine(params.analysis, MAX_ANALYSIS_CHARS);
  const wrongCount = (params.entries ?? []).filter((entry) => entry.wrong === true).length;
  const correctCount = (params.entries ?? []).filter((entry) => entry.wrong === false).length;

  if (entriesText || analysis) {
    const scoreNum =
      typeof params.score === 'number' && Number.isFinite(params.score)
        ? String(Math.round(params.score * 10) / 10)
        : '';
    const thresholdNum =
      typeof params.threshold === 'number' && Number.isFinite(params.threshold)
        ? String(Math.round(params.threshold * 10) / 10)
        : '';
    const attemptNum =
      typeof params.attempt === 'number' && Number.isFinite(params.attempt) && params.attempt > 0
        ? `第 ${Math.trunc(params.attempt)} 次提交`
        : '上次提交';
    const scoreLine = scoreNum
      ? `【上次成绩】${attemptNum}得分 ${scoreNum} 分${thresholdNum ? `（目标至少 ${thresholdNum} 分）` : ''}，未达到目标。`
      : `【上次成绩】${attemptNum}未达到目标分数。`;

    const lines: string[] = [
      '【重做反馈：上一次提交未达标，本次必须逐题核对后再作答】',
      scoreLine,
      '下面是你上一次提交的答案。它们不是参考答案：其中至少有一部分是错误的，也可能有答对的题。',
    ];
    if (wrongCount > 0 || correctCount > 0) {
      lines.push(
        `【平台逐题判定】已明确标记：错误 ${wrongCount} 题，正确 ${correctCount} 题。`,
        '标记为【平台判定：正确】的题：必须原样保留上次答案，禁止重写或改选；标记为【平台判定：错误】的题：必须按平台正确答案 / 解析改正；没有标记的题：重新核对后作答。',
      );
    } else {
      lines.push(
        '请逐题重新阅读题目和材料：有把握且核对后仍正确的答案可以保留；错误的必须纠正；没有把握的题禁止原样照抄上次答案，必须重新推理。',
      );
    }
    if (entriesText) {
      lines.push('【上次你的答案（不是参考答案，禁止不假思索地复读）】', entriesText);
    } else {
      lines.push('【上次你的答案】未能读取到具体答案，请从头独立作答。');
    }
    if (analysis) {
      lines.push('【平台答案解析（若与上次答案冲突，以平台解析为准）】', analysis);
    }
    blocks.push(lines.join('\n'));
  }

  const previous = String(params.previousFeedback ?? '').trim();
  if (previous) {
    blocks.push(
      '【更早的重做反馈（仅作参考；如与本次题目、材料或平台解析冲突，以本次和平台解析为准）】\n' +
        previous,
    );
  }

  if (!blocks.length) return '';
  const merged = blocks.join('\n\n');
  if (merged.length <= MAX_RETRY_FEEDBACK_CHARS) return merged;
  const tail = '\n…（重做反馈过长，已截断）';
  return `${merged.slice(0, Math.max(0, MAX_RETRY_FEEDBACK_CHARS - tail.length))}${tail}`;
}
