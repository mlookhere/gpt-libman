const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const c=fs.readFileSync('src/content.ts','utf8');
const b=fs.readFileSync('src/background.ts','utf8');
const s=fs.readFileSync('src/support.ts','utf8');
test('support view has independent one-time/monthly modes and preserves opt-out',()=>{
  assert.match(c,/data-support-mode="monthly"/);
  assert.match(c,/data-support-mode="one_time"/);
  assert.match(c,/state\.supportMode === "one_time"/);
  assert.match(c,/mode: state\.supportMode === "one_time" \? "one_time" : "monthly"/);
  assert.match(c,/id="gptlm-support-optout"/);
  assert.match(c,/data-support-crypto/);
});
test('monthly fixed links and custom relay remain unchanged; one-time uses distinct endpoint',()=>{
  assert.match(b,/if \(mode === "one_time"\)/);
  assert.match(b,/customCheckoutInFlight = createCustomSupportCheckout\(customAmount\)/);
  assert.match(b,/SUPPORT_CONFIG\.stripe\.links\[plan as SupportFixedAmount\]/);
  assert.match(b,/fetch\(SUPPORT_CONFIG\.stripe\.oneTimeEndpoint/);
  assert.match(s,/\/api\/one-time/);
  assert.match(b,/result\?\.mode !== "payment"/);
});
