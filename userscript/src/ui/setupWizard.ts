/**
 * 首次使用配置向导（ScriptCat 向导版新增）。
 *
 * 目标：
 * 1. 第一次安装脚本时，在 U校园 页面自动弹出一次配置向导；
 * 2. 一次填完 AI 接口（地址 / Token / 模型）与 U校园 登录 Token，并可直接测试连通性；
 * 3. 所有密钥只写入脚本管理器的 GM 存储，不写日志、不拼接到页面 DOM；
 * 4. 关闭向导后不打扰使用，随时可从脚本猫扩展菜单重新打开。
 */

import type { ApiTestResult } from '../api/aiClient';
import { parseAuthToken, readLiveToken, syncAuthState } from '../api/token';
import { isAiConfigured } from '../core/config';
import { gmGetValue, gmRegisterMenuCommand, gmSetValue } from '../core/gm';
import type { UserConfig } from '../types/models';

export const SETUP_STORAGE_KEY = 'unipus.setup.v1';
export const SETUP_HOST_ID = 'unipus-setup-host';
const SETUP_DONE_VALUE = { done: true, version: 1 } as const;
const SETUP_DONE_LOCAL_KEY = 'unipus.scriptcat.setup.done';
const SETUP_DONE_COOKIE = 'unipus_scriptcat_setup_done';
const WIZARD_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="ucs-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#4F8BFF"/><stop offset="52%" stop-color="#6C5CE7"/><stop offset="100%" stop-color="#B45CFF"/></linearGradient><linearGradient id="ucs-shine" x1="10" y1="8" x2="36" y2="33" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs><rect width="64" height="64" rx="17" fill="url(#ucs-bg)"/><circle cx="20" cy="15" r="17" fill="url(#ucs-shine)"/><path d="M15.5 17V32.5C15.5 41.3 21.3 47.5 28.8 47.5C36.3 47.5 42.1 41.3 42.1 32.5V17" stroke="#FFFFFF" stroke-width="7.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M49.8 9.8L52.5 16.3L59 19L52.5 21.7L49.8 28.2L47.1 21.7L40.6 19L47.1 16.3Z" fill="#FFD86B"/><circle cx="50" cy="19" r="1.7" fill="#FFFFFF" fill-opacity="0.9"/></svg>';

export interface SetupWizardRunner {
  snapshot(): { config: UserConfig; pageKind?: string };
  updateConfig(partial: Partial<UserConfig>): { ok: boolean; error?: string };
  testApiConnection(): Promise<ApiTestResult>;
  scan?(currentUnitOnly?: boolean): Promise<unknown>;
}

export interface SetupWizardOptions {
  runner: SetupWizardRunner;
  win?: Window | null;
  doc?: Document | null;
  storageKey?: string;
}

interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
}

/** 国内可直接访问的服务商置前；最后一项为自定义 / 中转站。 */
export const AI_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
  },
  {
    id: 'dashscope',
    label: '阿里云百炼 DashScope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  { id: 'custom', label: '自定义 / 中转站（OpenAI 兼容）', baseUrl: '', model: '' },
];

const SPEED_OPTIONS = ['1', '1.5', '2', '3', '4'] as const;

type StatusKind = 'ok' | 'error' | 'busy';

function resolveWin(win?: Window | null): (Window & typeof globalThis) | null {
  if (win) return win as Window & typeof globalThis;
  return typeof window !== 'undefined' ? (window as Window & typeof globalThis) : null;
}

function resolveDoc(doc: Document | null | undefined, win: Window | null): Document | null {
  if (doc) return doc;
  try {
    return win?.document ?? null;
  } catch {
    return null;
  }
}

function normalizeBaseUrl(raw: string): string {
  let value = String(raw ?? '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value) && /^[\w.-]+\.[a-z]{2,}(?:[/:]|$)/i.test(value)) {
    value = `https://${value}`;
  }
  value = value.replace(/\/+$/g, '');
  value = value.replace(/\/chat\/completions$/i, '');
  value = value.replace(/\/completions$/i, '');
  return value.replace(/\/+$/g, '');
}

function normalizeCredential(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim();
}

/**
 * 把用户刚刚粘贴 / 修改的 U校园 Token 立即写回页面登录态。
 * 上游的 `syncAuthState` 只在“页面还没有任何登录态”时注入；这里补上“手动覆盖旧 Token”的场景，
 * 避免用户填了新 Token 但运行时仍读到过期缓存。
 */
function applyCampusToken(win: (Window & typeof globalThis) | null, rawToken: string): void {
  if (!win) return;
  const [legacyJson, jwt] = parseAuthToken(rawToken);
  let storage: Storage | null = null;
  try {
    storage = win.localStorage;
  } catch {
    storage = null;
  }
  if (storage) {
    try {
      if (legacyJson) {
        const legacy = JSON.parse(legacyJson) as Record<string, unknown>;
        if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
          storage.setItem('__token', JSON.stringify(legacy));
        }
      } else if (jwt) {
        // 旧格式 __token 若存在，需要一起改，否则 readLiveToken 仍优先读旧 jwt
        const legacyRaw = storage.getItem('__token');
        if (legacyRaw) {
          try {
            const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
            if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
              legacy.jwt = jwt;
              storage.setItem('__token', JSON.stringify(legacy));
            }
          } catch {
            // 旧格式损坏时不覆盖 __token
          }
        }
        // 同时写 portal 状态，保证刷新后 readLiveToken 能读到
        let portal: Record<string, unknown> = {};
        try {
          const portalRaw = storage.getItem('PORTAL_STATE_PERSISTENT');
          const parsed = portalRaw ? (JSON.parse(portalRaw) as unknown) : null;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            portal = parsed as Record<string, unknown>;
          }
        } catch {
          portal = {};
        }
        const tokenInfo =
          portal.tokenInfo && typeof portal.tokenInfo === 'object' && !Array.isArray(portal.tokenInfo)
            ? { ...(portal.tokenInfo as Record<string, unknown>) }
            : {};
        tokenInfo.jwt = jwt;
        portal.Authorization = jwt;
        portal.tokenInfo = tokenInfo;
        storage.setItem('PORTAL_STATE_PERSISTENT', JSON.stringify(portal));
      }
    } catch {
      // localStorage 不可用或写满时，保留 config.token_full 作为兜底
    }
  }
  if (jwt) {
    try {
      win.document.cookie = `jwt=${jwt}; domain=.unipus.cn; path=/; Secure; SameSite=None`;
    } catch {
      // 非 unipus.cn 页面（如预览 / 本地测试）写 cookie 会失败，不影响 GM 配置
    }
  }
}

function matchPreset(baseUrl: string): ProviderPreset {
  const normalized = normalizeBaseUrl(baseUrl).toLowerCase();
  if (normalized) {
    const matched = AI_PROVIDER_PRESETS.find(
      (item) => item.id !== 'custom' && item.baseUrl.toLowerCase() === normalized,
    );
    if (matched) return matched;
    // 用户可能只填写了域名（例如 https://api.deepseek.com），按 host 再匹配一次
    try {
      const host = new URL(normalized).hostname;
      const byHost = AI_PROVIDER_PRESETS.find(
        (item) => item.id !== 'custom' && new URL(item.baseUrl).hostname === host,
      );
      if (byHost) return byHost;
    } catch {
      // 非法 URL 留给表单校验提示
    }
  }
  return AI_PROVIDER_PRESETS[AI_PROVIDER_PRESETS.length - 1]!;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** 首次配置完成的持久标记：GM 存储为主，localStorage / 一级域名 Cookie 作为跳转兜底。 */
function hasPersistedDoneMarker(
  win: (Window & typeof globalThis) | null,
  storageKey: string,
): boolean {
  try {
    if (gmGetValue<unknown>(storageKey, null)) return true;
  } catch {
    // GM 存储暂不可用时继续看页面侧兜底标记
  }
  try {
    if (win?.localStorage?.getItem(SETUP_DONE_LOCAL_KEY) === '1') return true;
  } catch {
    // 隐私模式 / 存储被禁用
  }
  try {
    const cookie = String(win?.document?.cookie ?? '');
    if (
      cookie
        .split(';')
        .some((part) => part.trim().startsWith(`${SETUP_DONE_COOKIE}=`))
    ) {
      return true;
    }
  } catch {
    // 无法读取 cookie
  }
  return false;
}

function persistDoneMarker(
  win: (Window & typeof globalThis) | null,
  storageKey: string,
): void {
  try {
    gmSetValue(storageKey, { ...SETUP_DONE_VALUE, doneAt: Date.now() });
  } catch {
    // GM 存储异常不阻断本次使用
  }
  try {
    win?.localStorage?.setItem(SETUP_DONE_LOCAL_KEY, '1');
  } catch {
    // 忽略 localStorage 写入失败
  }
  try {
    if (win?.document) {
      win.document.cookie =
        `${SETUP_DONE_COOKIE}=1; domain=.unipus.cn; path=/; max-age=31536000; SameSite=Lax`;
    }
  } catch {
    // 非 unipus.cn 页面写 cookie 会失败，不影响 GM 标记
  }
}

export class SetupWizard {
  private readonly _runner: SetupWizardRunner;
  private readonly _win: (Window & typeof globalThis) | null;
  private readonly _doc: Document | null;
  private readonly _storageKey: string;

  private _host: HTMLDivElement | null = null;
  private _shadow: ShadowRoot | null = null;
  private _form: HTMLFormElement | null = null;
  private _providerSelect: HTMLSelectElement | null = null;
  private _baseUrlInput: HTMLInputElement | null = null;
  private _keyInput: HTMLInputElement | null = null;
  private _modelInput: HTMLInputElement | null = null;
  private _tokenInput: HTMLInputElement | null = null;
  private _tokenHint: HTMLElement | null = null;
  private _autoSubmitInput: HTMLInputElement | null = null;
  private _autoScanInput: HTMLInputElement | null = null;
  private _autoReviewInput: HTMLInputElement | null = null;
  private _speedSelect: HTMLSelectElement | null = null;
  private _taskIntervalInput: HTMLInputElement | null = null;
  private _statusBox: HTMLElement | null = null;
  private _keyToggle: HTMLButtonElement | null = null;
  private _actionButtons: HTMLButtonElement[] = [];

  private _open = false;
  private _busy = false;
  private _menuRegistered = false;
  private _finishTimer: ReturnType<typeof setTimeout> | null = null;
  private _lastFocus: HTMLElement | null = null;
  private _eligible = false;

  constructor(options: SetupWizardOptions) {
    this._runner = options.runner;
    this._win = resolveWin(options.win);
    this._doc = resolveDoc(options.doc, this._win);
    this._storageKey = options.storageKey ?? SETUP_STORAGE_KEY;

    if (!this._win || !this._doc) return;
    try {
      if (this._win.top !== this._win.self) return;
    } catch {
      return;
    }
    this._eligible = true;
    // 注意：这里刻意不挂载 DOM。向导只在真正需要显示时才创建宿主节点，
    // 避免 SPA / 跨页跳转时页面上短暂出现一个空遮罩或首次配置界面。
  }

  get mounted(): boolean {
    return Boolean(this._host);
  }

  get opened(): boolean {
    return this._open;
  }

  get host(): HTMLDivElement | null {
    return this._host;
  }

  /** 注册脚本猫菜单入口（幂等）。 */
  registerMenuCommand(): void {
    if (this._menuRegistered) return;
    this._menuRegistered = true;
    gmRegisterMenuCommand('打开首次配置向导 / 重新配置', () => {
      this.open();
    });
  }

  /** 首次使用（无配置且从未完成过向导）时自动弹出。 */
  openIfFirstRun(): boolean {
    if (!this._eligible || !this._win || !this._doc) return false;
    // 先看持久完成标记：已配置过的用户在任何子域跳转时都不应再看到首次配置界面。
    if (hasPersistedDoneMarker(this._win, this._storageKey)) return false;
    const config = this._runner.snapshot().config;
    if (isAiConfigured(config)) {
      persistDoneMarker(this._win, this._storageKey);
      return false;
    }
    this.open();
    return true;
  }

  open(): void {
    if (!this._eligible || !this._win || !this._doc) return;
    this._ensureMounted();
    if (!this._host) return;
    if (this._finishTimer !== null) {
      clearTimeout(this._finishTimer);
      this._finishTimer = null;
    }
    this._lastFocus = (this._doc.activeElement as HTMLElement | null) ?? null;
    this._populateFromConfig();
    this._setStatus('', 'busy');
    this._host.hidden = false;
    this._open = true;
    const focusTarget = this._keyInput?.value ? this._keyInput : this._baseUrlInput;
    try {
      focusTarget?.focus({ preventScroll: true });
      focusTarget?.select?.();
    } catch {
      // 旧内核不支持 focus(options)
      focusTarget?.focus();
    }
  }

  private _ensureMounted(): void {
    if (this._host) return;
    if (!this._eligible || !this._win || !this._doc) return;
    this._build();
    this._win.addEventListener('keydown', this._onKeyDown);
  }

  close(): void {
    if (this._busy) return;
    this._closeInternal();
  }

  destroy(): void {
    if (this._finishTimer !== null) {
      clearTimeout(this._finishTimer);
      this._finishTimer = null;
    }
    this._win?.removeEventListener('keydown', this._onKeyDown);
    this._host?.remove();
    this._host = null;
    this._shadow = null;
    this._form = null;
    this._open = false;
    this._busy = false;
  }

  // ----------------------------------------------------------------------- //
  // DOM
  // ----------------------------------------------------------------------- //

  private _build(): void {
    const doc = this._doc!;
    const existing = doc.getElementById(SETUP_HOST_ID);
    if (existing) existing.remove();

    const host = doc.createElement('div');
    host.id = SETUP_HOST_ID;
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = SETUP_WIZARD_STYLES;
    shadow.appendChild(style);

    const backdrop = createEl(doc, 'div', 'ucs-backdrop');
    backdrop.dataset.setupBackdrop = '1';

    const dialog = createEl(doc, 'section', 'ucs-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'ucs-title');
    dialog.setAttribute('aria-describedby', 'ucs-subtitle');

    dialog.appendChild(this._buildHeader());

    const form = doc.createElement('form');
    form.className = 'ucs-form';
    form.noValidate = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this._save(true);
    });

    form.appendChild(this._buildAiSection());
    form.appendChild(this._buildTokenSection());
    form.appendChild(this._buildOptionsSection());
    form.appendChild(this._buildStatus());
    form.appendChild(this._buildActions());
    dialog.appendChild(form);

    const foot = createEl(
      doc,
      'p',
      'ucs-foot',
      '密钥只保存在脚本猫本地存储。之后可在脚本猫菜单中随时重新打开本向导。',
    );
    dialog.appendChild(foot);

    backdrop.appendChild(dialog);
    shadow.appendChild(backdrop);

    shadow.addEventListener('click', this._onClick);
    shadow.addEventListener('change', this._onChange);
    doc.documentElement.appendChild(host);

    this._host = host;
    this._shadow = shadow;
    this._form = form;
  }

  private _buildHeader(): HTMLElement {
    const doc = this._doc!;
    const header = createEl(doc, 'header', 'ucs-head');
    const logo = createEl(doc, 'div', 'ucs-logo', '');
    logo.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(WIZARD_LOGO_SVG)}")`;
    logo.style.backgroundSize = '100% 100%';
    logo.style.backgroundRepeat = 'no-repeat';
    logo.setAttribute('aria-hidden', 'true');

    const heading = createEl(doc, 'div', 'ucs-heading');
    heading.appendChild(createEl(doc, 'div', 'ucs-eyebrow', 'U 校园 · ScriptCat 智能助手'));
    const title = createEl(doc, 'h2', 'ucs-title', '先花 30 秒，完成首次配置');
    title.id = 'ucs-title';
    heading.appendChild(title);
    const subtitle = createEl(
      doc,
      'p',
      'ucs-subtitle',
      '接入你的 AI 接口后，脚本会自动看视频、生成答案并填写提交。',
    );
    subtitle.id = 'ucs-subtitle';
    heading.appendChild(subtitle);

    const closeBtn = createEl(doc, 'button', 'ucs-close', '×');
    closeBtn.type = 'button';
    closeBtn.dataset.setupAction = 'skip';
    closeBtn.setAttribute('aria-label', '关闭配置向导');
    closeBtn.title = '稍后配置';
    this._actionButtons.push(closeBtn);

    header.appendChild(logo);
    header.appendChild(heading);
    header.appendChild(closeBtn);
    return header;
  }

  private _field(
    labelText: string,
    control: HTMLInputElement | HTMLSelectElement,
    hint?: string,
    forId?: string,
  ): HTMLElement {
    const doc = this._doc!;
    const wrap = createEl(doc, 'div', 'ucs-field');
    const label = createEl(doc, 'label', 'ucs-label', labelText);
    const id = forId ?? control.id;
    if (id) label.htmlFor = id;
    wrap.appendChild(label);
    wrap.appendChild(control);
    if (hint) wrap.appendChild(createEl(doc, 'p', 'ucs-field-hint', hint));
    return wrap;
  }

  private _buildAiSection(): HTMLElement {
    const doc = this._doc!;
    const section = createEl(doc, 'section', 'ucs-card');
    section.appendChild(
      this._sectionTitle('1', '接入 AI 答题接口', 'OpenAI 兼容协议'),
    );

    const provider = doc.createElement('select');
    provider.id = 'ucs-provider';
    provider.className = 'ucs-select';
    for (const preset of AI_PROVIDER_PRESETS) {
      const option = doc.createElement('option');
      option.value = preset.id;
      option.textContent = preset.label;
      provider.appendChild(option);
    }
    this._providerSelect = provider;
    section.appendChild(
      this._field('服务商', provider, '选一个预设可自动填好地址与模型；中转站请选“自定义”。'),
    );

    const grid = createEl(doc, 'div', 'ucs-grid');

    const baseUrl = doc.createElement('input');
    baseUrl.id = 'ucs-base-url';
    baseUrl.className = 'ucs-input';
    baseUrl.type = 'text';
    baseUrl.inputMode = 'url';
    baseUrl.autocomplete = 'off';
    baseUrl.spellcheck = false;
    baseUrl.placeholder = 'https://api.deepseek.com/v1';
    this._baseUrlInput = baseUrl;
    grid.appendChild(this._field('API 地址（Base URL）', baseUrl));

    const model = doc.createElement('input');
    model.id = 'ucs-model';
    model.className = 'ucs-input';
    model.type = 'text';
    model.autocomplete = 'off';
    model.spellcheck = false;
    model.placeholder = '例如 deepseek-chat / qwen-plus';
    this._modelInput = model;
    grid.appendChild(this._field('模型名称', model));

    section.appendChild(grid);

    const keyInput = doc.createElement('input');
    keyInput.id = 'ucs-api-key';
    keyInput.className = 'ucs-input ucs-input-inline';
    keyInput.type = 'password';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.placeholder = '粘贴你的 API Key / Token';
    this._keyInput = keyInput;

    const keyRow = createEl(doc, 'div', 'ucs-input-row');
    keyRow.appendChild(keyInput);
    const toggle = createEl(doc, 'button', 'ucs-ghost-btn', '显示');
    toggle.type = 'button';
    toggle.dataset.setupAction = 'toggle-key';
    toggle.setAttribute('aria-label', '显示或隐藏 AI Token');
    this._keyToggle = toggle;
    keyRow.appendChild(toggle);

    const keyField = createEl(doc, 'div', 'ucs-field');
    const keyLabel = createEl(doc, 'label', 'ucs-label', 'AI Token（API Key）');
    keyLabel.htmlFor = 'ucs-api-key';
    keyField.appendChild(keyLabel);
    keyField.appendChild(keyRow);
    keyField.appendChild(
      createEl(doc, 'p', 'ucs-field-hint', '只保存在本机脚本猫中，不会写进日志或发送给 U校园。'),
    );
    section.appendChild(keyField);
    return section;
  }

  private _buildTokenSection(): HTMLElement {
    const doc = this._doc!;
    const section = createEl(doc, 'section', 'ucs-card');
    section.appendChild(
      this._sectionTitle('2', '绑定 U校园登录态', '已登录会自动读取'),
    );

    const tokenInput = doc.createElement('input');
    tokenInput.id = 'ucs-campus-token';
    tokenInput.className = 'ucs-input ucs-input-inline';
    tokenInput.type = 'password';
    tokenInput.autocomplete = 'off';
    tokenInput.spellcheck = false;
    tokenInput.placeholder = '自动读取；若为空，可粘贴 U校园 的 JWT Token';
    this._tokenInput = tokenInput;

    const row = createEl(doc, 'div', 'ucs-input-row');
    row.appendChild(tokenInput);
    const refresh = createEl(doc, 'button', 'ucs-ghost-btn', '读取当前');
    refresh.type = 'button';
    refresh.dataset.setupAction = 'refresh-token';
    row.appendChild(refresh);

    const field = createEl(doc, 'div', 'ucs-field');
    const label = createEl(doc, 'label', 'ucs-label', 'U校园 Token（JWT）');
    label.htmlFor = 'ucs-campus-token';
    field.appendChild(label);
    field.appendChild(row);
    this._tokenHint = createEl(doc, 'p', 'ucs-field-hint', '');
    field.appendChild(this._tokenHint);
    section.appendChild(field);
    return section;
  }

  private _buildOptionsSection(): HTMLElement {
    const doc = this._doc!;
    const section = createEl(doc, 'section', 'ucs-card ucs-card-options');

    const autoSubmitRow = createEl(doc, 'label', 'ucs-check-row');
    const autoSubmit = doc.createElement('input');
    autoSubmit.type = 'checkbox';
    autoSubmit.id = 'ucs-auto-submit';
    autoSubmit.checked = true;
    this._autoSubmitInput = autoSubmit;
    const autoSubmitText = createEl(doc, 'span', 'ucs-check-text');
    autoSubmitText.appendChild(createEl(doc, 'strong', '', '答完自动提交'));
    autoSubmitText.appendChild(createEl(doc, 'small', '', 'AI 填写答案后自动点击提交按钮'));
    autoSubmitRow.appendChild(autoSubmit);
    autoSubmitRow.appendChild(autoSubmitText);
    section.appendChild(autoSubmitRow);

    const autoScanRow = createEl(doc, 'label', 'ucs-check-row');
    const autoScan = doc.createElement('input');
    autoScan.type = 'checkbox';
    autoScan.id = 'ucs-auto-scan';
    autoScan.checked = true;
    this._autoScanInput = autoScan;
    const autoScanText = createEl(doc, 'span', 'ucs-check-text');
    autoScanText.appendChild(createEl(doc, 'strong', '', '保存后自动扫描当前课程'));
    autoScanText.appendChild(createEl(doc, 'small', '', '仅在课程目录页生效，扫描完成后由你点击开始'));
    autoScanRow.appendChild(autoScan);
    autoScanRow.appendChild(autoScanText);
    section.appendChild(autoScanRow);

    const autoReviewRow = createEl(doc, 'label', 'ucs-check-row');
    const autoReview = doc.createElement('input');
    autoReview.type = 'checkbox';
    autoReview.id = 'ucs-auto-review';
    autoReview.checked = true;
    this._autoReviewInput = autoReview;
    const autoReviewText = createEl(doc, 'span', 'ucs-check-text');
    autoReviewText.appendChild(createEl(doc, 'strong', '', 'AI 自动复核'));
    autoReviewText.appendChild(
      createEl(doc, 'small', '', '第一轮回答后再独立检查一遍，更准但耗时与费用约翻倍'),
    );
    autoReviewRow.appendChild(autoReview);
    autoReviewRow.appendChild(autoReviewText);
    section.appendChild(autoReviewRow);

    const speedWrap = createEl(doc, 'div', 'ucs-speed-row');
    const speedLabel = createEl(doc, 'label', 'ucs-label', '视频默认倍速');
    const speed = doc.createElement('select');
    speed.id = 'ucs-speed';
    speed.className = 'ucs-select ucs-select-small';
    for (const item of SPEED_OPTIONS) {
      const option = doc.createElement('option');
      option.value = item;
      option.textContent = `${item}x`;
      speed.appendChild(option);
    }
    speed.value = '2';
    this._speedSelect = speed;
    speedLabel.htmlFor = 'ucs-speed';
    speedWrap.appendChild(speedLabel);
    speedWrap.appendChild(speed);
    section.appendChild(speedWrap);

    const intervalWrap = createEl(doc, 'div', 'ucs-speed-row');
    const intervalLabel = createEl(doc, 'label', 'ucs-label', '任务间隔等待（秒）');
    const interval = doc.createElement('input');
    interval.id = 'ucs-task-interval';
    interval.className = 'ucs-input ucs-interval-input';
    interval.type = 'number';
    interval.min = '0';
    interval.max = '600';
    interval.step = '5';
    interval.inputMode = 'numeric';
    interval.value = '30';
    this._taskIntervalInput = interval;
    intervalLabel.htmlFor = 'ucs-task-interval';
    intervalWrap.appendChild(intervalLabel);
    intervalWrap.appendChild(interval);
    section.appendChild(intervalWrap);
    section.appendChild(
      createEl(
        doc,
        'p',
        'ucs-field-hint ucs-interval-hint',
        '每项任务 / 重做前随机等待约 0.8–1.3 倍，默认 30 秒；建议 25–60 秒，0 表示关闭。',
      ),
    );

    return section;
  }

  private _buildStatus(): HTMLElement {
    const doc = this._doc!;
    const box = createEl(doc, 'div', 'ucs-status');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.hidden = true;
    this._statusBox = box;
    return box;
  }

  private _buildActions(): HTMLElement {
    const doc = this._doc!;
    const actions = createEl(doc, 'div', 'ucs-actions');

    const skip = createEl(doc, 'button', 'ucs-text-btn', '稍后再说');
    skip.type = 'button';
    skip.dataset.setupAction = 'skip';
    skip.title = '暂不配置；下次打开页面仍会提醒';
    this._actionButtons.push(skip);

    const spacer = createEl(doc, 'span', 'ucs-spacer');

    const saveOnly = createEl(doc, 'button', 'ucs-secondary-btn', '仅保存');
    saveOnly.type = 'button';
    saveOnly.dataset.setupAction = 'save';
    this._actionButtons.push(saveOnly);

    const testSave = createEl(doc, 'button', 'ucs-primary-btn', '测试并进入');
    testSave.type = 'submit';
    testSave.dataset.setupAction = 'test-save';
    this._actionButtons.push(testSave);

    actions.appendChild(skip);
    actions.appendChild(spacer);
    actions.appendChild(saveOnly);
    actions.appendChild(testSave);
    return actions;
  }

  private _sectionTitle(step: string, title: string, tag: string): HTMLElement {
    const doc = this._doc!;
    const row = createEl(doc, 'div', 'ucs-section-title');
    const num = createEl(doc, 'span', 'ucs-step', step);
    num.setAttribute('aria-hidden', 'true');
    row.appendChild(num);
    row.appendChild(createEl(doc, 'span', 'ucs-section-name', title));
    row.appendChild(createEl(doc, 'span', 'ucs-tag', tag));
    return row;
  }

  // ----------------------------------------------------------------------- //
  // 状态同步
  // ----------------------------------------------------------------------- //

  private _populateFromConfig(): void {
    const config = this._runner.snapshot().config;
    // 全新安装（还没有任何 base_url）时默认选 DeepSeek，并预填地址与模型，
    // 这样用户最少只需要再粘贴一个 AI Token。
    const preset = config.base_url?.trim()
      ? matchPreset(config.base_url)
      : AI_PROVIDER_PRESETS[0]!;
    if (this._providerSelect) this._providerSelect.value = preset.id;
    if (this._baseUrlInput) this._baseUrlInput.value = config.base_url || preset.baseUrl;
    if (this._modelInput) this._modelInput.value = config.model || preset.model;
    if (this._keyInput) {
      this._keyInput.value = config.api_key || '';
      this._keyInput.type = 'password';
    }
    if (this._keyToggle) {
      this._keyToggle.textContent = '显示';
      this._keyToggle.setAttribute('aria-label', '显示 AI Token');
    }

    const live = readLiveToken(this._win);
    const [, savedJwt] = parseAuthToken(config.token_full);
    if (this._tokenInput) this._tokenInput.value = live || savedJwt || '';
    this._updateTokenHint(live ? 'live' : savedJwt ? 'saved' : 'missing');

    if (this._autoSubmitInput) this._autoSubmitInput.checked = config.auto_submit !== false;
    if (this._autoScanInput) this._autoScanInput.checked = true;
    if (this._autoReviewInput) this._autoReviewInput.checked = config.answer_review_pass !== false;
    if (this._speedSelect) {
      const raw = String(config.video_playback_rate ?? 2);
      this._speedSelect.value = (SPEED_OPTIONS as readonly string[]).includes(raw) ? raw : '2';
    }
    if (this._taskIntervalInput) {
      const raw = Number(config.task_interval_seconds ?? 30);
      const safe = Number.isFinite(raw) ? Math.min(600, Math.max(0, raw)) : 30;
      this._taskIntervalInput.value = String(Math.round(safe));
    }
  }

  private _updateTokenHint(kind: 'live' | 'saved' | 'missing' | 'manual' | 'copied'): void {
    if (!this._tokenHint) return;
    this._tokenHint.classList.remove('is-ok', 'is-warn');
    switch (kind) {
      case 'live':
        this._tokenHint.textContent = '已从当前 U校园 登录态自动读取，无需手动填写。';
        this._tokenHint.classList.add('is-ok');
        break;
      case 'saved':
        this._tokenHint.textContent = '已载入上次保存的 U校园 Token。';
        this._tokenHint.classList.add('is-ok');
        break;
      case 'copied':
        this._tokenHint.textContent = '已重新读取当前登录态 Token。';
        this._tokenHint.classList.add('is-ok');
        break;
      case 'manual':
        this._tokenHint.textContent = '将使用你手动粘贴的 Token（JWT 通常以 eyJ 开头）。';
        break;
      default:
        this._tokenHint.textContent =
          '未检测到登录 Token：请先登录 U校园 后点“读取当前”，或手动粘贴 Token。';
        this._tokenHint.classList.add('is-warn');
        break;
    }
  }

  private _setStatus(message: string, kind: StatusKind): void {
    const box = this._statusBox;
    if (!box) return;
    box.classList.remove('is-ok', 'is-error', 'is-busy');
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.hidden = false;
    box.textContent = message;
    box.classList.add(`is-${kind}`);
  }

  private _setBusy(busy: boolean): void {
    this._busy = busy;
    for (const button of this._actionButtons) button.disabled = busy;
    if (this._host) this._host.dataset.busy = busy ? '1' : '0';
    if (this._keyToggle) this._keyToggle.disabled = busy;
    for (const control of [
      this._providerSelect,
      this._baseUrlInput,
      this._modelInput,
      this._keyInput,
      this._tokenInput,
      this._autoSubmitInput,
      this._autoScanInput,
      this._autoReviewInput,
      this._speedSelect,
      this._taskIntervalInput,
    ]) {
      if (control) control.disabled = busy;
    }
  }

  private _closeInternal(): void {
    if (!this._host) return;
    this._host.hidden = true;
    this._open = false;
    this._setBusy(false);
    if (this._lastFocus && this._lastFocus.isConnected) {
      try {
        this._lastFocus.focus({ preventScroll: true });
      } catch {
        // 忽略焦点恢复失败
      }
    }
    this._lastFocus = null;
  }

  private _finishAfterSave(): void {
    const shouldScan = Boolean(this._autoScanInput?.checked);
    this._closeInternal();
    const snapshot = this._runner.snapshot();
    if (shouldScan && snapshot.pageKind === 'ucloud_directory' && typeof this._runner.scan === 'function') {
      void this._runner.scan(false);
    }
  }

  // ----------------------------------------------------------------------- //
  // 交互
  // ----------------------------------------------------------------------- //

  private _onKeyDown = (event: KeyboardEvent): void => {
    if (!this._open) return;
    if (event.key === 'Escape') {
      if (!this._busy) {
        event.preventDefault();
        this._closeInternal();
      }
      return;
    }
    if (event.key !== 'Tab') return;
    // 焦点循环，避免 Tab 跑到后面的 U校园 页面上
    const focusables = this._focusableElements();
    if (!focusables.length) return;
    const active = this._shadow?.activeElement as HTMLElement | null;
    const index = active ? focusables.indexOf(active) : -1;
    if (event.shiftKey && index <= 0) {
      event.preventDefault();
      focusables[focusables.length - 1]?.focus();
    } else if (!event.shiftKey && index === focusables.length - 1) {
      event.preventDefault();
      focusables[0]?.focus();
    }
  };

  private _focusableElements(): HTMLElement[] {
    if (!this._shadow) return [];
    return [...this._shadow.querySelectorAll<HTMLElement>('button, input, select, [tabindex]')].filter(
      (element) => !element.hasAttribute('disabled') && !element.hidden,
    );
  }

  private _onChange = (event: Event): void => {
    const target = event.target as HTMLInputElement | HTMLSelectElement | null;
    if (!target) return;
    if (target === this._providerSelect) {
      const preset = AI_PROVIDER_PRESETS.find((item) => item.id === this._providerSelect?.value);
      if (!preset || preset.id === 'custom') return;
      if (this._baseUrlInput) this._baseUrlInput.value = preset.baseUrl;
      if (this._modelInput) this._modelInput.value = preset.model;
      this._setStatus('', 'busy');
    } else if (target === this._tokenInput) {
      this._updateTokenHint(target.value.trim() ? 'manual' : 'missing');
    }
  };

  private _onClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    // 只有点击遮罩本身才关闭；点击卡片内部不关闭
    if (target.dataset && target.dataset.setupBackdrop === '1') {
      if (!this._busy) this._closeInternal();
      return;
    }

    const actionEl = target.closest<HTMLElement>('[data-setup-action]');
    if (!actionEl || actionEl.hasAttribute('disabled')) return;
    const action = actionEl.dataset.setupAction;

    switch (action) {
      case 'skip':
        if (!this._busy) this._closeInternal();
        break;
      case 'save':
        void this._save(false);
        break;
      case 'test-save':
        void this._save(true);
        break;
      case 'toggle-key': {
        if (!this._keyInput || !this._keyToggle) break;
        const showing = this._keyInput.type === 'text';
        this._keyInput.type = showing ? 'password' : 'text';
        this._keyToggle.textContent = showing ? '显示' : '隐藏';
        this._keyToggle.setAttribute('aria-label', showing ? '显示 AI Token' : '隐藏 AI Token');
        break;
      }
      case 'refresh-token': {
        if (!this._tokenInput) break;
        const live = readLiveToken(this._win);
        if (live) {
          this._tokenInput.value = live;
          this._updateTokenHint('copied');
        } else {
          this._tokenInput.value = '';
          this._updateTokenHint('missing');
        }
        break;
      }
      default:
        break;
    }
  };

  private _validate(): { baseUrl: string; apiKey: string; model: string; token: string } | string {
    const baseUrl = normalizeBaseUrl(this._baseUrlInput?.value ?? '');
    const apiKey = normalizeCredential(this._keyInput?.value ?? '');
    const model = String(this._modelInput?.value ?? '').trim();
    const tokenInput = normalizeCredential(this._tokenInput?.value ?? '');
    const token = tokenInput || normalizeCredential(readLiveToken(this._win) || '');

    if (!baseUrl) {
      this._baseUrlInput?.focus();
      return '请填写 AI 接口地址（例如 https://api.deepseek.com/v1）';
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      this._baseUrlInput?.focus();
      return 'API 地址必须以 http:// 或 https:// 开头';
    }
    try {
      void new URL(baseUrl);
    } catch {
      this._baseUrlInput?.focus();
      return 'API 地址格式不正确，请检查是否有多余字符';
    }
    if (!apiKey) {
      this._keyInput?.focus();
      return '请填写 AI Token（API Key）';
    }
    if (!model) {
      this._modelInput?.focus();
      return '请填写模型名称（可点服务商预设自动填入）';
    }
    if (apiKey.length < 8) {
      this._keyInput?.focus();
      return 'AI Token 看起来太短了，请检查是否完整粘贴';
    }
    return { baseUrl, apiKey, model, token };
  }

  private async _save(withTest: boolean): Promise<void> {
    if (this._busy) return;
    const values = this._validate();
    if (typeof values === 'string') {
      this._setStatus(values, 'error');
      return;
    }

    const speedRaw = Number(this._speedSelect?.value ?? 2);
    const speed = SPEED_OPTIONS.includes(String(speedRaw) as (typeof SPEED_OPTIONS)[number])
      ? speedRaw
      : 2;
    const intervalText = String(this._taskIntervalInput?.value ?? '').trim();
    const intervalRaw = intervalText === '' ? 30 : Number(intervalText);
    if (!Number.isFinite(intervalRaw) || intervalRaw < 0 || intervalRaw > 600) {
      this._taskIntervalInput?.focus();
      this._setStatus('任务间隔等待需填写 0–600 之间的秒数（建议 30 秒）', 'error');
      return;
    }
    const taskIntervalSeconds = Math.round(intervalRaw);

    const partial: Partial<UserConfig> = {
      base_url: values.baseUrl,
      api_key: values.apiKey,
      model: values.model,
      auto_submit: this._autoSubmitInput?.checked !== false,
      answer_review_pass: this._autoReviewInput?.checked !== false,
      video_playback_rate: speed,
      task_interval_seconds: taskIntervalSeconds,
      // 用户明确要求由接入的 AI 答题，默认关闭上游的“官方答案接口优先”
      answer_api_enabled: false,
    };
    if (values.token) partial.token_full = values.token;

    if (values.token) {
      try {
        syncAuthState(this._win, values.token);
        applyCampusToken(this._win, values.token);
      } catch {
        // 同步登录态失败不影响配置保存；运行期仍会再次尝试从页面读取
      }
    }

    this._setBusy(true);
    this._setStatus('正在保存配置…', 'busy');
    const result = this._runner.updateConfig(partial);
    if (!result.ok) {
      this._setBusy(false);
      this._setStatus(result.error ?? '配置保存失败，请稍后重试', 'error');
      return;
    }

    persistDoneMarker(this._win, this._storageKey);

    if (!withTest) {
      this._setBusy(false);
      this._finishAfterSave();
      return;
    }

    this._setStatus('配置已保存，正在测试 AI 接口连通性…', 'busy');
    try {
      const test = await this._runner.testApiConnection();
      if (test.apiOk) {
        this._setStatus('连接成功！已配置完成，正在进入工作台…', 'ok');
        this._finishTimer = setTimeout(() => {
          this._finishTimer = null;
          if (!this._host) return;
          this._setBusy(false);
          this._finishAfterSave();
        }, 650);
      } else {
        this._setBusy(false);
        const detail = test.error || test.apiStatus || 'AI 接口没有返回可用结果';
        this._setStatus(
          `配置已保存，但接口检测未通过：${detail}。请检查地址、Token、模型名，或点击“仅保存”稍后再调。`,
          'error',
        );
      }
    } catch (error) {
      this._setBusy(false);
      const message = error instanceof Error ? error.message : String(error);
      this._setStatus(`配置已保存，但接口检测异常：${message}`, 'error');
    }
  }
}

const SETUP_WIZARD_STYLES = String.raw`
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  color-scheme: light;
  font-family: -apple-system, BlinkMacSystemFont, "HarmonyOS Sans SC", "HarmonyOS Sans",
    "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC",
    sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: #1d1d1f;
  text-align: left;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* :host 上的 all: initial 可能盖过浏览器默认的 [hidden] 规则，这里显式兜底。 */
:host([hidden]) { display: none !important; }

*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button, input, select { font: inherit; color: inherit; }

.ucs-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(14, 23, 42, 0.46);
  -webkit-backdrop-filter: blur(10px) saturate(1.15);
  backdrop-filter: blur(10px) saturate(1.15);
  overflow: auto;
  animation: ucs-fade 180ms ease both;
}

.ucs-dialog {
  width: min(568px, 100%);
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  padding: 24px 26px 18px;
  border-radius: 24px;
  background: #ffffff;
  box-shadow:
    0 32px 80px -20px rgba(10, 20, 45, 0.45),
    0 10px 30px -12px rgba(10, 20, 45, 0.22),
    0 0 0 1px rgba(255, 255, 255, 0.6) inset;
  animation: ucs-pop 240ms cubic-bezier(.2, .85, .25, 1.08) both;
}

.ucs-dialog::-webkit-scrollbar { width: 8px; }
.ucs-dialog::-webkit-scrollbar-thumb { background: #d7dde7; border-radius: 999px; }

@keyframes ucs-fade { from { opacity: 0; } }
@keyframes ucs-pop {
  from { opacity: 0; transform: translateY(12px) scale(.975); }
  60% { transform: translateY(-1px) scale(1.003); }
}

.ucs-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 16px; }

.ucs-logo {
  flex: none;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 13px;
  background: linear-gradient(145deg, #2f7df6 0%, #2456d8 55%, #6d4be0 100%);
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.5px;
  box-shadow: 0 8px 20px -6px rgba(36, 86, 216, 0.55), 0 1px 0 rgba(255,255,255,.35) inset;
}

.ucs-heading { flex: 1; min-width: 0; }
.ucs-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .08em; color: #3867d6; text-transform: uppercase; margin-bottom: 2px; }
.ucs-title { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 750; letter-spacing: -0.01em; color: #121722; }
.ucs-subtitle { margin: 5px 0 0; font-size: 12.5px; color: #5d6676; }

.ucs-close {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: #f1f4f9;
  color: #606a7a;
  font-size: 19px;
  line-height: 1;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease, transform 140ms ease;
}
.ucs-close:hover { background: #e7ecf4; color: #1d2433; }
.ucs-close:active { transform: scale(.94); }

.ucs-form { display: flex; flex-direction: column; gap: 12px; }

.ucs-card {
  padding: 13px 15px 14px;
  border: 1px solid #e6ebf3;
  border-radius: 16px;
  background: linear-gradient(180deg, #fafbfe 0%, #f6f8fc 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ucs-section-title { display: flex; align-items: center; gap: 8px; }
.ucs-step {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: #2463eb;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  box-shadow: 0 3px 8px -2px rgba(36, 99, 235, 0.55);
}
.ucs-section-name { font-size: 13.5px; font-weight: 700; color: #1b2332; }
.ucs-tag {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: #eaf1ff;
  color: #2f5fce;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}

.ucs-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ucs-label { font-size: 11.5px; font-weight: 650; color: #3d4758; letter-spacing: .01em; }
.ucs-field-hint { margin: 0; font-size: 10.5px; line-height: 1.4; color: #778092; }
.ucs-field-hint.is-ok { color: #18794a; }
.ucs-field-hint.is-warn { color: #a15c07; }

.ucs-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 10px; }

.ucs-input, .ucs-select {
  width: 100%;
  height: 38px;
  padding: 0 11px;
  border: 1px solid #d5dce8;
  border-radius: 11px;
  background: #ffffff;
  color: #141a25;
  font-size: 12.5px;
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
.ucs-input::placeholder { color: #a1a9b7; }
.ucs-input:hover, .ucs-select:hover { border-color: #b8c4d7; }
.ucs-input:focus, .ucs-select:focus {
  border-color: #2d6cf0;
  box-shadow: 0 0 0 3px rgba(45, 108, 240, 0.15);
  background: #fff;
}
.ucs-input:disabled, .ucs-select:disabled { opacity: .6; cursor: not-allowed; }
.ucs-select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 30px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.2 6 7.7l3.5-3.5' fill='none' stroke='%23626b7c' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  cursor: pointer;
}
.ucs-select-small { width: auto; min-width: 84px; height: 32px; padding: 0 30px 0 10px; border-radius: 9px; font-size: 12px; }

.ucs-input-row { display: flex; align-items: center; gap: 7px; }
.ucs-input-inline { flex: 1; min-width: 0; }
.ucs-ghost-btn {
  flex: none;
  height: 38px;
  padding: 0 12px;
  border: 1px solid #d5dce8;
  border-radius: 11px;
  background: #fff;
  color: #33415a;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.ucs-ghost-btn:hover { background: #f2f6ff; border-color: #b9c9e8; color: #1f4dbb; }
.ucs-ghost-btn:active { transform: translateY(1px); }
.ucs-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }

.ucs-card-options { gap: 0; padding: 7px 15px 10px; }
.ucs-check-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  cursor: pointer;
}
.ucs-check-row input[type="checkbox"] {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  accent-color: #2463eb;
  cursor: pointer;
}
.ucs-check-text { display: flex; flex-direction: column; gap: 1px; }
.ucs-check-text strong { font-size: 12.5px; font-weight: 650; color: #202a3b; }
.ucs-check-text small { font-size: 10.5px; color: #7a8495; }

.ucs-speed-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 9px;
  margin-top: 2px;
  border-top: 1px solid #e7ebf3;
}
.ucs-interval-input {
  width: 88px;
  height: 32px;
  padding: 0 8px;
  border-radius: 9px;
  text-align: center;
  font-size: 12px;
}
.ucs-interval-hint { margin: -4px 2px 2px; }

.ucs-status {
  padding: 9px 12px;
  border-radius: 11px;
  border: 1px solid transparent;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-word;
}
.ucs-status.is-busy { background: #eff5ff; border-color: #cfe0ff; color: #1f50b8; }
.ucs-status.is-ok { background: #ecfbf3; border-color: #bdebd2; color: #126b40; }
.ucs-status.is-error { background: #fff2f1; border-color: #ffd0cc; color: #a5241c; }

.ucs-actions { display: flex; align-items: center; gap: 8px; padding-top: 2px; }
.ucs-spacer { flex: 1; }

.ucs-text-btn {
  border: 0;
  background: transparent;
  color: #6a7383;
  font-size: 12px;
  padding: 7px 4px;
  cursor: pointer;
  border-radius: 8px;
}
.ucs-text-btn:hover { color: #26344d; background: #f3f6fb; }

.ucs-secondary-btn, .ucs-primary-btn {
  height: 38px;
  padding: 0 16px;
  border-radius: 11px;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: transform 120ms ease, box-shadow 160ms ease, filter 140ms ease, background 140ms ease;
  white-space: nowrap;
}
.ucs-secondary-btn {
  border: 1px solid #d2dbea;
  background: #fff;
  color: #30415e;
}
.ucs-secondary-btn:hover { background: #f4f7fd; border-color: #b7c7e2; }
.ucs-primary-btn {
  border: 1px solid #1d4fd0;
  background: linear-gradient(180deg, #3b7df7 0%, #2563eb 100%);
  color: #fff;
  box-shadow: 0 8px 18px -8px rgba(37, 99, 235, 0.7), 0 1px 0 rgba(255,255,255,.28) inset;
}
.ucs-primary-btn:hover { filter: brightness(1.05); }
.ucs-primary-btn:active, .ucs-secondary-btn:active { transform: translateY(1px); }
.ucs-primary-btn:disabled, .ucs-secondary-btn:disabled, .ucs-text-btn:disabled {
  opacity: .55;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

.ucs-foot { margin: 12px 2px 0; font-size: 10.5px; line-height: 1.5; color: #8a92a1; text-align: center; }

@media (max-width: 560px) {
  .ucs-backdrop { padding: 10px; align-items: flex-start; }
  .ucs-dialog { padding: 18px 16px 14px; border-radius: 20px; margin: auto 0; }
  .ucs-grid { grid-template-columns: 1fr; }
  .ucs-title { font-size: 18px; }
  .ucs-actions { flex-wrap: wrap; }
  .ucs-spacer { display: none; }
  .ucs-text-btn { order: 3; width: 100%; text-align: center; }
  .ucs-primary-btn { flex: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .ucs-backdrop, .ucs-dialog { animation: none; }
  * { transition: none !important; }
}
`;
