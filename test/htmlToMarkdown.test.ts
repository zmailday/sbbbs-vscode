import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeHtmlEntities,
  htmlToPlainText,
  htmlToReaderMarkdown,
} from '../src/core/htmlToMarkdown';

test('htmlToReaderMarkdown converts sb.sb smoji, emoji, images, links, and code blocks cleanly', () => {
  const html = `
    <p>你好 <img class="smoji" alt="哈哈" src="/smoji/tieba/001.webp"> <img class="emoji" alt="🎉" src="https://cdn.sb.sb/emoji/1f389.svg"></p>
    <p>正文图片：<img src="/uploads/demo.png" alt="截图"></p>
    <pre><code class="language-ts">const x = 1 &lt; 2 &amp;&amp; a &gt; 0;\nconsole.log(&quot;ok&quot;);</code></pre>
    <blockquote><p>引用一句 <strong>重点</strong> 与 <a href="/t/1024/">相关贴子</a></p></blockquote>
  `;

  const md = htmlToReaderMarkdown(html, 'https://sb.sb');
  assert.match(md, /你好 \[表情:哈哈\] 🎉/);
  assert.match(md, /\[查看图片: 截图\]\(https:\/\/sb\.sb\/uploads\/demo\.png\)/);
  assert.match(md, /```ts\nconst x = 1 < 2 && a > 0;\nconsole\.log\("ok"\);\n```/);
  assert.match(md, /> 引用一句 \*\*重点\*\* 与 \[相关贴子\]\(https:\/\/sb\.sb\/t\/1024\/\)/);
});

test('htmlToReaderMarkdown handles tables, lists, and entity decoding', () => {
  const html = `
    <table>
      <tr><th>列1</th><th>列2</th></tr>
      <tr><td>A &amp; B</td><td><code>x</code></td></tr>
    </table>
    <ul><li>第一项 <code>code_in_li</code></li><li>第二项 <a href="/u/1/">主页</a></li></ul>
    <blockquote><p>引用里带 <code>inline()</code> 与 <img src="/pic.jpg" alt="图"></p></blockquote>
  `;
  const md = htmlToReaderMarkdown(html, 'https://sb.sb');
  assert.match(md, /\| 列1 \| 列2 \|/);
  assert.match(md, /\| A & B \| `x` \|/);
  assert.match(md, /- 第一项 `code_in_li`\n- 第二项 \[主页\]\(https:\/\/sb\.sb\/u\/1\/\)/);
  assert.match(md, /> 引用里带 `inline\(\)` 与 \[查看图片: 图\]\(https:\/\/sb\.sb\/pic\.jpg\)/);
  assert.equal(decodeHtmlEntities('&#x4E2D;&#25991;&nbsp;OK'), '中文 OK');
});

test('htmlToReaderMarkdown omits noisy UUID filenames from image alt labels', () => {
  const html =
    '<p><img src="https://sb.sb.sb/attachments/abc/e84fd22e-1a9e-495e-905d-4728a3161145.webp" alt="e84fd22e-1a9e-495e-905d-4728a3161145.webp"></p>';
  assert.equal(
    htmlToReaderMarkdown(html, 'https://sb.sb'),
    '[查看图片](https://sb.sb.sb/attachments/abc/e84fd22e-1a9e-495e-905d-4728a3161145.webp)'
  );
});

test('htmlToPlainText collapses formatting and code blocks into single-line preview', () => {
  const html = '<p>回复了你的贴子</p><pre><code>secret()</code></pre><a href="/t/1/">点击</a>';
  assert.equal(
    htmlToPlainText(html, 'https://sb.sb'),
    '回复了你的贴子 [代码块] 点击'
  );
});
