const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('dist/background.js', 'utf8');
function setup(fetchResponse) {
  const opened=[];const posted=[];
  let listener;
  const chrome = {
    i18n:{ getMessage:(key)=>key },
    tabs:{create:async({url})=>{ opened.push(url);return {}; }},
    runtime:{
      onInstalled:{addListener:()=>{}},
      onMessage:{addListener:(fn)=>{listener=fn;}}
    },
    action:{onClicked:{addListener:()=>{}}},
    storage:{local:{get:async()=>({}),set:async()=>{}}}
  };
  vm.runInNewContext(source, {chrome,crypto:{randomUUID:()=> 'bf7ebcf8-4c1c-4140-b4a7-82b4e77a8cca'},fetch:async (...args)=>{
    posted.push(args);return fetchResponse(...args);
  },URL,console, indexedDB:{}});
  const call = msg=>new Promise(resolve=>listener({type:'gptlm:open-support-checkout',...msg},{},resolve));
  return {opened,posted,call};
}
test('monthly fixed still uses the existing Stripe hosted link without backend fetch',async()=>{
  const app=setup(()=>{throw Error('no remote request expected')});
  const r=await app.call({amount:'10',mode:'monthly'});
  assert.equal(r.ok,true);assert.match(app.opened[0],/^https:\/\/buy\.stripe\.com\//);
  assert.equal(app.posted.length,0);
});
test('one-time fixed amount requires confirmed payment-mode Stripe Checkout',async()=>{
  const app=setup(async()=>({ok:true,json:async()=>({mode:'payment',url:'https://checkout.stripe.com/c/pay/cs_test_123'})}));
  const r=await app.call({amount:'20',mode:'one_time'});
  assert.equal(r.ok,true);
  assert.equal(app.opened[0],'https://checkout.stripe.com/c/pay/cs_test_123');
  assert.match(app.posted[0][0],/\/api\/one-time$/);
  const body=JSON.parse(app.posted[0][1].body);
  assert.equal(body.mode,'payment');assert.equal(body.amount,20);
});
test('one-time custom amount uses payment mode; invalid amounts never fetch',async()=>{
  const app=setup(async()=>({ok:true,json:async()=>({mode:'payment',url:'https://checkout.stripe.com/c/pay/cs_test_123'})}));
  const invalid=await app.call({amount:'custom',customAmount:1001,mode:'one_time'});
  assert.equal(invalid.ok,false);assert.equal(app.posted.length,0);
  const valid=await app.call({amount:'custom',customAmount:45,mode:'one_time'});
  assert.equal(valid.ok,true);assert.equal(JSON.parse(app.posted[0][1].body).amount,45);
});
test('legacy or malicious responses never launch a one-time payment',async()=>{
  for(const answer of [
    {mode:'subscription',url:'https://checkout.stripe.com/c/pay/recurring'},
    {url:'https://checkout.stripe.com/c/pay/missing-mode'},
    {mode:'payment',url:'https://checkout.stripe.com.evil.invalid/path'},
    {mode:'payment',url:'http://checkout.stripe.com/path'}
  ]) {
    const app=setup(async()=>({ok:true,json:async()=>answer}));
    const r=await app.call({amount:'5',mode:'one_time'});
    assert.equal(r.ok,false);assert.equal(app.opened.length,0);
  }
});
test('monthly custom amount retains legacy custom checkout JSON contract',async()=>{
  const app=setup(async()=>({ok:true,json:async()=>({url:'https://checkout.stripe.com/c/pay/monthly-fixture'})}));
  const r=await app.call({amount:'custom',customAmount:25,mode:'monthly'});
  assert.equal(r.ok,true);assert.match(app.posted[0][0],/\/api\/checkout$/);
  const body=JSON.parse(app.posted[0][1].body);
  assert.deepEqual(Object.keys(body).sort(),['amount','requestId']);
  assert.equal(body.amount,25);
});
