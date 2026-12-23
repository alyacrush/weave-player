'use strict';
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {firefox} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const player = require('./player.cjs');

const cases = {
    steady: {},
    cold: {warmStep:0},
    jitter: {arrivals:[0,2170,3880,6010,8000,10150,11970,14100,15980,18000]},
    fading: {step:2100, count:20},
    recovery: {arrivals:[0,650,1340,2300,3570,5000,7000,9000,11000,13000]},
    burst: {arrivals:[0,120,240,360,480,2000,4000,6000,8000,10000]},
    late: {arrivals:[0,3200,5200,7200,9200,11200,13200,15200,17200,19200]},
    historyGap: {gap:true},
    ample: {ahead:1.1},
    measured60: {frameMs:1000/60, fps:60, ahead:0.54},
    slow2010: {step:2010, count:60, warmStep:2010},
    slow2100: {step:2100, count:100, warmStep:2100}
};

function fixture(dir, count, fps = 30) {
    fs.mkdirSync(dir, {recursive:true});
    execFileSync('ffmpeg', ['-loglevel','error','-y','-f','lavfi','-i',
        'testsrc=size=320x180:rate=' + fps, '-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
        '-t', String(count * 2), '-pix_fmt','yuv420p','-c:v','libx264','-preset','ultrafast',
        '-profile:v','baseline','-level:v','3.0','-g',String(fps*2),'-sc_threshold','0','-c:a','aac','-b:a','48k',
        '-f','hls','-hls_time','2','-hls_list_size','0','-hls_segment_type','fmp4','video.m3u8'], {cwd:dir});
    const read = name => fs.readFileSync(dir + '/' + name, 'base64');
    return {init:read('init.mp4'), media:Array.from({length:count}, (_,i) => read('video'+i+'.m4s'))};
}
function summary(r) {
    const p95 = key => r.writes.map(row => row[key]).sort((a,b) => a-b)[Math.ceil(.95*r.writes.length)-1];
    return {variant:r.variant, firstMs:r.writes[0].queueMs, queueP95:p95('queueMs'),
        appendP95:p95('appendMs'), held:r.held.length, stalls:r.stalls.length,
        stallMs:r.stalls.reduce((sum,s) => sum+s.ms,0), firstStall:r.stalls[0]?.start ?? null,
        dropped:r.dropped, frames:r.frames, errors:r.errors.length,
        maxLateMs: Math.max(...r.writes.map(row => row.ready-row.due))};
}
async function run(name) {
    if (!Object.hasOwn(cases,name)) throw Error('Choose a case: ' + Object.keys(cases).join(', '));
    const opts = cases[name];
    const arrivals = opts.arrivals || Array.from({length:opts.count || 10}, (_,i) => i*(opts.step || 2000));
    const data = fixture('dist/w01-media-'+name, arrivals.length + 11, opts.fps);
    const browser = await firefox.launch();
    try {
        const report = {name, opts, firefox:browser.version(), revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), runs:[]};
        for (const variant of (process.argv[3] || 'ACCA')) {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', e => { errors.push(e.message); console.error(e); });
            await page.setContent('<video muted width="320" height="180"></video>');
            await page.addScriptTag({content: player(variant)});
            await page.addScriptTag({path:'tests/w01/trial.js'});
            const timer = setTimeout(() => page.close(), arrivals.at(-1) + 53000);
            let result;
            try {
                result = await page.evaluate(input => measure(input), {...data,...opts,arrivals,variant});
            } finally {
                clearTimeout(timer);
                await page.close();
            }
            if (errors.length) throw Error(errors.join(', '));
            result.summary = summary(result);
            report.runs.push(result);
            console.log(name, JSON.stringify(result.summary));
            fs.writeFileSync('dist/w01-'+name+'.json', JSON.stringify(report,null,2)+'\n');
        }
    } finally { await browser.close(); }
}
run(process.argv[2]).catch(e => { console.error(e); process.exitCode = 1; });
