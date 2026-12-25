import { DEFAULT_CONFIG } from '../userscript/src/core/config';
import { SetupWizard } from '../userscript/src/ui/setupWizard';
import type { UserConfig } from '../userscript/src/types/models';

/**
 * 仅用于本地预览配置向导外观的演示入口，不会打进正式 .user.js。
 */
const config: UserConfig = { ...DEFAULT_CONFIG };

// 模拟已登录 U校园：向导应自动读取并显示“已自动读取”
window.localStorage.setItem(
  '__token',
  JSON.stringify({
    rt: 'demo-refresh-token',
    jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJvcGVuSWQiOiJhYmNkZWYxMjM0NTY3ODkwMTIzNDU2Nzg5MDEyMzQ1Njc4In0.demo',
    rtExpire: 0,
    jwtExpire: 0,
  }),
);

const wizard = new SetupWizard({
  win: window,
  doc: document,
  runner: {
    snapshot: () => ({ config, pageKind: 'ucloud_directory' }),
    updateConfig: (partial) => {
      Object.assign(config, partial);
      return { ok: true };
    },
    async testApiConnection() {
      return { ok: true, apiOk: true, apiFail: false, apiStatus: '连接成功' };
    },
    async scan() {
      return undefined;
    },
  },
});

wizard.open();
const shadow = document.getElementById('unipus-setup-host')?.shadowRoot;
const keyInput = shadow?.getElementById('ucs-api-key') as HTMLInputElement | null;
if (keyInput) {
  keyInput.value = 'sk-demo-7f3a1c9e4b2d8a6f5e0c3d7b1a9e2f4c';
  (shadow?.activeElement as HTMLElement | null)?.blur?.();
}
