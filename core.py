from validation import Issues
from urllib.parse import unquote
import os,sys,sqlite3,json,io,csv,time,secrets,threading,hashlib,re,base64,traceback
from pathlib import Path
from datetime import datetime
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlparse,parse_qs,quote
from http.cookies import SimpleCookie
from contextlib import contextmanager
os.chdir(Path(__file__).parent)
sys.path.insert(0,str(Path('vendor').absolute()))
ROOT=Path(os.getenv('APP_DATA','data'))
ROOT.mkdir(exist_ok=True,parents=True)
PORT=int(os.getenv('APP_PORT','8625'))
BASE='http://127.0.0.1:'+str(PORT)
COOKIE='local25' if PORT==8625 else 'local25_'+str(PORT)
AUTH=COOKIE+'_auth'
def require(x,m='输入不符合要求，请检查后重试'):
    if not x: raise ValueError(m)
def clean(x,n=40):
    require(isinstance(x,str) and 0<len(x.strip())<=n and '\0' not in x,'请填写完整信息并检查长度')
    return x.strip()
def uid(): return secrets.token_hex(8)
def digest(b):return hashlib.sha256(b).hexdigest()
def unpack(x): return json.loads(x)
def pack(x): return json.dumps(x,ensure_ascii=False)
def csvdata(rows):
    buf=io.StringIO(newline='')
    for row in rows:csv.writer(buf).writerow([("'" if re.match(r'^[\s]*[=\-+@]',str(v)) else '')+str(v) for v in row])
    return buf.getvalue().encode('utf-8-sig')
def file(b,t='image/png',n=''):return b,t,n
@contextmanager
def db(write=False):
    c=sqlite3.connect(ROOT/'store.db',timeout=20)
    c.row_factory=sqlite3.Row
    try:
        if write:c.execute('begin immediate')
        yield c
        c.commit()
    finally:c.close()
def init(sql):
    with db() as c:c.executescript(sql+';pragma user_version=2;')
def serve(api):
    class Request(BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_GET(self):self.handle_api(False)
        def do_POST(self):self.handle_api(True)
        def handle_api(self,post):
            renewal=None
            try:
                require(self.headers.get('Host') in (BASE[7:],'localhost:'+str(PORT)),'仅限本机访问')
                route=urlparse(self.path)
                cookies=SimpleCookie(self.headers.get('Cookie',''))
                sid=cookies[COOKIE].value if COOKIE in cookies else ''
                new=not re.fullmatch('[a-f0-9]{48}',sid)
                if new:sid=secrets.token_hex(24)
                if route.path=='/favicon.ico':result=file(b'','image/x-icon')
                elif route.path=='/':
                    result=file(Path('index.html').read_bytes(),'text/html; charset=utf-8')
                elif route.path in ('/style.css','/ui.js','/desk.js','/forms.js','/inspect.js'):
                    result=file(Path(route.path[1:]).read_bytes(),'text/css' if route.path.endswith('css') else 'text/javascript; charset=utf-8')
                else:
                    if post:
                        require(self.headers.get('Origin') in (None,BASE,'http://localhost:'+str(PORT)) and self.headers.get('X-App')=='25' and not new,'请在本机刷新页面后重试')
                        n=int(self.headers.get('Content-Length','0'))
                        require(0<n<=16000000,'请求过大或内容为空')
                        args=unpack(self.rfile.read(n))
                        require(type(args)==dict)
                    else:args={k:v[0] for k,v in parse_qs(route.query).items()}
                    token=cookies[AUTH].value if AUTH in cookies else ''
                    who=self.headers.get('X-Actor')
                    if who:who=unquote(who)
                    result=api(route.path,args,digest(sid.encode()),post,token,who)
                    if isinstance(result,dict) and '_credential' in result:
                        renewal=result.pop('_credential')
                if not isinstance(result,tuple):result=file(pack(result).encode(),'application/json; charset=utf-8')
                status=200
            except Exception as e:
                msg=str(e) if type(e) in (ValueError,Issues) and re.search('[一-鿿]',str(e)) else '请求未完成，请核对格式和连接后重试'
                result=file(pack({'error':msg,'fields':getattr(e,'fields',{})}).encode(),'application/json; charset=utf-8')
                status=400
                new=False
            b,t,n=result
            self.send_response(status)
            if new:self.send_header('Set-Cookie',COOKIE+'='+sid+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800')
            if renewal is not None and status==200:
                if not new:self.send_header('Set-Cookie',COOKIE+'='+sid+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800')
                self.send_header('Set-Cookie',AUTH+'='+renewal+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+('604800' if renewal else '0'))
            self.send_header('X-Frame-Options','DENY')
            if n:self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+quote(n))
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Length',str(len(b)))
            self.send_header('Content-Type',t)
            self.end_headers()
            try:self.wfile.write(b)
            except OSError:pass
    srv=ThreadingHTTPServer(('127.0.0.1',PORT),Request)
    print(BASE,flush=True)
    if '--open' in sys.argv:
        import webbrowser
        webbrowser.open(BASE+('/#account' if os.getenv('OPEN_ACCOUNT')=='1' else ''))
    srv.serve_forever()




