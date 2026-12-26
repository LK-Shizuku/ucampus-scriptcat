import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(projectRoot, '..');
const distDir = path.join(repoRoot, 'dist');
const outFile = path.join(distDir, 'unipus-ai-helper.user.js');
const readableOutFile = path.join(distDir, 'unipus-ai-helper.readable.user.js');

const pkg = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
const faviconSvgPath = path.join(repoRoot, 'website', 'public', 'favicon.svg');
const faviconSvg = (await readFile(faviconSvgPath, 'utf8')).replace(/>\s+</g, '><').trim();
const appIconDataUri = `data:image/svg+xml;base64,${Buffer.from(faviconSvg, 'utf8').toString('base64')}`;

const appVersion = pkg.version;

function buildBanner() {
  return (
    [
      '// ==UserScript==',
      '// @name         U校园智能助手（ScriptCat 向导版）',
      // @namespace 保留上游标识：它是脚本管理器识别同一脚本、保留旧配置/Token 的存储键；
      // 用户可见的 GitHub 入口（homepageURL/supportURL/工作台徽标）全部指向本仓库。
      '// @namespace    https://github.com/YSJohnson/UnipusAI-Helper#scriptcat-wizard',
      `// @version      ${appVersion}`,
      '// @description  U校园学习助手（ScriptCat 向导版）：首次弹窗配置 AI Token 与 U校园登录态；自动播放课程视频、AI 生成答案并自动填写提交，支持 course-v2/v3、全题型、悬浮工作台与学习进度。',
      '// @author       YSJohnson 等（UnipusAI-Helper）；ScriptCat 向导化改造',
      '// @license      AGPL-3.0-or-later',
      `// @icon         ${appIconDataUri}`,
      '// @homepageURL  https://github.com/LK-Shizuku/ucampus-scriptcat',
      '// @supportURL   https://github.com/LK-Shizuku/ucampus-scriptcat/issues',
      '// @match        https://unipus.cn/*',
      '// @match        https://ucloud.unipus.cn/*',
      '// @match        https://ucontent.unipus.cn/*',
      '// @match        https://uai.unipus.cn/*',
      '// @match        https://ipub.unipus.cn/*',
      '// @match        https://ipublish.unipus.cn/*',
      '// @match        https://*.unipus.cn/*',
      '// @run-at       document-start',
      '// @grant        GM_xmlhttpRequest',
      '// @grant        GM_getValue',
      '// @grant        GM_setValue',
      '// @grant        GM_deleteValue',
      '// @grant        GM_listValues',
      '// @grant        GM_registerMenuCommand',
      '// @grant        unsafeWindow',
      '// @connect      unipus.cn',
      '// @connect      ucontent.cdn.unipus.cn',
      '// @connect      api.deepseek.com',
      '// @connect      api.openai.com',
      '// @connect      openrouter.ai',
      '// @connect      generativelanguage.googleapis.com',
      '// @connect      dashscope.aliyuncs.com',
      '// @connect      ark.cn-beijing.volces.com',
      '// @connect      api.siliconflow.cn',
      '// @connect      api.groq.com',
      '// @connect      asr.tencentcloudapi.com',
      '// @connect      127.0.0.1',
      '// @connect      localhost',
      '// @connect      *',
      '// ==/UserScript==',
    ].join('\n') + '\n'
  );
}

// 注意：脚本猫向导版刻意不写 @downloadURL / @updateURL，
// 避免脚本管理器自动更新成上游原版后把首次配置向导覆盖掉。
export const USERSCRIPT_BANNER = buildBanner();
export const READABLE_USERSCRIPT_BANNER = buildBanner();

async function bundleVariant({ targetFile, banner, minify }) {
  const result = await build({
    entryPoints: [path.join(projectRoot, 'src', 'index.ts')],
    bundle: true,
    format: 'iife',
    target: ['es2022'],
    platform: 'browser',
    charset: 'utf8',
    minify,
    sourcemap: false,
    write: false,
    legalComments: 'none',
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
  });

  const code = result.outputFiles[0].text;
  const finalScript = `${banner}\n${code}`;
  await writeFile(targetFile, finalScript, 'utf8');
  const kb = (Buffer.byteLength(finalScript, 'utf8') / 1024).toFixed(1);
  console.log(`[build] Generated ${targetFile} (${kb} KB)`);
}

async function main() {
  await mkdir(distDir, { recursive: true });
  await Promise.all([
    bundleVariant({
      targetFile: outFile,
      banner: USERSCRIPT_BANNER,
      minify: true,
    }),
    bundleVariant({
      targetFile: readableOutFile,
      banner: READABLE_USERSCRIPT_BANNER,
      minify: false,
    }),
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[build] Failed:', err);
    process.exit(1);
  });
}
