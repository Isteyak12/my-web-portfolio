// Runs the face-mesh model off the main thread so detection never stalls the 3D render loop.
// Pinned to 0.10.35: releases from 1.0.0 onwards send usage metrics to Google, this one does not.
import { FaceLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// Face outline, brows, eyes, nose and lips: enough to draw the overlay without copying all 478 points.
const OVERLAY = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
    70, 105, 107, 336, 334, 300, 33, 159, 133, 145, 362, 386, 263, 374,
    168, 6, 195, 4, 98, 327, 61, 0, 291, 17,
];
const DEG = 180 / Math.PI;
let landmarker = null;

// ---------- low light ----------
// Brightening a dark frame also brightens its grain, which hides the face from the model. So dark
// frames are halved in size (averaging out grain), blended with the previous one when very dark,
// and only then brightened. Well-lit frames go to the model untouched.
const DARK_ON = 45; // typical face brightness, 0-255
const DARK_OFF = 60;
const VERY_DARK = 25;
const CHECK_EVERY = 8; // well-lit frames between brightness checks
const MIDDLE = [0.25, 0.15, 0.75, 0.9]; // where to measure until a face is found

const canvas = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
const lut = new Uint8ClampedArray(256);
let probe = null;
let small = null;
let previous = null;
let faceBox = null;
let dark = false;
let checkIn = 0;

// Brightness below which 2%, 50% and 97% of the pixels around the face fall.
function levels({ data, width, height }) {
    const [x0, y0, x1, y1] = faceBox || MIDDLE;
    const counts = new Uint32Array(256);
    let total = 0;
    for (let y = Math.floor(y0 * height); y < Math.floor(y1 * height); y += 2) {
        for (let x = Math.floor(x0 * width); x < Math.floor(x1 * width); x += 2) {
            const i = (y * width + x) * 4;
            counts[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8] += 1;
            total += 1;
        }
    }
    const at = (share) => {
        let sum = 0;
        for (let i = 0; i < 256; i++) {
            sum += counts[i];
            if (sum >= share * total) return i;
        }
        return 255;
    };
    return { low: at(0.02), mid: at(0.5), high: at(0.97) };
}

function brighten(image, { low, mid, high }) {
    const range = Math.max(12, high - low);
    const middle = Math.min(0.95, Math.max(0.03, (mid - low) / range));
    const gamma = Math.min(1.2, Math.max(0.4, Math.log(0.45) / Math.log(middle)));
    for (let i = 0; i < 256; i++) lut[i] = 255 * Math.min(1, Math.max(0, (i - low) / range)) ** gamma;
    const { data } = image;
    for (let i = 0; i < data.length; i += 4) {
        data[i] = lut[data[i]];
        data[i + 1] = lut[data[i + 1]];
        data[i + 2] = lut[data[i + 2]];
    }
}

// Returns what the model should look at: the frame itself, or a cleaned-up copy if it is dark.
function prepare(frame) {
    if (!dark) {
        if (checkIn > 0) { checkIn -= 1; return frame; }
        checkIn = CHECK_EVERY;
        probe ||= canvas(80, 60);
        probe.drawImage(frame, 0, 0, 80, 60);
        if (levels(probe.getImageData(0, 0, 80, 60)).mid >= DARK_ON) return frame;
        dark = true;
        previous = null;
    }
    const w = Math.round(frame.width / 2);
    const h = Math.round(frame.height / 2);
    if (small?.canvas.width !== w || small.canvas.height !== h) {
        small = canvas(w, h);
        previous = null;
    }
    small.drawImage(frame, 0, 0, w, h);
    const image = small.getImageData(0, 0, w, h);
    const light = levels(image);
    if (light.mid > DARK_OFF) {
        dark = false;
        return frame;
    }
    if (light.mid < VERY_DARK) {
        const { data } = image;
        if (previous) for (let i = 0; i < data.length; i++) data[i] = (data[i] + previous[i]) >> 1;
        previous = data.slice();
    } else {
        previous = null;
    }
    brighten(image, light);
    small.putImageData(image, 0, 0);
    return small.canvas;
}

// Face area with values kept inside the frame, used to measure light on the face and not the window behind.
function boxOf(face) {
    let [x0, y0, x1, y1] = [1, 1, 0, 0];
    for (const id of OVERLAY) {
        x0 = Math.min(x0, face[id].x);
        x1 = Math.max(x1, face[id].x);
        y0 = Math.min(y0, face[id].y);
        y1 = Math.max(y1, face[id].y);
    }
    const box = [Math.max(0, x0), Math.max(0, y0), Math.min(1, x1), Math.min(1, y1)];
    return box[2] - box[0] > 0.05 && box[3] - box[1] > 0.05 ? box : null;
}

async function init() {
    const files = await FilesetResolver.forVisionTasks(WASM, true);
    landmarker = await FaceLandmarker.createFromOptions(files, {
        // CPU on purpose: the GPU is already busy drawing the game.
        baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
        // below the default 0.5, so grainy faces in dim rooms still count
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
    });
    postMessage({ type: 'ready' });
}

function detect({ frame, time }) {
    const started = performance.now();
    let pose = null;
    let points = null;
    try {
        const res = landmarker.detectForVideo(prepare(frame), time);
        const m = res.facialTransformationMatrixes?.[0]?.data;
        const face = res.faceLandmarks?.[0];
        faceBox = face ? boxOf(face) : null;
        if (m && face) {
            // Column-major matrix. The third column is the direction the nose points, the fourth
            // is the head position in cm. x is negated so "right" means the player's own right.
            const len = Math.hypot(m[8], m[9], m[10]) || 1;
            pose = {
                yaw: Math.atan2(-m[8], m[10]) * DEG,
                pitch: Math.asin(m[9] / len) * DEG,
                x: -m[12],
                y: m[13],
            };
            points = new Float32Array(OVERLAY.length * 2);
            OVERLAY.forEach((id, i) => {
                points[i * 2] = face[id].x;
                points[i * 2 + 1] = face[id].y;
            });
        }
    } finally {
        frame.close();
    }
    postMessage({ type: 'pose', time, pose, points, dark, ms: performance.now() - started });
}

onmessage = ({ data }) => {
    try {
        detect(data);
    } catch (err) {
        postMessage({ type: 'error', message: String(err?.message || err) });
    }
};

init().catch((err) => postMessage({ type: 'error', message: String(err?.message || err) }));
