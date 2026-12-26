// Head steering for Portal Flight: webcam -> face-mesh worker -> smoothed -1..1 steering values.
// Frames are handled in this browser tab only; nothing is recorded or uploaded.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Movement from the neutral pose that gives full steering at sensitivity 1.
const FULL = { yaw: 22, pitch: 15, x: 9, y: 8 }; // degrees, degrees, cm, cm
const LOST_AFTER = 400; // ms without a face before steering is handed back
const LOAD_TIMEOUT = 60000;

// One Euro filter: smooths hard when the head is still, barely at all when it moves fast.
class OneEuro {
    constructor(minCutoff, beta) {
        this.minCutoff = minCutoff;
        this.beta = beta;
        this.reset();
    }

    reset() {
        this.value = null;
        this.slope = 0;
        this.time = 0;
    }

    next(v, time) {
        const dt = (time - this.time) / 1000;
        this.time = time;
        if (this.value === null || dt <= 0 || dt > 0.5) {
            this.value = v;
            this.slope = 0;
            return v;
        }
        const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
        this.slope += alpha(1) * ((v - this.value) / dt - this.slope);
        this.value += alpha(this.minCutoff + this.beta * Math.abs(this.slope)) * (v - this.value);
        return this.value;
    }
}

// Combine turning and leaning, so either way of moving your head works.
export function steerFromPose(pose, neutral, sensitivity) {
    const x = (pose.yaw - neutral.yaw) / FULL.yaw + (pose.x - neutral.x) / FULL.x;
    const y = (pose.pitch - neutral.pitch) / FULL.pitch + (pose.y - neutral.y) / FULL.y;
    // Slightly softer near the middle for fine aim, full range at the edges.
    const curve = (v) => { const c = clamp(v * sensitivity, -1, 1); return c * (0.75 + 0.25 * Math.abs(c)); };
    return { x: curve(x), y: curve(y) };
}

function cameraError(err) {
    switch (err?.name) {
        case 'NotAllowedError': return 'Camera access was blocked. Allow it in your browser to fly with your head.';
        case 'NotFoundError': return 'No camera found on this device.';
        case 'NotReadableError': return 'Another app is using the camera.';
        default: return 'Head tracking couldn’t start here.';
    }
}

export function createHeadControl({ video, overlay, stats, onLost, onFail }) {
    const g = overlay.getContext('2d');
    const filters = { x: new OneEuro(1.6, 3), y: new OneEuro(1.6, 3) };
    const head = { x: 0, y: 0, ready: false, tracking: false, dark: false, sensitivity: 1 };
    let session = 0;
    let stream = null;
    let worker = null;
    let busy = false;
    let neutral = null;
    let samples = null;
    let lastSeen = 0;
    let lastResult = 0;
    let fps = 0;
    let stopWaiting = null;

    function setTracking(on) {
        if (head.tracking === on) return;
        head.tracking = on;
        onLost(!on);
    }

    function draw(points) {
        const { width: w, height: h } = overlay;
        g.clearRect(0, 0, w, h);
        if (!points) return;
        g.fillStyle = '#34d6ff';
        for (let i = 0; i < points.length; i += 2) g.fillRect(points[i] * w - 1, points[i + 1] * h - 1, 2, 2);
        // The overlay is mirrored with the video, so x is flipped back here.
        g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        g.strokeRect(w * 0.25, h * 0.25, w * 0.5, h * 0.5);
        g.fillStyle = '#ffb347';
        g.beginPath();
        g.arc(w * (0.5 - head.x * 0.25), h * (0.5 - head.y * 0.25), 4, 0, Math.PI * 2);
        g.fill();
    }

    function onPose({ time, pose, points, dark, ms }) {
        head.dark = dark;
        const now = performance.now();
        if (lastResult) fps += (1000 / Math.max(1, now - lastResult) - fps) * 0.1;
        lastResult = now;
        if (pose) {
            lastSeen = now;
            if (samples) samples.push(pose);
            if (!neutral) neutral = pose;
            const raw = steerFromPose(pose, neutral, head.sensitivity);
            head.x = filters.x.next(raw.x, time);
            head.y = filters.y.next(raw.y, time);
            setTracking(true);
        } else if (now - lastSeen > LOST_AFTER) {
            setTracking(false);
        }
        draw(points);
        stats.textContent = (dark ? 'low light · ' : '') + (pose ? `${Math.round(fps)} fps · ${Math.round(ms)} ms` : 'no face');
    }

    // Only one frame is ever in flight: if the model is busy the frame is skipped, so lag can't build up.
    function pump(id) {
        const step = async () => {
            if (id !== session) return;
            schedule();
            if (busy || video.readyState < 2) return;
            busy = true;
            try {
                const time = performance.now();
                const frame = await createImageBitmap(video);
                if (id !== session) { frame.close(); return; }
                worker.postMessage({ frame, time }, [frame]);
            } catch (_) {
                if (id === session) busy = false;
            }
        };
        const schedule = () => (video.requestVideoFrameCallback
            ? video.requestVideoFrameCallback(step)
            : requestAnimationFrame(step));
        schedule();
    }

    function stop() {
        session += 1;
        stopWaiting?.();
        worker?.terminate();
        stream?.getTracks().forEach((t) => t.stop());
        video.srcObject = null;
        worker = null;
        stream = null;
        neutral = null;
        samples = null;
        busy = false;
        lastResult = 0;
        fps = 0;
        Object.assign(head, { x: 0, y: 0, ready: false, tracking: false, dark: false });
        filters.x.reset();
        filters.y.reset();
        draw(null);
    }

    function fail(message) {
        stop();
        onFail(message);
    }

    // Resolves true once steering is live, false if it was cancelled or failed.
    async function start() {
        stop();
        const id = session;
        try {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
            const media = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
            });
            if (id !== session) { media.getTracks().forEach((t) => t.stop()); return false; }
            stream = media;
            media.getVideoTracks()[0].addEventListener('ended', () => {
                if (id === session) fail('The camera was disconnected.');
            });
            video.srcObject = media;
            await video.play();
            if (id !== session) return false;
            overlay.width = 176;
            overlay.height = Math.round(176 * (video.videoHeight / video.videoWidth)) || 132;

            const loaded = await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('timeout')), LOAD_TIMEOUT);
                stopWaiting = () => { clearTimeout(timer); resolve(false); };
                worker = new Worker(new URL('./head-worker.js?v=2', import.meta.url), { type: 'module' });
                worker.onerror = () => { clearTimeout(timer); reject(new Error('worker')); };
                worker.onmessage = ({ data }) => {
                    if (id !== session) return;
                    if (data.type === 'ready') {
                        clearTimeout(timer);
                        resolve(true);
                    } else if (data.type === 'pose') {
                        busy = false;
                        onPose(data);
                    } else if (head.ready) {
                        fail(cameraError());
                    } else {
                        clearTimeout(timer);
                        reject(new Error(data.message));
                    }
                };
            });
            stopWaiting = null;
            if (!loaded || id !== session) return false;
            head.ready = true;
            lastSeen = performance.now();
            pump(id);
            return true;
        } catch (err) {
            if (id !== session) return false;
            console.warn('Head tracking unavailable:', err);
            fail(cameraError(err));
            return false;
        }
    }

    // Average the pose over a short window and use it as "straight ahead".
    async function calibrate(duration) {
        const id = session;
        const taken = [];
        samples = taken;
        await new Promise((r) => { setTimeout(r, duration); });
        if (id !== session) return false;
        samples = null;
        const recent = taken.slice(-Math.ceil(taken.length / 2));
        if (!recent.length) return false;
        const mean = (k) => recent.reduce((s, p) => s + p[k], 0) / recent.length;
        neutral = { yaw: mean('yaw'), pitch: mean('pitch'), x: mean('x'), y: mean('y') };
        filters.x.reset();
        filters.y.reset();
        head.x = 0;
        head.y = 0;
        return true;
    }

    return Object.assign(head, { start, stop, calibrate });
}
