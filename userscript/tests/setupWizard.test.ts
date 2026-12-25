import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiTestResult } from '../src/api/aiClient';
import { readLiveToken } from '../src/api/token';
import { DEFAULT_CONFIG } from '../src/core/config';
import {
  gmDeleteValue,
  gmGetValue,
  gmSetValue,
  resetGmMemoryForTest,
  setGmAdapterForTest,
} from '../src/core/gm';
import {
  SETUP_HOST_ID,
  SETUP_STORAGE_KEY,
  SetupWizard,
  type SetupWizardRunner,
} from '../src/ui/setupWizard';
import type { UserConfig } from '../src/types/models';

const SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJvcGVuSWQiOiJhYmNkZWYxMjM0NTY3ODkwMTIzNDU2Nzg5MDEyMzQ1Njc4In0.signature';
const OLD_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJvcGVuSWQiOiJmZWRjYmE5ODc2NTQzMjEwZmVkY2JhOTg3NjU0MzIxMCJ9.old';

interface FakeRunner extends SetupWizardRunner {
  readonly config: UserConfig;
  readonly updates: Array<Partial<UserConfig>>;
  scanCalls: number;
  pageKind: string;
  testResult: ApiTestResult;
  testCalls: number;
}

function createRunner(overrides: Partial<UserConfig> = {}, pageKind = 'ucloud_directory'): FakeRunner {
  const config: UserConfig = { ...DEFAULT_CONFIG, ...overrides };
  const updates: Array<Partial<UserConfig>> = [];
  const runner: FakeRunner = {
    config,
    updates,
    scanCalls: 0,
    pageKind,
    testCalls: 0,
    testResult: { ok: true, apiOk: true, apiFail: false, apiStatus: '连接成功' },
    snapshot() {
      return { config: this.config, pageKind: this.pageKind };
    },
    updateConfig(partial) {
      updates.push(partial);
      Object.assign(this.config, partial);
      return { ok: true };
    },
    async testApiConnection() {
      this.testCalls += 1;
      return this.testResult;
    },
    async scan() {
      this.scanCalls += 1;
    },
  };
  return runner;
}

function shadowOf(wizard: SetupWizard): ShadowRoot {
  const host = document.getElementById(SETUP_HOST_ID) as HTMLDivElement | null;
  if (!host?.shadowRoot) throw new Error('setup host not mounted');
  return host.shadowRoot;
}

function byId<T extends HTMLElement>(shadow: ShadowRoot, id: string): T {
  const element = shadow.getElementById(id);
  if (!element) throw new Error(`missing #${id}`);
  return element as T;
}

function action(shadow: ShadowRoot, name: string): HTMLButtonElement {
  const button = shadow.querySelector<HTMLButtonElement>(`[data-setup-action="${name}"]`);
  if (!button) throw new Error(`missing action ${name}`);
  return button;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('SetupWizard · 首次使用配置向导', () => {
  let wizard: SetupWizard | null = null;

  beforeEach(() => {
    setGmAdapterForTest(null);
    resetGmMemoryForTest();
    window.localStorage.clear();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    wizard?.destroy();
    wizard = null;
    vi.restoreAllMocks();
    document.getElementById(SETUP_HOST_ID)?.remove();
  });

  it('首次无配置时自动弹出，完成后或已有 API 配置时不再打扰', () => {
    const runner = createRunner();
    wizard = new SetupWizard({ runner });
    expect(wizard.openIfFirstRun()).toBe(true);
    expect(wizard.opened).toBe(true);
    expect(document.getElementById(SETUP_HOST_ID)?.hidden).toBe(false);

    // 已有“已完成”标记：再次打开不自动弹
    gmSetValue(SETUP_STORAGE_KEY, { done: true, version: 1 });
    wizard.destroy();
    const second = new SetupWizard({ runner });
    wizard = second;
    expect(second.openIfFirstRun()).toBe(false);

    // 没有完成标记，但配置已完整：不弹窗，并静默补上标记
    resetGmMemoryForTest();
    const configured = createRunner({
      base_url: 'https://api.deepseek.com/v1',
      api_key: 'sk-already-there',
      model: 'deepseek-chat',
    });
    const fourth = new SetupWizard({ runner: configured });
    wizard = fourth;
    expect(fourth.openIfFirstRun()).toBe(false);
    expect(gmGetValue<{ done?: boolean } | null>(SETUP_STORAGE_KEY, null)?.done).toBe(true);
  });

  it('自动识别服务商、填充默认地址与模型，并自动捕获 U校园 登录 Token', () => {
    window.localStorage.setItem(
      '__token',
      JSON.stringify({ rt: 'rt-x', jwt: SAMPLE_JWT, rtExpire: 0, jwtExpire: 0 }),
    );
    wizard = new SetupWizard({ runner: createRunner() });
    wizard.open();

    const shadow = shadowOf(wizard);
    const provider = byId<HTMLSelectElement>(shadow, 'ucs-provider');
    const baseUrl = byId<HTMLInputElement>(shadow, 'ucs-base-url');
    const model = byId<HTMLInputElement>(shadow, 'ucs-model');
    const token = byId<HTMLInputElement>(shadow, 'ucs-campus-token');
    const tokenHint = token.parentElement?.parentElement?.querySelector('.ucs-field-hint');

    expect(provider.value).toBe('deepseek');
    expect(baseUrl.value).toBe('https://api.deepseek.com/v1');
    expect(model.value).toBe('deepseek-chat');
    expect(token.value).toBe(SAMPLE_JWT);
    expect(tokenHint?.textContent).toContain('自动读取');

    // 切服务商后地址 / 模型跟着变
    provider.value = 'dashscope';
    provider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(baseUrl.value).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
    expect(model.value).toBe('qwen-plus');

    // 自定义服务商不覆盖用户输入
    provider.value = 'custom';
    provider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(baseUrl.value).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
    expect(model.value).toBe('qwen-plus');
    baseUrl.value = 'https://my-relay.example.com/v1/chat/completions';
    model.value = 'my-model';
    provider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(baseUrl.value).toBe('https://my-relay.example.com/v1/chat/completions');
    expect(model.value).toBe('my-model');
  });

  it('缺少 AI Token 时给出错误提示且不保存', async () => {
    const runner = createRunner();
    wizard = new SetupWizard({ runner });
    wizard.open();
    const shadow = shadowOf(wizard);

    action(shadow, 'save').click();
    await flush();

    expect(runner.updates).toHaveLength(0);
    const status = shadow.querySelector('.ucs-status') as HTMLElement;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain('AI Token');
    expect(gmGetValue(SETUP_STORAGE_KEY, null)).toBeNull();
  });

  it('仅保存：规范化地址与 Key，关闭向导并自动扫描目录', async () => {
    window.localStorage.setItem(
      '__token',
      JSON.stringify({ rt: 'rt-old', jwt: OLD_JWT, rtExpire: 0, jwtExpire: 0 }),
    );
    const runner = createRunner({
      auto_submit: true,
      video_playback_rate: 2,
      token_full: '',
    });
    wizard = new SetupWizard({ runner });
    wizard.open();
    const shadow = shadowOf(wizard);

    byId<HTMLInputElement>(shadow, 'ucs-base-url').value =
      'my-relay.example.com/v1/chat/completions/';
    byId<HTMLInputElement>(shadow, 'ucs-api-key').value = ' Bearer sk-test-token-123456 ';
    byId<HTMLInputElement>(shadow, 'ucs-model').value = ' test-model ';
    byId<HTMLInputElement>(shadow, 'ucs-campus-token').value = `Bearer ${SAMPLE_JWT}`;
    byId<HTMLSelectElement>(shadow, 'ucs-speed').value = '3';
    byId<HTMLInputElement>(shadow, 'ucs-task-interval').value = '45';
    action(shadow, 'save').click();
    await flush();

    expect(runner.updates).toHaveLength(1);
    expect(runner.updates[0]).toMatchObject({
      base_url: 'https://my-relay.example.com/v1',
      api_key: 'sk-test-token-123456',
      model: 'test-model',
      token_full: SAMPLE_JWT,
      auto_submit: true,
      answer_review_pass: true,
      video_playback_rate: 3,
      task_interval_seconds: 45,
      answer_api_enabled: false,
    });
    expect(runner.testCalls).toBe(0);
    expect(runner.scanCalls).toBe(1);
    expect(wizard.opened).toBe(false);
    expect(gmGetValue<{ done?: boolean } | null>(SETUP_STORAGE_KEY, null)?.done).toBe(true);
    // 手动粘贴的 U校园 Token 会覆盖旧登录态，刷新后仍读到新 Token
    expect(window.localStorage.getItem('PORTAL_STATE_PERSISTENT') ?? '').toContain(SAMPLE_JWT);
    expect(readLiveToken(window)).toBe(SAMPLE_JWT);
  });

  it('测试并进入：接口成功时提示成功并自动关闭', async () => {
    const runner = createRunner();
    wizard = new SetupWizard({ runner });
    wizard.open();
    const shadow = shadowOf(wizard);

    byId<HTMLInputElement>(shadow, 'ucs-api-key').value = 'sk-test-token-123456';
    action(shadow, 'test-save').click();

    await vi.waitFor(() => {
      expect(runner.testCalls).toBe(1);
      expect(shadow.querySelector('.ucs-status')?.textContent).toContain('连接成功');
      expect(wizard?.opened).toBe(false);
    }, { timeout: 3000 });
    expect(runner.scanCalls).toBe(1);
  });

  it('测试并进入：接口失败时保留向导并显示原因，配置仍已保存', async () => {
    const runner = createRunner();
    runner.testResult = {
      ok: false,
      apiOk: false,
      apiFail: true,
      apiStatus: '接口连不上',
      error: 'HTTP 401: invalid token',
    };
    wizard = new SetupWizard({ runner });
    wizard.open();
    const shadow = shadowOf(wizard);

    byId<HTMLInputElement>(shadow, 'ucs-api-key').value = 'sk-wrong-token-123456';
    action(shadow, 'test-save').click();

    await vi.waitFor(() => {
      expect(runner.testCalls).toBe(1);
      expect(shadow.querySelector('.ucs-status')?.textContent).toContain('HTTP 401');
    });
    expect(wizard.opened).toBe(true);
    expect(runner.updates).toHaveLength(1);
    expect(runner.scanCalls).toBe(0);
    expect(action(shadow, 'save').disabled).toBe(false);
    expect(gmGetValue<{ done?: boolean } | null>(SETUP_STORAGE_KEY, null)?.done).toBe(true);
  });

  it('稍后再说不会写入完成标记；脚本猫菜单可重新打开且只注册一次', () => {
    const menu = new Map<string, () => void>();
    const register = vi.fn((name: string, callback: () => void) => {
      menu.set(name, callback);
      return menu.size;
    });
    (globalThis as unknown as Record<string, unknown>).GM_registerMenuCommand = register;
    try {
      const runner = createRunner();
      wizard = new SetupWizard({ runner });
      wizard.registerMenuCommand();
      wizard.registerMenuCommand();
      expect(register).toHaveBeenCalledTimes(1);
      expect(menu.size).toBe(1);

      wizard.openIfFirstRun();
      expect(wizard.opened).toBe(true);
      const shadow = shadowOf(wizard);
      action(shadow, 'skip').click();
      expect(wizard.opened).toBe(false);
      expect(gmGetValue(SETUP_STORAGE_KEY, null)).toBeNull();

      const entry = [...menu.values()][0]!;
      entry();
      expect(wizard.opened).toBe(true);
      expect(document.getElementById(SETUP_HOST_ID)?.hidden).toBe(false);
    } finally {
      delete (globalThis as unknown as Record<string, unknown>).GM_registerMenuCommand;
    }
  });

  it('构造时不挂载向导 DOM；已配置页面跳转时不会闪现首次配置界面', () => {
    const runner = createRunner({
      base_url: 'https://api.deepseek.com/v1',
      api_key: 'sk-existing-token',
      model: 'deepseek-chat',
    });
    wizard = new SetupWizard({ runner });
    // 已配置：不弹，也不应该有 setup host 留在页面里
    expect(wizard.openIfFirstRun()).toBe(false);
    expect(document.getElementById(SETUP_HOST_ID)).toBeNull();
    expect(wizard.mounted).toBe(false);

    // 只有主动打开 / 需要首次配置时才创建 DOM
    wizard.open();
    const host = document.getElementById(SETUP_HOST_ID) as HTMLDivElement;
    expect(host).toBeTruthy();
    expect(host.hidden).toBe(false);
    wizard.close();
    expect(host.hidden).toBe(true);
    expect(host.shadowRoot?.querySelector('style')?.textContent).toContain(
      ':host([hidden]) { display: none !important; }',
    );
  });

  it('GM 完成标记暂时丢失时，页面侧的完成兜底标记仍能阻止首次向导闪现', async () => {
    const runner = createRunner();
    wizard = new SetupWizard({ runner });
    wizard.open();
    const shadow = shadowOf(wizard);
    byId<HTMLInputElement>(shadow, 'ucs-api-key').value = 'sk-test-token-123456';
    action(shadow, 'save').click();
    await flush();
    expect(gmGetValue(SETUP_STORAGE_KEY, null)).not.toBeNull();
    expect(window.localStorage.getItem('unipus.scriptcat.setup.done')).toBe('1');

    // 模拟跳转后 GM 存储暂时读不到（但仍未配置 API）：localStorage 兜底生效
    gmDeleteValue(SETUP_STORAGE_KEY);
    wizard.destroy();
    const fresh = new SetupWizard({ runner: createRunner() });
    wizard = fresh;
    expect(fresh.openIfFirstRun()).toBe(false);
    expect(document.getElementById(SETUP_HOST_ID)).toBeNull();
  });
});
