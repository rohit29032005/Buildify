const assert=require('node:assert/strict'),test=require('node:test'),React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const {createLoader}=require('./helpers.cjs');

test('native linking requires a same-origin POST and an allowed provider',async()=>{
 const calls=[];
 const handler=createLoader({
  'next/server':{NextResponse:{json:Response.json,redirect:(url,status)=>new Response(null,{status,headers:{Location:String(url)}})}},
  '@/modules/auth/lib/start-account-link':{startAccountLink:async provider=>{calls.push(provider);return 'https://github.com/login/oauth/authorize?client_id=synthetic'}},
 })('app/api/account/link/[provider]/route.ts').POST;
 const invoke=(provider,origin)=>handler(new Request('https://buildify.test/api/account/link/'+provider,{method:'POST',headers:origin?{Origin:origin}:{}}),{params:Promise.resolve({provider})});
 assert.equal((await invoke('github','https://other.test')).status,403);
 assert.equal((await invoke('github',null)).status,403);
 assert.equal((await invoke('unknown','https://buildify.test')).status,400);
 assert.deepEqual(calls,[]);
 const response=await invoke('github','https://buildify.test');
 assert.equal(response.status,303);assert.equal(new URL(response.headers.get('location')).hostname,'github.com');assert.deepEqual(calls,['github']);
});

test('an OAuth-start failure returns to settings without exposing exception details',async()=>{
 const handler=createLoader({
  'next/server':{NextResponse:{json:Response.json,redirect:(url,status)=>new Response(null,{status,headers:{Location:String(url)}})}},
  '@/modules/auth/lib/start-account-link':{startAccountLink:async()=>{throw Error('SYNTHETIC-PRIVATE-PROVIDER-DETAIL')}},
 })('app/api/account/link/[provider]/route.ts').POST;
 const response=await handler(new Request('https://buildify.test/api/account/link/github',{method:'POST',headers:{Origin:'https://buildify.test'}}),{params:Promise.resolve({provider:'github'})});
 assert.equal(response.status,303);assert.equal(response.headers.get('location'),'https://buildify.test/settings?linkError=unavailable#connected-accounts');assert.doesNotMatch(await response.text(),/PRIVATE/);
});

test('starting a connection binds a fresh intent to the authenticated owner before returning an authorization URL',async()=>{
 let current={id:'alice',sessionVersion:2};const writes=[],calls=[];const key='synthetic-account-link-key-'.repeat(3);
 const load=createLoader({
  'next/headers':{cookies:async()=>({set:(...args)=>writes.push(args)})},
  '@/auth':{signIn:async(...args)=>{calls.push(args);return 'https://github.com/login/oauth/authorize?client_id=synthetic'}},
  '../actions':{currentUser:async()=>current},
 },{AUTH_SECRET:key,AUTH_URL:'https://buildify.test'});
 const start=load('modules/auth/lib/start-account-link.ts').startAccountLink;
 assert.equal(new URL(await start('github')).hostname,'github.com');
 assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['github',{redirect:false,redirectTo:'/settings?linked=github'}]]);
 const intent=load('lib/auth-link-intent.ts').verifyLinkIntent(writes[0][1],'github',key);
 assert.equal(intent.userId,'alice');assert.equal(intent.sessionVersion,2);assert.equal(writes[0][2].httpOnly,true);
 current=null;await assert.rejects(()=>start('github'),/sign in/);assert.equal(calls.length,1);
});

test('a failed or unexpected authorization redirect clears the pending intent',async()=>{
 for(const target of ['https://other.test/authorize','https://buildify.test/api/auth/error','http://github.com/authorize','https://user:password@github.com/authorize']){
  const writes=[];
  const start=createLoader({
   'next/headers':{cookies:async()=>({set:(...args)=>writes.push(args)})},
   '@/auth':{signIn:async()=>target},'../actions':{currentUser:async()=>({id:'alice'})},
  },{AUTH_SECRET:'synthetic-account-link-key-'.repeat(3),AUTH_URL:'https://buildify.test'})('modules/auth/lib/start-account-link.ts').startAccountLink;
  await assert.rejects(()=>start('github'),/could not be started/);assert.equal(writes.at(-1)[2].maxAge,0);
 }
});

test('a completed explicit link returns to settings while an ordinary sign-in continues issuing a session',async()=>{
 let options,rawIntent;const key='synthetic-account-link-key-'.repeat(3);
 const load=createLoader({
  'next-auth':{default:config=>{options=config;return {auth:async()=>({user:{id:'alice',sessionVersion:0}})}}},
  'next/headers':{cookies:async()=>({get:()=>rawIntent?{value:rawIntent}:undefined,set(){}})},
  './auth.config':{default:{callbacks:{},providers:[]}},'./modules/auth/lib/adapter':{authAdapter:{}},
  './modules/auth/lib/account-policy':{authorizeOAuthSignIn:async()=>true},'./modules/auth/data':{getUserById:async()=>({id:'alice'})},
 },{AUTH_SECRET:key});
 rawIntent=load('lib/auth-link-intent.ts').createLinkIntent('alice','github',key);
 load('auth.ts');
 assert.equal(await options.callbacks.signIn({user:{email:'alice@synthetic.invalid'},account:{provider:'github'}}),'/settings?linked=github');
 rawIntent=undefined;assert.equal(await options.callbacks.signIn({user:{email:'alice@synthetic.invalid'},account:{provider:'github'}}),true);
});

test('connection settings show saved provider status and submit an explicit native form',()=>{
 const h=React.createElement;
 const Component=createLoader({'@/components/ui/button':{Button:({children,...props})=>h('button',props,children)}})('modules/auth/components/connected-accounts.tsx').default;
 const html=renderToStaticMarkup(h(Component,{providers:['google'],linked:'github'}));
 assert.match(html,/Google/);assert.match(html,/Connected/);assert.match(html,/action="\/api\/account\/link\/github"/);assert.match(html,/method="post"/);assert.match(html,/Connect GitHub/);
 assert.doesNotMatch(html,/GitHub is connected/);
 const confirmed=renderToStaticMarkup(h(Component,{providers:['google','github'],linked:'github'}));assert.match(confirmed,/GitHub is connected/);assert.doesNotMatch(confirmed,/action="\/api\/account\/link\/github"/);
});

test('OAuth callbacks bypass middleware cookie refresh while unrelated auth-like paths stay protected',()=>{
 let runs=0;
 const middleware=createLoader({
  'next-auth':{default:()=>({auth:callback=>request=>{runs++;return callback(request)}})},
  'next/server':{NextResponse:{next:()=>null}},'./auth.config':{default:{}},
 })('middleware.ts').default;
 for(const path of ['/api/auth','/api/auth/callback/github','/api/auth/callback/google','/api/auth/session'])assert.equal(middleware({nextUrl:new URL('https://buildify.test'+path)}),null);
 assert.equal(runs,0);
 assert.equal(middleware({nextUrl:new URL('https://buildify.test/api/auth-unrelated')}).status,401);
 assert.equal(runs,1);
});
