'use strict';
// Run with docker exec against the existing bot container. No image build, no
// arbitrary RPCs. An explicit test can exercise the existing client
// ReportAd field with the server-issued token; this is not proof of video playback.
// Credentials arrive only over stdin.
const fs = require('node:fs');
const output = process.stdout.write.bind(process.stdout);
process.stdout.write = (_x, enc, cb) => { if(typeof enc==='function')enc();if(typeof cb==='function')cb();return true; };
console.log = console.warn = console.error = () => {};
let input='';process.stdin.on('data',x=>input+=x);
process.stdin.on('end',async()=>{
  let network, stopped=false, journal, temporary;
  const result={accountId:'2',purchaseSent:false,reportAdSent:false,requestAdSent:false};
  const credential=JSON.parse(input);input='';
  const fullFlow=credential.testFullFlow===true;
  const reportTest=fullFlow||credential.testClientReport===true;
  const purchaseAfterReport=credential.purchaseAfterReport===true;
  if(reportTest&&purchaseAfterReport)throw new Error('CONFLICTING_TEST_MODES');
  const api=async(path,body)=>{
    const response=await fetch('http://127.0.0.1:3007'+path,{method:body===undefined?'GET':'POST',headers:{'x-admin-token':credential.token,'x-account-id':'2','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
    const data=await response.json();if(!response.ok||!data.ok)throw new Error('ADMIN_API_UNCONFIRMED');return data.data;
  };
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const safeCode=e=>{const code=String(e.code||String(e.message||'').match(/code=(\d+)/)?.[1]||e.message||'UNCONFIRMED');return /^[A-Z_0-9]{1,80}$/.test(code)?code:'UNCONFIRMED';};
  try {
    // Historical probes used an incorrect IAA schema. Retain their source and
    // evidence for audit, but never let this old entry replay live requests.
    throw new Error('LEGACY_IAA_SCHEMA_DISABLED');
    const status=await api('/api/status');
    if(status.accountId!=='2'||status.accountName!=='0x7c00'||!status.connection?.connected)throw new Error('ACCOUNT2_IDENTITY_OFFLINE');
    temporary=fs.mkdtempSync('/tmp/farm-ad-context-');
    process.env.FARM_ACCOUNT_ID='2';process.env.FARM_DATA_DIR=temporary;
    const root='/app/core/dist/';
    require(root+'config/config').updateRuntimeConfig({platform:'wx'});
    require(root+'config/gameConfig').loadConfigs();await require(root+'utils/proto').loadProto();
    network=require(root+'utils/network');
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
    if(purchaseAfterReport){
      const prior=JSON.parse(fs.readFileSync('/app/core/data/ad-gift-client-report-validation-2-'+day+'.json','utf8'));
      if(prior.reportSuccess!==true||prior.adId!==10003||prior.remainingAfter!==1)throw new Error('PRIOR_REPORT_NOT_CONFIRMED');
    }
    journal='/app/core/data/ad-gift-'+(fullFlow?'full-flow':purchaseAfterReport?'purchase-after-report':reportTest?'client-report':'context')+'-validation-2-'+day+'.json';
    const fd=fs.openSync(journal,'wx',0o600);
    try{fs.writeFileSync(fd,JSON.stringify({state:'reserved',...result}));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    stopped=true;await api('/api/accounts/2/stop',{});await delay(1500);
    if((await api('/api/status')).connection?.connected)throw new Error('ACCOUNT2_NOT_STOPPED');
    const fresh=await api('/api/accounts/2/refresh-code',{});
    if(!fresh.ok||fresh.accountId!=='2'||!fresh.code)throw new Error('FRESH_CODE_UNCONFIRMED');
    await Promise.race([
      new Promise((resolve,reject)=>{network.networkEvents.once('disconnected',()=>reject(new Error('LOGIN_DISCONNECTED')));network.connect(fresh.code,resolve);}),
      delay(35000).then(()=>{throw new Error('LOGIN_TIMEOUT');}),
    ]);
    fresh.code='';
    const user=network.getUserState();if(user.name.toLowerCase()!=='0x7c00'||user.level!==status.status.level)throw new Error('GAME_IDENTITY_MISMATCH');
    const mall=require(root+'services/mall');
    const goods=(await mall.getMallGoodsList(1)).find(g=>Number(g.goods_id)===1059);
    if(!goods?.ad_only||!goods.is_free||Number(goods.price?.count)!==0||Number(goods.price?.id)!==0||Number(goods.ad_id)<=0)throw new Error('AD_GIFT_OFFER_CHANGED');
    result.adId=Number(goods.ad_id);
    result.remainingBefore=Number(goods.purchase_limit.limit_count)-Number(goods.purchase_limit.bought_count);
    if(result.remainingBefore!==1)throw new Error('AD_GIFT_NOT_AVAILABLE');
    const warehouse=require(root+'services/warehouse');
    const readBag=async()=>{const totals={'80001':0,'6011':0};for(const item of warehouse.getBagItems(await warehouse.getBag({fresh:true})))if(Object.hasOwn(totals,String(item.id)))totals[String(item.id)]+=Number(item.count);return totals;};
    result.before=await readBag();
    if((purchaseAfterReport||fullFlow)&&goods.reward_items.map(r=>`${Number(r.id)}:${Number(r.count)}`).sort().join('|')!=='6011:2|80001:5')throw new Error('AD_GIFT_REWARDS_CHANGED');
    if(purchaseAfterReport){
      if(goods.reward_items.map(r=>`${Number(r.id)}:${Number(r.count)}`).sort().join('|')!=='6011:2|80001:5')throw new Error('AD_GIFT_REWARDS_CHANGED');
      result.purchaseSent=true;
      try{
        const receipt=await mall.purchaseMallGoods(1059,1);
        result.purchaseSuccess=receipt.success===true&&Number(receipt.goods_id)===1059;
        result.state='purchase_after_report_received';
      }catch(error){result.state='purchase_after_report_rejected';result.errorCode=safeCode(error);}
    }else{
    const {types}=require(root+'utils/proto');
    const payload=types.RequestAdRequest.encode(types.RequestAdRequest.create({ad_unit_id:goods.ad_id,scene:0})).finish();
    result.requestAdSent=true;
    try {
      const response=await network.sendMsgAsync('gamepb.iaapb.IaaService','RequestAd',payload);
      const reply=types.RequestAdReply.decode(response.body);
      result.tokenPresent=Boolean(reply.token);result.adUnitPresent=Boolean(reply.ad_unit);
      result.extraLength=String(reply.extra||'').length;
      try{const extra=JSON.parse(reply.extra);result.extraKeys=extra&&typeof extra==='object'?Object.keys(extra):[];}catch{result.extraJson=false;}
      result.state='ad_context_received';
      if(reportTest){
        result.reportAdSent=true;result.clientReportResult=1;
        const report=types.ReportAdRequest.encode(types.ReportAdRequest.create({token:reply.token,result:1})).finish();
        const response=await network.sendMsgAsync('gamepb.iaapb.IaaService','ReportAd',report);
        result.reportSuccess=types.ReportAdReply.decode(response.body).success===true;
        result.state='client_report_received';
        if(fullFlow&&result.reportSuccess){
          result.purchaseSent=true;
          try{
            const receipt=await mall.purchaseMallGoods(1059,1);
            result.purchaseSuccess=receipt.success===true&&Number(receipt.goods_id)===1059;
            result.state='full_flow_purchase_received';
          }catch(error){result.state='full_flow_purchase_rejected';result.errorCode=safeCode(error);}
        }
      }
    } catch(error) {result.state=result.reportAdSent?'client_report_rejected':'ad_context_rejected';result.errorCode=safeCode(error);}
    }
    const after=(await mall.getMallGoodsList(1)).find(g=>Number(g.goods_id)===1059);
    result.remainingAfter=Number(after.purchase_limit.limit_count)-Number(after.purchase_limit.bought_count);
    result.after=await readBag();
    result.rewardConfirmed=result.remainingAfter===0&&result.after['80001']-result.before['80001']===5&&result.after['6011']-result.before['6011']===2;
  }catch(error){result.state='failed';result.errorCode=safeCode(error);}
  finally{
    try{network?.cleanup();}catch{}
    if(stopped){
      try{
        await delay(300);const fresh=await api('/api/accounts/2/refresh-code',{});
        if(!fresh.ok||!fresh.code)throw new Error('RECOVERY_CODE_UNCONFIRMED');
        await api('/api/accounts/2/start',{});
        for(let i=0;i<12;i++){await delay(2000);if((await api('/api/status')).connection?.connected){result.account2Restored=true;break;}}
      }catch{result.account2Restored=false;}
    }
    if(journal&&result.errorCode!=='EEXIST')fs.writeFileSync(journal,JSON.stringify(result)+'\n',{mode:0o600});
    if(temporary)fs.rmSync(temporary,{recursive:true,force:true});
    output(JSON.stringify(result)+'\n',()=>process.exit(result.account2Restored&&(reportTest||purchaseAfterReport?result.rewardConfirmed:result.state==='ad_context_received')?0:1));
  }
});
