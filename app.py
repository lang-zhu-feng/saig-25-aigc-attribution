from core import *
import struct,zlib,subprocess,tempfile
import unicodedata
import desk
from validation import registration_issues
from PIL import Image,ImageOps
init('''create table if not exists reports(sid text,hash text,info text,primary key(sid,hash));
create table if not exists works(sid text,hash text,stamp text,body text,out text,primary key(sid,hash))''')
KEYS=['Label','ContentProducer','ProduceID','ReservedCode1','ContentPropagator','PropagateID','ReservedCode2']
def chunk(k,v):return struct.pack('>I',len(v))+k+v+struct.pack('>I',zlib.crc32(k+v))
def chunks(b):
    i=8
    while i<len(b):
        n=int.from_bytes(b[i:i+4],'big')
        k=b[i+4:i+8]
        require(i+12+n<=len(b) and b[i:i+12+n]==chunk(k,b[i+8:i+8+n]),'PNG 区块损坏')
        yield k,b[i+8:i+8+n]
        i+=12+n
        if k==b'IEND':
            require(i==len(b),'文件尾存在附加内容')
            return
    raise ValueError('PNG 不完整')
def protection(text):
    normalized=unicodedata.normalize('NFKC',text).casefold()
    normalized=re.sub(r'[^a-z0-9一-龥]','',normalized)
    return bool(re.search('aigc|c2pa|jumb|signature|contentcredentials|contentproducer|contentpropagator|produceid|propagateid|reservedcode[12]|人工智能生成|人工智能合成|ai生成|ai合成|aigenerated|aisynthesized|数字签名',normalized))
def inspect_png(parts):
    # 每个原始文本块独立核查，包含重复键及位于 IDAT 后的块。
    names=[k for k,v in parts]
    require(names[0]==b'IHDR' and names.count(b'IHDR')==1 and len(parts[0][1])==13 and parts[-1]==(b'IEND',b''),'PNG 文件头尾异常')
    require(b'IDAT' in names and names.count(b'PLTE')<=1,'PNG 数据不完整')
    start=names.index(b'IDAT')
    require(all(k==b'IDAT' for k in names[start:start+names.count(b'IDAT')]),'PNG 图像区块不连续')
    raw=[]
    locked=False
    causes=[]
    seen=set()
    for k,v in parts:
        if k in (b'IHDR',b'PLTE',b'IDAT',b'IEND',b'tRNS',b'gAMA',b'pHYs',b'sRGB',b'cHRM',b'bKGD',b'sBIT',b'tIME'):continue
        if k not in (b'tEXt',b'iTXt',b'zTXt'):
            causes.append('未验证区块 '+k.decode('ascii','replace'))
            locked=True
            continue
        key,sep,body=v.partition(b'\0')
        require(1<=len(key)<=79 and sep,'PNG 文本块异常')
        if key in seen:causes.append('重复文本键')
        if key==b'AIGC':causes.append('已有 AIGC 声明键')
        if key in seen or key not in [b'Author',b'Title',b'Description',b'Copyright',b'Software',b'Comment']:locked=True
        seen.add(key)
        compressed=False
        if k==b'iTXt':
            require(len(body)>=4 and body[0] in (0,1) and body[1]==0,'iTXt 格式错误')
            compressed=body[0]==1
            lang,translated,body=body[2:].split(b'\0',2)
            if lang or translated:locked=True
        elif k==b'zTXt':
            require(body[:1]==b'\0','zTXt 格式错误')
            compressed=True
            body=body[1:]
        if compressed:
            causes.append('含压缩文本')
            locked=True
            dec=zlib.decompressobj()
            body=dec.decompress(body,1048577)
            require(dec.eof and not dec.unused_data and len(body)<=1048576,'元数据压缩结构异常')
        if b'\0' in body:locked=True
        try:value=body.decode('utf8')
        except UnicodeDecodeError:
            locked=True
            value=body.decode('latin1')
        if protection(value) or protection(key.decode('latin1')):locked=True
        if any(char in value for char in ('{','}','<','>','\\')):locked=True
        raw.append(value)
    return raw,locked,causes
def decode(b):
    require(0<len(b)<=10485760,'文件限 10 MB')
    try:
        im=Image.open(io.BytesIO(b),formats=['PNG','JPEG'])
        require(im.width*im.height<=14000000 and getattr(im,'n_frames',1)==1,'仅支持单张静态图，限 1400 万像素')
        t=im.format
        if t=='PNG':raw,locked,causes=inspect_png(list(chunks(b)))
        else:require(b.endswith(b'\xff\xd9'),'JPEG 文件不完整')
        im.load()
        if t=='JPEG':
            causes=['JPEG 仅供检测与登记']
            raw=[v.decode('utf8','ignore') for k,v in im.applist]
            locked=protection(repr(im.info))
        data=[]
        for s in raw:
            for hit in re.finditer(r'\{\s*"AIGC"\s*:',s):
                try:data.append(json.JSONDecoder().raw_decode(s[hit.start():])[0]['AIGC'])
                except Exception:pass
        suspect=locked or any(protection(s) for s in raw)
        valid=len(data)==1 and isinstance(data[0],dict) and all(isinstance(data[0].get(k),str) for k in KEYS) and data[0]['Label'] in ['1','2','3'] and all(data[0][k] for k in KEYS if 'Reserved' not in k)
        status='已解析' if valid else '疑似声明、签名或不支持的附属数据' if suspect or data else '未发现支持的声明'
        im=ImageOps.exif_transpose(im).convert('RGBA')
        rgb=Image.new('RGB',im.size,'white')
        rgb.paste(im,mask=im.getchannel('A'))
        if data:causes.append('已有隐式标识，禁止覆盖' if valid else '声明重复或七字段异常')
        if suspect and not data:causes.append('存在疑似声明、签名或不能完整核验的附加数据')
        return rgb,dict(readonly=' · '.join(dict.fromkeys(causes)),hash=digest(b),size=im.size,format=t,metadata=data,status=status,writable=(not data and not suspect and t=='PNG'))
    except ValueError:raise
    except Exception:raise ValueError('解码失败，限完整 PNG 或 JPEG 图片')
def ocr(im):
    w,h=im.size
    with tempfile.TemporaryDirectory(dir=ROOT.resolve()) as folder:
        cuts=[(0,0,w,h),(0,0,w,int(h*.35)),(0,int(h*.65),w,h),(0,0,int(w*.28),h),(int(w*.72),0,w,h),(0,0,w,h),(0,int(h*.30),w,int(h*.70))]
        scales=[]
        for i,box in enumerate(cuts):
            part=im.crop(box) if box[2]>box[0] and box[3]>box[1] else im
            scale=min(2 if i else 1,(2100 if i else 1600)/max(part.size))
            if i==5:
                # 紧排文字在原始比例下可能黏连。额外横向放大后重读全图，回映到原图坐标。
                scale=min(1,1600/max(w,h))
            rw,rh=max(1,round(part.width*scale*(1.25 if i==5 else 1))),max(1,round(part.height*scale))
            scales.append((rw/max(1,part.width),rh/max(1,part.height)))
            part=part.resize((rw,rh))
            if i==6:
                # 中部跨色块的浅色文字容易和背景连成一行，用高亮阈值单独检测。
                part=ImageOps.grayscale(part).point(lambda x:0 if x>=195 else 255).convert('RGB')
            elif i:part=ImageOps.autocontrast(ImageOps.grayscale(part)).convert('RGB')
            part.save(Path(folder)/f'{i}.png')

        ps=os.environ['WINDIR']+r'\System32\WindowsPowerShell\v1.0\powershell.exe'
        raw=subprocess.run([ps,'-NoProfile','-File','ocr.ps1','-Path',folder],capture_output=True,timeout=35,check=True,creationflags=subprocess.CREATE_NO_WINDOW)
        lines=unpack(raw.stdout.decode('utf-8-sig'))
    evidence=[]
    for line in lines:
        i=int(line['part'])
        words=line['words']
        value=''.join(v[0] for v in words)
        text=re.sub(r'[\W_]','',re.sub(r'A[《〈|!｜Ⅰ](?=生成|合成)','AI',value.upper()))
        match=re.search(r'(?:人工智能|A[I1L丨])(?:技术|辅助|自动|模型)?(?:生成|合成|GENERATED)|GENERATEDBYAI',text)
        left,top=cuts[i][:2]
        sx,sy=scales[i]
        x0=left+min(q[1] for q in words)/sx
        y0=top+min(q[2] for q in words)/sy
        x1=left+max(q[1]+q[3] for q in words)/sx
        y1=top+max(q[2]+q[4] for q in words)/sy
        height=min(t[4] for t in words)/sy/min(w,h)
        evidence.append(dict(text=value,box=[round(t,2) for t in (100*x0/w,100*y0/h,100*(x1-x0)/w,100*(y1-y0)/h)],height=round(height*100,2),edge=min(x0,w-x1,y0,h-y1)<=min(w,h)*.12,part=i,hit=bool(match)))
    # 边区截断的「AI生成」要与全行语境一起看，不能把课程题目当声明。
    def overlaps(a,b):
        x,y,w,h=a['box']
        u,v,r,s=b['box']
        area=max(0,min(x+w,u+r)-max(x,u))*max(0,min(y+h,v+s)-max(y,v))
        return area>.45*min(w*h,r*s)
    topics=[e for e in evidence if re.search(r'(生成|合成|GENERATED).{0,6}(入门|讲座|培训|教程|课程|课堂|公开课|研讨|教学|指南|工作坊)',e['text'].upper())]
    for e in evidence:
        e['topic']=any(overlaps(e,t) for t in topics)
        if e['topic']:e['hit']=False
    found=[l for l in evidence if l['hit']]
    best=found[0] if found else None
    uncertain=any(re.search('AIGC|生成|合成|GENERATED',l['text'].upper()) for l in evidence if not l['topic'])
    verdict=1 if found else -1 if uncertain else 0
    risk='未检出提示，仍需人工核看' if verdict==0 else '存在可疑字样，请人工核对' if not best else ('边角与字高初检通过，请核对清晰度' if best['edge'] and best['height']>=5 else '提示位置或字高有风险')
    if not best and topics and not uncertain:risk='更像课程或讲座标题，未计作生成声明，请核对语境'
    if best:
        issues=[]
        if not best['edge']:issues.append('位于画面内侧')
        if best['height']<5:issues.append('估算字高不足短边 5%')
        if not re.search(r'AI|人工智能',best['text'].upper()):issues.append('字符为近似匹配')
        if issues:risk='风险 · '+'、'.join(issues)+'，请人工复核'
    evidence.sort(key=lambda e:not e['hit'])
    return dict(verdict=verdict,reason=risk,evidence=evidence[:250],votes=len(set(0 if x['part']==5 else x['part'] for x in found)))
def validate_plan(a):
    label=a['label']
    require(label in ['1','2','3'])
    p,q=[clean(a[k],96) for k in ['producer','code']]
    require(all(re.fullmatch(r'[A-Za-z0-9_:@./+-]+',v) for v in [p,q]),'制作方代码与唯一编号请使用英文字母、数字或常用编号符号')
    return label,p,q
def writecopy(b,a):
    im,info=decode(b)
    require(info['writable'],'已保护，禁止改写。仅支持无既有声明和未知区块的静态 PNG。')
    label,p,q=validate_plan(a)
    meta={'AIGC':dict(zip(KEYS,[label,p,q,'',p,q,'']))}
    extra=chunk(b'iTXt',b'AIGC\0\0\0\0\0'+pack(meta).encode())
    result=b[:-12]+extra+b[-12:]
    after,check=decode(result)
    require(check['metadata']==[meta['AIGC']] and after.tobytes()==im.tobytes(),'读回核对失败')
    return result
def plan(a):
    require(all(isinstance(a.get(k,''),str) and len(a.get(k,''))<=96 for k in ('label','producer','code')),'制作编码或编号过长')
    return {k:a.get(k,'').strip() for k in ('label','producer','code')}

def registration(d,a):
    require(type(a.get('sources'))==list and 1<=len(a['sources'])<=40)
    def field(s,k,limit):
        value=s.get(k,'')
        require(isinstance(value,str) and len(value)<=limit and '\0' not in value,'来源或说明字段格式错误')
        return value.strip()
    src=[[field(s,k,400) for k in ('origin','author','basis','scope')] for s in a['sources']]
    d.update(src=src,ai=field(a,'ai',200),reviewer=field(a,'reviewer',60),
             comment=field(a,'comment',400),plan=plan(a))
    ok=a.get('rights') is True and all(all(s) for s in src) and d['ai'] and d['reviewer']
    d['rights']='已确认' if ok else '待核实'
    return d

def fields(p):
    return dict(zip(KEYS,[p['label'],p['producer'],p['code'],'',p['producer'],p['code'],'']))

def csv_export(c,user,sid,a):
    rows=[['原件 SHA256','检查时间','类别','显式结果','隐式结果','素材位置','权利人','授权依据','范围','AI参与','复核人','状态','副本 SHA256','版本',
           '作品编号','创作者','复核进度','核对项','复核意见','决定时间','生成时间','显式证据','人工核对','只读原因','七字段来源',*KEYS]]
    def add(row):
        row=dict(row)
        v=unpack(row['body'])
        hit=next((e for e in v['evidence'] if e['hit']),None)
        reason=v['reason']+(' '+hit['text']+' 框(x,y,w,h)% '+pack(hit['box'])+' 字高 '+str(hit['height'])+'%' if hit else '')
        meta=v['metadata'][0] if v['status']=='已解析' else fields(v['plan']) if v.get('plan') else {}
        for src in v['src']:
            rows.append([row['hash'],row['stamp'],v['format'],v['verdict'],v['status'],*src,v['ai'],v['reviewer'],v['rights'],row['out'],row.get('rev',1),
                row.get('id',row['hash'][:12]),row.get('creator','本机自查' if not user else user['name']),
                row.get('state','已生成' if row['out'] else '仅登记'),row.get('focus',''),row.get('note',''),row.get('decided',''),row.get('issued',''),
                reason,v.get('comment',''),v.get('readonly',''),'原件' if v['metadata'] else '副本' if row['out'] else '拟写',
                *[meta.get(k,'') for k in KEYS]])
    if a.get('id') or (user and not a.get('hash')):
        for row in desk.team_export(c,user,a):add(row)
    if not a.get('id') and (not user or user['role']=='创作者'):
        for row in c.execute('select * from works where sid=? order by stamp,hash',(sid,)):
            if a.get('hash') and row['hash']!=a['hash']:continue
            if user and not a.get('hash') and c.execute('select 1 from reviews where creator=? and hash=?',(user['name'],row['hash'])).fetchone():continue
            add(row)
    return csvdata(rows)

def verified(data,sha,out,p):
    _,d=decode(data)
    require(d['hash']==out and d['status']=='已解析' and not d['writable'],'副本摘要或文件声明不匹配')
    if p:require(d['metadata']==[fields(p)],'副本字段和登记不一致')
    return dict(original=sha,copy=out,fields=d['metadata'][0])

def workflow(path,a,user):
    require(user,'请登录本机账号')
    with db(True) as c:
        if path=='/case':return desk.detail(c,user,a)
        if path=='/decision':return desk.decide(c,user,a)
        r=desk.access(c,user,a)
        d=unpack(r['body'])
        if path=='/issue':
            require(r['creator']==user['name'] and r['state']=='已通过','仅创作者可在复核通过后生成一次')
            require(a.get('rights') is True and d['rights']=='已确认','请再次确认授权和本机副本保留')
            b=base64.b64decode(a['raw'],validate=True)
            require(digest(b)==r['hash'],'请选本轮送审的原件，文件已变化')
            png=writecopy(b,d['plan'])
            out=digest(png)
            verified(png,r['hash'],out,d['plan'])
            c.execute('insert into copies values(?,?)',(r['id'],png))
            c.execute("update reviews set state='已生成',out=?,issued=? where id=? and rev=?",
                      (out,desk.now(),r['id'],r['rev']))
            desk.notify(c,r,r['reviewer'],'副本已验证，可取回核对')
        elif path=='/copy':
            require(r['state']=='已生成','尚无已核对的副本')
            png=c.execute('select png from copies where id=?',(r['id'],)).fetchone()[0]
            verified(png,r['hash'],r['out'],d['plan'])
        return file(png,'image/png','标识副本-'+r['id']+'.png')

def api(path,a,sid,post,token='',actor=None):
    if path=='/health':return dict(project=25,version=9)
    user=desk.identity(sid,token)
    if path=='/inbox':
        data=desk.inbox(user)
        owner='member:'+user['name'] if user else sid
        data['saved']=[]
        if not user or user['role']=='创作者':
            with db() as c:
                for row in c.execute("""select hash,stamp,body,out from works w where sid=? and not exists
                   (select 1 from reviews r where r.creator=? and r.hash=w.hash)
                   order by stamp desc limit 50""",(owner,user['name'] if user else '')):
                    info=unpack(row['body'])
                    data['saved'].append(dict(hash=row['hash'],stamp=row['stamp'],size=info['size'],format=info['format'],
                        count=len(info['src']),state='已生成' if row['out'] else info['rights']))
        return data
    if path in ('/login','/signup','/logout'):
        require(post)
        return desk.auth(path,a,sid,token)
    if post and actor is not None:
        require(actor==(user['name'] if user else 'guest:'),'身份已变化，请刷新后核对当前账号')
    if user:sid='member:'+user['name']
    if path=='/export':
        with db() as c:return file(csv_export(c,user,sid,a),'text/csv','来源登记.csv')
    require(post)
    if path in ('/case','/decision','/issue','/copy'):return workflow(path,a,user)
    if path=='/verify-csv':
        with db() as c:
            data=csv_export(c,user,sid,a)
        rows=list(csv.reader(io.StringIO(data.decode('utf-8-sig'))))
        require(len(rows)>1 and a.get('sha')==digest(data),'登记表与当前版本不一致，请重新导出单件 CSV')
        return dict(count=len(rows)-1)
    b=base64.b64decode(a['raw'],validate=True)
    if path=='/readback':
        with db() as c:
            if a.get('id'):
                r=desk.access(c,user,a)
            else:r=c.execute('select * from works where sid=? and out=?',(sid,digest(b))).fetchone()
            require(r and (not a.get('hash') or a['hash']==r['hash']),'无匹配副本，或文件内容已变化')
            return verified(b,r['hash'],r['out'],unpack(r['body']).get('plan'))
    im,d=decode(b)
    sha=d['hash']
    if path=='/scan':
        try:d.update(ocr(im))
        except Exception:d.update(verdict=-1,reason='OCR 失败，请检查 Windows 中文 OCR 语言包与脚本权限',evidence=[],votes=0)
        with db(True) as c:
            c.execute('insert or replace into reports values(?,?,?)',(sid,sha,pack(d)))
            old=c.execute('select body,out from works where sid=? and hash=?',(sid,sha)).fetchone()
            if old:
                item=unpack(old[0])
                d['registered']=dict(materials=item['src'],ai=item['ai'],reviewer=item['reviewer'],rights=item['rights'],out=old[1],
                                     plan=item.get('plan'),comment=item.get('comment',''))
            linked=c.execute('select hash from works where sid=? and out=?',(sid,sha)).fetchone()
            if linked:d['original']=linked[0]
            if user:
                task=c.execute('select id from reviews where (creator=? or reviewer=?) and (hash=? or out=?) order by rev desc limit 1',
                               (user['name'],user['name'],sha,sha)).fetchone()
                if task:d['task']=task[0]
        return d
    require(path in ['/register','/write','/submit','/recover'])
    require(not user or user['role']=='创作者','复核人不能修改创作者的登记')
    with db(True) as c:
        r=c.execute('select info from reports where sid=? and hash=?',(sid,sha)).fetchone()
        require(r,'请先在当前会话检测原件')
        d=unpack(r[0])
        prev=c.execute('select out,body from works where sid=? and hash=?',(sid,sha)).fetchone()
        if path=='/recover':
            require(not user and prev and prev[0],'请在原会话重新选择原件')
            plan0=unpack(prev[1]).get('plan')
            require(plan0,'旧版记录未保留制作编码，请重选已有副本核验')
            result=writecopy(b,plan0)
            verified(result,sha,prev[0],plan0)
            return file(result,'image/png','标识副本-'+sha[:8]+'.png')
        require(not prev or not prev[0],'本会话已为该作品生成副本，不可覆盖')
        if path in ('/submit','/write'):
            require(d['writable'],d.get('readonly') or '此原件只读，不能覆盖')
            registration_issues(a,path=='/submit',lambda name:c.execute(
                "select 1 from accounts where role='复核人' and name=?",(name,)).fetchone())
            if path=='/submit':a['reviewer']=a['reviewer'].strip().lower()
        d=registration(d,a)
        out=''
        if path=='/submit':
            require(user and d['rights']=='已确认','请补齐逐项来源、复核人、AI 参与说明并确认授权')
            require(d['writable'],d.get('readonly') or '文件只读')
            validate_plan(d['plan'])
            task=desk.submit(c,user,a,d)
        elif path=='/write':
            require(not user,'协作作品必须先由指定复核人通过')
            require(d['rights']=='已确认','请补齐逐项来源、复核人、AI 参与说明并确认授权')
            result=writecopy(b,d['plan'])
            out=digest(result)
        elif user:
            prev_task=c.execute('select state from reviews where creator=? and hash=? order by rev desc limit 1',(user['name'],sha)).fetchone()
            require(not prev_task or prev_task[0]=='需修改','已送审，请从协作记录查看当前版本')
        c.execute('insert or replace into works values(?,?,?,?,?)',(sid,sha,desk.now(),pack(d),out))
    if path=='/submit':return task
    if out:return file(result,'image/png','标识副本-'+sha[:8]+'.png')
    return d
if __name__=='__main__':serve(api)



