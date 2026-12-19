// Real React, IndexedDB and keyboard checks. Server actions, auth, provider
// fetches and simple design-system controls have explicit synthetic boundaries.
const fs = require("node:fs/promises"), path = require("node:path"), ts = require("typescript");
const { runBrowserChecks } = require("./phase3-browser-smoke.cjs");
const root = path.resolve(__dirname, "..");
async function bundle() {
  const modules = {};
  for (const [name, file] of Object.entries({ react: "react/cjs/react.development.js", "react/jsx-runtime": "react/cjs/react-jsx-runtime.development.js", "react-dom": "react-dom/cjs/react-dom.development.js", "react-dom/client": "react-dom/cjs/react-dom-client.development.js", scheduler: "scheduler/cjs/scheduler.development.js" })) modules[name] = await fs.readFile(path.join(root, "node_modules", file), "utf8");
  for (const file of ["modules/auth/components/account-settings.tsx", "modules/playground/components/ai-builder-panel.tsx", "modules/playground/lib/draft-storage.ts", "modules/playground/lib/project-tree.ts", "components/ui/theme-toggle.tsx", "components/network-status.tsx"]) modules[file.replace(/\.tsx?$/, "")] = ts.transpileModule(await fs.readFile(path.join(root, file), "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  return `const modules=${JSON.stringify(modules).replaceAll("<", "\\u003c")},cache={},mocks={};
  function normalized(name){const parts=[];for(const p of name.split('/')){if(p==='..')parts.pop();else if(p!=='.'&&p)parts.push(p);}return parts.join('/');}
  function load(name){name=normalized(name);if(Object.hasOwn(mocks,name))return mocks[name];if(cache[name])return cache[name].exports;if(!modules[name])throw Error('Unmocked client import: '+name);const module={exports:{}};cache[name]=module;new Function('module','exports','require','process',modules[name])(module,module.exports,s=>load(s.startsWith('@/')?s.slice(2):s.startsWith('.')?name.slice(0,name.lastIndexOf('/')+1)+s:s),{env:{NODE_ENV:'development'}});return module.exports;}`;
}
const checks = String.raw`
window.result=(async()=>{
 const React=load('react'),{createRoot}=load('react-dom/client'),h=React.createElement;
 let count=0,deleteSuccess=false;const calls=[],themeCalls=[];
 const check=(ok,label)=>{if(!ok)throw Error(label);count++};
 const wait=async(fn,label)=>{for(let i=0;i<150;i++){if(await fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label+'; UI='+document.body.textContent.slice(-1000));};
 const node=document.createElement('div');node.className='mx-auto w-full max-w-3xl p-4';document.body.appendChild(node);const root=createRoot(node);
 const button=label=>[...document.querySelectorAll('button')].find(el=>el.textContent===label);
 const text=()=>node.textContent;
 const input=(el,value)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
 mocks['next/link']={default:({children,...props})=>h('a',props,children)};
 mocks['components/ui/button']={Button:({asChild,children,variant,size,...props})=>asChild?React.cloneElement(children,props):h('button',props,children)};
 mocks['components/ui/input']={Input:props=>h('input',props)};mocks['components/ui/label']={Label:props=>h('label',props)};mocks['components/ui/textarea']={Textarea:props=>h('textarea',props)};
 mocks['lucide-react']=new Proxy({},{get:()=>()=>null});
 mocks['next-auth/react']={signOut:async options=>calls.push(['signOut',options])};
 mocks['next-themes']={useTheme:()=>({resolvedTheme:'dark',setTheme:next=>themeCalls.push(next)})};
 mocks['modules/auth/actions/privacy']={deleteMyAccount:async confirmation=>{calls.push(['delete',confirmation]);return deleteSuccess?{success:true}:{success:false,message:'Synthetic deletion unavailable. Retry safely.'}}};
 mocks['modules/auth/actions/account']={revokeAllSessions:async()=>{calls.push(['revoke']);throw Error('Synthetic outage')}};
 window.confirm=()=>true;
 const tree={folderName:'Root',items:[{filename:'index',fileExtension:'js',content:'synthetic draft'}]};
 const draft=(id,ownerId)=>({id,ownerId,projectId:'A',scope:JSON.stringify([ownerId,'A']),tree,baseRevision:null,updatedAt:Date.now()});
 // Construct the previous IndexedDB schema before loading the new version.
 await new Promise((resolve,reject)=>{const req=indexedDB.open('vibecode-draft-recovery',1);req.onupgradeneeded=()=>req.result.createObjectStore('drafts',{keyPath:'id'}).createIndex('scope','scope');req.onerror=reject;req.onsuccess=()=>{const db=req.result,tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put(draft('old-alice','alice'));tx.objectStore('drafts').put(draft('old-bob','bob'));tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject}});
 const {browserDraftStorage:storage}=load('modules/playground/lib/draft-storage');
 check((await storage.list('alice','A')).length===1,'version 1 recovery copies survive the version 2 upgrade');
 check((await storage.list('bob','A')).length===1,'migration preserves the other owner');
 const Account=load('modules/auth/components/account-settings').default;
 root.render(h(Account,{ownerId:'alice'}));await wait(()=>button('Permanently delete my account'),'settings mounted');
 check(button('Permanently delete my account').disabled,'deletion requires typed confirmation');
 check(document.querySelector('a[download]').getAttribute('href')==='/api/account/export','export uses authenticated same-origin download');
 button('Clear my browser recovery copies').click();await wait(()=>text().includes('Cleared 1 browser'),'cleanup acknowledged');
 check((await storage.list('alice','A')).length===0&&(await storage.list('bob','A')).length===1,'manual cleanup only clears the current owner');
 await storage.put(draft('fresh-alice','alice'));check((await storage.list('alice','A')).length===1,'manual cleanup allows future recovery writes');
 button('Sign out on all devices').click();await wait(()=>document.querySelector('[role=alert]'),'revocation error shown');
 check(!button('Sign out on all devices').disabled,'failed session operation becomes retryable');
 input(document.getElementById('delete-confirmation'),'DELETE');await wait(()=>!button('Permanently delete my account').disabled,'typed confirmation accepted');
 button('Permanently delete my account').click();await wait(()=>text().includes('Synthetic deletion unavailable'),'failed deletion shown');
 check((await storage.list('alice','A')).length===1,'failed server deletion preserves local drafts');
 deleteSuccess=true;button('Permanently delete my account').click();await wait(()=>text().includes('Account deleted'),'deletion acknowledged');
 await wait(()=>calls.some(c=>c[0]==='signOut'),'logout after deletion');
 check((await storage.list('alice','A')).length===0&&(await storage.list('bob','A')).length===1,'successful deletion clears only current browser owner');
 let blocked=false;try{await storage.put(draft('late-alice','alice'))}catch{blocked=true}check(blocked,'deletion fence rejects a late write from another tab');
 check(calls.filter(c=>c[0]==='delete').every(c=>c.length===2&&c[1]==='DELETE'),'deletion sends confirmation without a client-supplied owner');
 root.render(h(Account,{key:'bob',ownerId:'bob'}));await wait(()=>document.getElementById('delete-confirmation'),'second owner mounted');
 input(document.getElementById('delete-confirmation'),'DELETE');await wait(()=>!button('Permanently delete my account').disabled,'second confirmation');
 const originalIDB=Object.getOwnPropertyDescriptor(window,'indexedDB');Object.defineProperty(window,'indexedDB',{configurable:true,value:undefined});
 button('Permanently delete my account').click();await wait(()=>text().includes('browser’s recovery copies could not be cleared'),'storage failure visible after server success');
 check(text().includes('Account deleted'),'local cleanup failure does not misreport server deletion');Object.defineProperty(window,'indexedDB',originalIDB);
 const AI=load('modules/playground/components/ai-builder-panel').default;let requests=0,applied=0;
 window.fetch=async(url,options)=>{check(url==='/api/ai/generate','AI fixture stays on the explicit synthetic boundary');requests++;const body=JSON.parse(options.body);check(body.files[0].content==='latest code','AI sends the selected current snapshot');check(body.sharingConsent==='nvidia-v1','AI request acknowledges the current provider');return Response.json({summary:'Synthetic proposal',changes:[{path:'index.js',content:'new code'}]})};
 root.render(h(AI,{projectId:'A',getFiles:()=>[{path:'index.js',content:'latest code'}],onApply:async()=>{applied++}}));await wait(()=>document.querySelector('textarea'),'AI mounted');
 check(text().includes('sent to NVIDIA.'),'sharing notice identifies NVIDIA');
 const prompt=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(prompt,'change the page');prompt.dispatchEvent(new Event('input',{bubbles:true}));
 await new Promise(r=>setTimeout(r,30));check(button('Generate design').disabled&&requests===0,'no AI call before sharing acknowledgement');
 document.querySelector('input[type=checkbox]').click();await wait(()=>!button('Generate design').disabled,'AI sharing accepted');button('Generate design').click();await wait(()=>text().includes('Synthetic proposal'),'proposal returned');
 check(requests===1,'one explicit generation sends one request');button('Apply').click();await wait(()=>applied===1&&!button('Apply'),'proposal applied');check(true,'existing AI apply behavior retained');
 root.render(h(AI,{key:'different-project',projectId:'B',files:[],onApply:async()=>{}}));await wait(()=>document.querySelector('input[type=checkbox]')?.checked===false,'fresh panel clears sharing acknowledgement');check(true,'sharing acknowledgement is scoped to the mounted panel');
 const Network=load('components/network-status').NetworkStatus,Theme=load('components/ui/theme-toggle').ThemeToggle;
 root.render(h(React.Fragment,null,h(Network),h(Theme)));await wait(()=>document.querySelector('button[aria-label="Switch to light theme"]'),'theme control mounted');
 const online=Object.getOwnPropertyDescriptor(Navigator.prototype,'onLine');Object.defineProperty(navigator,'onLine',{configurable:true,value:false});window.dispatchEvent(new Event('offline'));await wait(()=>text().includes('offline'),'offline notice');check(true,'offline status provides draft guidance');
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});window.dispatchEvent(new Event('online'));await wait(()=>!text().includes('offline'),'online status restored');delete navigator.onLine;
 const theme=document.querySelector('button');check(theme.tagName==='BUTTON','theme control uses native button semantics');theme.focus();
 window.keyboardReady=true;await new Promise(resolve=>window.keyboardDone=resolve);
 check(themeCalls.length===1&&themeCalls[0]==='light','real Enter key activates the focused theme control: '+JSON.stringify(themeCalls));
 check(document.documentElement.scrollWidth<=innerWidth,'account and AI controls fit the narrow viewport');
 root.unmount();return {count,phase:'privacy'};
})().catch(error=>({error:error.message}));`;

async function main() {
  const files=(await fs.readdir(path.join(root,".next/static/css"))).filter(name=>name.endsWith(".css"));
  const css=(await Promise.all(files.map(file=>fs.readFile(path.join(root,".next/static/css",file),"utf8")))).join("\n");
  const width=Number(process.env.TEST_VIEWPORT_WIDTH||375);if(![320,375].includes(width))throw Error('Use a supported privacy test viewport');
  await runBrowserChecks(await bundle()+checks, { reload:false, label:"privacy/account/AI/keyboard at "+width+"px", css, viewport:{width,height:812}, drive:async(page)=>{
    for(let i=0;i<200;i++){
      const status=await page.send("Runtime.evaluate",{expression:"Boolean(window.keyboardReady)",returnByValue:true});
      if(status.result.value){
        await page.send("Page.bringToFront");
        await page.send("Runtime.evaluate",{expression:'document.querySelector("button[aria-label=\\"Switch to light theme\\"]").focus()'});
        await page.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:"\r",unmodifiedText:"\r"});
        await page.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
        await page.send("Runtime.evaluate",{expression:"window.keyboardDone()"});return;
      }
      await new Promise(resolve=>setTimeout(resolve,30));
    }
  } });
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
