import {
  sanitizeCustomCss,
  sanitizeGeneratedCss,
  stripCodeFence,
} from '../safeCss';

/**
 * AI 生成的 CSS 必须与前端渲染时的过滤规则一致。
 *
 * 模型很爱顺手写 @import 拉字体、或者引用网上的背景图 ——
 * 那会让受访者的浏览器直接向第三方发请求，泄露 IP 与 Referer。
 */
describe('safeCss', () => {
  describe('stripCodeFence', () => {
    it('应剥掉 ```css 围栏', () => {
      expect(stripCodeFence('```css\n.a{color:red}\n```')).toBe('.a{color:red}');
    });

    it('应剥掉不带语言标记的围栏', () => {
      expect(stripCodeFence('```\n.a{color:red}\n```')).toBe('.a{color:red}');
    });

    it('没有围栏时原样返回（并 trim）', () => {
      expect(stripCodeFence('  .a{color:red}  ')).toBe('.a{color:red}');
    });
  });

  describe('sanitizeCustomCss', () => {
    it('普通样式原样保留', () => {
      const css = '.question-wrapper{border-radius:24px;color:var(--primary-color)}';
      expect(sanitizeCustomCss(css)).toBe(css);
    });

    it('应移除 @import（含 url() 形式）', () => {
      expect(sanitizeCustomCss("@import url('https://fonts.example/a.css');\n.a{color:red}")).toBe(
        '\n.a{color:red}',
      );
      expect(sanitizeCustomCss('@import "x.css";.a{color:red}')).toBe('.a{color:red}');
    });

    it('应掏空 http/https/协议相对的外链 url()', () => {
      expect(sanitizeCustomCss('.a{background:url(https://evil.example/x.png)}')).toBe(
        '.a{background:url()}',
      );
      expect(sanitizeCustomCss('.a{background:url("//evil.example/x.png")}')).toBe(
        '.a{background:url()}',
      );
    });

    it('本地相对路径与 data: 不受影响', () => {
      const local = '.a{background:url(/imgs/bg.webp)}';
      expect(sanitizeCustomCss(local)).toBe(local);
      const data = '.a{background:url(data:image/png;base64,AAA)}';
      expect(sanitizeCustomCss(data)).toBe(data);
    });

    it('应清掉 expression() / behavior: / -moz-binding:', () => {
      expect(sanitizeCustomCss('.a{width:expression(alert(1))}')).not.toContain('expression');
      expect(sanitizeCustomCss('.a{behavior:url(x.htc)}')).not.toContain('behavior');
      expect(sanitizeCustomCss('.a{-moz-binding:url(x.xml)}')).not.toContain('-moz-binding');
    });

    it('空值与非法入参返回空串', () => {
      expect(sanitizeCustomCss('')).toBe('');
      expect(sanitizeCustomCss(null as any)).toBe('');
      expect(sanitizeCustomCss(undefined as any)).toBe('');
    });
  });

  describe('sanitizeGeneratedCss', () => {
    it('围栏 + 危险写法应同时处理', () => {
      const raw = `\`\`\`css
@import url('https://fonts.example/x.css');
.question-wrapper { border-radius: 24px; background: url(https://evil.example/a.png); }
\`\`\``;
      const out = sanitizeGeneratedCss(raw);
      expect(out).not.toContain('@import');
      expect(out).not.toContain('evil.example');
      expect(out).not.toContain('```');
      expect(out).toContain('.question-wrapper');
      expect(out).toContain('border-radius: 24px');
    });

    it('只有围栏没有内容时返回空串', () => {
      expect(sanitizeGeneratedCss('```css\n\n```')).toBe('');
    });
  });
});
