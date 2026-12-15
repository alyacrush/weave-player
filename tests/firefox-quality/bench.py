"""Measure standalone quality checks in an isolated Firefox profile on Linux."""
from collections import Counter
import http.server, json, os, platform, shutil, statistics as stats
import subprocess, tempfile, threading, time, urllib.parse
from pathlib import Path
import psutil

HERE = Path(__file__).resolve().parent
OUT = Path("dist").resolve()
INTRO = '#EXTM3U\n#EXT-X-TWITCH-INFO:BROADCAST-ID="42",SERVER-TIME="1777777777.123"\n'
MEDIA = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n' + ''.join(
    f'#EXTINF:2,live\nchunk{i}.m4s\n' for i in range(6))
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
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        path=urllib.parse.urlsplit(self.path).path
        if path.startswith('/api/channel/hls/'):
            kind,body='master',INTRO+HIGH+BASE
        elif path=='/preview':
            kind,body='preview',MEDIA
        elif path=='/directory' or path.startswith('/stream'):
            kind,body='directory' if path=='/directory' else 'page',PAGE
        else:
            return self.send_error(404)
        self.server.calls[kind]+=1
        time.sleep(.04)
        self.reply(body,'text/html' if body==PAGE else 'text/plain')
    def do_POST(self):
        data=json.loads(self.rfile.read(int(self.headers['content-length'])))
        if self.path=='/sample':
            self.server.phases[data['phase']]=data
            return self.reply('ok')
        if self.path!='/gql': return self.send_error(404)
        self.server.calls['token']+=1
        assert 'Cookie' not in self.headers and 'Authorization' not in self.headers
        time.sleep(.04)
        value=json.dumps({'channel':data['variables']['login']})
        self.reply(json.dumps({'data':{'streamPlaybackAccessToken':{
            'value':value,'signature':'fixture'}}}),'application/json')

def sources(work,label):
    bridge=Path('addon/ttv-compat.js').read_text()
    s=Path('addon/player.js').read_text()
    playlist=(s[s.index('class ОтменаОбещания'):s.index('function Ждать(')] +
              s[s.index('const м_Список ='):s.index('const м_Преобразователь =')])
    (work/'bridge.js').write_text(bridge)
    (work/'playlist.js').write_text(playlist)
    if label=='B':
        subprocess.run(['git','apply','--no-index',str(HERE/'isolated.patch')],cwd=work,check=True)
    return [(work/f).read_text() for f in ('bridge.js','playlist.js')]

def prepare(work,label,n,directory,origin):
    bridge,playlist=sources(work,label)
    # Benchmark only. Send all guest calls to the loopback fixture. The test
    # accepts its local master response instead of requiring a real proxy.
    bridge=bridge.replace("url: ['https://www.twitch.tv/directory*', 'https://m.twitch.tv/directory*']",
                          "url: ['http://127.0.0.1/directory*']")
    bridge=bridge.replace(r"/^https:\/\/(www|m)\.twitch\.tv\/directory(?:[/?#]|$)/.test(other.url)",
                          "other.url===originURL+'/directory'")
    for host in ('www.twitch.tv','m.twitch.tv','gql.twitch.tv','usher.ttvnw.net'):
        bridge=bridge.replace('https://'+host,origin)
    bridge=bridge.replace("urls: [path + '*']", "urls: ['http://127.0.0.1/*']")
    bridge=bridge.replace("p.startsWith('https://')","p.startsWith('http://127.0.0.1/')")
    bridge=bridge.replace("['http', 'https', 'socks', 'socks4'].includes(event.proxyInfo?.type)",
                          "event.url.startsWith(originURL+'/api/channel/hls/')")
    # Observe the existing decision without delaying it or accepting unchecked responses.
    bridge=bridge.replace('proxied = event.statusCode', "mark(tabId,'match',event); proxied = event.statusCode")
    bridge=bridge.replace('const result = results?.[0];', "mark(tabId,proxied?'confirmed':'unconfirmed'); const result = results?.[0];")
    playlist=playlist.replace('await fetch(address,','await previewFetch(address,')
    assert 'await previewFetch(' in playlist and 'event.proxyInfo' not in bridge
    # Both versions finish in finally. The older bridge can silently keep
    # the ordinary quality after no proxy match, with no second status event.
    hook='if (this.check === controller) this.check = null;'
    assert playlist.count(hook)==1
    playlist=playlist.replace(hook,hook+' queueMicrotask(report);')
    (work/'bridge.js').write_text(bridge)
    (work/'playlist.js').write_text(playlist)
    config={'originURL':origin,'count':n,'withDirectory':directory,'direct':INTRO+BASE,'media':MEDIA}
    (work/'config.js').write_text('const '+','.join(k+'='+json.dumps(v) for k,v in config.items())+';')
    for f in ['control.js','player-fixture.js']: shutil.copyfile(HERE/f,work/f)
    (work/'player.html').write_text('<!doctype html><meta charset=utf-8><video muted loop width=640></video>'+
        ''.join('<script src="'+s+'"></script>' for s in ['config.js','player-fixture.js','playlist.js']))
    # Only the disposable test profile and local fixture. No Weave release manifest.
    m={'manifest_version':2,'name':'Weave local quality test','version':'1.0',
       'browser_specific_settings':{'gecko':{'id':'quality-test@example.invalid'}},
       'permissions':['http://127.0.0.1/*','storage','cookies','contextualIdentities',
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
    # Capture the entire check, including the last two queued helpers.
    burst=[r for r in samples if t('check')-60<=r[0]<=t('check')+2000]
    total=[r for r in samples if t('check')-60<=r[0]<=t('check')+4000]
    full=[r for r in samples if t('check')-60<=r[0]<=t('done')+300]
    traces=phases['end']['traces']
    rejected=[x for x in traces if 'unconfirmed' in x]
    done=phases['done']
    result=dict(label=raw['label'],n=raw['n'],directory=raw['directory'],round=raw['round'],
        start=phases['playing']['startup'],first=done['first'],last=done['last'],
        pss0=mem(quiet),peak=max(r[2] for r in full)-mem(quiet),tail=mem(after)-mem(quiet),
        cpu0=cpu(quiet),cpu2s=cpu(burst)*20,cpu4s=cpu(total)*40,cpuAfter=cpu(after),
        stores=done['created'],concurrent=done['peakHelpers'],tabsLeft=phases['end']['tabsLeft'],
        storesLeft=phases['end']['storesLeft'],calls=dict(raw['calls']),
        upgrades=sum(r['selected']==1080 for r in done['results']),
        status=dict(Counter(r['status'] for r in done['results'])),
        seen=sum('seen' in x for x in traces),matched=sum('match' in x for x in traces),
        rejected=len(rejected),late=sum(x.get('seen',0)>x['unconfirmed'] for x in rejected),
        missed=sum('seen' in x and 'match' not in x for x in rejected),
        cached=sum(x.get('cached',False) for x in traces),
        dropped=sum(r['frames'][1]-r['frames0'][1] for r in done['results']))
    return {k:round(v,2) if isinstance(v,float) else v for k,v in result.items()}

def measure(label,n,directory,round_no,server):
    from selenium import webdriver
    from selenium.webdriver.firefox.service import Service
    options=webdriver.FirefoxOptions()
    options.add_argument('-headless')
    options.set_preference('media.autoplay.default',0)
    options.set_preference('media.block-autoplay-until-in-foreground',False)
    service=Service(executable_path=shutil.which('geckodriver'))
    origin='http://127.0.0.1:'+str(server.server_port)
    with tempfile.TemporaryDirectory() as tmp:
        manifest=prepare(Path(tmp),label,n,directory,origin)
        with webdriver.Firefox(options=options,service=service) as driver:
            proc=psutil.Process(driver.capabilities['moz:processID'])
            server.calls=Counter()
            server.phases={}
            raw=dict(label=label,n=n,directory=directory,round=round_no,phases=server.phases,
                     samples=[],calls=server.calls,firefox=driver.capabilities['browserVersion'])
            driver.install_addon(str(manifest.parent),temporary=True)
            end=time.monotonic()+42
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
            if result['rejected']:print('TRACE',json.dumps(server.phases['end']['traces']))
            return result

def main():
    print(platform.platform(),platform.processor(),os.cpu_count(),psutil.virtual_memory().total)
    rows=[]
    class LocalServer(http.server.ThreadingHTTPServer):
        request_queue_size=64
    with LocalServer(('127.0.0.1',0),Fixture) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        for n in [1,10]:
            for i,order in enumerate(['AB','BA','AB','BA']):
                for label in order:
                    row=measure(label,n,True,i+1,server)
                    rows.append(row)
                    if row['upgrades']!=n:
                        print('::warning::Incomplete quality selection',label,n,i+1,row['upgrades'])
                    assert not row['tabsLeft'] and not row['storesLeft'],row
        for label in 'AB':
            row=measure(label,1,False,0,server)
            rows.append(row)
            assert not row['tabsLeft'] and not row['storesLeft'],row
        server.shutdown()
    for n in (1,10):
        for label in 'AB':
            group=[r for r in rows if r['label']==label and r['n']==n and r['directory']]
            keys='start first last pss0 peak tail cpu0 cpu2s cpu4s cpuAfter dropped upgrades'.split()
            print('QUALITY_MEDIAN',label,n,json.dumps({k:round(stats.median(r[k] for r in group),2) for k in keys}))
    (OUT/'quality-summary.json').write_text(json.dumps(rows,indent=2))
    incomplete=[(r['label'],r['round'],r['upgrades'],r['n']) for r in rows if r['directory'] and r['upgrades']!=r['n']]
    incomplete.extend((r['label'],0,r['upgrades'],int(r['label']=='B')) for r in rows
                      if not r['directory'] and r['upgrades']!=int(r['label']=='B'))
    assert not incomplete,('Quality selections failed',incomplete)
if __name__=='__main__':main()
