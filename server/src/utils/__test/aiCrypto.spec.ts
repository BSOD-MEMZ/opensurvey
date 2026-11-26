import {
  encryptApiKey,
  decryptApiKey,
  maskApiKey,
  resetMasterKeyCache,
} from '../aiCrypto';

/**
 * API Key 加密存储的单元测试。
 *
 * 重点覆盖「安全属性」，而不是覆盖率：
 *  - 密文里不能出现明文片段
 *  - 篡改密文必须解密失败（GCM 的完整性校验）
 *  - 主密钥换了之后不能解出错误内容
 *  - 掩码不能泄露过多
 */
describe('aiCrypto', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    process.env.OPENSURVEY_AI_SECRET_KEY = 'unit-test-master-secret';
    resetMasterKeyCache();
  });

  afterAll(() => {
    process.env = { ...ORIGINAL_ENV };
    resetMasterKeyCache();
  });

  describe('encryptApiKey / decryptApiKey', () => {
    it('应能往返解出原文', () => {
      const plain = 'sk-1234567890abcdefghijklmn';
      const cipher = encryptApiKey(plain);
      expect(cipher).not.toEqual(plain);
      expect(cipher.startsWith('v1.')).toBe(true);
      expect(decryptApiKey(cipher)).toBe(plain);
    });

    it('密文中不应出现明文片段', () => {
      const plain = 'sk-super-secret-value-12345';
      const cipher = encryptApiKey(plain);
      // 逐段检查，避免 base64 恰好包含子串造成误判
      expect(cipher).not.toContain('sk-super');
      expect(cipher).not.toContain('secret-value');
      // 解码后再看一次，防止只是换了编码
      const decodedParts = cipher
        .split('.')
        .slice(1)
        .map((part) => Buffer.from(part, 'base64').toString('utf8'));
      expect(decodedParts.join('')).not.toContain('sk-super');
    });

    it('同一明文两次加密结果应不同（IV 随机）', () => {
      const plain = 'sk-same-plain-text';
      const first = encryptApiKey(plain);
      const second = encryptApiKey(plain);
      expect(first).not.toEqual(second);
      // 但都能解回原文
      expect(decryptApiKey(first)).toBe(plain);
      expect(decryptApiKey(second)).toBe(plain);
    });

    it('空字符串应返回空串', () => {
      expect(encryptApiKey('')).toBe('');
      expect(decryptApiKey('')).toBe('');
    });

    it('篡改密文应解密失败并返回空串', () => {
      const cipher = encryptApiKey('sk-tamper-me');
      const parts = cipher.split('.');
      // 改掉最后一个字节
      const dataBuf = Buffer.from(parts[3], 'base64');
      dataBuf[dataBuf.length - 1] = dataBuf[dataBuf.length - 1] ^ 0xff;
      const tampered = [parts[0], parts[1], parts[2], dataBuf.toString('base64')].join('.');
      expect(decryptApiKey(tampered)).toBe('');
    });

    it('篡改认证标签应解密失败', () => {
      const cipher = encryptApiKey('sk-tamper-tag');
      const parts = cipher.split('.');
      const tag = Buffer.from(parts[2], 'base64');
      tag[0] = tag[0] ^ 0x01;
      const tampered = [parts[0], parts[1], tag.toString('base64'), parts[3]].join('.');
      expect(decryptApiKey(tampered)).toBe('');
    });

    it('换主密钥后应解密失败而不是返回垃圾', () => {
      const cipher = encryptApiKey('sk-key-rotation');
      process.env.OPENSURVEY_AI_SECRET_KEY = 'a-different-master-secret';
      resetMasterKeyCache();
      expect(decryptApiKey(cipher)).toBe('');
    });

    it('格式不对的密文应返回空串', () => {
      expect(decryptApiKey('not-a-cipher')).toBe('');
      expect(decryptApiKey('v2.a.b.c')).toBe('');
      expect(decryptApiKey('v1.only.three')).toBe('');
    });
  });

  describe('maskApiKey', () => {
    it('长 Key 只露最后 4 位', () => {
      expect(maskApiKey('sk-1234567890abcdef')).toBe('********cdef');
    });

    it('短 Key 应全部打码', () => {
      expect(maskApiKey('abc')).toBe('***');
      expect(maskApiKey('abcdefg')).toBe('*******');
    });

    it('空值返回空串', () => {
      expect(maskApiKey('')).toBe('');
    });
  });

  describe('缺少主密钥', () => {
    it('未配置任何密钥时应抛错（不能静默用空串加密）', () => {
      delete process.env.OPENSURVEY_AI_SECRET_KEY;
      delete process.env.OPENSURVEY_JWT_SECRET;
      resetMasterKeyCache();
      expect(() => encryptApiKey('sk-any')).toThrow(/OPENSURVEY_AI_SECRET_KEY/);
    });
  });
});
