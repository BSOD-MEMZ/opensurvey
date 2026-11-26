/**
 * 排查：答卷里哪些"新字段"真的落库了。
 * 对比 respondentId / score / examDetail / optionOrder 的存在情况。
 */
import { MongoClient } from 'mongodb';

const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017';
const MONGO_DB = process.env.MONGO_DB || 'opensurvey';

const client = new MongoClient(MONGO_URL);
await client.connect();
const db = client.db(MONGO_DB);
// 答卷实际落在 surveySubmit 集合（实体名而非类名）
const col = db.collection(process.env.RESPONSE_COLLECTION || 'surveySubmit');

const total = await col.countDocuments({});
const fields = ['respondentId', 'score', 'examDetail', 'optionOrder', 'isInvalid'];
console.log('总答卷数:', total);
for (const field of fields) {
  const count = await col.countDocuments({ [field]: { $exists: true } });
  console.log(`  ${field}: ${count}`);
}

const last = await col.find({}).sort({ _id: -1 }).limit(1).toArray();
if (last.length) {
  console.log('\n最近一条答卷的字段:', Object.keys(last[0]).join(', '));
}
await client.close();
