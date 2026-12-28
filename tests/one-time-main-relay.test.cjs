const {test} = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../vercel-relay/api/one-time');

const requestId = '1af453dc-1f5f-4f7a-98e4-014eb29a56a1';
const valid = { mode: 'payment', amount: 20, requestId };
function response() {
  return { statusCode: 0, headers: {}, setHeader(name,value) {this.headers[name]=value;return this;},
    end(value) {this.body=JSON.parse(value);return this;} };
}
async function call(body, mockFetch, env = 'rk_test_fixture') {
  const oldFetch = global.fetch;
  const oldKey = process.env.STRIPE_RESTRICTED_KEY;
  if (env) process.env.STRIPE_RESTRICTED_KEY = env;
  else delete process.env.STRIPE_RESTRICTED_KEY;
  global.fetch = mockFetch;
  try { const res = response(); await handler({method:'POST',body}, res); return res; }
  finally {global.fetch=oldFetch; if(oldKey === undefined) delete process.env.STRIPE_RESTRICTED_KEY;
    else process.env.STRIPE_RESTRICTED_KEY=oldKey; }
}
test('one-time route uses configured restricted key and creates a payment, never a subscription', async()=>{
  const res = await call(valid,async(url,opts)=>{
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.equal(opts.headers.Authorization, 'Bearer rk_test_fixture');
    assert.equal(opts.headers['Idempotency-Key'], `gptlm-onetime-${requestId}`);
    const params=new URLSearchParams(opts.body);
    assert.equal(params.get('mode'),'payment');
    assert.equal(params.get('line_items[0][price_data][unit_amount]'),'2000');
    assert.equal(params.get('line_items[0][price_data][recurring]'),null);
    return {ok:true,json:async()=>({mode:'payment',url:'https://checkout.stripe.com/c/pay/cs_test_fixture'})};
  });
  assert.equal(res.statusCode,200);
  assert.equal(res.body.mode,'payment');
});
test('rejects invalid amounts, recurring requests, absent server key, and unsafe Stripe response', async()=>{
  for(const body of [{...valid,amount:0},{...valid,amount:1.5},{...valid,mode:'subscription'}, {...valid, requestId:'bad'}]) {
    const r=await call(body,()=>{throw new Error('must not fetch')});
    assert.equal(r.statusCode,400);
  }
  assert.equal((await call(valid,()=>{throw Error('must not fetch')},'')).statusCode,503);
  const bad=await call(valid,async()=>({ok:true,json:async()=>({mode:'subscription',url:'https://checkout.stripe.com/c/pay/bad'})}));
  assert.equal(bad.statusCode,502);
});
