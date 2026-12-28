const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const path = pathToFileURL(resolve('stripe-relay-addon/api/one-time.mjs')).href;
const validRequest = { amount: 20, requestId:'1af453dc-1f5f-4f7a-98e4-014eb29a56a1', mode:'payment' };
const load = () => import(path);
function response() {
  return {
    statusCode: 200, headers:{}, setHeader(k,v){this.headers[k]=v;return this;},
    status(code){this.statusCode=code;return this;}, json(body){this.body=body;return this;},
    end(){this.ended=true;return this;}
  };
}
async function call(req, fetchStub) {
  const oldFetch=global.fetch, oldSecret=process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
  global.fetch=fetchStub;
  try {
    const res=response();const {default:handler}=await load();
    await handler({method:'POST',body:req},res);return res;
  } finally {
    global.fetch=oldFetch;
    if(oldSecret===undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY=oldSecret;
  }
}
test('one-time endpoint creates Stripe payment-mode session with amount in cents', async()=>{
  let params;
  const r=await call(validRequest,async (_url,opts)=>{
    params=new URLSearchParams(opts.body);
    assert.match(opts.headers.Authorization,/^Bearer sk_test_fixture_only$/);
    assert.equal(opts.headers['Idempotency-Key'],`gptlm-onetime-${validRequest.requestId}`);
    return {ok:true,json:async()=>({mode:'payment',url:'https://checkout.stripe.com/c/pay/cs_test_fixture'})};
  });
  assert.equal(r.statusCode,200);assert.equal(r.body.mode,'payment');
  assert.equal(params.get('mode'),'payment');
  assert.equal(params.get('line_items[0][price_data][unit_amount]'),'2000');
  assert.equal(params.get('line_items[0][price_data][currency]'),'usd');
  assert.equal(params.get('line_items[0][price_data][recurring]'),null);
});
test('one-time endpoint rejects invalid amount or subscription request before Stripe',async()=>{
  for(const req of [{...validRequest,amount:0},{...validRequest,amount:1001},{...validRequest,amount:10.5},{...validRequest,mode:'subscription'}]){
    const r=await call(req,()=>{throw Error('must not call Stripe')});
    assert.equal(r.statusCode,400);
  }
});
test('one-time endpoint rejects upstream subscription or unsafe redirect',async()=>{
  for(const session of [{mode:'subscription',url:'https://checkout.stripe.com/c/pay/bad'},{mode:'payment',url:'https://checkout.stripe.com.evil.example/pay'}]){
    const r=await call(validRequest,async()=>({ok:true,json:async()=>session}));
    assert.equal(r.statusCode,502);
  }
});
