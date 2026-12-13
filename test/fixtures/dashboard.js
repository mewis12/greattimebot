'use strict';

// Isolated dashboard fixture. No Discord, Supabase or bot process is needed.
Object.assign(process.env, {
  NODE_ENV:'test', OWNER_DISCORD_ID:'100000000000000001', CLIENT_ID:'100000000000000002',
  CLIENT_SECRET:'fixture', OAUTH_REDIRECT_URI:'http://localhost/auth/callback',
  SESSION_SECRET:'test-only-midnight-session-settings', DISCORD_TOKEN:'fixture',
  SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_KEY:'fixture'
});
const db = require('../../shared/db');
const { app } = require('../../dashboard/server');
const guild = { id:'100000000000000003', name:'Север', owner:true };
const identity = {id:process.env.OWNER_DISCORD_ID};
const settings = db.defaultSettings();
for (const key of ['welcome','xp','tickets','backup','anticrash']) settings[key].enabled=true;
settings.anticrash.protect.memberRoleUpdate=false;
settings.counters.channels=[{id:'400',type:'members',template:'Участники'}];

function setup(){
  identity.id=process.env.OWNER_DISCORD_ID;
  const original = global.fetch;
  global.fetch = async (input,options) => {
    const url=new URL(input);
    if(url.hostname==='127.0.0.1')return original(input,options);
    if(url.hostname!=='discord.com')throw new Error('Unexpected request in test');
    if(url.pathname.endsWith('/oauth2/token'))return Response.json({access_token:'test-only'});
    if(url.pathname.endsWith('/users/@me/guilds'))return Response.json([guild]);
    if(url.pathname.endsWith('/users/@me'))return Response.json({id:identity.id,username:'Мевис'});
    if(url.pathname.endsWith('/guilds/'+guild.id))return Response.json({approximate_member_count:12902});
    throw new Error('Unexpected route in test');
  };
  db.getSettings=async()=>settings;
  db.updateSettings=async(id,change)=>{if(id===guild.id)Object.assign(settings,change)};
  db.listReactionRoles=async()=>[{id:1,emoji:'⭐',role_id:'3',message_id:'4'}];
  db.listCustomCommands=async()=>[{name:'правила',response:'Добро пожаловать!'}];
  db.listBackups=async()=>[{id:5,kind:'auto',created_at:Date.now()}];
  db.whitelistList=async()=>[{user_id:'12345'}];
  db.listGuildGiveaways=async()=>[{id:6,prize:'Подписка',winners:1,ends_at:Date.now()+3600000,channel_id:'123',message_id:'1'}];
  db.supabase.from=table=>{
    const rows=[17,24,19,29,25,32,28].flatMap((n,i)=>Array.from({length:table==='tickets'?i+1:n},(_,j)=>({
      created_at:Date.now()-i*86400000-j*1000,
      type:['memberRole','anticrash','roleCreate','channelUpdate'][j%4]
    })));
    return {
      select(){return this},eq(){return this},gte(){return this},order(){return this},limit(){return this},
      async abortSignal(){return {data:rows,count:rows.length}}
    };
  };
  return ()=>{global.fetch=original};
}
module.exports={setup,app,guild,settings,identity};
