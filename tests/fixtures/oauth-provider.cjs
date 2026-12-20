// Process-local fake GitHub and Google transports for the disposable loopback test.
if(process.env.BUILDIFY_SYNTHETIC_OAUTH!=='1'||!['127.0.0.1','localhost'].includes(new URL(process.env.AUTH_URL).hostname)||!process.env.DATABASE_URL?.startsWith('mongodb://127.0.0.1:'))throw Error('OAuth fixture requires the disposable loopback harness');
const originalFetch=globalThis.fetch;
const issuer='https://accounts.google.com';
let signingKey;
globalThis.fetch=async(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input));
 if(url.origin===issuer&&url.pathname==='/.well-known/openid-configuration'){
  return Response.json({issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:issuer+'/synthetic-token',
   userinfo_endpoint:issuer+'/synthetic-user',code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']});
 }
 if(url.origin===issuer&&url.pathname==='/synthetic-token'){
  const body=new URLSearchParams(init?.body??(input instanceof Request?await input.clone().text():''));
  const code=body.get('code');
  if(!['synthetic-google-alice','synthetic-google-unknown'].includes(code)||!body.get('code_verifier'))throw Error('Invalid synthetic Google exchange');
  const {generateKeyPair,SignJWT}=await import('jose');
  signingKey??=(await generateKeyPair('RS256')).privateKey;
  const email=code==='synthetic-google-alice'?'alice@synthetic.invalid':'unknown@synthetic.invalid';
  const id_token=await new SignJWT({name:'Synthetic Owner',email,email_verified:true}).setProtectedHeader({alg:'RS256'})
   .setIssuer(issuer).setAudience('synthetic-google-id').setSubject(code).setIssuedAt().setExpirationTime('2m').sign(signingKey);
  return Response.json({access_token:code,token_type:'bearer',id_token});
 }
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
