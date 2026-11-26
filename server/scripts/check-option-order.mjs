/**
 * 验证「选项随机」的展示顺序真的落库了。
 *
 * 只做一件事：查最近带 optionOrder 的答卷并打印出来。
 * 配合 scripts/smoke-p0p1.mjs 使用（先跑那个造数据，或手工在页面上提交一份）。
 */
import { MongoClient } from 'mongodb';

const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017';
const MONGO_DB = process.env.MONGO_DB || 'opensurvey';

const client = new MongoClient(MONGO_URL);
await client.connect();
const db = client.db(MONGO_DB);

const docs = await db
  .collection(process.env.RESPONSE_COLLECTION || 'surveySubmit')
  .find({ optionOrder: { $exists: true } })
  .sort({ _id: -1 })
  .limit(5)
  .toArray();

console.log(`带 optionOrder 的答卷：最近 ${docs.length} 条`);
for (const doc of docs) {
  console.log(' -', String(doc._id), JSON.stringify(doc.optionOrder));
}

const total = await db
  .collection(process.env.RESPONSE_COLLECTION || 'surveySubmit')
  .countDocuments({ optionOrder: { $exists: true } });
console.log(`累计 ${total} 条`);

await client.close();
process.exit(docs.length > 0 ? 0 : 1);
