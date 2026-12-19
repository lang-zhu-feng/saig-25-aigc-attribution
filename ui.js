const $=id=>document.getElementById(id),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;'),form=id=>Object.fromEntries(new FormData($(id))),put=(i,v)=>$(i).innerHTML=v,txt=(i,v)=>$(i).textContent=v;
const say=(m='')=>{txt('msg',m);$('msg').hidden=!m};
async function api(path,args,blob=false){
 const r=await fetch('/'+path,args===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-App':'25','X-Actor':encodeURIComponent(member?.name||'guest:')},body:JSON.stringify(args)})
 if(!r.ok){
  const data=await r.json().catch(()=>({}))
  throw Object.assign(Error(data.error||'本机服务暂时无法处理，请重试'),{fields:data.fields||{}})
 }
 return blob?r.blob():r.json()
}
async function run(f){say();try{return await f()}catch(e){say(problem(e))}}
function save(b,name){let a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
window.addEventListener('unhandledrejection',e=>say(problem(e.reason)))

function problem(e){return e instanceof TypeError?'连接中断，请检查本机服务后重试':e?.message||'操作失败，请重试'}


$('msg').onclick=()=>say()

