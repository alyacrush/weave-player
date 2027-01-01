"""Measure standalone quality checks in an isolated Firefox profile on Linux."""
from collections import Counter
import http.server, json, os, platform, shutil, statistics as stats
import sys, subprocess, tempfile, threading, time, urllib.parse
from pathlib import Path
import psutil

HERE = Path(__file__).resolve().parent
OUT = Path("dist").resolve()
INTRO = '#EXTM3U\n#EXT-X-TWITCH-INFO:BROADCAST-ID="42",SERVER-TIME="1777777777.123"\n'
MEDIA = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n' + ''.join(
    f'#EXTINF:2,live\nchunk{i}.m4s\n' for i in range(6))
def fixture_media(mode):
    return MEDIA.replace('#EXTINF:', '#EXT-X-TWITCH-LIVE-SEQUENCE:500\n#EXTINF:', 1) if mode=='renew' else MEDIA

def layer(tag, resolution, rate):
    return (f'#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="{tag}",NAME="{resolution.split("x")[1]}p"\n'
            f'#EXT-X-STREAM-INF:BANDWIDTH={rate},RESOLUTION={resolution},VIDEO="{tag}"\n'
            f'https://abc.playlist.live-video.net/v1/playlist/{tag}.m3u8\n')
BASE = layer('720p','1280x720',2400000) + layer('480p','854x480',1400000)
HIGH = layer('chunked','1920x1080',6200000)
PAGE = '<!doctype html><meta charset=utf-8><title>Channel fixture</title><body>' + ' '*65536
CLOCK = lambda: time.time_ns()/1e6

class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self, body, mime='text/plain'):
        data=body.encode()
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Access-Control-Allow-Origin','*')
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        path=urllib.parse.urlsplit(self.path).path
        if path.startswith('/api/channel/hls/'):
            assert 'Cookie' not in self.headers and 'Authorization' not in self.headers
            if self.path.startswith('http://media.weave.invalid/'):
                self.server.calls['viaProxy']+=1
            kind,body='master',INTRO+HIGH+BASE
        elif path=='/preview':
            kind,body='preview',self.server.media
            if self.server.mode=='renew' and self.server.calls['preview']:
                body+='#EXTINF:2,live\nnext.m4s\n'
        elif path=='/directory' or path.startswith('/stream'):
            kind,body='directory' if path=='/directory' else 'page',PAGE
        else:
            return self.send_error(404)
        self.server.calls[kind]+=1
        if kind=='master':
            mode=self.server.mode
            if mode=='persistent' or (mode=='transient' and self.server.calls[kind]==1):
                time.sleep(9)
                return
            if mode=='slow': time.sleep(5.15)
        time.sleep(.04)
        self.reply(body,'text/html' if body==PAGE else 'text/plain')
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin','*')
        self.send_header('Access-Control-Allow-Methods','POST, GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers','Client-ID, X-Device-ID, Content-Type')
        self.end_headers()
    def do_POST(self):
        data=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if self.path=='/sample':
            self.server.phases[data['phase']]=data
            return self.reply('ok')
        if urllib.parse.urlsplit(self.path).path!='/gql': return self.send_error(404)
        if self.path.startswith('http://token.weave.invalid/'):
            self.server.calls['tokenViaProxy']+=1
        self.server.calls['token']+=1
        assert 'Cookie' not in self.headers and 'Authorization' not in self.headers
        time.sleep(.04)
        value=json.dumps({'channel':data['variables']['login'],'user_id':None,'expires':int(time.time())+1200})
        self.reply(json.dumps({'data':{'streamPlaybackAccessToken':{
            'value':value,'signature':'fixture'}}}),'application/json')

def sources(work,label):
    bridge=Path('addon/ttv-compat.js').read_text()
    s=Path('addon/player.js').read_text()
    playlist=(s[s.index('class ОтменаОбещания'):s.index('function Ждать(')] +
              s[s.index('const м_Список ='):s.index('const м_Преобразователь =')])
    # Freeze the 2026.12.15.2 bridge from the earlier isolated.patch.
    # All four arms use the current player, the same video and the same router.
    if label=='B':
        bridge=(HERE/'baseline.js').read_text()
        playlist=playlist.replace("'weave-get-playback' + suffix", "'weave-get-playback'")
    if label=='C':
        assert 'const limit = 3;' in bridge
        bridge=bridge.replace('const limit = 3;', 'const limit = 2;')
    return bridge,playlist

def install_fixture_router(driver,port):
    # A separate, temporary Firefox extension. Only two reserved test hosts
    # are eligible. The loopback server generates responses and never forwards.
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        sites=['http://token.weave.invalid/*','http://media.weave.invalid/*']
        m={'manifest_version':2,'name':'Weave fixture router','version':'1.0',
           'browser_specific_settings':{'gecko':{'id':'quality-router@example.invalid','strict_min_version':'140.0'}},
           'permissions':['proxy',*sites], 'background':{'scripts':['router.js']}}
        (folder/'manifest.json').write_text(json.dumps(m))
        (folder/'router.js').write_text(
            "browser.proxy.onRequest.addListener(() => ({" +
            "type:'http',host:'127.0.0.1',port:"+str(port)+
            "}),{urls:"+json.dumps(sites)+"});")
        driver.install_addon(str(folder), temporary=True)

def prepare(work,label,n,directory,origin,mode='normal'):
    bridge,playlist=sources(work,label)
    # No public requests and no changes to Firefox's proxy confirmation.
    bridge=bridge.replace("url: ['https://www.twitch.tv/directory*']",
                          "url: ['http://127.0.0.1/directory*']")
    for host in ('www.twitch.tv','m.twitch.tv'):
        bridge=bridge.replace('https://'+host,origin)
    master=origin if mode=='direct' else 'http://media.weave.invalid'
    bridge=bridge.replace('https://usher.ttvnw.net',master)
    bridge=bridge.replace('https://gql.twitch.tv','http://token.weave.invalid')
    bridge=bridge.replace("urls: [path + '*']", "urls: ['http://127.0.0.1/*','http://media.weave.invalid/*']")
    bridge=bridge.replace("p.startsWith('https://')","p.startsWith('http://')")
    # Measure per request. Never expose the URL, nonce, or token in the artifact.
    bridge=bridge.replace('confirmation.resolve(event.statusCode', "mark(nonce,'match',event); confirmation.resolve(event.statusCode")
    # Only the guest request owns a nonce. The directory preflight also
    # reads results[0] and must remain identical to the production code.
    body=bridge.index('const result = results?.[0];',bridge.index('func: guestPlaylist'))
    bridge=bridge[:body]+"mark(nonce,'body'); "+bridge[body:]
    assert bridge.count("mark(nonce,'body')")==1
    bridge=bridge.replace('return proxied ? body', "mark(nonce,proxied?'confirmed':'unconfirmed'); return proxied ? body")
    bridge=bridge.replace('if (!proxied) return', "mark(nonce,proxied?'confirmed':'unconfirmed'); if (!proxied) return")
    if mode=='delayed':
        # Force Firefox's real response to be handled after the body arrives.
        bridge=bridge.replace('function observe(event) {',
            'function observe(event) { setTimeout(() => received(event), 150); } function received(event) {')
    playlist=playlist.replace('await fetch(address,','await previewFetch(address,')
    assert 'await previewFetch(' in playlist and 'event.proxyInfo' in bridge and 'mark(nonce' in bridge
    # Report when the player has finished previewing the chosen variant.
    hook='if (this.check === controller) this.check = null;'
    assert playlist.count(hook)==1
    playlist=playlist.replace(hook,hook+' if (!this.retryTimer) setTimeout(report, 0);')
    (work/'bridge.js').write_text(bridge)
    (work/'playlist.js').write_text(playlist)
    media=fixture_media(mode)
    config={'renew':mode=='renew','useDirectory':label=='A','originURL':origin,'count':n,'withDirectory':directory,'direct':INTRO+BASE,'media':media}
    (work/'config.js').write_text('const '+','.join(k+'='+json.dumps(v) for k,v in config.items())+';')
    for f in ['control.js','player-fixture.js']: shutil.copyfile(HERE/f,work/f)
    (work/'player.html').write_text('<!doctype html><meta charset=utf-8><video muted loop width=640></video>'+
        ''.join('<script src="'+s+'"></script>' for s in ['config.js','player-fixture.js','playlist.js']))
    # Only the disposable test profile and local fixture. No Weave release manifest.
    m={'manifest_version':2,'name':'Weave local quality test','version':'1.0',
       'browser_specific_settings':{'gecko':{'id':'quality-test@example.invalid'}},
       'permissions':['http://127.0.0.1/*','http://media.weave.invalid/*','http://token.weave.invalid/*','storage','cookies','contextualIdentities',
                      'tabHide','scripting','webRequest','webRequestBlocking'],
       'background':{'scripts':['config.js','bridge.js','control.js']}}
    (work/'manifest.json').write_text(json.dumps(m))
    shutil.copyfile(OUT/'video.webm',work/'video.webm')
    return work/'manifest.json'

def sample(proc):
    cpu=pss=0
    for p in [proc,*proc.children(recursive=True)]:
        try:
            t=p.cpu_times()
            cpu+=t.user+t.system+t.children_user+t.children_system
            pss+=p.memory_full_info().pss
        except psutil.NoSuchProcess: pass
    return [CLOCK(),round(cpu*1000),round(pss/1048576,2)]

def summarize(raw):
    phases=raw['phases']
    t=lambda key: phases[key]['at']
    samples=raw['samples']
    def band(start,end):
        rows=[r for r in samples if t(start)<=r[0]<t(end)]
        assert len(rows)>=2, (start,end,len(rows))
        return rows
    quiet=band('baseline','check')
    after=band('steady','end')
    def cpu(rows):
        return 100*(rows[-1][1]-rows[0][1])/(rows[-1][0]-rows[0][0])
    def mem(rows):return stats.median(r[2] for r in rows)
    # Keep fixed CPU windows for comparison with the previous run.
    burst=[r for r in samples if t('check')-60<=r[0]<=t('check')+2000]
    total=[r for r in samples if t('check')-60<=r[0]<=t('check')+4000]
    full=[r for r in samples if t('check')-60<=r[0]<=t('done')+300]
    traces=phases['end']['traces']
    rejected=[x for x in traces if 'unconfirmed' in x]
    done=phases['done']
    result=dict(mode=raw['mode'],label=raw['label'],n=raw['n'],directory=raw['directory'],round=raw['round'],
        start=phases['playing']['startup'],first=done['first'],last=done['last'],
        pss0=mem(quiet),peak=max(r[2] for r in full)-mem(quiet),tail=mem(after)-mem(quiet),
        cpuCycle=samples[-1][1]-total[0][1],cpu0=cpu(quiet),cpu2s=cpu(burst)*20,cpu4s=cpu(total)*40,cpuAfter=cpu(after),
        stores=done['created'],concurrent=done['peakHelpers'],tabsLeft=phases['end']['tabsLeft'],
        storesLeft=phases['end']['storesLeft'],calls=dict(raw['calls']),
        upgrades=sum(r['selected']==1080 for r in done['results']),
        status=dict(Counter(r['status'] for r in done['results'])),
        seen=sum('seen' in x for x in traces),matched=sum('match' in x for x in traces),
        rejected=len(rejected),late=sum(x.get('match',0)>x.get('body',0) for x in traces),
        proxy=sum(x.get('proxy',False) for x in traces),
        missed=sum('seen' in x and 'match' not in x for x in rejected),
        cached=sum(x.get('cached',False) for x in traces),
        dropped=sum(r['frames'][1]-r['frames0'][1] for r in done['results']))
    return {k:round(v,2) if isinstance(v,float) else v for k,v in result.items()}

def measure(label,n,directory,round_no,server,mode='normal'):
    from selenium import webdriver
    from selenium.webdriver.firefox.service import Service
    options=webdriver.FirefoxOptions()
    if os.getenv('FIREFOX_BINARY'): options.binary_location=os.environ['FIREFOX_BINARY']
    options.add_argument('-headless')
    options.set_preference('media.autoplay.default',0)
    options.set_preference('media.block-autoplay-until-in-foreground',False)
    service=Service(executable_path=shutil.which('geckodriver'))
    origin='http://127.0.0.1:'+str(server.server_port)
    with tempfile.TemporaryDirectory() as tmp:
        manifest=prepare(Path(tmp),label,n,directory,origin,mode)
        with webdriver.Firefox(options=options,service=service) as driver:
            install_fixture_router(driver,server.server_port)
            proc=psutil.Process(driver.capabilities['moz:processID'])
            server.mode=mode
            server.media=fixture_media(mode)
            server.calls=Counter()
            server.phases={}
            raw=dict(mode=mode,label=label,n=n,directory=directory,round=round_no,phases=server.phases,
                     samples=[],calls=server.calls,firefox=driver.capabilities['browserVersion'])
            driver.install_addon(str(manifest.parent),temporary=True)
            end=time.monotonic()+55
            while time.monotonic()<end:
                raw['samples'].append(sample(proc))
                if 'end' in server.phases or 'error' in server.phases: break
                time.sleep(.035)
            path=OUT/f'quality-{label}-{n}-{round_no}.json'
            path.write_text(json.dumps(raw))
            if 'end' not in server.phases:
                raise RuntimeError([label,n,server.calls,server.phases])
            result=summarize(raw)
            print('QUALITY_ROW',json.dumps(result))
            if result['rejected'] or result['upgrades']!=n:print('TRACE',json.dumps(server.phases['end']['traces']))
            if mode=='normal' and directory and label=='B' and not result['proxy']:
                raise AssertionError(('Fixture proxy missing',result))
            return result

def main():
    print(platform.platform(),platform.processor(),os.cpu_count(),psutil.virtual_memory().total)
    rows=[]
    class LocalServer(http.server.ThreadingHTTPServer):
        request_queue_size=64
    with LocalServer(('127.0.0.1',0),Fixture) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        if '--deadlines' in sys.argv:
            for i,(mode,count,status) in enumerate([
                ('transient',2,'W_TTV_PROXY'), ('persistent',2,'W_TTV_TIMEOUT'),
                ('slow',1,'W_TTV_PROXY'), ('direct',1,'W_TTV_DIRECT'), ('renew',2,'W_TTV_PROXY')
            ]):
                r=measure('D',1,False,i,server,mode)
                assert r['status']=={status:1} and r['upgrades']==int(status=='W_TTV_PROXY'),r
                assert r['calls']['master']==r['calls']['token']==count,r
                assert not r['tabsLeft'] and not r['storesLeft'],r
                if mode=='renew':
                    assert r['calls']['preview']==2 and r['proxy']==2,r
            server.shutdown()
            return
        # A = open directory, B = isolated per player, C/D = shared at 2/3.
        # Alternate order to distribute warm-up and runner drift.
        for n,orders in [(1,['ABD','DBA']),(10,['BCDA','ADCB','CDAB','BADC'])]:
            for i,order in enumerate(orders):
                for label in order:
                    row=measure(label,n,True,i+1,server)
                    rows.append(row)
                    if row['upgrades']!=n:
                        print('::warning::Incomplete quality selection',label,n,i+1,row['upgrades'])
                    assert not row['tabsLeft'] and not row['storesLeft'],row
        for label,mode,idx,n in [('A','normal',5,5),('D','delayed',6,10),('D','direct',7,1)]:
            rows.append(measure(label,n,False,idx,server,mode))
        server.shutdown()
    for n in (1,10):
        for label in ('ABD' if n==1 else 'ABCD'):
            group=[r for r in rows if r['label']==label and r['n']==n and r['directory']]
            keys='start first last pss0 peak tail cpu0 cpu2s cpu4s cpuCycle cpuAfter dropped upgrades'.split()
            print('QUALITY_MEDIAN',label,n,json.dumps({k:round(stats.median(r[k] for r in group),2) for k in keys}))
    (OUT/'quality-summary.json').write_text(json.dumps(rows,indent=2))
    incomplete=[(r['label'],r['round'],r['upgrades'],r['n']) for r in rows if r['directory'] and r['upgrades']!=r['n']]
    for r in rows:
        wanted = r['n'] if r['mode']!='direct' else 0
        requests = r['n']
        assert r['calls'].get('tokenViaProxy',0)==requests and r['calls'].get('master',0)==requests,r
        assert r['calls'].get('viaProxy',0)==r['proxy']==wanted,r
        assert r['calls'].get('preview',0)==r['upgrades'],r
        assert not r['tabsLeft'] and not r['storesLeft'] and r['concurrent']<=(2 if r['label']=='B' else 1),r
        expected=0 if r['label']=='A' and r['directory'] else r['n'] if r['label']=='B' else 1
        assert r['stores']==expected,r
        if r['mode']=='delayed': assert r['late']>0,r
        if r['mode']=='direct': assert r['status']=={'W_TTV_DIRECT':1},r
        if not r['directory'] and r['upgrades']!=wanted:
            incomplete.append((r['label'],r['round'],r['upgrades'],wanted))
    assert not incomplete,('Quality selections failed',incomplete)
if __name__=='__main__':main()
