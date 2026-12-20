const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const {withLocalMongo,availablePort}=require('./lib/phase6-local-mongo.cjs');
const {sourceFingerprint}=require('./lib/release-evidence.cjs');
const root=path.resolve(__dirname,'..'),secret='oauth-callback-synthetic-test-secret-never-production';
let checks=0;const check=(value,label)=>{assert.ok(value,label);checks++;console.log('PASS '+label)};
class Jar{
 constructor(){this.values=new Map()}
 absorb(response){for(const raw of response.headers.getSetCookie()){
  const [pair,...options]=raw.split(';'),offset=pair.indexOf('='),name=pair.slice(0,offset),value=pair.slice(offset+1);
  const scope=options.find(x=>x.trim().toLowerCase().startsWith('path='))?.trim().slice(5)||'/';
  const key=name+';'+scope;if(options.some(x=>x.trim().toLowerCase()==='max-age=0'))this.values.delete(key);else this.values.set(key,{name,value,path:scope});
 }}
 header(route){const pathname=new URL(route,'http://127.0.0.1').pathname;return [...this.values.values()].filter(c=>pathname===c.path||c.path==='/'||pathname.startsWith(c.path+'/')).map(c=>c.name+'='+c.value).join('; ')}
}
(async()=>{
 if(process.argv.length!==2)throw Error('Use auth-oauth-smoke.cjs without arguments; no database URL is accepted');
 const fingerprint=await sourceFingerprint(root);
 const manifest=JSON.parse(await fs.readFile(path.join(root,'.next/server/server-reference-manifest.json'),'utf8'));
 const actions=new Map(Object.entries(manifest.node).map(([id,meta])=>[meta.exportedName,id]));
 await withLocalMongo(async({db,uri})=>{
  await db.user.create({data:{id:'alice',email:'alice@synthetic.invalid',name:'Synthetic Owner',accounts:{create:{provider:'google',providerAccountId:'synthetic-google-alice',type:'oidc'}}}});
  // NextRequest canonicalizes loopback IPs to localhost. Keep the issuer,
  // callback destination and cookie origin identical throughout the test.
  const port=await availablePort(),origin='http://localhost:'+port;
  const systemEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)));
  const child=spawn(process.execPath,['--require',path.join(root,'tests/fixtures/oauth-provider.cjs'),path.join(root,'node_modules/next/dist/bin/next'),'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...systemEnv,PATH:path.dirname(process.execPath)+path.delimiter+(process.env.PATH??''),NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',BUILDIFY_SYNTHETIC_OAUTH:'1',DATABASE_URL:uri,AUTH_SECRET:secret,NEXTAUTH_SECRET:secret,AUTH_URL:origin,NEXTAUTH_URL:origin,AUTH_GITHUB_ID:'synthetic-github-id',AUTH_GITHUB_SECRET:'synthetic-github-secret',AUTH_GOOGLE_ID:'synthetic-google-id',AUTH_GOOGLE_SECRET:'synthetic-google-secret',AI_GENERATION_ENABLED:'false',NVIDIA_API_KEY:'',NVIDIA_MODEL:'',CEREBRAS_API_KEY:'',GROQ_API_KEY:''}});
  let logs='';for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{logs=(logs+data).slice(-10000)});
  const request=async(route,jar,options={})=>{const response=await fetch(origin+route,{redirect:'manual',signal:AbortSignal.timeout(20000),...options,headers:{Cookie:jar.header(route),...options.headers}});jar.absorb(response);return response};
  async function startOAuth(name,jar,route){
   const native=name==='nativeGitHubLink';const action=actions.get(name);assert.ok(native||action,'compiled action '+name);
   const response=await request(native?'/api/account/link/github':route,jar,{method:'POST',headers:native?{Origin:origin}:{'Next-Action':action,'Content-Type':'text/plain;charset=UTF-8',Origin:origin},body:native?'':'[]'});
   const body=await response.text();assert.ok(!/^[\da-f]+:E/m.test(body),'server action must not fail');
   const redirect=response.headers.get('x-action-redirect')?.split(';')[0]??response.headers.get('location');assert.ok(redirect,'OAuth redirect is present');
   const url=new URL(redirect),google=name==='recoverWithGoogle';
   assert.equal(url.hostname,google?'accounts.google.com':'github.com');
   assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/auth/callback/'+(google?'google':'github'));
   if(google)assert.equal(url.searchParams.get('prompt'),'select_account');
   return url;
  }
  async function finishOAuth(url,jar,code,expectedPath='/dashboard',expectedQuery='',expectedHash=''){
   const callback=new URL(url.searchParams.get('redirect_uri'));callback.searchParams.set('code',code);if(url.searchParams.has('state'))callback.searchParams.set('state',url.searchParams.get('state'));
   const response=await request(callback.pathname+callback.search,jar);await response.body?.cancel();
   const target=new URL(response.headers.get('location')||'/',origin);console.log('Callback result '+response.status+' '+target.pathname+' '+target.search);
   assert.equal(target.origin,origin);assert.equal(target.pathname,expectedPath);assert.equal(target.search,expectedQuery);assert.equal(target.hash,expectedHash);
  }
  try{
   let ready=false;for(let attempt=0;attempt<150;attempt++){try{if((await request('/api/health/live',new Jar())).status===200){ready=true;break}}catch{}await delay(100)}assert.ok(ready,'local application starts');
   const jar=new Jar(),collision='?error=OAuthAccountNotLinked&provider=github';
   for(const route of ['/auth/sign-in','/auth/sign-up']){
    await finishOAuth(await startOAuth('handleGithubSignIn',jar,route),jar,'synthetic-return','/auth/sign-in',collision);
    check(await db.account.count({where:{provider:'github'}})===0&&await db.user.count()===1,route+' does not create a duplicate or silently link matching emails');
   }
   const recovery=await request('/auth/sign-in'+collision,jar),recoveryHtml=(await recovery.text()).replace(/<!--.*?-->/g,'');
   check(recovery.status===200&&recoveryHtml.includes('Continue with Google')&&!recoveryHtml.includes('Sign in with github'),'recovery replaces the repeated GitHub action with Google verification');
   await finishOAuth(await startOAuth('recoverWithGoogle',jar,'/auth/sign-in'+collision),jar,'synthetic-google-unknown','/auth/sign-in',collision+'&retry=1');
   check(await db.user.count()===1&&await (await request('/api/auth/session',jar)).json()===null,'choosing an unregistered Google identity cannot create an account or session during recovery');
   await finishOAuth(await startOAuth('recoverWithGoogle',jar,'/auth/sign-in'+collision),jar,'synthetic-google-alice','/settings','?connect=github','#connected-accounts');
   const guided=await request('/settings?connect=github',jar),guidedHtml=(await guided.text()).replace(/<!--.*?-->/g,'');
   check(guided.status===200&&guidedHtml.includes('Connect GitHub')&&guidedHtml.includes('action="/api/account/link/github"')&&await db.account.count()===1,'Google recovery opens settings and still requires an explicit connection');
   const dashboard=await request('/dashboard',jar);await dashboard.body?.cancel();check(dashboard.status===200,'original Google owner has a verified local session');
   const denied=await request('/api/account/link/github',jar,{method:'POST',headers:{Origin:'https://other.synthetic.invalid'}});await denied.body?.cancel();check(denied.status===403,'cross-origin requests cannot start an account link');
   await finishOAuth(await startOAuth('handleGithubSignIn',jar,'/auth/sign-in'),jar,'synthetic-return','/auth/sign-in','?error=AccountLinkRequired');
   check(await db.account.count({where:{provider:'github'}})===0,'an ordinary sign-in cannot replace the explicit connection request');
   const authorization=await startOAuth('nativeGitHubLink',jar,'/settings');
   check([...jar.values.values()].some(c=>c.name==='vibecode.link.github'&&c.path==='/api/auth/callback/github'),'link action sends a callback-scoped intent cookie');
   await finishOAuth(authorization,jar,'synthetic-link','/settings','?linked=github');
   const linked=await db.account.findUnique({where:{provider_providerAccountId:{provider:'github',providerAccountId:'202020'}},select:{userId:true}});
   check(linked?.userId==='alice','complete OAuth callback links GitHub to the authenticated Google owner');
   check(await db.user.count()===1&&await db.account.count({where:{userId:'alice'}})===2,'linking preserves the original user and both providers');
   const settings=await request('/settings?linked=github',jar);const settingsHtml=(await settings.text()).replace(/<!--.*?-->/g,'');check(settings.status===200&&settingsHtml.includes('GitHub is connected')&&!settingsHtml.includes('action="/api/account/link/github"'),'settings confirms the saved connection');
   const fresh=new Jar();await finishOAuth(await startOAuth('handleGithubSignIn',fresh,'/auth/sign-in'),fresh,'synthetic-return');
   const returned=await request('/dashboard',fresh);await returned.body?.cancel();check(returned.status===200&&(await (await request('/api/auth/session',fresh)).json()).user.id==='alice','fresh GitHub sign-in returns to the original owner and dashboard');
   const signup=new Jar();const signupPage=await request('/auth/sign-up',signup);const signupHtml=await signupPage.text();check(signupPage.status===200&&signupHtml.includes('Sign up with GitHub')&&signupHtml.includes('Sign up with Google'),'new users can reach provider registration');
   await finishOAuth(await startOAuth('handleGithubSignIn',signup,'/auth/sign-up'),signup,'synthetic-new');
   check(await db.user.count()===2,'a new verified GitHub identity creates exactly one new account');
   assert.equal(await sourceFingerprint(root),fingerprint,'release inputs must stay unchanged during callback validation');
   const report={passed:true,sourceFingerprint:fingerprint,checks,scope:'Production Next server, disposable loopback MongoDB, fake Google and GitHub transports, synthetic credentials; no real OAuth or live data changes'};
   await fs.writeFile(path.join(root,'validation-results/oauth-callback-reproduction.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
  }catch(error){console.error(logs);throw error}finally{child.kill();await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)])}
 });
})().catch(error=>{console.error(error.message);process.exitCode=1});
