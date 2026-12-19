const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto')
const {spawn,execFileSync}=require('child_process')
process.chdir(__dirname)
const root=fs.mkdtempSync(path.resolve('验收09-')),py=process.env.APP_PY||'python'
const dist=path.join(root,'独立运行')
fs.mkdirSync(dist)
const files=['启动.cmd','本机账号.cmd','launch.py','app.py','core.py','validation.py','desk.py','ocr.ps1','requirements.txt','index.html','style.css','ui.js','inspect.js','forms.js','desk.js']
for(const file of files){
 const data=fs.readFileSync(file)
 assert(!/8611|saig[-]hub|hub-start|saig-collaboration|虚拟账号|演示|演练|测试卡|虚构/.test(data.toString()),file)
 fs.writeFileSync(path.join(dist,file),data)
}
const env={...process.env,APP_PORT:'28125',APP_DATA:path.join(root,'临时库'),SAIG_HEADLESS:'1',PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'}
const url='http://127.0.0.1:28125'
const out=f=>path.join(root,f)
const report={files,start:new Date().toISOString(),tests:[],errors:[]}
console.log(root)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const python=args=>execFileSync(py,['-B',...args],{env,encoding:'utf8',windowsHide:true})
let server,browser,c,r,g,active
async function start(){
 if(await fetch(url+'/health').then(()=>true,()=>false))throw Error('端口已占用')
 server=spawn(py,['-B','launch.py'],{env,cwd:dist,windowsHide:true,stdio:'inherit'})
 for(let i=0;i<80;i++){
   if(server.exitCode!==null)throw Error('服务已退出')
   try{if((await (await fetch(url+'/health')).json()).version===9)return}catch{}
   await delay(150)
 }
 throw Error('无法启动')
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const s=server;await new Promise(resolve=>{s.once('exit',resolve);s.kill()})}}
const ok=(title,data=true)=>{assert(data,title);report.tests.push({title,data});console.log(title)}
const shot=async(p,f,fullPage=false)=>{await p.waitForTimeout(220);await p.screenshot({path:out(f+'.png'),fullPage})}
const download=async(p,sel,name)=>{
 const [d]=await Promise.all([p.waitForEvent('download'),p.click(sel)])
 await d.saveAs(out(name))
}
const page=async(w=1360,h=920,colorScheme='light')=>{
 const p=await browser.newPage({viewport:{width:w,height:h},colorScheme,hasTouch:true})
 p.on('pageerror',e=>{report.errors.push(e.message);console.log(e)})
 p.setDefaultTimeout(16000)
 await p.goto(url);await p.waitForFunction(()=>!!knownIdentity)
 return p
}
async function login(p,name,role,create=true){
 const secret=secrets[name]||=crypto.randomBytes(14).toString('hex')
 await p.click('#account')
 await p.fill('[name=name]',name);await p.fill('[name=password]',secret)
 await p.selectOption('[name=role]',role)
 await p.click(create?'button[value=signup]':'button[value=login]')
 await p.waitForFunction(n=>document.getElementById('identity').innerText.includes(n),name)
}
const secrets={}
const deny=async(p,route,data)=>{const res=await p.request.post(url+'/'+route,{data,headers:{'X-App':'25'}});assert.equal(res.status(),400);return (await res.json()).error}
const match=async(p,file)=>{await p.setInputFiles('#match',file);await p.locator('#matchResult').filter({hasText:'摘要匹配'}).waitFor()}
const notice=async(p,text)=>{active=p;await p.locator('.notice').filter({hasText:text}).first().click();await p.locator('#review').filter({hasText:text==='提交了作品'?'第 1 轮':text==='已重新送审'?'第 2 轮':text==='副本已验证'?'已验证并锁定':text}).waitFor()}
const fit=async p=>{const sizes=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);assert.equal(...sizes);return sizes}

async function run(scenario){
 try{
   python(['field_cards.py',out('新卡')])
   fs.copyFileSync(out('新卡/fe3e85be04.png'),out('远山海报.png'))
   await start()
   browser=await chromium.launch({channel:'msedge',headless:true})
   report.edge=browser.version()
   await scenario({page,login,notice,deny,match,download,fit,shot,root,out,ok,report,url,env,dist,py,python,stop,start,delay,browser,orig:out('远山海报.png'),wrong:out('新卡/9857c9e1ba.png')})
   assert.deepEqual(report.errors,[])
   report.completed=true
 }catch(e){process.exitCode=1;console.error(e)}
 finally{
   await browser?.close();await stop()
   report.end=new Date().toISOString()
   fs.writeFileSync(out('浏览器实测.json'),JSON.stringify(report,null,2))
 }
}
module.exports={run}
