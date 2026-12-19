"""仅限本机的可选协作。每轮送审冻结一份登记和检测快照。"""
from core import *
import hmac
from validation import account

init("""
create table if not exists accounts(
 name text primary key, role text not null, salt blob not null, verifier blob not null);
create table if not exists sessions(
 key text primary key, name text not null, expires integer not null);
create table if not exists reviews(
 id text, rev integer, creator text, reviewer text, hash text, stamp text, body text,
 state text, focus text default '', note text default '', decided text default '',
 out text default '', issued text default '', primary key(id,rev));
create index if not exists by_work on reviews(creator,hash);
create table if not exists copies(id text primary key, png blob not null);
create table if not exists notices(
 seq integer primary key, recipient text, id text, rev integer, stamp text, message text, seen integer default 0);
""")
def now():
    return datetime.now().astimezone().isoformat(timespec='seconds')

def identity(sid,token):
    if not token:return None
    with db() as c:
        u=c.execute('select name,role from accounts join sessions using(name) where key=? and expires>?',
                    (digest((sid+token).encode()),time.time())).fetchone()
        return dict(u) if u else None

def auth(path,a,sid,token):
    with db(True) as c:
        c.execute('delete from sessions where expires<=?',(time.time(),))
        key=digest((sid+token).encode())
        if path=='/logout':
            c.execute('delete from sessions where key=?',(key,))
            return dict(_credential='')
        name,password=account(a,path=='/signup')
        u=c.execute('select * from accounts where name=?',(name,)).fetchone()
        salt=u['salt'] if u else secrets.token_bytes(16)
        check=hashlib.scrypt(password.encode(),salt=salt,n=16384,r=8,p=1)
        if path=='/signup':
            if u:raise Issues({'name':'该账号已注册，请直接登录或换一个账号'})
            require(a.get('role') in ('创作者','复核人'))
            c.execute('insert into accounts values(?,?,?,?)',(name,a['role'],salt,check))
        else:
            if not u or not hmac.compare_digest(u['verifier'],check):raise Issues({'password':'账号或密码不匹配，请核对账号后重新输入密码'})
        c.execute('delete from sessions where key=?',(key,))
        fresh=secrets.token_hex(32)
        c.execute('insert into sessions values(?,?,?)',(digest((sid+fresh).encode()),name,int(time.time())+604800))
        return dict(_credential=fresh)

def notify(c,r,to,msg):
    c.execute('insert into notices(recipient,id,rev,stamp,message) values(?,?,?,?,?)',
              (to,r['id'],r['rev'],now(),msg))

def inbox(user):
    if not user:return dict(user=None)
    name=user['name']
    with db() as c:
        tasks=c.execute("""select id,rev,state,creator,reviewer,hash,stamp,focus from reviews r
          where (creator=? or reviewer=?) and rev=(select max(rev) from reviews where id=r.id)
          order by stamp desc,rowid desc""",(name,name))
        msgs=c.execute('select * from notices where recipient=? order by seen,seq desc limit 50',(name,))
        return dict(user=user,tasks=list(map(dict,tasks)),messages=list(map(dict,msgs)),
          reviewers=[u[0] for u in c.execute("select name from accounts where role='复核人' order by name")] if user['role']=='创作者' else [])

def access(c,user,a,latest=True):
    require(user,'请登录本机账号')
    r=c.execute('select * from reviews where id=? and (creator=? or reviewer=?) order by rev desc limit 1',
                (a.get('id'),user['name'],user['name'])).fetchone()
    require(r,'任务不存在或无权访问')
    if latest:require(r['rev']==a.get('rev'),'版本已变化，请重新打开任务')
    return dict(r)

def detail(c,user,a):
    r=access(c,user,a,False)
    r['body']=unpack(r['body'])
    r['history']=[]
    for old in c.execute('select rev,hash,body,stamp,focus,note,decided,state from reviews where id=? and rev<? order by rev desc',(r['id'],r['rev'])):
        data=dict(old)
        v=unpack(data.pop('body'))
        data['snapshot']={k:v[k] for k in ('src','plan','ai','reason','verdict','status','comment','size')}
        r['history'].append(data)
    c.execute('update notices set seen=1 where recipient=? and id=?',(user['name'],r['id']))
    return r

def submit(c,user,a,d):
    require(user and user['role']=='创作者','仅创作者可送审')
    require(d['rights']=='已确认' and a.get('share') is True,'请确认全部来源授权与本机共享范围')
    require(d['writable'],d['readonly'] or '此原件只读')
    require(d['comment'],'请说明显式标识的位置及人工核对结果')
    name=user['name']
    reviewer=d['reviewer']
    require(c.execute("select 1 from accounts where name=? and role='复核人'",(reviewer,)).fetchone(),'请选择已注册的复核人')
    rid,rev=uid(),1
    if a.get('id'):
        prev=access(c,user,a)
        require(prev['creator']==name and prev['state']=='需修改','仅退回的任务可以重新送审')
        require(reviewer==prev['reviewer'],'复查需交回原复核人')
        rid,rev=prev['id'],prev['rev']+1
    existing=c.execute('select id from reviews where creator=? and hash=? and id<>?',(name,d['hash'],rid)).fetchone()
    require(not existing,'此原件已有任务，请从协作记录打开')
    c.execute("""insert into reviews(id,rev,creator,reviewer,hash,stamp,body,state)
        values(?,?,?,?,?,?,?,?)""",(rid,rev,name,reviewer,d['hash'],now(),pack(d),'待复核'))
    notify(c,dict(id=rid,rev=rev),reviewer,name+(' 已重新送审' if rev>1 else ' 提交了作品'))
    return dict(id=rid,rev=rev)

def decide(c,user,a):
    r=access(c,user,a)
    require(user['name']==r['reviewer'] and r['state']=='待复核','仅指定复核人可处理待复核任务')
    if not isinstance(a.get('note'),str) or not 1<=len(a['note'].strip())<=500:raise Issues({'note':'请写明修改位置或通过依据，限 500 字'})
    note=clean(a.get('note'),500)
    focus=a.get('focus')
    require(focus in ('显式标识','隐式字段','授权来源','三项通过'),'请指定需要修改的项目')
    if focus=='三项通过':
        require(digest(base64.b64decode(a.get('raw',''),validate=True))==r['hash'],'请重新选入本轮原件并核对画面')
        require(isinstance(a.get('checks'),list) and len(a['checks'])==3 and all(x is True for x in a['checks']),'请逐项核对显式标识、隐式字段与授权来源')
        state='已通过'
    else:state='需修改'
    c.execute('update reviews set state=?,focus=?,note=?,decided=? where id=? and rev=?',
              (state,focus,note,now(),r['id'],r['rev']))
    notify(c,r,r['creator'],user['name']+' · '+state+' · '+focus+' · '+note[:70])
    return dict(id=r['id'],rev=r['rev'])

def team_export(c,user,a):
    if a.get('id'):return [access(c,user,a,False)]
    require(user)
    return c.execute("""select * from reviews r where (creator=? or reviewer=?)
        and rev=(select max(rev) from reviews where id=r.id) order by stamp,id""",(user['name'],user['name'])).fetchall()


