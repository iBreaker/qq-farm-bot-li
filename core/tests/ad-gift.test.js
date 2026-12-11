const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const captured = require('./fixtures/ad-gift-1059-rejection.json');
// Compile the actual TS service in memory; do not overwrite shared dist files.
const source = ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/services/ad-gift.ts'),'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true,
});
assert.equal(source.diagnostics.length,0);

async function harness(options, body) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'farm-native-adgift-'));
    let calls = 0;
    const goods = {id:1059,isFree:true,price:{id:0,count:0},purchaseStatus:'ad_required',limit:{remaining:1},rewards:[{id:80001,count:5},{id:6011,count:2}]};
    if (options.mutate) options.mutate(goods);
    const bag = captured.before;
    const deps = {
        'node:fs': fs, 'node:path': path,
        '../config/runtime-paths': {ensureDataDir(){},getDataFile:file=>path.join(dir,file)},
        '../utils/utils': {getSystemDateKey:()=> '2026-12-11'},
        './commerce': {getMallCatalog:async()=>({goods:[{...goods,limit:{remaining:calls&&options.delivered?0:goods.limit.remaining}}]})},
        './warehouse': {getBag:async()=>{
            if (calls&&options.readbackFailure) throw new Error('unavailable');
            return Object.entries(calls&&options.delivered?{'80001':5,'6011':12}:bag).map(([id,count])=>({id:Number(id),count}));
        },getBagItems:items=>items},
        './mall': {purchaseMallGoods:async(id,count)=>{
            calls++; assert.equal(id,1059);assert.equal(count,1);
            if (options.reject) throw Object.assign(new Error('server rejected'),{code:1000020});
            return {success:true,goods_id:1059,reward_items:options.badReceipt?[]:goods.rewards};
        }},
    };
    const context = {module:{exports:{}},exports:{},require:name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},process:{env:{QQ_FARM_AD_GIFT_VALIDATION:options.enabled===false?'':'1',FARM_ACCOUNT_ID:options.account||'2'}}};
    vm.runInNewContext(source.outputText,context);
    try { await body(context.module.exports.validateAdGift,()=>calls,dir); }
    finally { fs.rmSync(dir,{recursive:true,force:true}); }
}

test('native entry disabled by default and denies account1 before all requests',async()=>{
    for (const opts of [{enabled:false},{account:'1'}]) await harness(opts,async(run,calls)=>{await assert.rejects(run,{code:opts.account?'AD_GIFT_ACCOUNT_DENIED':'AD_GIFT_VALIDATION_DISABLED'});assert.equal(calls(),0);});
});
test('changed quote/reward/remaining prevents purchase',async()=>{
    for (const mutate of [g=>g.price.count=1,g=>g.limit.remaining=0,g=>g.rewards[0].count=4,g=>g.isFree=false]) await harness({mutate},async(run,calls)=>{await assert.rejects(run,{code:'AD_GIFT_OFFER_CHANGED'});assert.equal(calls(),0);});
});
test('captured 1000020 denial remains failed with actual unchanged values, never retried',async()=>{
    await harness({reject:true},async(run,calls)=>{const r=await run();assert.equal(r.confirmed,captured.confirmed);assert.equal(r.errorCode,'1000020');assert.equal(r.after['6011'],captured.after['6011']);assert.equal(r.after['80001'],captured.after['80001']);assert.equal(r.remainingAfter,captured.remainingAfter);await assert.rejects(run,{code:'AD_GIFT_ALREADY_ATTEMPTED'});assert.equal(calls(),1);});
});
test('success reply without inventory delivery is rejected',async()=>{
    await harness({},async(run,calls)=>{const r=await run();assert.equal(r.confirmed,false);assert.equal(r.state,'not_confirmed');assert.equal(calls(),1);});
});
test('exact receipt, inventory deltas and changed quota confirm delivery',async()=>{
    await harness({delivered:true},async(run,calls)=>{const r=await run();assert.equal(r.confirmed,true);assert.equal(r.after['80001']-r.before['80001'],5);assert.equal(r.after['6011']-r.before['6011'],2);assert.equal(r.remainingAfter,0);assert.equal(calls(),1);});
});
test('malformed receipt or failed readback cannot confirm and cannot replay',async()=>{
    for (const opts of [{badReceipt:true},{readbackFailure:true}]) await harness(opts,async(run,calls)=>{assert.equal((await run()).confirmed,false);await assert.rejects(run,{code:'AD_GIFT_ALREADY_ATTEMPTED'});assert.equal(calls(),1);});
});
test('simultaneous attempts admit only one purchase',async()=>{
    await harness({},async(run,calls)=>{const r=await Promise.allSettled([run(),run()]);assert.equal(calls(),1);assert.equal(r.filter(x=>x.status==='rejected'&&x.reason.code==='AD_GIFT_ALREADY_ATTEMPTED').length,1);});
});
