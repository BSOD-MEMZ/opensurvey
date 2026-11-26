/**
 * 本地开发用：起一个内存 MongoDB 并常驻。
 *
 * 用途：在没有装 mongod 的机器上跑端到端验证。
 * 数据不落盘，进程退出即丢 —— 只适合测试。
 *
 * 用法：
 *   node scripts/dev-mongo.cjs            # 打印连接串，直到 Ctrl+C
 */
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
  const mongod = await MongoMemoryServer.create({
    instance: { port: 27017, dbName: 'opensurvey' },
  });
  const uri = mongod.getUri();
  console.log('MONGO_READY ' + uri);
  const stop = async () => {
    await mongod.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})();
