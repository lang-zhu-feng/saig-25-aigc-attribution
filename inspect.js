
const entries=[],labels={'-1':'待复核',1:'检出可见提示',0:'未检出提示'}
let current,reading=false
let saving=false,marks=[]
const parts=['全图','上缘','下缘','左侧','右侧','全图复读','中部']
function mark(i){
 const e=marks[i];$('rect').hidden=!e
 if(!e){txt('boxNote','暂无可定位文字，需人工检查');return}
 const [x,y,w,h]=e.box
 $('rect').style.cssText='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%'
 txt('boxNote',positionOf(e)+' · '+parts[e.part]+' · '+(e.hit?'提示词命中':'识别文字，未命中提示词')+' · 字高约 '+e.height+'%')
 document.querySelectorAll('#words button').forEach((b,k)=>b.setAttribute('aria-pressed',i===k))
}
function states(){
 if(!current)return
 const d=current.d
 put('states',[['画面标识',labels[d.verdict]],['文件声明',d.status],['来源登记',d.task&&!current.resubmit?'已关联复核':current.dirty?'有修改':current.saved?current.rights||'已保存':'未登记']].map(([a,b])=>'<article>'+a+'<b>'+esc(b)+'</b></article>').join(''))
 $('receipt').hidden=!current.receipt
 put('receipt',current.receipt||'')
}
function visible(item){
 const f=$('filter').value
 if(f==='all')return true
 if(!item.d)return f==='error'&&!!item.err
 return f==='review'?item.d.verdict!==1||item.d.reason.includes('风险'):f==='locked'?!item.d.writable||item.written:f==='todo'?!item.saved||item.dirty||item.rights==='待核实':false
}
async function readback(blob,fields){
 const data=new Uint8Array(await blob.arrayBuffer())
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
 const raw=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob)})
 const receipt=await api('readback',{raw,hash:current.d.hash})
 const expected={Label:fields.label,ContentProducer:fields.producer.trim(),ProduceID:fields.code.trim(),ReservedCode1:'',ContentPropagator:fields.producer.trim(),PropagateID:fields.code.trim(),ReservedCode2:''}
 const verified=receipt.original===current.d.hash&&hash===receipt.copy&&Object.keys(receipt.fields).length===7&&Object.entries(expected).every(([k,v])=>receipt.fields[k]===v)
 if(!verified)throw Error('请暂停交接，副本校验未通过。')
 return '<b>副本读回通过 · 7 / 7 字段一致</b><p>原件与副本 SHA256 均与登记记录匹配。服务端已核对像素。</p><code>原件 '+receipt.original+'<br>副本 '+hash+'</code><pre>'+esc(JSON.stringify(receipt.fields,null,2))+'</pre>'
}
function add(){
 if(!$("src")||$("src").children.length>=40)return say("最多登记 40 项素材")
 $('src').insertAdjacentHTML('beforeend','<fieldset class="two"><legend>素材来源</legend><label>素材位置<textarea maxlength="400" name="origin" rows="1"></textarea></label><label>权利人<input maxlength="400" name="author"></label><label>依据 / 授权链接<input maxlength="400" name="basis"></label><label>可用范围<input maxlength="400" name="scope"></label><button type="button" class="alt remove" onclick="this.parentElement.remove();reconfirm()">移除此项</button></fieldset>')
}
function reconfirm(){numberSources();$('work').elements.rights.checked=false;$('work').elements.share.checked=false;dirty();if(!$('workIssues').hidden)checkWork(false)}
function dirty(){if(current){current.dirty=true;$('one').hidden=true;states();list();txt('saved','有未保存的修改')}}
function list(){
 let done=entries.filter(x=>x.d)
 txt('tally',done.length?'已检 '+done.length+' 张 · 检出 '+done.filter(x=>x.d.verdict===1).length+' · 未检出 '+done.filter(x=>x.d.verdict===0).length+' · 待复核 '+done.filter(x=>x.d.verdict===-1).length:'')
 put('list',entries.map((item,i)=>!visible(item)?'':'<button class="'+(current===item?'':'alt')+'" aria-pressed="'+(current===item)+'" onclick="'+(item.err?'retry('+i+')':'show('+i+',true)')+'" '+((!item.d&&!item.err)||saving?'disabled':'')+'>'+esc(item.name)+' · '+esc(item.d?labels[item.d.verdict]:item.err?'重试 · '+item.err:'处理中')+(item.written?' · 副本已锁定':item.dirty?' · 有修改':item.saved?' · 已登记':item.d&&!item.d.writable?' · 只读':'')+'</button>').join(''))
}
function snapshot(){
 return [...$('work').querySelectorAll('textarea,input,select')].map(n=>n.type==='checkbox'?n.checked:n.value)
}
function show(i,scroll=false){
 if(saving||busy||!entries[i]?.d)return
 clearIssues($('work'));$('workIssues').hidden=true
 $('review').hidden=true;$('inspect').hidden=false;resetProof()
 if(current){current.draft=snapshot();current.count=$('src').children.length}
 current=entries[i];let d=current.d;list();$('intro').hidden=true;$('register').hidden=$('detail').hidden=$('jump').hidden=false
 txt('filename',current.name);txt('editing',current.name+' · '+d.hash.slice(0,12))
 if(scroll&&innerWidth<781){$('detail').focus();$('detail').scrollIntoView({block:'start'})}
 $('preview').src=current.src
 txt('hash',d.format+' · '+d.size.join(' × ')+' px · SHA256 '+d.hash);txt('result',labels[d.verdict]);txt('risk',d.reason+' · '+d.votes+' / 6 个区域命中')
 marks=d.evidence.slice().sort((a,b)=>Number(b.hit)-Number(a.hit))
 put('words',marks.map((e,j)=>'<button class="alt" onclick="mark('+j+')"><small>'+parts[e.part]+' · '+(e.edge?'边缘':'内侧')+' · '+e.height+'%</small><br>'+esc(e.text)+'</button>').join('')||'<p>未读到文字</p>')
 mark(0)
 txt('status',d.status+(d.writable?' · 未发现阻止首次写入的结构':' · 只读 · '+(d.readonly||'受保护的原件'))+(d.original?' · 与本会话原件匹配 '+d.original.slice(0,12):''));txt('meta',JSON.stringify(d.metadata,null,2));$('meta').hidden=!d.metadata.length
 $('work').reset();put('src','');for(let k=0;k<(current.count||d.registered?.materials?.length||1);k++)add()
 if(!current.draft&&d.registered){
   const r=d.registered
   r.materials.forEach((m,i)=>$('src').children[i].querySelectorAll('input,textarea').forEach((n,j)=>n.value=m[j]))
   $('work').elements.ai.value=r.ai;$('work').elements.reviewer.value=r.reviewer
   $('work').elements.rights.checked=false
 }
 if(rPlan(d))for(const [k,v] of Object.entries(rPlan(d)))$('work').elements[k].value=v
 if(d.registered)$('work').elements.comment.value=d.registered.comment||''
 if(current.draft)[...$('work').querySelectorAll('textarea,input,select')].forEach((n,k)=>{if(n.type==='checkbox')n.checked=current.draft[k];else n.value=current.draft[k]})
 numberSources();txt('saved',current.dirty?'有未保存的修改':current.saved||'');$('one').hidden=!current.saved;$('one').href='/export?hash='+d.hash;lock(false)
}
function lock(b){
 saving=b;states()
 for(const n of $('work').querySelectorAll('input,textarea,select,button'))n.disabled=b||!!current.written
 $('write').disabled=b||!!current.written||!current.d.writable
 txt('why',b?'正在核对并保存…':current.written?'副本已锁定。请核对下方结果，保留原文件与授权材料。':current.d.writable?'写入前请确认来源及授权，填写制作方和编号。':'只读。已有声明、受保护的 PNG 或 JPEG 不可写入。')
 updateActions();list()
}
async function scan(files){
 if(reading||saving||busy)return say('请等当前批次处理完毕')
 reading=true;say();$('filter').value='all';$('files').disabled=true;let n=0
 $('bar').max=files.length;$('bar').value=0
 for(let f of files){
 let item={name:f.name,file:f};entries.push(item);list();txt('progress','本批核对 '+(++n)+' / '+files.length+' · '+f.name)
 try{
 if(f.size>10485760)throw Error('文件超过 10 MB，请选择符合限制的原始文件')
 if(!f.size)throw Error('空文件，重新选择静态 PNG 或 JPEG')
 let src=await new Promise((resolve,reject)=>{let fr=new FileReader();fr.onload=()=>resolve(fr.result);fr.onerror=reject;fr.readAsDataURL(f)})
 item.src=src;item.d=await api('scan',{raw:src.split(',')[1]})
 if(item.d.registered){
   const r=item.d.registered
   item.rights=r.rights;item.saved='已恢复登记 · '+r.rights;item.written=!!r.out
   if(r.out)item.receipt='<b>副本已锁定</b><p>可重新选入已下载文件复查与原件的关联。</p><code>副本 SHA256 '+esc(r.out)+'</code>'
 }
 if(!current||files.length===1)show(entries.length-1,files.length===1)
 }catch(e){item.err=(e instanceof TypeError?'连接失败':e.message)+'，请检查并重新选择文件'}$('bar').value=n;list()
 }
 reading=false;$('files').value='';$('files').disabled=false;txt('progress','处理完成 · 共 '+entries.length+' 张，失败 '+entries.filter(x=>x.err).length+' 张')
}
$('files').onchange=e=>scan([...e.target.files]);$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();scan([...e.dataTransfer.files])}
async function submitWork(write){
 if(saving||current.written||member?.role==='复核人'||current.d.task&&!current.resubmit)return
 if(reading){txt('saved','请等待当前批次处理完成后再登记。');return}
 let a=form('work');a.share=!!a.share;a.raw=current.src.split(',')[1];a.rights=!!a.rights;a.sources=[...$('src').children].map(f=>Object.fromEntries([...f.querySelectorAll('textarea,input')].map(n=>[n.name,n.value])))
 clearIssues($('work'))
 $('workIssues').hidden=true
 if(write&&checkWork())return
 lock(true)
 try{
   if(write&&member){
     const result=await api('submit',{...a,...current.resubmit})
     current.dirty=false;current.d.task=result.id;current.saved='已送审';current.resubmit=null
     await openCase(result.id)
     return
   }
   const d=await api(write?'write':'register',a,write)
   if(write){
     current.plan={label:a.label,producer:a.producer,code:a.code};current.written=true;current.rights='已确认'
     current.saved='已生成副本 · 请核对下方读回结果'

     txt('why','正在读回下载内容并核对七个字段…')
     try{current.receipt=await readback(d,a);save(d,'标识副本-'+current.d.hash.slice(0,8)+'.png')}
     catch{current.receipt='<b>副本已生成，自动读回未完成。请点击下方重新取回，校验成功后再下载。</b>'}
     for(const entry of entries)if(entry!==current&&entry.d?.hash===current.d.hash){
       entry.plan=current.plan;entry.written=true;entry.saved=current.saved;entry.rights=current.rights;entry.receipt=current.receipt;entry.dirty=false;entry.draft=null;entry.count=a.sources.length;entry.d.registered={materials:a.sources.map(s=>[s.origin,s.author,s.basis,s.scope]),ai:a.ai,reviewer:a.reviewer,comment:a.comment,plan:current.plan,rights:'已确认',out:true}
     }
   }
   else {current.d.registered={materials:d.src,ai:d.ai,reviewer:d.reviewer,comment:d.comment,plan:d.plan,rights:d.rights};current.saved='已登记 · '+d.rights;current.rights=d.rights}
   current.dirty=false;txt('saved',current.saved+(write?'':' · 可导出当前登记或继续补齐资料'));$('one').hidden=false
   refresh().catch(()=>{})
 }catch(e){
   if(e.fields&&Object.keys(e.fields).length){lock(false);workErrors(e.fields);return}
   txt('saved',problem(e))
 }finally{lock(false)}
}
$('work').addEventListener('input',e=>{
 if(!['rights','share'].includes(e.target.name)){
   $('work').elements.rights.checked=false
   $('work').elements.share.checked=false
 }
 dirty()
 if(!$('workIssues').hidden)checkWork(false)
})
$('work').onsubmit=e=>{e.preventDefault();run(()=>submitWork(false))}
window.addEventListener('beforeunload',e=>{if(saving||entries.some(x=>x.dirty)){e.preventDefault();e.returnValue=''}})

