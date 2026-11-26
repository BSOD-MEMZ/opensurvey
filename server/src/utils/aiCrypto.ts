/**
 * API Key 的加密存储。
 *
 * 设计取舍（这些是安全上的硬要求，不能图省事）：
 *
 *  1. **绝不明文落库**。用户填的是第三方服务的 Key，泄露等于替用户丢钱。
 *  2. 用 AES-256-GCM 而不是 AES-CBC —— GCM 自带完整性校验，
 *     密文被篡改会直接解密失败，不会悄悄返回一段垃圾。
 *  3. **绝不在任何接口里回传明文**。前端只能拿到 last4 掩码，
 *     以及「是否已配置」这个布尔值。
 *  4. 主密钥来自环境变量 `OPENSURVEY_AI_SECRET_KEY`；没配就退回用 JWT secret
 *     派生，并打一条警告 —— 能跑起来，但部署方必须自己配。
 *  5. scrypt 派生而不是直接用原始字符串，避免弱口令直接当 256 位密钥。
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'crypto';
import { Logger } from 'src/logger';

const ALGORITHM = 'aes-256-gcm';
/** 12 字节是 GCM 的标准 IV 长度 */
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
/** scrypt 的固定盐：主密钥只用于本地派生，不需要随机盐落库 */
const KDF_SALT = 'opensurvey-ai-key-v1';

let cachedKey: Buffer | null = null;

/**
 * 取 32 字节主密钥。
 * 缓存起来 —— scrypt 是故意设计成慢的，每次调用都算一遍会明显拖慢接口。
 */
function getMasterKey(logger?: Logger): Buffer {
  if (cachedKey) {
    return cachedKey;
  }
  const dedicated = process.env.OPENSURVEY_AI_SECRET_KEY;
  const fallback = process.env.OPENSURVEY_JWT_SECRET;
  const secret = dedicated || fallback || '';

  if (!secret) {
    throw new Error(
      '缺少 AI 密钥加密主密钥：请在环境变量中配置 OPENSURVEY_AI_SECRET_KEY',
    );
  }
  if (!dedicated) {
    logger?.info?.(
      '未配置 OPENSURVEY_AI_SECRET_KEY，正在用 JWT secret 派生 AI Key 加密密钥。' +
        '生产环境请配置独立主密钥：泄露 JWT secret 会连带暴露所有用户的 AI Key。',
    );
  }
  cachedKey = scryptSync(secret, KDF_SALT, 32);
  return cachedKey;
}

/** 仅供测试使用：清掉缓存，让下次调用重新读环境变量 */
export function resetMasterKeyCache() {
  cachedKey = null;
}

/**
 * 加密。
 * 输出格式：`v1.<iv-b64>.<tag-b64>.<cipher-b64>`
 * 带版本前缀是为了以后换算法时能识别旧数据。
 */
export function encryptApiKey(plain: string, logger?: Logger): string {
  if (!plain) {
    return '';
  }
  const key = getMasterKey(logger);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join('.');
}

/**
 * 解密。任何异常都返回空串 ——
 * 主密钥换了、密文被改过，都不该让接口 500，而是按「未配置」处理。
 */
export function decryptApiKey(cipherText: string, logger?: Logger): string {
  if (!cipherText) {
    return '';
  }
  try {
    const parts = cipherText.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      return '';
    }
    const [, ivB64, tagB64, dataB64] = parts;
    const key = getMasterKey(logger);
    const decipher = createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch (error) {
    logger?.info?.(`AI Key 解密失败（主密钥可能已更换）：${error?.message}`);
    return '';
  }
}

/**
 * 掩码：只回传尾部 4 位。
 * 不足 8 位的 Key 一律显示全星号 —— 短 Key 露 4 位等于露一半。
 */
export function maskApiKey(plain: string): string {
  if (!plain) {
    return '';
  }
  if (plain.length < 8) {
    return '*'.repeat(plain.length);
  }
  return `${'*'.repeat(Math.min(8, plain.length - 4))}${plain.slice(-4)}`;
}

/** 常量时间比较，用于可选的口令校验（避免计时侧信道） */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a || '', 'utf8');
  const bufB = Buffer.from(b || '', 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
