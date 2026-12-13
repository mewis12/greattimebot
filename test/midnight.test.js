'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const {setup,app,guild,settings,identity} = require('./fixtures/dashboard');
const { series } = require('../dashboard/overview');
const { modules, rules } = require('../dashboard/midnight');

test('Midnight groups UTC days and distinguishes unavailability from zero',()=>{
  assert.equal(series(null,0),null);
  const values=series([{created_at:-1},{created_at:0},{created_at:86400000},{created_at:30*86400000}],0);
  assert.deepEqual(values.slice(0,3),[1,1,0]);
  assert.equal(values.reduce((a,b)=>a+b),2);
});

test('Midnight renders real owner pages and saves the prefix with the existing form',async t=>{
  const cleanup=setup();
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close();cleanup()});
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  let cookie='';
  async function visit(path,body) {
    const response=await fetch(base+path,{redirect:'manual',headers:{cookie},method:body?'POST':'GET',body});
    const updated=response.headers.get('set-cookie');
    if(updated) cookie=updated.split(';')[0];
    return response;
  }
  const route='/dashboard/'+guild.id;
  assert.equal((await visit(route+'/overview')).headers.get('location'),'/login');
  assert.equal((await visit('/dashboard?choose=1')).headers.get('location'),'/login');
  assert.equal((await visit('/commands')).headers.get('location'),'/login');
  assert.equal((await visit('/bot')).headers.get('location'),'/login');
  assert.equal((await visit(route+'/general',new URLSearchParams({prefix:'!'}))).headers.get('location'),'/login');
  assert.match(await (await visit('/login')).text(),/href="\/auth\/discord"/);
  let oauth=await visit('/auth/discord');
  let state=new URL(oauth.headers.get('location')).searchParams.get('state');
  assert.ok(state);
  assert.equal((await visit('/auth/callback?code=example&state=incorrect')).status,400);
  identity.id='100000000000000004';
  assert.equal((await visit('/auth/callback?code=example&state='+encodeURIComponent(state))).status,403);
  assert.equal((await visit(route+'/overview')).headers.get('location'),'/login');
  identity.id=process.env.OWNER_DISCORD_ID;
  oauth=await visit('/auth/discord');
  state=new URL(oauth.headers.get('location')).searchParams.get('state');
  const callback=await visit('/auth/callback?code=example&state='+encodeURIComponent(state));
  assert.equal(callback.headers.get('location'),'/dashboard');
  assert.equal((await visit('/dashboard')).headers.get('location'),route+'/overview');
  assert.equal((await visit('/dashboard/100000000000000005/overview')).status,403);
  for(const path of ['/dashboard?choose=1','/commands?server='+guild.id,'/bot?server='+guild.id,route+'/overview']){
    const response=await visit(path);
    assert.equal(response.status,200,path);
    const html=await response.text();
    assert.match(html,/midnight\.js/);
    if(path.endsWith('overview'))assert.match(html,/data-series="/);
  }
  const html=await (await visit(route)).text();
  assert.equal(modules.length,18);
  for(const m of modules)assert.ok(html.includes('data-panel="'+m.key+'"'),m.key);
  for(const [key] of rules.flatMap(g=>g[1]))assert.ok(html.includes('name="p_'+key+'"'),key);
  const forms=html.match(/<form\b[^>]*>[\s\S]*?<\/form>/g);
  assert.ok(forms.length>=27);
  for(const form of forms)assert.equal(form.match(/name="_csrf"/g)?.length,1);
  const csrf=html.match(/name="_csrf" value="([^"]+)"/)[1];
  assert.equal((await visit(route+'/general',new URLSearchParams({prefix:'X'}))).status,403);
  assert.notEqual(settings.prefix,'X');
  const saved=await visit(route+'/general',new URLSearchParams({_csrf:csrf,prefix:'?'}));
  assert.equal(saved.headers.get('location'),route+'?saved=general#general');
  assert.equal(settings.prefix,'?');
  assert.equal((await visit('/logout',new URLSearchParams({_csrf:csrf}))).headers.get('location'),'/login');
});
