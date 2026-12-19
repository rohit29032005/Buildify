// Real React hydration and browser navigation using synthetic creation replies.
// No application database, installed browser profile, login or provider is used.
const assert = require("node:assert/strict"), fs = require("node:fs/promises"), path = require("node:path"), ts = require("typescript");
const React = require("react"), { renderToString } = require("react-dom/server");
const { createLoader } = require("../tests/security/helpers.cjs");
const { runBrowserChecks } = require("./phase3-browser-smoke.cjs");
const root = path.resolve(__dirname, ".."), timeZone = process.env.TEST_DASHBOARD_TIME_ZONE || "Asia/Calcutta";
const samples = ["2026-12-19T20:53:39.605Z", "2026-01-01T02:30:00.000Z", "2024-02-29T23:30:00.000Z"];

async function bundle() {
  const modules = {};
  for (const [name, file] of Object.entries({ react: "react/cjs/react.development.js", "react/jsx-runtime": "react/cjs/react-jsx-runtime.development.js", "react-dom": "react-dom/cjs/react-dom.development.js", "react-dom/client": "react-dom/cjs/react-dom-client.development.js", scheduler: "scheduler/cjs/scheduler.development.js" })) modules[name] = await fs.readFile(path.join(root, "node_modules", file), "utf8");
  for (const file of ["modules/dashboard/components/project-created-date.tsx", "modules/dashboard/components/add-new.tsx", "lib/deadline.ts"]) modules[file.replace(/\.tsx?$/, "")] = ts.transpileModule(await fs.readFile(path.join(root, file), "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const DateCell = createLoader()("modules/dashboard/components/project-created-date.tsx").default;
  // Server HTML is created outside the browser, before any effects can run.
  const serverHTML = samples.map(value => renderToString(React.createElement(DateCell, { value })));
  return `const modules=${JSON.stringify(modules).replaceAll("<", "\\u003c")},cache={},mocks={};
    const samples=${JSON.stringify(samples)},serverHTML=${JSON.stringify(serverHTML).replaceAll("<", "\\u003c")},expectedTimeZone=${JSON.stringify(timeZone)};
    function normalized(name){const parts=[];for(const p of name.split('/')){if(p==='..')parts.pop();else if(p!=='.'&&p)parts.push(p);}return parts.join('/');}
    function load(name){name=normalized(name);if(Object.hasOwn(mocks,name))return mocks[name];if(cache[name])return cache[name].exports;if(!modules[name])throw Error('Unmocked dashboard import: '+name);const module={exports:{}};cache[name]=module;new Function('module','exports','require','process',modules[name])(module,module.exports,s=>load(s.startsWith('@/')?s.slice(2):s.startsWith('.')?name.slice(0,name.lastIndexOf('/')+1)+s:s),{env:{NODE_ENV:'development'}});return module.exports;}`;
}

const checks = String.raw`
window.result=(async()=>{
 const check=(ok,label)=>{if(!ok)throw Error(label);count++};let count=0;
 if(location.pathname.startsWith('/playground/')){
   const recorded=JSON.parse(sessionStorage.getItem('dashboard-validation'));
   check(location.pathname==='/playground/synthetic-confirmed-project','opens the server-confirmed project without a manual refresh');
   check(recorded?.acknowledged===true,'navigation occurs only after the creation reply');
   check(recorded?.requests===3,'failed attempts and successful retry do not duplicate submissions');
   check(recorded?.sameRequestId===true,'retries preserve the idempotency key');
   window.dashboardArrived=true;
   return {count:count+recorded.count,phase:'complete'};
 }
 const wait=async(fn,label)=>{for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,15));}throw Error(label)};
 await wait(()=>window.dashboardTimeZoneReady,'browser timezone configured');
 check(Intl.DateTimeFormat().resolvedOptions().timeZone===expectedTimeZone,'browser timezone override is active');
 const React=load('react'),{createRoot,hydrateRoot}=load('react-dom/client'),h=React.createElement;
 const DateCell=load('modules/dashboard/components/project-created-date').default,recoverable=[],dateRoots=[];
 const options={month:'short',day:'2-digit',year:'numeric'};
 check(samples.some(value=>new Intl.DateTimeFormat('en-US',{...options,timeZone:'UTC'}).format(new Date(value))!==new Intl.DateTimeFormat('en-US',options).format(new Date(value))),'fixtures cross a server/browser calendar boundary');
 for(let i=0;i<samples.length;i++){
   const node=document.createElement('div');node.innerHTML=serverHTML[i];document.body.appendChild(node);
   const before=node.querySelector('time');
   check(before.textContent===new Intl.DateTimeFormat('en-US',{...options,timeZone:'UTC'}).format(new Date(samples[i])),'server date uses the stable initial timezone');
   check(before.dateTime===samples[i],'machine-readable timestamp is preserved');
   dateRoots.push(hydrateRoot(node,h(DateCell,{value:samples[i]}),{onRecoverableError:error=>recoverable.push(String(error))}));
   const expected=new Intl.DateTimeFormat('en-US',options).format(new Date(samples[i]));
   await wait(()=>node.querySelector('time').textContent===expected,'local date shown after hydration');
   check(node.querySelector('time').textContent===expected,'browser local date is retained');
 }
 check(recoverable.length===0,'real hydration has no server/client mismatch');
 const changed='2026-07-10T12:00:00.000Z';dateRoots[0].render(h(DateCell,{value:changed}));
 await wait(()=>document.querySelector('time').dateTime===changed,'updated date props rendered');
 check(document.querySelector('time').textContent===new Intl.DateTimeFormat('en-US',options).format(new Date(changed)),'updated projects retain local formatting');
 dateRoots.forEach(root=>root.unmount());

 let modalProps,mode='pending',reply;const requests=[],notices=[];
 const Modal=props=>{modalProps=props;return props.isOpen?h('section',{'aria-label':'Synthetic template dialog'},h('button',{disabled:props.isSubmitting,onClick:()=>props.onSubmit({title:'Synthetic new project',template:'NEXTJS'})},props.isSubmitting?'Creating...':'Create Project')):null};
 mocks['next/dynamic']={default:()=>Modal};
 mocks['next/image']={default:()=>null};mocks['lucide-react']={Plus:()=>null};
 mocks['sonner']={toast:{success:message=>notices.push(['success',message]),error:message=>notices.push(['error',message])}};
 mocks['modules/dashboard/actions']={createPlayground:async data=>{
   requests.push(data);
   if(mode==='pending')return new Promise((resolve,reject)=>{reply={resolve,reject}});
   if(mode==='quota')return {error:'Synthetic project capacity reached'};
   sessionStorage.setItem('dashboard-validation',JSON.stringify({count,acknowledged:true,requests:requests.length,sameRequestId:requests.every(r=>r.requestId===requests[0].requestId)}));
   return {id:'synthetic-confirmed-project'};
 }};
 const node=document.createElement('div');document.body.appendChild(node);const componentRoot=createRoot(node);
 componentRoot.render(h(load('modules/dashboard/components/add-new').default));
 await wait(()=>node.querySelector('[aria-label="Create a new playground"]'),'creation control mounted');
 node.querySelector('[aria-label="Create a new playground"]').click();await wait(()=>modalProps?.isOpen,'template dialog opened');
 const submit=()=>node.querySelector('button');
 submit().click();await wait(()=>reply&&submit().disabled,'submission pending');
 await modalProps.onSubmit({title:'Synthetic new project',template:'NEXTJS'});
 check(requests.length===1,'duplicate clicks while pending submit once');
 check(location.pathname==='/','no navigation before acknowledgment');
 reply.reject(Error('Synthetic connection interruption'));
 await wait(()=>!submit().disabled&&notices.some(n=>n[0]==='error'),'failed creation is retryable');
 check(!!node.querySelector('section'),'failed creation keeps the dialog open');
 check(location.pathname==='/','a failed creation does not navigate');
 mode='quota';submit().click();await wait(()=>notices.some(n=>n[1]==='Synthetic project capacity reached'),'quota error shown');
 check(!!node.querySelector('section')&&location.pathname==='/','quota errors preserve the dialog and dashboard');
 check(requests[1].requestId===requests[0].requestId,'uncertain request retains its idempotency key');
 mode='success';await wait(()=>!submit().disabled,'retry unlocked');submit().click();
 // The acknowledged creation must navigate to a fresh document. The next
 // document checks the persisted assertions instead of reloading manually.
 await new Promise(()=>{});
})().catch(error=>{window.dashboardFailure=error.message;return {error:error.message}});`;

async function main() {
  await runBrowserChecks(await bundle()+checks, { reload:false, label:'dashboard '+timeZone, drive:async page=>{
    await page.send('Page.enable');
    await page.send('Emulation.setTimezoneOverride',{timezoneId:timeZone});
    for(let i=0;i<200;i++){
      // Successful creation intentionally destroys the old document. Inspect
      // the destination frame instead of awaiting a promise in that document.
      const frame=await page.send('Page.getFrameTree');
      try {
        const state=await page.send('Runtime.evaluate',{expression:'window.dashboardTimeZoneReady=true;({failure:window.dashboardFailure,arrived:window.dashboardArrived})',returnByValue:true});
        assert.equal(state.result?.value?.failure,undefined,state.result?.value?.failure);
        if(frame.frameTree.frame.url.endsWith('/playground/synthetic-confirmed-project')&&state.result?.value?.arrived===true)return;
      } catch(error) {
        if(!/Inspected target navigated or closed|Execution context was destroyed|Cannot find (?:default execution context|context with specified id)/.test(error.message))throw error;
        // A navigation between the frame read and the DOM read is expected.
        // The next frame check must still observe the correct destination,
        // whose new document verifies the creation and retry assertions.
      }
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error('Acknowledged creation did not navigate to the new project');
  }});
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
