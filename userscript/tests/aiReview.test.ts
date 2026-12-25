import { afterEach, describe, expect, it } from 'vitest';

import {
  OpenAICompatibleClient,
  type AiTransport,
} from '../src/api/aiClient';
import {
  CONFIG_STORAGE_KEY,
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig,
} from '../src/core/config';
import { resetGmMemoryForTest, setGmAdapterForTest } from '../src/core/gm';

function aiConfig(extra: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_CONFIG,
    api_key: 'sk-test',
    base_url: 'https://api.test/v1',
    model: 'test-model',
    max_tokens: 4096,
    ...extra,
  };
}

function completion(content: string): { status: number; text: string } {
  return {
    status: 200,
    text: JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content } }],
    }),
  };
}

function transportWithReplies(
  replies: Array<{ status: number; text: string }>,
): { transport: AiTransport; bodies: Array<Record<string, unknown>> } {
  const bodies: Array<Record<string, unknown>> = [];
  const transport: AiTransport = async (request) => {
    bodies.push(JSON.parse(request.body) as Record<string, unknown>);
    return replies.shift() ?? { status: 500, text: 'no reply configured' };
  };
  return { transport, bodies };
}

describe('AI 自动复核（answer_review_pass）', () => {
  afterEach(() => {
    setGmAdapterForTest(null);
    resetGmMemoryForTest();
  });

  it('开启时先拿第一轮答案，再发起第二轮复核并返回复核后的答案', async () => {
    const { transport, bodies } = transportWithReplies([
      completion('1. A'),
      completion('1. B'),
    ]);
    const history: string[] = [];
    const client = new OpenAICompatibleClient({
      config: aiConfig({ answer_review_pass: true }),
      transport,
      log: (message) => history.push(message),
    });
    const result = await client.ask('1. Pick one. A Alpha B Beta');
    expect(result).toBe('1. B');
    expect(bodies).toHaveLength(2);
    const reviewMessages = bodies[1].messages as Array<{ role: string; content: string }>;
    expect(reviewMessages.at(-2)).toEqual({ role: 'assistant', content: '1. A' });
    expect(reviewMessages.at(-1)?.role).toBe('user');
    expect(reviewMessages.at(-1)?.content).toContain('最终答案复核');
    expect(reviewMessages.at(-1)?.content).toContain('保持原答案');
    expect(history.join('\n')).toContain('第二轮独立复核');
    expect(history.join('\n')).toContain('答案已修正');
    // 历史只记录最终（复核后）答案，避免下一题看到旧答案
    expect(client.conversationHistory.at(-1)).toEqual({ role: 'assistant', content: '1. B' });
  });

  it('关闭复核时不发第二次请求', async () => {
    const { transport, bodies } = transportWithReplies([
      completion('1. A'),
      completion('1. B'),
    ]);
    const client = new OpenAICompatibleClient({
      config: aiConfig({ answer_review_pass: false }),
      transport,
    });
    expect(await client.ask('Pick one')).toBe('1. A');
    expect(bodies).toHaveLength(1);
  });

  it('旧配置没有 answer_review_pass 字段时默认不改变既有调用次数', async () => {
    const { transport, bodies } = transportWithReplies([
      completion('1. A'),
      completion('1. B'),
    ]);
    const config = aiConfig();
    delete (config as Record<string, unknown>).answer_review_pass;
    const client = new OpenAICompatibleClient({ config, transport });
    expect(await client.ask('Pick one')).toBe('1. A');
    expect(bodies).toHaveLength(1);
  });

  it('options.review=false 可单独跳过某次复核', async () => {
    const { transport, bodies } = transportWithReplies([
      completion('1. A'),
      completion('1. B'),
    ]);
    const client = new OpenAICompatibleClient({
      config: aiConfig({ answer_review_pass: true }),
      transport,
    });
    expect(await client.ask('Pick one', { review: false })).toBe('1. A');
    expect(bodies).toHaveLength(1);
  });

  it('复核请求失败时保留第一轮答案，不丢掉结果', async () => {
    const { transport, bodies } = transportWithReplies([
      completion('1. A'),
      { status: 500, text: 'temporary upstream error' },
      { status: 500, text: 'temporary upstream error' },
      { status: 500, text: 'temporary upstream error' },
    ]);
    const logs: string[] = [];
    const client = new OpenAICompatibleClient({
      config: aiConfig({ answer_review_pass: true }),
      transport,
      log: (message) => logs.push(message),
    });
    expect(await client.ask('Pick one')).toBe('1. A');
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    expect(logs.join('\n')).toContain('复核请求失败，沿用第一次答案');
    expect(client.conversationHistory.at(-1)).toEqual({ role: 'assistant', content: '1. A' });
  });
});

describe('准确率配置迁移', () => {
  afterEach(() => {
    setGmAdapterForTest(null);
    resetGmMemoryForTest();
  });

  it('第一次升级时把旧默认温度 0.3 降为 0.1；用户以后手动改回 0.3 不再被覆盖', () => {
    setGmAdapterForTest(null);
    resetGmMemoryForTest();
    saveConfig({
      ...DEFAULT_CONFIG,
      api_key: 'k',
      base_url: 'https://api.test/v1',
      model: 'm',
      temperature: 0.3,
    });
    const first = loadConfig();
    expect(first.temperature).toBe(0.1);
    expect(first.answer_review_pass).toBe(true);
    // 迁移已经执行过一次：用户之后自行改回 0.3 应被尊重
    saveConfig({ ...first, temperature: 0.3 });
    expect(loadConfig().temperature).toBe(0.3);
  });
});
