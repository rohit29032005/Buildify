// Native React/DOM workflow checks with synthetic action/auth/runtime boundaries.
const fs = require("node:fs/promises");
const path = require("node:path");
const ts = require("typescript");
const { runBrowserChecks } = require("./phase3-browser-smoke.cjs");
const root = path.resolve(__dirname, "..");

async function bundle() {
  const modules = {};
  const libraries = {
    react: "react/cjs/react.development.js", "react/jsx-runtime": "react/cjs/react-jsx-runtime.development.js",
    "react-dom": "react-dom/cjs/react-dom.development.js", "react-dom/client": "react-dom/cjs/react-dom-client.development.js",
    scheduler: "scheduler/cjs/scheduler.development.js", zustand: "zustand/index.js", "zustand/vanilla": "zustand/vanilla.js", "zustand/react": "zustand/react.js",
  };
  for (const [name, file] of Object.entries(libraries)) modules[name] = await fs.readFile(path.join(root, "node_modules", file), "utf8");
  for (const file of ["modules/playground/components/playground-workspace.tsx", "modules/playground/hooks/useFileExplorer.tsx", "modules/playground/hooks/usePlayground.tsx", "modules/playground/hooks/useProjectDrafts.ts", "modules/playground/hooks/useSaveController.ts", "modules/playground/lib/project-tree.ts", "modules/playground/lib/ai-context.ts", "modules/playground/lib/index.ts", "modules/playground/lib/save-controller.ts", "modules/playground/lib/draft-journal.ts", "modules/playground/lib/draft-storage.ts", "lib/deadline.ts"]) {
    modules[file.replace(/\.tsx?$/, "")] = ts.transpileModule(await fs.readFile(path.join(root, file), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  }
  return `const modules=${JSON.stringify(modules).replaceAll("<", "\\u003c")},cache={},mocks={};
  function normalized(name){const parts=[];for(const part of name.split('/')){if(part==='..')parts.pop();else if(part!=='.'&&part)parts.push(part);}return parts.join('/');}
  function load(name){name=normalized(name);if(Object.hasOwn(mocks,name))return mocks[name];if(cache[name])return cache[name].exports;if(!modules[name]&&modules[name+'/index'])name+='/index';if(!modules[name])throw Error('Unexpected test import: '+name);const module={exports:{}};cache[name]=module;
  new Function('module','exports','require','process',modules[name])(module,module.exports,(specifier)=>load(specifier.startsWith('@/')?specifier.slice(2):specifier.startsWith('.')?normalized(name.slice(0,name.lastIndexOf('/')+1)+specifier):specifier),{env:{NODE_ENV:'development'}});return module.exports;}`;
}

const checks = String.raw`
window.result=(async()=>{
  const React=load('react'), {createRoot}=load('react-dom/client');
  let owner='alice', failSave=true, failLoad=false, count=0, treeRenders=0, aiRenders=0, previewRestarts=0, previewSyncs=0;
  const notifications=[],navigations=[],downloads=[],saved=[];
  const check=(condition,message)=>{if(!condition)throw Error(message);count++};
  const wait=async(condition,message)=>{for(let i=0;i<150;i++){if(await condition())return;await new Promise(r=>setTimeout(r,20));}throw Error(message+'; UI='+text().slice(-1000)+'; saves='+JSON.stringify(saved.map(call=>({id:call.id,revision:call.revision}))))};
  const text=()=>element.textContent;
  const button=(label)=>[...document.querySelectorAll('button')].find(e=>e.textContent===label);
  const h=React.createElement;
  const tree={folderName:'Root',items:[{folderName:'a',items:[{filename:'index',fileExtension:'js',content:'A'}]},{folderName:'b',items:[{filename:'index',fileExtension:'js',content:'B'}]}]};
  const records=new Map(['A','B'].map(id=>[id,{id,title:id,templateFiles:[{content:JSON.stringify(tree),revision:null}]}]));
  const Router={push:(path)=>navigations.push(path)};
  mocks['next/navigation']={useRouter:()=>Router};
  mocks['next/dynamic']={default:(loader)=>function Dynamic(props){
    const [Component,setComponent]=React.useState(null);
    React.useEffect(()=>{let active=true;Promise.resolve(loader()).then(module=>{if(active)setComponent(()=>module.default??module)});return()=>{active=false}},[]);
    return Component?h(Component,props):null;
  }};
  mocks['next/link']={default:({href,children,...props})=>h('a',{href,...props},children)};
  mocks['next-auth/react']={useSession:()=>({data:{user:{id:owner}},status:'authenticated'})};
  mocks.sonner={toast:new Proxy({}, {get:(_,kind)=>(message)=>notifications.push([kind,message])})};
  mocks['components/ui/button']={Button:({children,onClick,disabled,asChild,variant,size,...props})=>asChild?React.cloneElement(children,{onClick}):h('button',{onClick,disabled,...props},children)};
  mocks['components/ui/sidebar']={SidebarProvider:({children})=>h('div',null,children),SidebarTrigger:()=>h('button',{'aria-label':'Toggle files explorer'},'Files')};
  mocks['lucide-react']=new Proxy({},{get:()=>()=>null});
  mocks['modules/playground/lib/download-draft']={downloadDraft:(tree)=>downloads.push(structuredClone(tree))};
  mocks['modules/playground/actions']={
    getPlaygroundById:async(id)=>{if(failLoad)throw Error('Temporary outage');return structuredClone(records.get(id));},
    SaveUpdatedCode:async(id,tree,revision)=>{
      saved.push({id,tree:structuredClone(tree),revision});
      if(failSave)return {success:false,code:'UNAVAILABLE',message:'Offline; retry your save.'};
      const record=records.get(id);if(record.templateFiles[0].revision!==revision)return {success:false,code:'CONFLICT',message:'Another tab changed the project.'};
      const next=crypto.randomUUID();records.set(id,{...record,templateFiles:[{content:JSON.stringify(tree),revision:next}]});return {success:true,revision:next};
    },
  };
  const runtime={instance:null,serverUrl:null,isLoading:false,error:null,writeFileSync:async()=>{},mountProject:async()=>{},syncProject:async()=>{previewSyncs++},restart:()=>{previewRestarts++},destory:()=>{},enabled:true};
  mocks['modules/webcontainers/hooks/useWebContainer']={useWebContainer:()=>runtime};
  mocks['modules/webcontainers/components/webcontainer-preview']={default:()=>h('div',null,'Preview boundary')};
  mocks['modules/playground/components/playground-editor']={PlaygroundEditor:({content,onContentChange,modelPath})=>h('textarea',{'aria-label':'Editor','data-model':modelPath,value:content,onChange:e=>onContentChange(e.target.value)})};
  mocks['modules/playground/components/ai-builder-panel']={default:React.memo((props)=>{aiRenders++;window.aiProps=props;return null})};
  mocks['modules/playground/components/playground-explorer']={TemplateFileTree:React.memo((props)=>{
    treeRenders++;
    window.treeProps=props;
    const {flattenFiles}=load('modules/playground/lib/project-tree');
    return h('div',null,...flattenFiles(props.data).map(({path,file})=>h('button',{key:path,onClick:()=>props.onFileSelect(file,path)},'Select '+path)));
  })};
  window.confirm=()=>true;
  const Workspace=load('modules/playground/components/playground-workspace').default;
  const {browserDraftStorage:storage,draftScope}=load('modules/playground/lib/draft-storage');
  const store=load('modules/playground/hooks/useFileExplorer').useFileExplorer;
  const element=document.createElement('div');document.body.appendChild(element);const root=createRoot(element);
  const mount=(id='A')=>root.render(h(React.StrictMode,null,h(Workspace,{playgroundId:id})));
  const edit=(value)=>{const textarea=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,value);textarea.dispatchEvent(new Event('input',{bubbles:true}));};
  mount();await wait(()=>document.querySelector('textarea'),'editor mounted');
  check(document.querySelector('textarea').value==='A','first file content');
  check(document.documentElement.scrollWidth<=innerWidth,'workspace has no page-level horizontal overflow');
  const visible=id=>getComputedStyle(document.getElementById(id)).display!=='none';
  if(innerWidth<1280){
  check(visible('workspace-code')&&!visible('workspace-preview')&&!visible('workspace-ai'),'narrow screen initially shows the code panel');
  button('Preview').click();await wait(()=>visible('workspace-preview'),'preview panel selected');
  check(!visible('workspace-code')&&document.querySelector('button[aria-controls="workspace-preview"]').getAttribute('aria-pressed')==='true','panel controls expose selection');
  button('AI').click();await wait(()=>visible('workspace-ai'),'AI panel selected');check(!visible('workspace-preview'),'AI uses the available mobile width');
  button('Code').click();await wait(()=>visible('workspace-code'),'code panel restored');
  check(document.querySelector('textarea').value==='A','switching panels preserves the mounted editor');
  }else{
    check(visible('workspace-code')&&visible('workspace-preview')&&visible('workspace-ai'),'desktop keeps all workspace panels visible');
  }
  button('Select b/index.js').click();await wait(()=>document.querySelector('textarea').value==='B','second file selection');
  const beforeTyping={tree:treeRenders,ai:aiRenders};
  edit('private offline draft');await wait(()=>text().includes('Unsaved changes'),'native editor change');
  button('Save').click();await wait(()=>text().includes('Not saved'),'failed save shown');
  check(treeRenders===beforeTyping.tree&&aiRenders===beforeTyping.ai,'typing does not rebuild explorer or AI context');
  check(window.aiProps.getFiles().find(file=>file.path==='b/index.js').content==='private offline draft','AI context reads latest edits on demand');
  check(saved.at(-1).tree.items[0].items[0].content==='A','duplicate basename A unchanged');
  check(saved.at(-1).tree.items[1].items[0].content==='private offline draft','duplicate basename B saved');
  await wait(()=>notifications.length>=0,'settle');
  await wait(async()=>(await storage.list('alice','A')).length===1,'coalesced local recovery write');
  let copies=await storage.list('alice','A');
  check(copies.length===1&&copies[0].tree.items[1].items[0].content==='private offline draft','native workspace journal wrote draft');
  button('Download').click();check(downloads.at(-1).items[1].items[0].content==='private offline draft','download latest failed draft');
  root.render(null);await wait(()=>!document.querySelector('textarea'),'unmounted');
  mount();await wait(()=>button('Restore'),'recovery offered after remount');
  check(!button('Restore').disabled,'legacy revision restore enabled');
  failSave=false;button('Restore').click();await wait(()=>store.getState().templateData.items[1].items[0].content==='private offline draft','restored contents');
  await wait(()=>text().includes('Saved')&&!text().includes('Unsaved changes'),'restored draft autosaved');
  await wait(()=>!button('Restore'),'acknowledged source copy removed');
  await wait(async()=>(await storage.list('alice','A')).length===0,'local copy acknowledgement');check(true,'saved workspace removed its recovery copy');
  const oldApply=window.aiProps.onApply;
  owner='bob';mount('B');await wait(()=>document.querySelector('textarea')?.getAttribute('data-model').includes('/bob/B/'),'account/project switched');
  check(store.getState().openFiles.length===1&&store.getState().editorContent==='A','buffers reset for new account');
  let rejected=false;try{await oldApply([{path:'a/index.js',content:'cross scope'}],[{path:'a/index.js',content:'A'}])}catch{rejected=true}
  check(rejected&&store.getState().editorContent==='A','stale AI callback cannot mutate next account');
  check((await storage.list('bob','A')).length===0,'other account cannot list original drafts');
  await new Promise((resolve,reject)=>{const original=window.treeProps.onAddFile;original({filename:'README',fileExtension:'',content:'notes'},'');setTimeout(resolve,100);});
  await wait(()=>store.getState().templateData.items.some(item=>item.filename==='README'),'add file wired');
  check(saved.at(-1).id==='B'&&saved.at(-1).tree.items.some(item=>item.filename==='README'),'file operation persisted through controller');
  window.treeProps.onRenameFile(store.getState().templateData.items.find(item=>item.filename==='README'),'NOTES','','');
  await wait(()=>store.getState().activeFileId==='NOTES','rename extensionless file');
  check(store.getState().openFiles.some(file=>file.id==='NOTES'),'rename remaps open buffer');
  window.treeProps.onAddFolder({folderName:'docs',items:[]},'');
  await wait(()=>store.getState().templateData.items.some(item=>item.folderName==='docs'),'folder created');
  window.treeProps.onAddFile({filename:'guide',fileExtension:'md',content:'guide'},'docs');
  await wait(()=>store.getState().activeFileId==='docs/guide.md','nested file created');
  window.treeProps.onRenameFolder(store.getState().templateData.items.find(item=>item.folderName==='docs'),'help','');
  await wait(()=>store.getState().activeFileId==='help/guide.md','folder rename path');
  check(store.getState().openFiles.some(file=>file.id==='help/guide.md'),'folder rename remaps nested buffer');
  window.treeProps.onDeleteFolder(store.getState().templateData.items.find(item=>item.folderName==='help'),'');
  await wait(()=>!store.getState().templateData.items.some(item=>item.folderName==='help'),'folder deleted');
  window.treeProps.onDeleteFile(store.getState().templateData.items.find(item=>item.filename==='NOTES'),'');
  await wait(()=>!store.getState().templateData.items.some(item=>item.filename==='NOTES'),'file deleted');
  check(!store.getState().openFiles.some(file=>file.id==='NOTES'||file.id.startsWith('help/')),'deletions remove affected buffers');
  await wait(()=>previewSyncs>=6,'preview synchronizations complete; count='+previewSyncs);
  check(previewRestarts===0,'ordinary file operations synchronize without reinstalling the preview');
  await wait(()=>text().includes('Saved')&&!text().includes('Unsaved changes'),'file actions acknowledged');
  button('Select b/index.js').click();await wait(()=>document.querySelector('textarea').value==='B','edit after CRUD');
  failSave=true;edit('navigation draft');await wait(()=>text().includes('Unsaved changes'),'navigation dirty state');
  const link=document.createElement('a');link.href='/dashboard';link.textContent='Test navigation';element.appendChild(link);link.click();
  await wait(()=>text().includes('Not saved'),'navigation failed save');
  check(navigations.length===0,'internal link cannot silently discard failed edits');
  failSave=false;document.querySelector('button[aria-label="Back to dashboard"]').click();
  await wait(()=>navigations.includes('/dashboard'),'dashboard back saves before navigation');check(true,'dashboard back confirmed save');
  const imported=structuredClone(tree);imported.items[0].items[0].content='imported draft';
  const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(imported)],'draft.json',{type:'application/json'}));
  const input=document.querySelector('input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>store.getState().editorContent==='imported draft','imported project draft');check(true,'downloaded format imports into scoped editor');
  await wait(()=>text().includes('Saved')&&!text().includes('Unsaved changes'),'import acknowledged');
  root.render(null);await wait(()=>!document.querySelector('textarea'),'unmounted for mismatch');
  const record=records.get('B');
  await storage.put({id:'stale-copy',ownerId:'bob',projectId:'B',scope:draftScope('bob','B'),tree:structuredClone(tree),baseRevision:null,updatedAt:Date.now()});
  mount('B');await wait(()=>button('Restore'),'stale recovery offered');
  check(button('Restore').disabled&&text().includes('saved project changed'),'stale base cannot silently overwrite remote files');
  root.render(null);await wait(()=>!document.querySelector('textarea'),'unmount before load failure');
  failLoad=true;mount('B');await wait(()=>button('Retry loading'),'load failure retry');
  await wait(()=>[...document.querySelectorAll('button')].some(e=>e.textContent.startsWith('Download browser recovery copy')),'load outage owner recovery download');check(true,'load outage still offers owner recovery download');
  root.unmount();return {count,phase:'workspace'};
})().catch(error=>({error:error.message}));`;

async function main(){
  const cssFiles=(await fs.readdir(path.join(root,'.next/static/css'))).filter(name=>name.endsWith('.css'));
  const css=(await Promise.all(cssFiles.map(name=>fs.readFile(path.join(root,'.next/static/css',name),'utf8')))).join('\n');
  const width=Number(process.env.TEST_VIEWPORT_WIDTH||375);if(![320,375,768,1440].includes(width))throw Error('Use a supported test viewport');
  await runBrowserChecks(await bundle()+checks,{reload:false,label:"React workspace/recovery layout at "+width+"px",css,viewport:{width,height:900}});
}
main().catch((error)=>{console.error(error.message);process.exitCode=1});
