import "dotenv/config";
import {pool} from "../lib/db";
import {getBoss,GENERATE_BATCH_QUEUE,RULE_BATCH_QUEUE,type BatchJob} from "../lib/queue";
import {fixtureMode} from "../lib/server/embedding";
import {configureOpenCode} from "./opencode";
import {reconcileJobs,runBatch} from "./run-batch";

async function main(){
 const tools=fixtureMode()?null:await configureOpenCode();
 const boss=await getBoss();
 for(const [queue,state] of [[GENERATE_BATCH_QUEUE,"generating"],[RULE_BATCH_QUEUE,"updating_rules"]] as const){
  for(let worker=0;worker<2;worker++) await boss.work<BatchJob>(queue,{batchSize:1,pollingIntervalSeconds:1},async jobs=>{
   for(const {id,data} of jobs){
    const job={...data,id};
    try {await runBatch(job,state);}
    catch(error){
     console.error("[worker] job failed",{jobId:id,batchId:data.batchId,epoch:data.epoch,stage:state,kind:error instanceof Error?error.name:"unknown"});
     throw new Error("Batch job failed");
    }
   }
  });
 }
 const reconcile=()=>reconcileJobs().catch(error=>console.error("[worker] reconcile failed",error.message));
 const pruning=setInterval(()=>void pool.query("delete from idempotency_keys where created_at<now()-interval '7 days'").catch(error=>console.error("[worker] prune failed",error.name)),3_600_000);
 const timer=setInterval(()=>void reconcile(),3000);
 await reconcile();
 async function shutdown(){
  clearInterval(timer);
  clearInterval(pruning);
  tools?.close();
  await boss.stop({graceful:true,wait:true,timeout:30_000});
  await pool.end();
 }
 process.once("SIGTERM",()=>void shutdown());
 process.once("SIGINT",()=>void shutdown());
 console.log("[worker] listening on generation and rule queues");
}
main().catch(error=>{console.error("[worker]",error.message);process.exit(1);});
