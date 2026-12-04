/* 高亮器单测：行数守恒、转义正确、关键 token 命中  node test/highlight.test.js */
const assert = require('assert');
const { langOf, lines: hl, escape } = require('../media/highlight.js');

function check(name, code, lang, mustHave = []) {
  const src = code.split('\n');
  const out = hl(src, lang);
  assert.strictEqual(out.length, src.length, `${name}: 行数必须守恒 ${out.length} vs ${src.length}`);
  out.forEach((l, i) => {
    assert(!l.includes('<script'), `${name}: 第 ${i + 1} 行出现了未转义的 <script`);
  });
  const joined = out.join('\n');
  mustHave.forEach((cls) => assert(joined.includes(cls), `${name}: 缺少 ${cls}`));
  return out;
}

const js = [
  "import { ref } from 'vue';",
  '// 这是一行注释',
  'const count = ref(0); // 尾注释',
  'export function add(a, b) {',
  '  if (a > 0 && b !== null) {',
  '    return a + b; // 42',
  '  }',
  '  return `共 ${a + b} 条`;',
  '}',
  '/* 多行',
  '   注释 */'
].join('\n');

const jsOut = check('js', js, 'js', ['tok-kw', 'tok-str', 'tok-com', 'tok-num', 'tok-fn']);
assert(jsOut[0].includes('tok-kw'), 'kw');
assert(jsOut[2].includes('tok-num'), 'num');
assert(jsOut[9].includes('tok-com') && jsOut[10].includes('tok-com'), '多行注释每一行都要着色');

const vue = [
  '<template>',
  '  <view class="auth-card" @click="go">',
  '    {{ count + 1 }}',
  '  </view>',
  '</template>',
  '<script setup>',
  "const go = () => { emit('tap'); };",
  '</script>',
  '<style scoped>',
  '.auth-card { color: #fff; padding: 12px; }',
  '</style>'
].join('\n');
check('vue', vue, 'vue', ['tok-tag', 'tok-attr', 'tok-str']);

const css = '.a { color: #ffffff; margin: 0 auto; }\n/* c */';
check('css', css, 'css', ['tok-tag', 'tok-attr']);

const json = '{\n  "name": "x",\n  "n": 12,\n  "ok": true\n}';
const jsonOut = check('json', json, 'json', ['tok-attr', 'tok-str', 'tok-num', 'tok-kw']);
assert(jsonOut[1].includes('tok-attr'), 'json key 应为 attr 色');

const py = 'def foo(a):\n    # 注释\n    return a + 1';
check('py', py, 'py', ['tok-kw', 'tok-com', 'tok-num']);

// 转义
assert.strictEqual(escape('<a> & "b"'), '&lt;a&gt; &amp; "b"');
const xss = check('escape', 'const s = "</div><img src=x onerror=alert(1)>";', 'js', []);
assert(xss[0].includes('&lt;/div&gt;'), '危险字符必须被转义');
assert(!xss[0].includes('<img'), '不能生成真实 img 标签');

// 语言识别
assert.strictEqual(langOf('src/a.vue'), 'vue');
assert.strictEqual(langOf('a/b/c.ts'), 'ts');
assert.strictEqual(langOf('x.JSON'), 'json');
assert.strictEqual(langOf('noext'), 'plain');

// 未知语言按纯文本处理，不报错
check('plain', '<div>\n  hello\n</div>', 'plain', []);

console.log('高亮单测全部通过 ✅');
console.log('样例（js）:\n' + jsOut.slice(0, 4).join('\n'));