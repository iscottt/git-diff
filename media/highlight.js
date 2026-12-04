/*
 * SplitHighlight —— 轻量语法高亮（无依赖，webview 内运行）
 * 支持：js/ts/jsx/tsx/vue/html/css/scss/json/py/go/java/sh/yaml
 * 输出是按行切好的 HTML 字符串数组，未闭合的 span 会在行边界自然收口。
 */
(function (global) {
  'use strict';

  var WORDS = {
    js: 'const let var function return if else for while do switch case break continue new class extends super this typeof instanceof in of try catch finally throw async await yield import export from default delete void static get set with debugger',
    ts: 'const let var function return if else for while do switch case break continue new class extends super this typeof instanceof in of try catch finally throw async await yield import export from default delete void static get set interface type enum implements public private protected readonly namespace declare abstract as keyof infer never unknown any string number boolean symbol object satisfies override',
    py: 'def class return if elif else for while import from as try except finally with lambda pass raise yield global nonlocal assert del not and or in is None True False match case async await',
    go: 'func var const type struct interface return if else for range go defer chan map package import switch case default break continue select nil true false',
    java: 'public private protected class interface extends implements return if else for while new static final void int long double float boolean char String try catch throw throws import package enum abstract synchronized volatile transient instanceof super this null true false',
    sh: 'if then else elif fi for while do done case esac function return export local readonly echo cd ls cat rm mkdir exit set unset source'
  };

  var CONSTS = {
    true: 1, false: 1, null: 1, undefined: 1, NaN: 1, Infinity: 1,
    this: 1, super: 1, None: 1, True: 1, False: 1, nil: 1, NoneType: 1
  };

  function wordSet(key) {
    if (!WORDS[key]) return new Set();
    return new Set(WORDS[key].split(/\s+/).filter(Boolean));
  }
  var SETS = {
    js: wordSet('js'),
    ts: wordSet('ts'),
    py: wordSet('py'),
    go: wordSet('go'),
    java: wordSet('java'),
    sh: wordSet('sh')
  };
  SETS.jsx = SETS.js;
  SETS.tsx = SETS.ts;

  function langOf(filePath) {
    var p = String(filePath || '').toLowerCase();
    var ext = p.indexOf('.') > -1 ? p.slice(p.lastIndexOf('.') + 1) : '';
    if (ext === 'vue') return 'vue';
    if (ext === 'html' || ext === 'htm') return 'html';
    if (ext === 'tsx') return 'tsx';
    if (ext === 'jsx') return 'jsx';
    if (ext === 'ts' || ext === 'mts' || ext === 'cts') return 'ts';
    if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'js';
    if (ext === 'json') return 'json';
    if (ext === 'css') return 'css';
    if (ext === 'scss' || ext === 'less') return 'css';
    if (ext === 'py') return 'py';
    if (ext === 'go') return 'go';
    if (ext === 'java' || ext === 'kt') return 'java';
    if (ext === 'sh' || ext === 'bash' || ext === 'zsh') return 'sh';
    if (ext === 'yml' || ext === 'yaml') return 'yaml';
    if (ext === 'md') return 'md';
    return 'plain';
  }

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function isIdentStart(ch) {
    return /[A-Za-z_$]/.test(ch);
  }
  function isIdent(ch) {
    return /[A-Za-z0-9_$]/.test(ch);
  }
  function isDigit(ch) {
    return ch >= '0' && ch <= '9';
  }

  /* --------------------------- C 系语言扫描器 --------------------------- */

  function scanCode(text, lang) {
    var toks = [];
    var i = 0;
    var n = text.length;
    var words = SETS[lang] || SETS.js;
    var isJson = lang === 'json';

    function push(t, v) {
      if (!v) return;
      var last = toks[toks.length - 1];
      if (last && last.t === t) last.v += v;
      else toks.push({ t: t, v: v });
    }

    while (i < n) {
      var ch = text[i];

      // Python / Shell / YAML 的 # 注释
      if (ch === '#' && (lang === 'py' || lang === 'sh' || lang === 'yaml')) {
        var he = text.indexOf('\n', i);
        if (he < 0) he = n;
        push('com', text.slice(i, he));
        i = he;
        continue;
      }

      // 注释
      if (ch === '/' && text[i + 1] === '/') {
        var e = text.indexOf('\n', i);
        if (e < 0) e = n;
        push('com', text.slice(i, e));
        i = e;
        continue;
      }
      if (ch === '/' && text[i + 1] === '*') {
        var e2 = text.indexOf('*/', i + 2);
        e2 = e2 < 0 ? n : e2 + 2;
        push('com', text.slice(i, e2));
        i = e2;
        continue;
      }

      // 字符串
      if (ch === '"' || ch === "'") {
        var q = ch;
        var j = i + 1;
        while (j < n) {
          if (text[j] === '\\') { j += 2; continue; }
          if (text[j] === q) { j++; break; }
          if (text[j] === '\n') break;
          j++;
        }
        var strVal = text.slice(i, j);
        var after = text.slice(j).match(/^\s*:/);
        push(isJson && after ? 'attr' : 'str', strVal);
        i = j;
        continue;
      }

      // 模板字符串（整体当一个字符串，${} 不再细分）
      if (ch === '`') {
        var k = i + 1;
        while (k < n) {
          if (text[k] === '\\') { k += 2; continue; }
          if (text[k] === '`') { k++; break; }
          k++;
        }
        push('str', text.slice(i, k));
        i = k;
        continue;
      }

      // 数字
      if (isDigit(ch) || (ch === '.' && isDigit(text[i + 1]))) {
        var m = /^[0-9a-fA-FxXbBoO_]*\.?[0-9]*([eE][+-]?\d+)?/.exec(text.slice(i));
        push('num', m ? m[0] : ch);
        i += m ? m[0].length : 1;
        continue;
      }

      // 标识符
      if (isIdentStart(ch)) {
        var j2 = i + 1;
        while (j2 < n && isIdent(text[j2])) j2++;
        var word = text.slice(i, j2);
        var rest = text.slice(j2);
        if (lang === 'yaml' && /^\s*:/.test(rest)) { push('attr', word); i = j2; continue; }
        if (CONSTS[word]) push('kw', word);
        else if (words.has(word)) push('kw', word);
        else if (/^\s*\(/.test(rest)) push('fn', word);
        else if (/^[A-Z]/.test(word)) push('ty', word);
        else push('txt', word);
        i = j2;
        continue;
      }

      // 其它
      push('txt', ch);
      i++;
    }
    return toks;
  }

  /* ----------------------------- CSS 扫描器 ----------------------------- */

  function scanCss(text) {
    var toks = [];
    var i = 0;
    var n = text.length;
    var depth = 0;

    while (i < n) {
      var ch = text[i];

      if (ch === '/' && text[i + 1] === '*') {
        var e = text.indexOf('*/', i + 2);
        e = e < 0 ? n : e + 2;
        toks.push({ t: 'com', v: text.slice(i, e) });
        i = e;
        continue;
      }
      if (ch === '"' || ch === "'") {
        var j = i + 1;
        while (j < n && text[j] !== ch && text[j] !== '\n') {
          if (text[j] === '\\') j++;
          j++;
        }
        toks.push({ t: 'str', v: text.slice(i, j + 1) });
        i = j + 1;
        continue;
      }
      if (ch === '{') { depth++; toks.push({ t: 'txt', v: ch }); i++; continue; }
      if (ch === '}') { depth--; toks.push({ t: 'txt', v: ch }); i++; continue; }

      // 选择器 / 属性名
      if (/[A-Za-z_.#\-:&@]/.test(ch)) {
        var j2 = i;
        while (j2 < n && /[A-Za-z0-9_\-.#&@:>~+*\[\]="'\s]/.test(text[j2]) && text[j2] !== '{' && text[j2] !== ';' && text[j2] !== '\n') j2++;
        var seg = text.slice(i, j2);
        if (!seg) { toks.push({ t: 'txt', v: ch }); i++; continue; }
        // 判断后面紧跟冒号的，是属性名
        toks.push({ t: depth === 0 ? 'tag' : 'attr', v: seg });
        i = j2;
        continue;
      }
      if (isDigit(ch) || ch === '#') {
        var m = /^#?[0-9a-fA-F]+/.exec(text.slice(i));
        if (m && /^#/.test(m[0])) {
          toks.push({ t: 'num', v: m[0] });
          i += m[0].length;
          continue;
        }
      }
      toks.push({ t: 'txt', v: ch });
      i++;
    }
    return toks;
  }

  /* ----------------------------- HTML / Vue ----------------------------- */

  function scanMarkup(text) {
    var toks = [];
    var i = 0;
    var n = text.length;

    function push(t, v) {
      if (!v) return;
      var last = toks[toks.length - 1];
      if (last && last.t === t) last.v += v;
      else toks.push({ t: t, v: v });
    }

    while (i < n) {
      // 注释
      if (text.startsWith('<!--', i)) {
        var e = text.indexOf('-->', i + 4);
        e = e < 0 ? n : e + 3;
        push('com', text.slice(i, e));
        i = e;
        continue;
      }

      if (text[i] === '<') {
        // 结束标签
        var close = text[i + 1] === '/';
        var start = i + (close ? 2 : 1);
        var m = /^[A-Za-z][\w:-]*/.exec(text.slice(start));
        if (!m) { push('txt', text[i]); i++; continue; }
        push('punc', close ? '</' : '<');
        push('tag', m[0]);
        i = start + m[0].length;
        var tagName = m[0].toLowerCase();

        // 属性
        while (i < n && text[i] !== '>') {
          if (text[i] === '/' && text[i + 1] === '>') { push('punc', '/>'); i += 2; break; }
          var am = /^[A-Za-z_:@#.\-\[\]()*]+/.exec(text.slice(i));
          if (am) {
            push('attr', am[0]);
            i += am[0].length;
            continue;
          }
          if (text[i] === '=') {
            push('punc', '=');
            i++;
            var qm = /^"[^"]*"|^'[^']*'/.exec(text.slice(i));
            if (qm) { push('str', qm[0]); i += qm[0].length; }
            continue;
          }
          push('txt', text[i]);
          i++;
        }
        if (i < n && text[i] === '>') { push('punc', '>'); i++; }

        // 内嵌 script / style
        if (!close && (tagName === 'script' || tagName === 'style')) {
          var endTag = '</' + tagName;
          var end = text.toLowerCase().indexOf(endTag, i);
          if (end < 0) end = n;
          var inner = text.slice(i, end);
          var innerToks = tagName === 'script' ? scanCode(inner, 'js') : scanCss(inner);
          toks.push({ t: 'raw', v: innerToks });
          i = end;
        }
        continue;
      }

      // 文本 / 插值
      var next = text.indexOf('<', i);
      if (next < 0) next = n;
      var chunk = text.slice(i, next);
      var re = /\{\{([\s\S]*?)\}\}/g;
      var lastIdx = 0;
      var mm;
      while ((mm = re.exec(chunk))) {
        push('txt', chunk.slice(lastIdx, mm.index));
        push('punc', '{{');
        var innerTpl = scanCode(mm[1], 'js');
        toks.push({ t: 'raw', v: innerTpl });
        push('punc', '}}');
        lastIdx = mm.index + mm[0].length;
      }
      push('txt', chunk.slice(lastIdx));
      i = next;
    }
    return toks;
  }

  /* ------------------------------- 组装 -------------------------------- */

  function flatten(toks) {
    var out = [];
    toks.forEach(function (tk) {
      if (tk.t === 'raw') {
        flatten(tk.v).forEach(function (sub) { out.push(sub); });
      } else {
        out.push(tk);
      }
    });
    return out;
  }

  function toLines(toks) {
    var lines = [['']];
    var cur = lines[0];

    toks.forEach(function (tk) {
      var parts = tk.v.split('\n');
      for (var p = 0; p < parts.length; p++) {
        if (p > 0) {
          cur = [''];
          lines.push(cur);
        }
        if (!parts[p]) continue;
        var last = cur[cur.length - 1];
        if (typeof last === 'string') {
          cur[cur.length - 1] = { t: tk.t, v: parts[p] };
        } else if (last && last.t === tk.t) {
          last.v += parts[p];
        } else {
          cur.push({ t: tk.t, v: parts[p] });
        }
      }
    });

    return lines.map(function (lineToks) {
      return lineToks
        .map(function (seg) {
          if (typeof seg === 'string') return esc(seg);
          if (!seg.t || seg.t === 'txt') return esc(seg.v);
          return '<span class="tok-' + seg.t + '">' + esc(seg.v) + '</span>';
        })
        .join('');
    });
  }

  function highlightLines(lines, lang) {
    var l = lang || 'plain';
    if (l === 'plain' || l === 'md') {
      return lines.map(function (x) { return esc(x); });
    }
    var text = lines.join('\n');
    var toks;
    if (l === 'vue' || l === 'html') toks = scanMarkup(text);
    else if (l === 'css') toks = scanCss(text);
    else toks = scanCode(text, l);
    return toLines(flatten(toks));
  }

  var api = { langOf: langOf, lines: highlightLines, escape: esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SplitHighlight = api;
})(typeof window !== 'undefined' ? window : globalThis);