import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// Build only from static assets and portable modules. Never copy server data or secrets.
export function prepare(out) {
  mkdirSync(join(out, 'server'), { recursive: true });
  for (const name of ['js', 'css', 'icons', 'room', 'favicon.svg']) {
    cpSync(join(root, 'public', name), join(out, name), { recursive: true });
  }
  cpSync(join(root, 'android/web'), join(out, 'android'), { recursive: true });
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
    .replace('<link rel="manifest" href="/manifest.json" />', '')
    .replace('src="/js/app.js"', 'src="/android/boot.js"');
  if (!html.includes('src="/android/boot.js"')) throw new Error('Missing Android entry point');
  writeFileSync(join(out, 'index.html'), html);

  for (const file of ['auth.js', 'router.js', 'store-shared.js', 'vision.js']) {
    let source = readFileSync(join(root, 'server', file), 'utf8')
      .replaceAll('"node:crypto"', '"../android/crypto.js"')
      .replaceAll('../public/js/', '../js/');
    if (file === 'vision.js') {
      source = source.replace('["http:", "https:"]', '["https:"]')
        .replace('含 http:// 或 https://', '以 https:// 开头')
        .replace('接口地址不能包含', '请使用 HTTPS 接口，地址不能包含');
      source = 'import { Buffer, fetchVision as fetch } from "../android/crypto.js";\n' + source;
    }
    if (source.includes('node:')) throw new Error('Unsupported native import in ' + file);
    writeFileSync(join(out, 'server', file), source);
  }
}
