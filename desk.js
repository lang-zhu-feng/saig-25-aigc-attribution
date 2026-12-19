let member=null, task=null, proofTarget=null, selectedRaw='', polling=false, busy=false
const rPlan=d=>d.registered?.plan
const positionOf=e=>{
 const [x,y,w,h]=e.box
 const vertical=y+h/2<32?'上':y+h/2>68?'下':''
 const side=x+w/2<36?'左':x+w/2>64?'右':''
 return side&&vertical?side+vertical+'角':(side||vertical||'中')+'部'
}
const sha256=async f=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('')
function rawFile(f){
 if(!f||f.size>10485760)throw Error('请选入 10 MB 以内的文件')
 return new Promise((resolve,reject)=>{
   let reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('读取失败，请重选'));reader.readAsDataURL(f)
 })
}
function retry(i){
 if(reading||saving)return
 const [bad]=entries.splice(i,1)
 $('filter').value='all';scan([bad.file])
}
function resetProof(target){
 clearIssues($('verify'));proofTarget=target
 $('verify').hidden=!target
 for(const id of ['originalFile','copyFile','csvFile'])$(id).value=''
 txt('proof','')
}
function updateActions(){
 const d=current.d,team=!!member,reader=member?.role==='复核人'
 const locked=!!d.task&&!current.resubmit
 $('register').hidden=reader||locked
 $('plan').hidden=!d.writable
 $('revision').hidden=!current.revision
 if(current.revision)txt('revision',current.revision)
 $('goRegister').hidden=reader||locked
 $('consent').hidden=!team
 $('write').textContent=team?(current.resubmit?'重新送审':'提交复核'):'下载带标识副本'
 $('work').elements.reviewer.placeholder=team?'选择已注册复核人':'填写复核人或自查编号'
 if(locked)for(const el of $('work').elements)el.disabled=true
 if(current.resubmit)$('work').elements.reviewer.readOnly=true
 else $('work').elements.reviewer.readOnly=false
 const action=reader?'从协作记录打开被指派的任务。':locked?'已关联协作任务，请查看当前版本。':current.written?'登记已锁定，可取回副本，或用硬盘文件复验。':!d.writable?'只读 · '+d.readonly+'。仍可保存来源。':current.resubmit?'修改后重新确认授权，交回原复核人。':team?'记录画面核对结果，选择指定复核人后送审。':'先核对清晰度和素材授权，再填写制作编号。'
 put('next',(locked?'<button class="link" type="button" onclick="run(()=>openCase(current.d.task))">查看复核记录 →</button> ':'')+esc(action))
 if(!saving)txt('why',action)
 $('one').hidden=!current.saved||locked||!!current.dirty
 put('recover',current.written&&!member&&rPlanOrActive()?'<button class="alt" id="recoverBtn" onclick="run(recover)">重新取回已验证副本</button>':'')
 if(!member&&current.written&&!$('inspect').hidden&&proofTarget?.hash!==d.hash)resetProof({hash:d.hash})
}
function rPlanOrActive(){return current.plan||rPlan(current.d)}
async function recover(){
 if(saving)return
 lock(true)
 try{
  const blob=await api('recover',{raw:current.src.split(',')[1]},true)
  current.receipt=await readback(blob,rPlanOrActive())
  save(blob,'标识副本-'+current.d.hash.slice(0,8)+'.png')
 }finally{lock(false)}
}
$('verifyBtn').onclick=async()=>{
 const t=proofTarget
 const [orig,copy,csv]=['originalFile','copyFile','csvFile'].map(id=>$(id).files[0])
 const done=[]
 try{
   clearIssues($('verify'))
   const errors=[$('originalFile'),$('copyFile'),$('csvFile')].map((n,i)=>[n,!n.files[0]?'请选择'+['原件','授权副本','对应单件表'][i]:n.files[0].size>10485760?'文件超过 10 MB':''])
   if(displayIssues(errors))throw Error('请先按提示选齐三份文件')
   if([orig,copy,csv].some(f=>f.size>10485760))throw Error('单个文件限 10 MB')
   if(await sha256(orig)!==t.hash){displayIssues([[$('originalFile'),'摘要不符，请重选本轮原件']]);throw Error('原件摘要不符，请选本轮原件')}
   done.push('原件 SHA256 一致')
   const receipt=await api('readback',{...t,raw:await rawFile(copy)})
   if(receipt.original!==t.hash||receipt.copy!==await sha256(copy))throw Error('副本摘要不符，请重新取回')
   done.push('副本 SHA256 一致，七字段已读回')
   const result=await api('verify-csv',{...t,sha:await sha256(csv)})
   done.push('登记表一致，'+result.count+' 条来源')
   if(proofTarget===t)put('proof','<b>三份文件核验通过</b><p>'+done.join(' · ')+'</p><pre>'+esc(JSON.stringify(receipt.fields,null,2))+'</pre>')
 }catch(e){if(proofTarget===t){if(done.length&&!(e instanceof TypeError))displayIssues([[done.length===1?$('copyFile'):$('csvFile'),problem(e)]]);txt('proof',done.concat(problem(e)).join(' · '))}}
}
for(const el of $('verify').querySelectorAll('input'))el.onchange=()=>{clearField(el);txt('proof','文件已更换，请核验')}
$('account').onclick=()=>run(async()=>{
 if(reading||saving||entries.some(x=>x.dirty))throw Error('请先等检测结束并保存修改，再切换身份')
 if(member){await api('logout',{});location.reload()}
 else $('signin').showModal()
})
let knownIdentity,initial=true
async function refresh(){
 if(polling)return
 polling=true
 try{
   const data=await api('inbox')
   const identity=data.user?.name||'guest:'
   if(knownIdentity&&identity!==knownIdentity){
     document.querySelector('main').replaceChildren()
     window.onbeforeunload=null
     for(const x of entries)x.dirty=false
     location.reload();return
   }
   knownIdentity=identity
   member=data.user
   showRecords(data.saved||[])
   if(initial){
     initial=false
     const entry=sessionStorage.getItem('entered')
     sessionStorage.removeItem('entered')
     if(member&&entry)txt('progress',entry+' · '+(member.role==='复核人'?'从协作记录打开待办':'请选择作品或继续复核'))
     if(location.hash==='#account'){
       history.replaceState(null,'',location.pathname)
       if(!member)$('signin').showModal()
     }
   }
   if(!member)return
   $('mail').hidden=false
   txt('identity',member.name+' · '+member.role);txt('account','退出')
   txt('subtitle',member.role==='创作者'?'选择原件后登记并送审。已提交的作品可从协作记录继续。':'打开指定任务，选择同一原件核对画面，逐项复核并留下意见。')
   put('reviewers',data.reviewers.map(x=>'<option value="'+esc(x)+'"></option>').join(''))
   const messages=data.messages.filter(m=>!m.seen)
   if(!$('alerts').contains(document.activeElement))put('alerts',messages.map(m=>'<button class="notice" onclick="run(()=>openCase(\''+m.id+'\'))">新消息　'+esc(m.message)+' · 第 '+m.rev+' 轮</button>').join('')||'<small>暂无未读通知</small>')
   if(!$('tasks').contains(document.activeElement))put('tasks',data.tasks.map(t=>'<button class="task alt" data-id="'+t.id+'" onclick="run(()=>openCase(\''+t.id+'\'))"><b>'+t.id.slice(0,8)+'　'+t.state+'</b><br><small>第 '+t.rev+' 轮 · '+esc(t.creator)+' → '+esc(t.reviewer)+'</small></button>').join('')||'<p>还没有送审记录</p>')
   if(task&&!$('review').hidden&&data.tasks.some(t=>t.id===task.id&&(t.rev!==task.rev||t.state!==task.state)))$('changed').hidden=false
 }finally{polling=false}
}
$('refresh').onclick=()=>run(refresh)
run(refresh)
setInterval(()=>{if(!document.hidden)refresh().catch(()=>{if(member)txt('alerts','连接中断，请点刷新重试')})},3000)
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)run(refresh)})
const stamp=v=>v.slice(0,19).replace('T',' ')
const ref=()=>({id:task.id,rev:task.rev})
function displayFields(plan){
 return {Label:plan.label,ContentProducer:plan.producer,ProduceID:plan.code,ReservedCode1:'',ContentPropagator:plan.producer,PropagateID:plan.code,ReservedCode2:''}
}
function fieldView(plan){
 return '<dl>'+Object.entries(displayFields(plan)).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v||'（空）')+'</dd></div>').join('')+'</dl>'
}
function sources(v){
 return v.src.map((s,i)=>'<article class="source"><b>素材 '+(i+1)+'　'+esc(s[0])+'</b><div>权利人　'+esc(s[1])+'</div><div>依据　'+esc(s[2])+'</div><div>范围　'+esc(s[3])+'</div></article>').join('')
}
function historyView(r){
 return r.history.map(h=>'<details class="history"><summary>第 '+h.rev+' 轮 · '+esc(h.focus)+' · '+esc(h.note)+'</summary><p>'+stamp(h.decided)+' · 原件 '+h.hash+'</p><p>'+esc(h.snapshot.reason)+' / '+esc(h.snapshot.comment)+' / '+esc(h.snapshot.ai)+'</p>'+fieldView(h.snapshot.plan)+sources(h.snapshot)+'</details>').join('')
}
async function openCase(id){
 if(busy||reading)throw Error('请等待当前操作完成')
 const r=await api('case',{id})
 task=r;selectedRaw=''
 for(const item of entries)if(item.d?.hash===r.hash)item.d.task=r.id
 $('inspect').hidden=true;$('review').hidden=false
 const d=r.body, check=member.role==='复核人'&&r.state==='待复核', issue=member.role==='创作者'&&r.state==='已通过'
 const edit=member.role==='创作者'&&r.state==='需修改'
 const next=check?'选择原件，逐项核对后通过或退回。':edit?'选入原件或修订图，按意见修改后重新送审。':issue?'选入同一原件，再次确认授权后生成副本。':r.out?'副本已锁定，可随时重新取回，或从硬盘核对。':r.state==='需修改'?'等待创作者修改并重送。':r.state==='待复核'?'等待指定复核人处理。':'等待创作者生成授权副本。'
 const words=d.evidence.map((e,i)=>'<button class="alt" onclick="taskMark('+i+')">'+esc(e.text)+' · '+positionOf(e)+' · '+e.height+'%</button>').join('')
 put('review',`
  <div class="row"><h2>复核单 ${r.id.slice(0,8)}</h2><span class="pill">第 ${r.rev} 轮 · ${r.state}</span><button class="link right" onclick="closeCase()">返回选图</button></div>
  <p>${esc(r.creator)} → ${esc(r.reviewer)}　${stamp(r.stamp)}</p>
  <button hidden id="changed" onclick="run(()=>openCase(task.id))">进度已更新，打开最新版本</button>
  <article class="advice">${next}${r.note?'<br><b>'+esc(r.focus)+' · '+esc(r.note)+'</b><br>'+stamp(r.decided):''}</article>
  ${historyView(r)}
  <h3>01　显式标识 · ${labels[d.verdict]}</h3>
  <p>${esc(d.reason)}　人工记录　${esc(d.comment)}</p>
  <details><summary>原件 SHA256 · ${r.hash.slice(0,14)}…</summary><code>${r.hash}</code></details>
  <label>${edit?'选择修订图或本轮原件':'定位原件，核对画面'}<input type="file" id="match" accept="image/png,image/jpeg"></label>
  <p id="matchResult">请选择本轮原件核对摘要。原件不入库。</p>
  <div class="two evidence"><div id="casePhoto" hidden><img id="caseImg" alt="本轮原件"><div id="caseRect"></div></div><div id="caseWords">${words||'未识别出文字，请手动核对'}</div></div>
  ${edit?'<button id="editCase" disabled>修改登记并复查</button>':''}
  <hr><h3>02　隐式字段 · 原件${esc(d.status)}</h3>
  <p>${r.out?'已写入副本':'拟写入副本'} · 只添加声明，保留原件与画面</p>${fieldView(d.plan)}
  <hr><h3>03　授权来源 · ${d.src.length} 项</h3>
  <p>AI 参与　${esc(d.ai)} · 创作者${esc(d.rights)}授权</p>${sources(d)}
  ${check?`<form id="decision" novalidate><h3>复核意见</h3>
    <div class="row">${['画面位置与清晰度','隐式七字段','全部来源与范围'].map(x=>'<label><input type="checkbox" name="tick"> '+x+'</label>').join('')}</div>
    <label>通过依据或具体修改位置<textarea name="note" rows="2" maxlength="500" required></textarea></label>
    <div class="row"><select name="focus" aria-label="退回修改项"><option>授权来源</option><option>显式标识</option><option>隐式字段</option></select><button class="alt" value="return">退回修改</button><button value="pass">三项通过</button></div></form>`:''}
  ${issue?'<label><input type="checkbox" id="allow"> 再次确认已获授权，同意在本机保存副本，供双方取回</label><button id="issue">生成并下载授权副本</button>':''}
  ${r.out?'<article id="delivered"><b>已验证并锁定 · 七字段一致</b><p>副本 SHA256　'+r.out+'</p><button id="take">取回已验证副本</button></article>':''}
  <a id="caseCsv" class="btn alt" href="/export?id=${r.id}">导出本轮登记表 ↓</a>
  <p id="caseError" role="status"></p>`)
 resetProof(r.out?{...ref(),hash:r.hash}:null)
 $('match').onchange=()=>run(async()=>{clearField($('match'));await matchOriginal(r,edit)})
 $('review').oninput=e=>{clearField(e.target);txt('caseError','')}
 if(check)$('decision').oninput=e=>{if(e.target.type==='checkbox'?e.target.checked:e.target.value.trim())clearField(e.target)}
 
 if(check)$('decision').onsubmit=e=>{
   e.preventDefault()
   const a=form('decision')
   a.focus=e.submitter.value==='pass'?'三项通过':a.focus
   a.checks=[...$('decision').querySelectorAll('[name=tick]')].map(n=>n.checked)
   clearIssues($('review'))
   const errors=[]
   if(a.focus==='三项通过'){
     if(!selectedRaw)errors.push([$('match'),'请选入本轮原件并核对画面'])
     $('decision').querySelectorAll('[name=tick]').forEach((el,i)=>{if(!a.checks[i])errors.push([el,'请核对并确认'+['画面','七字段','授权'][i]])})
   }
   if(!a.note.trim())errors.push([$('decision').elements.note,'请写明修改位置或通过依据'])
   if(displayIssues(errors)){txt('caseError',(selectedRaw?'':'请匹配本轮原件。')+'请逐项检查标出的 '+errors.length+' 处问题');return}
   doTask(async()=>{await api('decision',{...ref(),...a,raw:selectedRaw})})
 }
 if(edit)$('editCase').onclick=()=>run(()=>editTask(r))
 if(issue)$('issue').onclick=()=>{
   clearIssues($('review'))
   if(displayIssues([[$('match'),!selectedRaw&&'请选择本轮原件'],[$('allow'),!$('allow').checked&&'请核实授权与副本留存许可']])){
     txt('caseError','请核对原件和授权后再生成');return
   }
   doTask(()=>downloadTeam('issue'))
 }
 if(r.out)$('take').onclick=()=>doTask(()=>downloadTeam('copy'))
 $('review').focus({preventScroll:true});$('review').scrollIntoView({block:'start'})
 await refresh()
}
function closeCase(){
 if(busy)return
 $('review').hidden=true;$('inspect').hidden=false
 resetProof()
 if(current)updateActions()
}
function taskMark(i){
 const e=task.body.evidence[i]
 $('caseRect').hidden=!e
 if(!e)return
 const [x,y,w,h]=e.box
 $('caseRect').style.cssText='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%'
 document.querySelectorAll('#caseWords button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
}
async function matchOriginal(r,edit){
 const f=$('match').files[0]
 selectedRaw='';$('casePhoto').hidden=true
 if(edit)$('editCase').disabled=true
 if(!f)return
 if(f.size>10485760){txt('matchResult','原件超过 10 MB，请重选');return}
 const matches=await sha256(f)===r.hash
 if(task!==r||$('match').files[0]!==f)return
 if(matches){
   const raw=await rawFile(f)
   if(task!==r||$('match').files[0]!==f)return
   selectedRaw=raw
   $('caseImg').src='data:image/png;base64,'+selectedRaw;$('casePhoto').hidden=false;taskMark(0)
 }
 txt('matchResult',matches?'原件摘要匹配 · 点击文字可定位':edit?'已换图，将重新检测并保留上一轮记录':'原件不匹配，请重选本轮原文件')
 if(edit)$('editCase').disabled=false
}
async function editTask(r){
 if(entries.some(x=>x.dirty))throw Error('请先保存队列中的修改')
 const f=$('match').files[0]
 if(!f||reading||saving)return
 await scan([f])
 const item=entries.at(-1)
 if(!item.d||!item.d.writable||item.d.task&&item.d.task!==r.id){await openCase(r.id);txt('caseError','该修订图不可用，请重选。'+(item.err||item.d?.readonly||'此图属于另一任务'));return}
 const d=r.body
 if(!item.d.registered||item.d.hash!==r.hash)item.d.registered={materials:d.src,reviewer:r.reviewer,ai:d.ai,comment:'',plan:d.plan,rights:'待核实'}
 item.resubmit={id:r.id,rev:r.rev}
 item.revision='第 '+r.rev+' 轮退回 · '+r.focus+' · '+r.note
 item.draft=null;current=null
 show(entries.length-1,true)
 txt('next',item.revision)
 const field=r.focus==='授权来源'?$('src').querySelector('textarea'):r.focus==='隐式字段'?$('work').elements.producer:$('work').elements.comment
 locate(field)
 $('work').elements.rights.checked=false;$('work').elements.share.checked=false
}
async function doTask(action){
 if(busy)return
 busy=true
 txt('caseError','正在核验…')
 try{
   await action()
   busy=false
   await openCase(task.id)
 }catch(e){txt('caseError',e instanceof TypeError?'连接中断，请重新打开记录确认进度后重试':e.message)}
 finally{busy=false}
}
async function downloadTeam(path){
 const opts=path==='issue'?{rights:$('allow').checked,raw:selectedRaw}:{}
 const blob=await api(path,{...ref(),...opts},true)
 const v=await api('readback',{...ref(),hash:task.hash,raw:await rawFile(blob)})
 const expected=displayFields(task.body.plan)
 if(v.copy!==await sha256(blob)||v.original!==task.hash||!Object.keys(expected).every(k=>v.fields[k]===expected[k]))throw Error('校验失败，请重新打开复核单')
 save(blob,'标识副本-'+task.id+'.png')
}



