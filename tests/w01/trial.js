'use strict';

// Executed once per fresh page. The only simulated input is when each complete
// fMP4 becomes available. All media events, buffered ranges and clocks are native.
async function measure({init, media, arrivals, variant, ahead = 0.5, gap, frameMs, target, warmStep = 2000}) {
    const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const segments = media.map(decode);
    const video = document.querySelector('video');
    const source = new MediaSource();
    const once = (obj, type) => new Promise(resolve => obj.addEventListener(type, resolve, {once:true}));
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const now = () => performance.now();
    const last = arrivals.at(-1);
    const deadline = now() + last + 44000;
    const errors = [];
    function check() {
        if (errors.length) throw Error(errors.join(', '));
        if (now() > deadline) throw Error('Playback timeout at ' + video.currentTime);
    }
    const opened = once(source, 'sourceopen');
    video.src = URL.createObjectURL(source);
    await opened;
    const buffer = source.addSourceBuffer('video/mp4; codecs="avc1.42c01e,mp4a.40.2"');
    for (const obj of [video, buffer]) {
        obj.addEventListener('error', () => errors.push(obj.constructor.name + ' error ' + video.error?.code));
    }
    // Start with 2.4 s in reserve for paced cases. Five paced warm-up appends precede a short delivery gap.
    for (const bytes of [decode(init), ...segments.slice(0, 6).filter((_, i) => !gap || i !== 2)]) {
        const done = once(buffer, 'updateend');
        buffer.appendBuffer(bytes);
        await done;
        check();
    }
    const end = () => video.buffered.end(video.buffered.length - 1);
    const seeked = once(video, 'seeked');
    video.currentTime = end() - (warmStep ? 2.4 : ahead + 0.8);
    await seeked;
    await video.play();
    const player = attach(video, source, variant === 'B', frameMs, target);
    const warmup = [];
    const offset = warmStep ? 11 : 6;
    if (warmStep) {
        const begin = now();
        for (let i=0; i<5; ++i) {
            const due = begin + 400 + i*warmStep;
            while (due > now()) await sleep(due - now());
            const reserve = end() - video.currentTime;
            if (reserve < 1.1 || video.paused || video.readyState < 3) throw Error('Warm-up depleted');
            warmup.push({ms:now()-begin, ahead:reserve});
            player.add(i-5, segments[6+i]);
            while (player.queue.length) { check(); await sleep(5); }
        }
    }
    while (end() - video.currentTime > ahead) {
        check();
        await sleep(3);
    }
    const initial = {ahead: end() - video.currentTime, ranges: video.buffered.length,
        readyState: video.readyState, position: video.currentTime};
    if (Math.abs(initial.ahead - ahead) > 0.07 || initial.ranges !== (gap ? 2 : 1)
        || video.paused || video.seeking || video.readyState < 3) {
        throw Error('Invalid initial state ' + JSON.stringify(initial));
    }
    const quality = video.getVideoPlaybackQuality();
    const writes = [], stalls = [], events = [];
    let pending = null, next = 0;
    const start = now();
    const elapsed = () => now() - start;
    for (const type of ['waiting','playing','pause','progress','timeupdate','seeking','seeked','ended']) {
        video.addEventListener(type, event => {
            const t = elapsed();
            if (type !== 'timeupdate' && type !== 'progress') events.push({type, t, position:video.currentTime});
            if ((type === 'waiting' || type === 'pause') && pending === null) pending = t;
            if (type === 'playing' && pending !== null && !video.paused) {
                stalls.push({start:pending, ms:t - pending});
                pending = null;
            }
            player.event(event);
        });
    }
    const append = buffer.appendBuffer.bind(buffer);
    buffer.appendBuffer = bytes => {
        if (bytes !== segments[offset + next]) throw Error('Segment order mismatch at ' + next);
        const row = writes[next];
        const stamp = elapsed();
        row.queueMs = stamp - row.ready;
        append(bytes);
        next++;
        buffer.addEventListener('updateend', () => { row.appendMs = elapsed() - stamp; }, {once:true});
    };
    for (const [i, due] of arrivals.entries()) {
        while (due > elapsed()) await sleep(due - elapsed());
        check();
        writes.push({due, ready: elapsed(), ahead: end() - video.currentTime});
        player.add(i, segments[offset + i]);
    }
    // Observe the last append and recovery without counting starvation after the fixture ends.
    while (elapsed() < last + 800 || player.queue.length || buffer.updating || pending !== null || video.paused) {
        check();
        await sleep(20);
    }
    const final = video.getVideoPlaybackQuality();
    check();
    if (next !== arrivals.length || writes.some(row => !Number.isFinite(row.appendMs))
        || video.currentTime <= initial.position || final.totalVideoFrames <= quality.totalVideoFrames) {
        throw Error('Incomplete playback');
    }
    return {variant, warmup, initial, writes, events, stalls, errors, held: [...player.held],
        durationMs: elapsed(), position: video.currentTime, remaining: end() - video.currentTime,
        frames: final.totalVideoFrames - quality.totalVideoFrames,
        dropped: final.droppedVideoFrames - quality.droppedVideoFrames};
}
