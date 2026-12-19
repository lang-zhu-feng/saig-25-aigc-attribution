"""请求字段校验。键名对应控件，素材序号从 0 起。"""
import re

class Issues(ValueError):
    def __init__(self, fields):
        self.fields=fields
        super().__init__('；'.join(fields.values()))

def account(a,signup):
    errors={}
    name=a.get('name')
    name=name.strip().lower() if isinstance(name,str) else ''
    if not re.fullmatch(r'[a-z0-9一-鿿_-]{2,24}',name) or not re.search('[a-z0-9一-鿿]',name):
        errors['name']='账号用 2–24 位中文、字母、数字、减号或下划线，至少含一个文字或数字'
    password=a.get('password')
    if not isinstance(password,str) or len(password.strip())<10 or len(password)>100:
        errors['password']='密码需 10–100 个字符，首尾空格不计入最低长度'
    if signup and a.get('role') not in ('创作者','复核人'):
        errors['role']='请选择创作者或复核人'
    if errors:raise Issues(errors)
    return name,password

def registration_issues(a,team,reviewer_exists):
    issues={}
    def check(row,k,hint,limit=400,prefix='',title=''):
        s=row.get(k) if isinstance(row,dict) else None
        if not isinstance(s,str) or not s.strip():
            issues[prefix+k]=title+hint
        elif len(s)>limit or '\0' in s:
            issues[prefix+k]=title+hint+'，限 '+str(limit)+' 字'
        else:return s.strip()
        return ''
    sources=a.get('sources')
    if not isinstance(sources,list) or not 1<=len(sources)<=40:
        issues['sources']='每件作品需登记 1–40 项素材'
    else:
        for i,row in enumerate(sources):
            for k,hint in [('origin','补充素材位置或原稿编号'),('author','填写权利人或机构'),
                           ('basis','填写授权依据、自制说明或许可链接'),('scope','写明可用范围，如发布渠道和期限')]:
                check(row,k,hint,prefix=f'{i}.',title=f'素材 {i+1} · ')
    check(a,'ai','说明 AI 参与了哪些环节',200)
    reviewer=check(a,'reviewer','选择本机已注册复核人' if team else '填写复核人或自查编号',60)
    if team:
        check(a,'comment','记录画面中提示的位置和清晰度，未检出时写明人工核对结果')
        if reviewer and not reviewer_exists(reviewer.lower()):
            issues['reviewer']='请从列表选择本机复核人，或请对方先在独立浏览器注册复核人账号'
        if a.get('share') is not True:issues['share']='送审前请确认共享范围，未获许可可先保存登记'
    if a.get('label') not in ('1','2','3'):issues['label']='请选择有效属性'
    for k,title in [('producer','制作方编码'),('code','制作编号')]:
        val=check(a,k,'填写'+title,96)
        if val and not re.fullmatch(r'[A-Za-z0-9_:@./+-]+',val):
            issues[k]=title+'仅可使用英文字母、数字及 _ : @ . / + -'
    if a.get('rights') is not True:issues['rights']='请确认来源及写入授权，依据不足可先保存登记'
    if issues:raise Issues(issues)
