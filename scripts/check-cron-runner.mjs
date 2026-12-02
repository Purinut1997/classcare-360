import assert from 'node:assert/strict';
import {invokeScheduledCron} from './invoke-scheduled-cron.mjs';
const params={endpoint:'https://example.invalid',secret:'fixture-only',job:'morning_digest'};
await assert.rejects(()=>invokeScheduledCron({...params,secret:''}));
await assert.rejects(()=>invokeScheduledCron({...params,fetcher:async()=>({ok:true,status:200,json:async()=>({ok:true,digestsFailed:1})})}));
await assert.rejects(()=>invokeScheduledCron({...params,fetcher:async()=>({ok:false,status:403,json:async()=>({error:'not authorized'})})}));
assert.deepEqual(await invokeScheduledCron({...params,fetcher:async()=>({ok:true,status:200,json:async()=>({ok:true,digestsSent:2,digestsFailed:0})})}),{job:'morning_digest',sent:2,skipped:0,evaluated:0});
console.log('PASS: cron reports missing credentials, HTTP errors and failed provider deliveries; accepts successful summaries');
