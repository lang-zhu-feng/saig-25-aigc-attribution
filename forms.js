// 字段错误与焦点定位。来源按行编号，服务端返回相同键名。
let issueId=0
function clearField(el){
 if(!el)return
 const id=el.getAttribute('aria-errormessage')
 if(id)$(id)?.remove()
 el.removeAttribute('aria-invalid');el.removeAttribute('aria-errormessage')
 if(id)el.removeAttribute('aria-describedby')
}
function clearIssues(parent){parent.querySelectorAll('[aria-invalid]').forEach(clearField)}
function locate(el){
 if(!el)return
 el.focus({preventScroll:true})
 el.scrollIntoView({block:'center',inline:'nearest'})
}
function displayIssues(errors,focus=true){
 let first=null
 for(const [el,msg] of errors){
   if(!el||!msg)continue
   clearField(el)
   const line=document.createElement('span')
   line.id='issue-'+(++issueId);line.className='invalid';line.textContent=msg
   el.setAttribute('aria-invalid','true');el.setAttribute('aria-errormessage',line.id);el.setAttribute('aria-describedby',line.id)
   ;(el.closest('label')||el.parentElement).append(line)
   first||=el
 }
 if(focus)locate(first)
 return !!first
}
function numberSources(){
 Array.from($('src').children).forEach((f,i)=>f.querySelector('legend').textContent='素材来源 '+(i+1))
}
function workErrors(errs,focus=true){
 const errors=[]
 const controls=$('work').querySelectorAll('textarea,input,select')
 for(const el of controls){
  const fs=el.closest('fieldset')
  const key=(fs?[...$('src').children].indexOf(fs)+'.':'')+el.name
  if(errs[key])errors.push([el,errs[key]])
 }
 if(errs.sources)errors.push([$('work').querySelector('button'),errs.sources])
 $('workIssues').hidden=!errors.length
 if(errors.length){
   put('workIssues','<strong>'+esc(current.name)+' · 请补齐或修正 '+errors.length+' 项</strong>')
   for(const [el,message] of errors){
     const button=document.createElement('button')
     button.type='button';button.className='link';button.textContent=message
     button.onclick=()=>locate(el);$('workIssues').append(button)
   }
   txt('saved','请补齐或修正 '+errors.length+' 项 · '+errors.map(([el,v])=>el.name==='rights'?'我已核对来源及写入授权':v).join(' / '))
 }
 return displayIssues(errors,focus)
}
function checkWork(focus=true){
 clearIssues($('work'))
 const errs={},els=$('work').elements,team=!!member
 const hints={origin:'补充素材位置或原稿编号',author:'填写权利人或机构',basis:'填写授权依据、自制说明或许可链接',scope:'写明可用范围，如发布渠道和期限'}
 Array.from($('src').children).forEach((fs,i)=>{
  for(const [key,hint] of Object.entries(hints))if(!fs.querySelector('[name='+key+']').value.trim())errs[i+'.'+key]='素材 '+(i+1)+' · '+hint
 })
 if(!els.ai.value.trim())errs.ai='说明 AI 参与了哪些环节'
 if(!els.reviewer.value.trim())errs.reviewer=team?'选择本机已注册复核人':'填写复核人或自查编号'
 if(team&&els.reviewer.value.trim()&&![...$('reviewers').options].some(option=>option.value===els.reviewer.value.trim().toLowerCase()))errs.reviewer='请从列表选择本机复核人，或请对方先在独立浏览器注册复核人账号'
 if(team&&!els.comment.value.trim())errs.comment='记录画面中提示的位置和清晰度，未检出时写明人工核对结果'
 if(team&&!els.share.checked)errs.share='送审前请确认共享范围，未获许可可先保存登记'
 if(!els.rights.checked)errs.rights='请确认来源及写入授权，依据不足可先保存登记'
 for(const [key,label] of [['producer','制作方编码'],['code','制作编号']]){
   const v=els[key].value.trim()
   if(!v)errs[key]='填写'+label
   else if(!/^[A-Za-z0-9_:@./+\-]+$/.test(v))errs[key]=label+'仅可使用英文字母、数字及 _ : @ . / + -'
 }
 return workErrors(errs,focus)
}
function credentialsErrors(){
 const {name,password}=form('credentials'),errors={}
 if(!/^[a-z0-9一-鿿_-]{2,24}$/i.test(name.trim())||!/[a-z0-9一-鿿]/i.test(name.trim()))
   errors.name='账号用 2–24 位中文、字母、数字、减号或下划线，至少含一个文字或数字'
 if([...password.trim()].length<10||[...password].length>100)
   errors.password='密码需 10–100 个字符，首尾空格不计入最低长度'
 return errors
}
function authErrors(errors){
 const pairs=Object.entries(errors).map(([k,msg])=>[$('credentials').elements[k],msg])
 txt('authError',pairs.length?'请修正标出的 '+pairs.length+' 项':'')
 return displayIssues(pairs)
}
$('credentials').oninput=e=>{
 if(!credentialsErrors()[e.target.name])clearField(e.target)
 if(!$('credentials').querySelector('[aria-invalid]'))txt('authError','')
}
$('signin').onclose=()=>{$('credentials').elements.password.value='';clearIssues($('credentials'));txt('authError','')}
$('credentials').onsubmit=async e=>{
 e.preventDefault()
 const el=$('credentials'),action=e.submitter?.value||'login'
 clearIssues(el)
 if(authErrors(credentialsErrors()))return
 const buttons=el.querySelectorAll('button')
 buttons.forEach(b=>b.disabled=true)
 try{
  await api(action,form('credentials'))
  el.elements.password.value=''
  const info=await api('inbox')
  if(!info.user)throw Error('浏览器未保存登录状态，请允许本机 Cookie 后重新登录')
  sessionStorage.setItem('entered',action==='signup'?'注册成功':'登录成功')
  location.reload()
 }catch(err){
  el.elements.password.value=''
  if(!err.fields||!authErrors(err.fields))txt('authError',problem(err)+'。请重新输入密码后重试。')
 }finally{buttons.forEach(b=>b.disabled=false)}
}
let previousRecords='',restoreHash=''
function showRecords(records){
 const key=JSON.stringify(records)
 if(previousRecords===key)return
 previousRecords=key
 $('recent').hidden=!records.length
 put('records',records.map(r=>'<button type="button" class="alt" data-hash="'+r.hash+'">'+r.format+' · '+r.size.join(' × ')+' · '+r.state+'<br><small>'+r.hash.slice(0,12)+' · '+r.count+' 项来源 · '+r.stamp.slice(5,16).replace('T',' ')+'</small></button>').join(''))
}
$('records').onclick=e=>{
 const b=e.target.closest('button')
 if(!b)return
 restoreHash=b.dataset.hash;$('restoreLabel').hidden=false
 txt('restoreState','请选择摘要以 '+restoreHash.slice(0,12)+' 开头的原件')
 $('restoreFile').value='';locate($('restoreFile'))
}
$('restoreFile').onchange=()=>run(async()=>{
 const f=$('restoreFile').files[0]
 if(!f)return
 if(f.size>10485760||await sha256(f)!==restoreHash){txt('restoreState','原件不匹配，请选回保存登记时的文件。');return}
 txt('restoreState','摘要匹配，正在恢复登记…')
 await scan([f])
 txt('restoreState',current?.d.hash===restoreHash?'已恢复，请核对来源与当前状态。':'恢复未完成，请查看检查队列。')
})



