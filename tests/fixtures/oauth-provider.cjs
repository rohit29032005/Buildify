// Process-local fake GitHub transport. Used only by the disposable loopback test.
if(process.env.BUILDIFY_SYNTHETIC_OAUTH!=='1'||!['127.0.0.1','localhost'].includes(new URL(process.env.AUTH_URL).hostname)||!process.env.DATABASE_URL?.startsWith('mongodb://127.0.0.1:'))throw Error('OAuth fixture requires the disposable loopback harness');
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input));
 if(url.hostname==='github.com'&&url.pathname==='/login/oauth/access_token'){
  const body=new URLSearchParams(init?.body??(input instanceof Request?await input.clone().text():''));
  const code=body.get('code');
  if(!['synthetic-link','synthetic-return','synthetic-new'].includes(code)||!body.get('code_verifier'))throw Error('Invalid synthetic OAuth exchange');
  return Response.json({access_token:code,token_type:'bearer',scope:'read:user user:email'});
 }
 if(url.hostname==='api.github.com'&&['/user','/user/emails'].includes(url.pathname)){
  const headers=new Headers(init?.headers??(input instanceof Request?input.headers:{}));
  const fresh=headers.get('authorization')==='Bearer synthetic-new';
  if(!/^Bearer synthetic-(link|return|new)$/.test(headers.get('authorization')??''))throw Error('Synthetic bearer token required');
  const email=fresh?'new@synthetic.invalid':'alice@synthetic.invalid';
  return Response.json(url.pathname==='/user'?{id:fresh?303030:202020,login:'synthetic',name:'Synthetic User',email,avatar_url:null}:[{email,primary:true,verified:true}]);
 }
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('External network forbidden in synthetic OAuth test');
 return originalFetch(input,init);
};
