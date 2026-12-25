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

async function init() {
    const files = await FilesetResolver.forVisionTasks(WASM, true);
    landmarker = await FaceLandmarker.createFromOptions(files, {
        // CPU on purpose: the GPU is already busy drawing the game.
        baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
    });
    postMessage({ type: 'ready' });
}

function detect({ frame, time }) {
    const started = performance.now();
    let pose = null;
    let points = null;
    try {
        const res = landmarker.detectForVideo(frame, time);
        const m = res.facialTransformationMatrixes?.[0]?.data;
        const face = res.faceLandmarks?.[0];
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
    postMessage({ type: 'pose', time, pose, points, ms: performance.now() - started });
}

onmessage = ({ data }) => {
    try {
        detect(data);
    } catch (err) {
        postMessage({ type: 'error', message: String(err?.message || err) });
    }
};

init().catch((err) => postMessage({ type: 'error', message: String(err?.message || err) }));
