/**
 * 把某个已注册账号提升为管理员（或撤销）。
 *
 * 为什么要有这个脚本：管理员面板本身需要管理员才能进，
 * 而 `OPENSURVEY_ADMIN_USERNAMES` 只在启动时对**已存在**的账号生效。
 * 服务器上常见的顺序是「先部署 → 再注册 → 想进后台」，这时候改环境变量要重启，
 * 用这个脚本直接改库更快，也不用把管理员名单长期写进环境变量。
 *
 * 用法（在 server/ 目录下）：
 *   npm run grant-admin -- alice           # 提升
 *   npm run grant-admin -- alice --revoke  # 撤销
 *
 * 环境变量：
 *   NODE_ENV   决定加载 `.env.<NODE_ENV>`（默认 development）
 *   MONGO_URL  可选，覆盖 .env 里的 OPENSURVEY_MONGO_URL
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const candidates = [`.env.${nodeEnv}`, '.env'];
  for (const name of candidates) {
    const file = join(serverRoot, name);
    if (existsSync(file)) {
      dotenv.config({ path: file });
      return file;
    }
  }
  return null;
}

function usage() {
  console.error('用法：npm run grant-admin -- <username> [--revoke]');
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  const revoke = args.includes('--revoke');
  const username = args.find((arg) => !arg.startsWith('--'));
  if (!username) {
    usage();
  }

  const envFile = loadEnv();
  const mongoUrl = process.env.MONGO_URL || process.env.OPENSURVEY_MONGO_URL;
  if (!mongoUrl) {
    console.error('没有找到 OPENSURVEY_MONGO_URL（.env / 环境变量）');
    process.exit(1);
  }
  const dbName = process.env.OPENSURVEY_MONGO_DB_NAME || undefined;

  console.log(`env       : ${envFile || '(未加载 .env，使用已有环境变量)'}`);
  console.log(`mongo     : ${String(mongoUrl).replace(/\/\/[^@]*@/, '//***@')}`);
  console.log(`username  : ${username}`);
  console.log(`action    : ${revoke ? '撤销管理员' : '提升为管理员'}`);

  const client = new MongoClient(mongoUrl);
  try {
    await client.connect();
    const db = dbName ? client.db(dbName) : client.db();
    const result = await db.collection('user').updateOne(
      { username },
      {
        $set: {
          role: revoke ? 'user' : 'admin',
          // 提升时顺带解停用：被停用的账号不给角色也没法登录
          ...(revoke ? {} : { disabled: false }),
        },
      },
    );

    if (result.matchedCount === 0) {
      console.error(`✘ 找不到用户 ${username}。先让这个人注册，再重新执行。`);
      process.exitCode = 1;
      return;
    }
    console.log(
      revoke
        ? `✔ 已撤销 ${username} 的管理员权限`
        : `✔ ${username} 现在是管理员，重新登录后即可进入 /management/admin`,
    );

    if (revoke) {
      const remaining = await db
        .collection('user')
        .countDocuments({ role: 'admin', disabled: { $ne: true } });
      if (remaining === 0) {
        console.warn(
          '⚠ 现在系统里已经没有可用管理员了。再执行一次不带 --revoke 的命令即可恢复。',
        );
      }
    }
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error('执行失败：', error);
  process.exit(1);
});
