const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const modules=fs.readFileSync(require.resolve('../focus-modules.js'),'utf8');
test('No password fields participate in native form serialization',()=>{
  assert.match(html,/Content-Security-Policy" content="form-action 'none'"/);
  const fields=(html+modules).match(/<input\b[^>]*type="password"[^>]*>/g);
  assert.ok(fields.length>=6);
  for(const field of fields)assert.doesNotMatch(field,/\bname\s*=/);
});
test('Block unhandled form navigation and clean leaked form parameters before loading resources',()=>{
  const script=html.match(/<script id="formSafety">([\s\S]*?)<\/script>/)[1];
  assert.ok(html.indexOf(script)<html.indexOf('<link'));
  for(const query of ['?password=demo','?username=x&password=demo&notes=x','?pw=x','?%70assword=x','?code=ok']){
    const location={href:'https://example.org/focus/'+query+'#section'};
    let prevented=false;
    const history={replaceState(_,title,url){location.href=url}};
    const doc={addEventListener(type,fn,capture){assert.equal(type,'submit');assert.ok(capture);fn({preventDefault(){prevented=true}})}};
    new Function('document','window','location','history',script)(doc,{addEventListener(){}},location,history);
    assert.ok(prevented);
    assert.equal(location.href,'https://example.org/focus/'+(query==='?code=ok'?query:'')+'#section');
  }
});
