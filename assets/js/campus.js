// Campus Walk: a toy version of the University of Windsor campus around Leddy Library.
// Everything is built from simple shapes in code; there are no model files to download.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = (id) => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;

let renderer;
try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
    $('fallback').hidden = false;
    $('hint').hidden = true;
    throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.5 : 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
$('scene').append(renderer.domElement);

const SKY = 0xd2e4ea;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 130, 430);
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 700);

scene.add(new THREE.HemisphereLight(0xeaf2f8, 0xb9b49a, 2.5));
const sun = new THREE.DirectionalLight(0xffdfae, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(TOUCH ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 10, far: 190 });
sun.shadow.normalBias = 0.12;
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

// Positions are read straight off the campus map in map pixels; one pixel is S units. North is -z.
const S = 0.4;
const X = (px) => (px - 310) * S;
const Z = (py) => (py - 300) * S;

const rand = (() => { // seeded, so the campus looks the same on every visit
    let s = 20261;
    return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
})();

const C = {
    grass: 0xaab06a, path: 0xd6cdbf, walk: 0xb9b3ae, road: 0x8b9096, line: 0xf5f3ec,
    brick: 0x91695b, brickRed: 0xb06a53, brickBrown: 0x8a7168, brickDark: 0x745c53,
    stone: 0xd8ccb4, copper: 0x7fb89b, copperDark: 0x67a287, flat: 0x77706a, flatDark: 0x5f5a56,
    glass: 0x4b606c, glassLight: 0x9cc6d4, dark: 0x2b3238, concrete: 0xbdb8ae, white: 0xf7f5ef,
    blue: 0x1f5f9e, gold: 0xf4b61b,
};

const AUTUMN = [0xdca23f, 0xd4843a, 0xc4683a, 0xb04e3c, 0xe2bd58, 0xcf7436, 0xa9a555]; // gold, orange, red, a little green left

// ---------- building kit ----------
const solids = []; // { x0, z0, x1, z1, h, material? } the character walks around these
const rounds = []; // { x, z, r }

class Kit {
    constructor() { this.parts = []; }

    add(geometry, color, x = 0, y = 0, z = 0, turn = 0) {
        const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
        if (turn) g.rotateY(turn);
        g.translate(x, y, z);
        g.computeVertexNormals();
        const c = new THREE.Color(color);
        const n = g.attributes.position.count;
        const colors = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        this.parts.push(g);
        return this;
    }

    // box standing on height y
    box(x, y, z, w, h, d, color, turn = 0) {
        return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, turn);
    }

    // box given by its map corners, in map pixels
    block(x0, z0, x1, z1, y, h, color) {
        return this.box(X((x0 + x1) / 2), y, Z((z0 + z1) / 2), (x1 - x0) * S, h, (z1 - z0) * S, color);
    }

    gable(x, y, z, w, h, d, color) {
        const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
        return this.add(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), color, x, y, z);
    }

    hip(x, y, z, w, h, d, color) {
        return this.add(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).scale(w, h, d), color, x, y + h / 2, z);
    }

    // flat roof with a low wall around it
    roof(x0, z0, x1, z1, y, wall, color = C.flat) {
        this.block(x0 - 0.6, z0 - 0.6, x1 + 0.6, z1 + 0.6, y, 0.55, wall);
        return this.block(x0 + 1, z0 + 1, x1 - 1, z1 - 1, y + 0.1, 0.5, color);
    }

    // a row of windows along one side: 'n', 's', 'e' or 'w' at the given map line
    windows(side, line, from, to, y, count, w, h, { arch = false, frame = C.stone, glass = C.glass } = {}) {
        const turn = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }[side];
        const pane = (pw, ph, depth) => {
            if (!arch) return new THREE.BoxGeometry(pw, ph, depth).translate(0, ph / 2, 0);
            const s = new THREE.Shape([[-pw / 2, 0], [pw / 2, 0], [pw / 2, ph * 0.68], [0, ph], [-pw / 2, ph * 0.68]].map((p) => new THREE.Vector2(...p)));
            return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
        };
        const across = side === 'n' || side === 's';
        for (let i = 0; i < count; i++) {
            const along = from + ((i + 0.5) / count) * (to - from);
            const x = across ? X(along) : X(line);
            const z = across ? Z(line) : Z(along);
            this.add(pane(w + 0.5, h + 0.5, 0.3), frame, x, y - 0.25, z, turn);
            this.add(pane(w, h, 0.44), glass, x, y, z, turn);
        }
        return this;
    }

    build({ cast = true } = {}) {
        const mesh = new THREE.Mesh(mergeGeometries(this.parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    }
}

// Marks map rectangles as solid. Their building turns see-through when it hides the character.
function solid(mesh, h, ...rects) {
    for (const [x0, z0, x1, z1] of rects) {
        solids.push({ x0: X(x0), z0: Z(z0), x1: X(x1), z1: Z(z1), h, material: mesh.material });
    }
}

// ---------- ground ----------
const PATHS = [ // [width in map pixels, look, ...points]
    [15, 'walk', [277, 246], [277, 560]], // between the Student Centre and Dillon Hall
    [20, 'walk', [367, 350], [367, 560]], // Alistair MacLeod Walk
    [11, 'path', [350, -20], [350, 262]], // under the library bridge
    [11, 'path', [160, 250], [545, 252]],
    [10, 'path', [330, 300], [560, 300]],
    [9, 'path', [367, 262], [367, 352]],
    [8, 'path', [277, 366], [480, 366]],
    [8, 'path', [350, 95], [290, 95], [345, 38]],
    [16, 'path', [350, 92], [405, 98]],
    [11, 'path', [350, 132], [560, 132]],
    [9, 'path', [446, 357], [446, 560]],
    [22, 'path', [450, 449], [535, 449]],
    [7, 'path', [324, 446], [460, 446]],
    [9, 'path', [215, 250], [240, 285]],
    [8, 'path', [285, 10], [285, 246]],
    [8, 'path', [150, 250], [150, 440]],
    [8, 'path', [68, 250], [68, 320]],
    [8, 'path', [20, 250], [160, 250]],
    [8, 'path', [20, 145], [95, 145]],
    [12, 'road', [-60, 8], [640, 8]],
    [12, 'road', [12, -20], [12, 560]],
];
const LOTS = [[196, 40, 274, 236], [28, 446, 172, 508], [467, 158, 548, 282]];

{
    const ground = new Kit();
    const flat = (w, d, y) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, y, 0);
    ground.add(flat(620, 320, 0), C.grass, 0, 0, 160 + Z(-30));
    PATHS.forEach(([width, look, ...points], i) => {
        const y = { path: 0.03, road: 0.05, walk: 0.07 }[look] + i * 0.0006;
        points.slice(1).forEach(([x1, z1], k) => {
            const [x0, z0] = points[k];
            const dx = X(x1) - X(x0);
            const dz = Z(z1) - Z(z0);
            const length = Math.hypot(dx, dz);
            const turn = -Math.atan2(dz, dx);
            ground.add(flat(length, width * S, y), C[look], (X(x0) + X(x1)) / 2, 0, (Z(z0) + Z(z1)) / 2, turn);
            if (look === 'walk') { // paving joints
                for (let d = 3; d < length; d += 3) {
                    ground.add(flat(0.12, width * S, y + 0.02), 0xa39d98, X(x0) + (dx * d) / length, 0, Z(z0) + (dz * d) / length, turn);
                }
            }
        });
        for (const [px, pz] of points) ground.add(new THREE.CircleGeometry((width * S) / 2, 18).rotateX(-Math.PI / 2), C[look], X(px), y, Z(pz));
    });
    for (const [x0, z0, x1, z1] of LOTS) {
        ground.add(flat((x1 - x0) * S, (z1 - z0) * S, 0.1), C.road, X((x0 + x1) / 2), 0, Z((z0 + z1) / 2));
        for (let x = X(x0) + 3; x < X(x1) - 2; x += 3.2) {
            for (const z of [Z(z0) + 3, Z(z1) - 3]) ground.add(flat(0.14, 5, 0.13), C.line, x, 0, z);
        }
    }
    ground.build({ cast: false });
}

// White lettering, for the ground and the welcome sign
const labels = [];
const label = (...args) => labels.push(args); // [text, map x, map y, size, turn]
function lettering(text, size) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const font = '700 96px "Space Grotesk", system-ui, sans-serif';
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + 24;
    c.height = 120;
    g.font = font;
    g.fillStyle = '#fffdf5';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, 64);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return new THREE.Mesh(
        new THREE.PlaneGeometry((size * c.width) / c.height, size),
        new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false }),
    );
}
function paintLabel([text, px, pz, size, turn = 0]) {
    const mesh = lettering(text, size);
    mesh.geometry.rotateX(-Math.PI / 2);
    mesh.position.set(X(px), 0.16, Z(pz));
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    scene.add(mesh);
}

// ---------- Dillon Hall: brown brick, green copper roof, Gothic stone tower ----------
{
    const k = new Kit();
    k.block(296, 392, 322, 482, 0, 8.5, C.brick).block(295, 391, 323, 482, 0, 1, C.stone).block(295.4, 391.4, 322.6, 482, 8.2, 0.5, C.stone);
    k.gable(X(309), 8.7, Z(437), 12, 6.4, 90 * S, C.copper);
    k.gable(X(309), 8.6, Z(391.6), 11.4, 6.6, 0.8, C.stone);
    for (let i = 0; i <= 9; i++) { // buttresses
        const pz = 396 + i * 9;
        for (const px of [295.4, 322.6]) k.block(px - 1.3, pz - 1.1, px + 1.3, pz + 1.1, 0, 7.6, C.brickDark).block(px - 1.5, pz - 1.3, px + 1.5, pz + 1.3, 7.4, 0.5, C.stone);
    }
    k.windows('w', 296, 396, 477, 2.2, 9, 1.7, 5, { arch: true }).windows('e', 322, 396, 477, 2.2, 9, 1.7, 5, { arch: true });
    k.windows('n', 392, 302, 316, 2.4, 1, 2.6, 8, { arch: true });
    // seams on the copper roof
    for (let pz = 394; pz < 480; pz += 4.5) {
        for (const side of [-1, 1]) k.add(new THREE.BoxGeometry(8.6, 0.12, 0.14).rotateZ(-side * Math.atan2(6.4, 6)), C.copperDark, X(309) + side * 3, 11.97, Z(pz));
    }
    // wide south wing
    k.block(289, 480, 329, 513, 0, 11, C.brick).block(288.4, 479.6, 329.6, 513.6, 0, 1.1, C.stone).block(288.4, 479.6, 329.6, 513.6, 10.8, 0.6, C.stone);
    k.hip(X(309), 11.4, Z(496.5), 17.4, 6.6, 14.6, C.copper);
    for (const y of [1.9, 5.1, 8.1]) {
        const h = y > 8 ? 1.9 : 2.2;
        k.windows('s', 513, 290, 302, y, 2, 1.6, h).windows('s', 513, 316, 328, y, 2, 1.6, h);
        k.windows('e', 329, 482, 511, y, 3, 1.6, h).windows('w', 289, 482, 511, y, 3, 1.6, h);
    }
    // front bay and door
    k.block(302.5, 511, 315.5, 517, 0, 12.4, C.brick).gable(X(309), 12.4, Z(514), 5.6, 2.4, 2.6, C.stone);
    k.windows('s', 517, 303, 315, 6.4, 1, 3, 4.6, { arch: true }).windows('s', 517, 303, 315, 0.3, 1, 2.4, 4, { arch: true, glass: C.dark });
    for (const [px, pz] of [[293, 484], [325, 484], [293, 509], [325, 509]]) k.block(px - 1.6, pz - 1.6, px + 1.6, pz + 1.6, 11, 5, C.stone);
    // tower
    const tx = X(309);
    const tz = Z(424);
    k.box(tx, 0, tz, 7, 17, 7, C.stone).box(tx, 17, tz, 6.2, 9, 6.2, C.stone).box(tx, 16.7, tz, 7.6, 0.6, 7.6, C.concrete).box(tx, 25.6, tz, 7, 0.8, 7, C.concrete);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        k.box(tx + dx * 3.1, 14, tz + dz * 3.1, 1.5, 13.4, 1.5, C.stone).add(new THREE.ConeGeometry(1, 3.4, 4).rotateY(Math.PI / 4), C.stone, tx + dx * 3.1, 29, tz + dz * 3.1);
        k.box(tx + dx * 1.2, 26.2, tz + dz * 3.2, 0.9, 1.2, 0.6, C.stone).box(tx + dx * 3.2, 26.2, tz + dz * 1.2, 0.6, 1.2, 0.9, C.stone);
    }
    const belfry = { arch: true, frame: C.concrete, glass: C.dark };
    k.windows('s', 431.9, 303.5, 314.5, 18.4, 2, 1.1, 6, belfry).windows('n', 416.1, 303.5, 314.5, 18.4, 2, 1.1, 6, belfry);
    k.windows('e', 316.9, 418.5, 429.5, 18.4, 2, 1.1, 6, belfry).windows('w', 301.1, 418.5, 429.5, 18.4, 2, 1.1, 6, belfry);
    solid(k.build(), 15, [293.5, 390, 324.5, 482], [288.5, 479, 329.5, 514], [302, 512, 316, 518]);
    label('DILLON HALL', 309, 528, 3);
}

// ---------- Memorial Hall ----------
{
    const k = new Kit();
    k.block(291, 264, 323, 342, 0, 9.5, C.brick).block(290.4, 263.4, 323.6, 342.6, 0, 1, C.stone).roof(291, 264, 323, 342, 9.5, C.stone);
    for (const y of [1.8, 4.6, 7.1]) {
        const h = y > 7 ? 1.5 : 1.8;
        k.windows('w', 291, 267, 339, y, 8, 1.6, h).windows('e', 323, 267, 339, y, 8, 1.6, h).windows('s', 342, 293, 321, y, 3, 1.6, h).windows('n', 264, 293, 321, y, 3, 1.6, h);
    }
    k.block(300, 285, 314, 300, 10, 2, C.flatDark);
    solid(k.build(), 10, [290, 263, 324, 343]);
    label('MEMORIAL HALL', 307, 353, 2.5);
}

// ---------- CAW Student Centre: low red brick with flat roofs and a glass-topped tower ----------
{
    const k = new Kit();
    k.block(182, 294, 260, 434, 0, 6.5, C.brickRed).roof(182, 294, 260, 434, 6.5, C.stone, C.flatDark);
    k.block(178, 330, 184, 420, 0, 5, C.brickRed);
    k.block(188, 304, 236, 360, 6.8, 2.6, C.brickRed).roof(188, 304, 236, 360, 9.4, C.stone);
    k.block(200, 372, 252, 424, 6.8, 3.4, C.brickRed).roof(200, 372, 252, 424, 10.2, C.stone, C.flatDark);
    for (const [px, pz, y] of [[198, 316, 9.8], [214, 344, 9.8], [226, 318, 9.8], [212, 388, 10.6], [238, 408, 10.6], [246, 330, 7], [246, 356, 7]]) {
        k.block(px - 3, pz - 2.5, px + 3, pz + 2.5, y, 1.3, C.concrete);
    }
    k.windows('e', 260, 318, 430, 1.4, 12, 2.4, 3.4).windows('w', 182, 298, 328, 1.4, 3, 2.4, 3.2).windows('n', 294, 186, 250, 1.2, 7, 2.6, 3.6);
    // rounded back half
    const drum = (r, h) => new THREE.CylinderGeometry(r, r, h, 10);
    k.add(drum(15.6, 7.6), C.brickDark, X(221), 3.8, Z(462)).add(drum(16, 0.6), C.stone, X(221), 7.7, Z(462)).add(drum(15, 0.6), C.flatDark, X(221), 7.9, Z(462));
    k.block(208, 494, 234, 507, 0, 5.4, C.brickDark).roof(208, 494, 234, 507, 5.4, C.stone);
    solid(k.build(), 10, [177, 293, 261, 435], [184, 434, 258, 484], [196, 484, 246, 500], [207, 499, 235, 508]);

    const t = new Kit(); // tower at the top of the walkway, with a blue banner
    t.block(249, 283, 263, 297, 0, 14, C.brickRed).block(248.4, 282.4, 263.6, 297.6, 14, 0.5, C.stone).block(249.6, 283.6, 262.4, 296.4, 14.5, 4.4, C.glassLight);
    for (const [px, pz] of [[249.6, 283.6], [262.4, 283.6], [249.6, 296.4], [262.4, 296.4], [256, 283.6], [256, 296.4], [249.6, 290], [262.4, 290]]) t.block(px - 0.5, pz - 0.5, px + 0.5, pz + 0.5, 14.5, 4.6, C.copperDark);
    t.block(248.8, 282.8, 263.2, 297.2, 18.9, 0.5, C.copper);
    t.block(252, 296.8, 260, 297.7, 6.4, 6.6, C.blue).block(253, 297.4, 259, 298, 10, 1.4, C.gold).block(253, 297.4, 259, 298, 7.4, 0.5, C.white);
    solid(t.build(), 19, [248.5, 282.5, 263.5, 297.5]);
    label('CAW STUDENT CENTRE', 212, 269, 3.2);
}

// ---------- Leddy Library: heavy brown brick blocks ----------
{
    const k = new Kit();
    k.block(366, 142, 443, 251, 0, 14, C.brickBrown).roof(366, 142, 443, 251, 14, C.brickDark, C.flatDark);
    // [from, to, how far it stands out, height, starts at]
    const south = [[363, 377, 4, 15.4, 0], [377, 393, 1.6, 13, 4.6], [393, 402, 4.6, 16.4, 0], [402, 419, 1.8, 13.6, 4.6], [419, 428, 4.4, 15, 0], [428, 446, 3, 14.2, 0]];
    for (const [a, b, out, h, y] of south) k.block(a, 246, b, 251 + out, y, h - y, C.brickBrown).block(a + 0.5, 142 - out, b - 0.5, 147, y, h - y, C.brickBrown);
    const sides = [[140, 158, 3.4, 15, 0], [158, 176, 1.4, 13.4, 4.6], [176, 190, 4, 16.2, 0], [203, 222, 1.6, 13.4, 4.6], [222, 234, 4, 15.4, 0], [234, 252, 2.4, 14.4, 0]];
    for (const [a, b, out, h, y] of sides) k.block(366 - out, a, 371, b, y, h - y, C.brickBrown).block(438, a, 443 + out, b, y, h - y, C.brickBrown);
    for (const [px, w] of [[385, 14], [410.5, 15]]) { // recessed glass under the overhangs
        k.block(px - w / 2, 250, px + w / 2, 251.6, 0.3, 4.2, C.glass);
        for (let i = 0; i <= 5; i++) k.block(px - w / 2 + (i * w) / 5 - 0.3, 251, px - w / 2 + (i * w) / 5 + 0.3, 252, 0.2, 4.4, C.dark);
    }
    for (let y = 6; y < 13; y += 0.75) k.block(405, 252.4, 416, 253.2, y, 0.34, C.brickDark); // louvres
    k.block(380, 160, 426, 214, 14.4, 2.6, C.brickBrown).roof(380, 160, 426, 214, 17, C.brickDark);
    // low planters by the entrance
    k.block(374, 259, 391, 262, 0, 0.9, C.concrete).block(404, 259, 424, 262, 0, 0.9, C.concrete);
    const mesh = k.build();
    solid(mesh, 15, [362, 137, 447, 256]);
    solid(mesh, 0, [374, 259, 391, 262], [404, 259, 424, 262]);

    const w = new Kit(); // west wing, joined by a bridge high enough to walk under
    w.block(290, 116, 336, 208, 0, 9.5, C.brickBrown).roof(290, 116, 336, 208, 9.5, C.brickDark);
    for (let i = 0; i < 6; i++) w.block(289, 119 + i * 15, 291, 128 + i * 15, 0, 10.4, C.brickBrown).block(335, 119 + i * 15, 337.4, 128 + i * 15, 0, 10.4, C.brickBrown);
    w.windows('w', 290, 128, 209, 1.6, 5, 1.6, 6.4, { frame: C.brickDark }).windows('s', 208, 294, 332, 1.6, 5, 2, 5.6, { frame: C.brickDark });
    solid(w.build(), 10, [288.5, 114, 338, 209.5]);
    const b = new Kit();
    b.block(334, 191, 368, 201, 5.4, 0.6, C.concrete).block(334, 191.8, 368, 200.2, 6, 2.6, C.glassLight).block(334, 191, 368, 201, 8.6, 0.6, C.flatDark);
    for (let px = 338; px < 366; px += 5) b.block(px - 0.4, 191.3, px + 0.4, 200.7, 6, 2.6, C.dark);
    b.build();
    label('LEDDY LIBRARY', 412, 275, 4);
}

// ---------- Law, Chrysler Hall, Assumption ----------
{
    const k = new Kit();
    k.block(410, 62, 533, 110, 0, 8, C.concrete).block(410, 38, 446, 64, 0, 8, C.concrete).block(462, 42, 533, 64, 0, 8, C.concrete);
    k.roof(410, 62, 533, 110, 8, C.white).roof(410, 38, 446, 63, 8, C.white).roof(462, 42, 533, 63, 8, C.white);
    const dark = { frame: C.dark };
    for (const y of [1.2, 4.9]) k.windows('s', 110, 414, 530, y, 14, 2.4, 2, dark).windows('w', 410, 42, 106, y, 7, 2.6, 2, dark).windows('e', 533, 46, 106, y, 7, 2.6, 2, dark);
    k.block(440, 76, 500, 98, 8.5, 2.4, C.glassLight).block(439, 75, 501, 99, 10.9, 0.4, C.white);
    solid(k.build(), 11, [409, 61, 534, 111], [409, 37, 447, 62], [461, 41, 534, 62]);
    label('FACULTY OF LAW', 470, 121, 3);
}
{
    const k = new Kit();
    for (const [x0, z0, x1, z1] of [[404, 320, 531, 356], [493, 356, 531, 426], [493, 474, 531, 560]]) k.block(x0, z0, x1, z1, 0, 9, C.brickRed).roof(x0, z0, x1, z1, 9, C.stone);
    for (const y of [1.6, 5.2]) {
        k.windows('s', 356, 408, 490, y, 11, 2, 2.2).windows('n', 320, 408, 528, y, 15, 2, 2.2).windows('w', 404, 323, 353, y, 4, 2, 2.2);
        k.windows('w', 493, 360, 424, y, 8, 2, 2.2).windows('e', 531, 324, 424, y, 13, 2, 2.2).windows('s', 426, 496, 528, y, 4, 2, 2.2);
        k.windows('w', 493, 478, 556, y, 10, 2, 2.2).windows('n', 474, 496, 528, y, 4, 2, 2.2);
    }
    solid(k.build(), 10, [403, 319, 532, 357], [492, 356, 532, 427], [492, 473, 532, 560]);
    label('CHRYSLER HALL', 440, 380, 3);

    const t = new Kit(); // the tall tower
    t.block(470, 434, 516, 465, 0, 27, C.concrete).block(462, 440, 524, 459, 0, 26, C.stone).roof(470, 434, 516, 465, 27, C.white);
    const dark = { frame: C.dark };
    for (let y = 2; y < 25; y += 2.8) {
        t.windows('s', 465, 472, 514, y, 7, 1.7, 1.6, dark).windows('n', 434, 472, 514, y, 7, 1.7, 1.6, dark);
        t.windows('w', 462, 441, 458, y, 2, 1.7, 1.6, dark).windows('e', 524, 441, 458, y, 2, 1.7, 1.6, dark);
    }
    solid(t.build(), 28, [461, 433, 525, 466]);
}
{
    const k = new Kit(); // church with a green steeple, and the college buildings below it
    k.block(122, 116, 152, 184, 0, 9, C.brickRed).gable(X(137), 9, Z(150), 13, 8, 68 * S, C.copper).gable(X(137), 9, Z(184), 12, 7.6, 0.8, C.brickRed);
    k.windows('e', 152, 120, 182, 2, 7, 1.5, 5.4, { arch: true }).windows('w', 122, 120, 182, 2, 7, 1.5, 5.4, { arch: true });
    k.block(130, 184, 144, 197, 0, 20, C.brickRed).block(129, 183, 145, 198, 20, 0.7, C.stone).add(new THREE.ConeGeometry(4.2, 15, 8), C.copper, X(137), 28.2, Z(190.5));
    k.windows('s', 197, 131, 143, 13, 2, 1.1, 4.4, { arch: true, glass: C.dark }).windows('s', 197, 132, 142, 0.3, 1, 2.2, 4.2, { arch: true, glass: C.dark });
    solid(k.build(), 17, [121, 115, 153, 185], [129, 183, 145, 198]);

    const a = new Kit();
    const blocks = [[95, 142, 118, 190, 7], [48, 188, 60, 240, 7], [60, 222, 98, 240, 6], [36, 322, 96, 346, 8], [59, 346, 77, 434, 8], [89, 346, 111, 388, 7]];
    for (const [x0, z0, x1, z1, h] of blocks) {
        a.block(x0, z0, x1, z1, 0, h, C.brick).roof(x0, z0, x1, z1, h, C.stone);
        for (const y of [1.4, 4.4]) a.windows('e', x1, z0 + 2, z1 - 2, y, Math.round((z1 - z0) / 9), 1.6, 1.7).windows('s', z1, x0 + 2, x1 - 2, y, Math.max(1, Math.round((x1 - x0) / 9)), 1.6, 1.7);
    }
    solid(a.build(), 8, ...blocks.map(([x0, z0, x1, z1]) => [x0 - 1, z0 - 1, x1 + 1, z1 + 1]));
    label('ASSUMPTION', 125, 402, 3, Math.PI / 2);
}
// ---------- welcome sign over the walkway (plain lettering, not the university's logo) ----------
{
    const k = new Kit();
    const z = Z(444);
    for (const px of [266, 288]) {
        k.box(X(px), 0, z, 1.3, 1.6, 1.3, C.stone).box(X(px), 1.6, z, 0.9, 6.4, 0.9, C.brick).box(X(px), 8, z, 1.3, 0.4, 1.3, C.stone);
        rounds.push({ x: X(px), z, r: 0.8 });
    }
    k.box(X(277), 5.6, z, 8, 2, 0.4, C.blue).box(X(277), 7.6, z, 8, 0.18, 0.5, C.gold).box(X(277), 5.42, z, 8, 0.18, 0.5, C.gold);
    k.build();
}
label('ALISTAIR MACLEOD WALK', 367, 420, 3, Math.PI / 2);
document.fonts.load('700 96px "Space Grotesk"').catch(() => {}).then(() => {
    labels.forEach(paintLabel);
    for (const side of [1, -1]) { // readable from both directions
        const sign = lettering('Welcome to UWindsor!', 0.84);
        sign.position.set(X(277), 6.6, Z(444) + side * 0.22);
        sign.rotation.y = side > 0 ? 0 : Math.PI;
        scene.add(sign);
    }
});

// ---------- across the river: Ambassador Bridge and Detroit ----------
{
    const far = new Kit();
    const shore = Z(-30);
    far.add(new THREE.PlaneGeometry(900, 110).rotateX(-Math.PI / 2), 0x6fa9c4, 0, -0.6, shore - 55);
    far.box(0, -1, shore - 170, 900, 1.4, 120, 0xb99f62);
    for (let i = 0; i < 46; i++) {
        const x = -330 + i * 15 + rand() * 9;
        const h = 6 + rand() * 14 + (Math.abs(x - 90) < 60 ? 14 + rand() * 32 : 0);
        far.box(x, 0, shore - 122 - rand() * 40, 7 + rand() * 8, h, 9, [0xb9c4cb, 0xa8b4bd, 0xc9c2b6, 0x9fb0bb][i % 4]);
    }
    const bx = -150;
    const steel = 0x4c8c8a;
    const deck = (z) => 15 + 5 * Math.cos(((z - (shore - 55)) / 95) * 1.2);
    const towers = [shore - 6, shore - 104];
    for (const z of towers) {
        for (const dx of [-4.4, 4.4]) far.box(bx + dx, -1, z, 1.8, 52, 2.6, steel);
        for (const y of [10, 24, 36, 49]) far.box(bx, y, z, 9, 1.6, 2, steel);
    }
    for (let z = shore + 70; z > shore - 180; z -= 5) {
        far.box(bx, deck(z), z, 9, 1.2, 5.2, 0x5d6b70);
        const between = (z - towers[1]) / (towers[0] - towers[1]);
        const cable = between >= 0 && between <= 1 ? 21 + 30 * (2 * between - 1) ** 2 : 51 - Math.min(1, (between > 1 ? between - 1 : -between) / 0.72) * 33;
        for (const dx of [-4.4, 4.4]) {
            far.box(bx + dx, cable, z, 0.55, 0.8, 5.4, steel);
            if (cable > deck(z) + 1) far.box(bx + dx, deck(z), z, 0.22, cable - deck(z), 0.22, steel);
        }
        if (z > shore + 6 && Math.round(z / 5) % 4 === 0) far.box(bx, 0, z, 5, deck(z), 1.6, C.concrete);
    }
    far.build({ cast: false });
}

// ---------- trees, lamps, benches, cars ----------
const sway = { value: 0 };
const heroAt = { value: new THREE.Vector3(0, 0, -1) }; // the character, as seen from the camera
{
    const toPath = (px, pz) => { // distance in map pixels to the edge of the nearest path
        let best = Infinity;
        for (const [width, , ...points] of PATHS) {
            for (let i = 1; i < points.length; i++) {
                const [ax, az] = points[i - 1];
                const [bx, bz] = points[i];
                const t = clamp(((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
                best = Math.min(best, Math.hypot(px - ax - t * (bx - ax), pz - az - t * (bz - az)) - width / 2);
            }
        }
        return best;
    };
    const inside = (px, pz, r, [x0, z0, x1, z1]) => px > x0 - r && px < x1 + r && pz > z0 - r && pz < z1 + r;
    const LETTERING = [[160, 262, 264, 277], [370, 266, 456, 284], [282, 520, 340, 536], [278, 347, 338, 359], [420, 114, 520, 128], [402, 372, 480, 388], [118, 366, 132, 440], [262, 436, 292, 452]];
    const trees = []; // [map x, map y, size, conifer]
    const free = (px, pz) => toPath(px, pz) > 4
        && ![...LOTS, ...LETTERING].some((r) => inside(px, pz, 5, r))
        && !solids.some((s) => inside(X(px), Z(pz), 3, [s.x0, s.z0, s.x1, s.z1]))
        && !trees.some(([x, z]) => Math.hypot(x - px, z - pz) < 11);
    // the leafy walkway from the photos
    for (const pz of [312, 334, 356, 378, 400, 422]) trees.push([265.5, pz, 0.85 + rand() * 0.25, false]);
    for (const pz of [270, 292, 314, 336, 404, 426, 474]) trees.push([287, pz, 0.85 + rand() * 0.25, false]);
    // conifers by the library
    for (const [px, pz] of [[430, 263], [440, 268], [452, 262], [456, 241], [359, 262], [357, 214]]) trees.push([px, pz, 0.95 + rand() * 0.4, true]);
    trees.push([398, 262, 1.25, false], [340, 268, 1.2, false]);
    for (let i = 0; i < 5000 && trees.length < 215; i++) {
        const px = 20 + rand() * 525;
        const pz = 18 + rand() * 520;
        if (free(px, pz)) trees.push([px, pz, 0.85 + rand() * 0.6, rand() < 0.16]);
    }
    for (const [px, pz, size] of trees) rounds.push({ x: X(px), z: Z(pz), r: 0.45 * size });
    for (let i = 0; i < 260; i++) { // beyond the edges, just to look at
        const px = -230 + rand() * 1100;
        const pz = -20 + rand() * 760;
        if (px < 2 || px > 556 || pz > 552) trees.push([px, pz, 1 + rand() * 0.8, rand() < 0.2]);
    }

    const instanced = (geometry, items, cast = true) => {
        const material = new THREE.MeshLambertMaterial({ flatShading: true });
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, { sway, heroAt });
            // leaves lean a little with the wind, more towards the top
            shader.vertexShader = `uniform float sway;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
                float gust = sin(sway + instanceMatrix[3].x * 0.12 + instanceMatrix[3].z * 0.09);
                transformed.xz += vec2(gust, gust * 0.6) * 0.05 * max(0.0, instanceMatrix[3].y - 1.5);`);
            // and open up where they stand between the camera and the character
            shader.fragmentShader = `uniform vec3 heroAt;\n${shader.fragmentShader}`.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
                float along = dot(-vViewPosition, heroAt) / dot(heroAt, heroAt);
                float gap = distance(-vViewPosition, heroAt * along) / max(along, 0.01);
                float grain = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
                if (along < 0.96 && gap < 2.0 + grain * 1.2) discard;`);
        };
        const mesh = new THREE.InstancedMesh(geometry, material, items.length);
        const o = new THREE.Object3D();
        items.forEach(([x, y, z, sx, sy, turn, color], i) => {
            o.position.set(x, y, z);
            o.scale.set(sx, sy, sx);
            o.rotation.y = turn;
            o.updateMatrix();
            mesh.setMatrixAt(i, o.matrix);
            mesh.setColorAt(i, new THREE.Color(color));
        });
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
    };
    const trunks = [];
    const leaves = [];
    const cones = [];
    const pines = [0x3f7048, 0x4a7d4f, 0x376341];
    for (const [px, pz, size, conifer] of trees) {
        const x = X(px);
        const z = Z(pz);
        const turn = rand() * 6;
        trunks.push([x, 1.3 * size, z, 0.3 * size, 2.6 * size, turn, 0x6b4c38]);
        if (conifer) {
            const color = pines[Math.floor(rand() * 3)];
            for (const [y, w] of [[2.4, 1.9], [4, 1.5], [5.5, 1.05]]) cones.push([x, y * size, z, w * size, 2.6 * size, turn + y, color]);
        } else {
            const color = AUTUMN[Math.floor(rand() * AUTUMN.length)];
            for (const [dx, y, dz, r] of [[0, 4.4, 0, 1.75], [1, 3.6, 0.5, 1.2], [-0.95, 3.7, -0.4, 1.25], [0.1, 5.6, -0.2, 1.15]]) {
                leaves.push([x + dx * size, y * size, z + dz * size, r * size, r * size * 0.95, turn + y, color]);
            }
        }
    }
    instanced(new THREE.CylinderGeometry(0.7, 1, 1, 6), trunks);
    instanced(new THREE.IcosahedronGeometry(1, 1), leaves);
    instanced(new THREE.ConeGeometry(1, 1, 7), cones);

    const fallen = []; // leaves lying around the trees
    for (const [px, pz, size, conifer] of trees) {
        if (conifer || px < 0 || px > 560 || pz > 552) continue;
        for (let i = 0; i < 26; i++) {
            const a = rand() * Math.PI * 2;
            const d = (0.6 + rand() * 3.6) * size;
            const x = X(px) + Math.cos(a) * d;
            const z = Z(pz) + Math.sin(a) * d;
            if (solids.some((s) => x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1)) continue;
            fallen.push([x, 0.17 + rand() * 0.03, z, 0.13 + rand() * 0.12, 1, a * 3, AUTUMN[Math.floor(rand() * 6)]]);
        }
    }
    instanced(new THREE.CircleGeometry(1, 5).rotateX(-Math.PI / 2).scale(1, 1, 0.65), fallen, false);

    const bits = new Kit();
    for (const [px, pz] of [[268, 262], [286, 306], [268, 346], [286, 386], [268, 412], [268, 470], [286, 500], [354, 376], [380, 416], [354, 456], [380, 496], [342, 240], [360, 124], [400, 264], [462, 306]]) {
        const x = X(px);
        const z = Z(pz);
        bits.box(x, 0, z, 0.5, 0.5, 0.5, C.dark).box(x, 0, z, 0.2, 4.6, 0.2, C.dark).add(new THREE.SphereGeometry(0.46, 8, 6), 0xfff3cf, x, 4.9, z);
        rounds.push({ x, z, r: 0.3 });
    }
    for (const [px, pz, sideways] of [[286, 360, true], [268, 390, true], [286, 464, true], [354, 400, true], [380, 440, true], [383, 257.6, false], [432, 257.6, false]]) {
        const [w, d] = sideways ? [0.9, 3] : [3, 0.9];
        const x = X(px);
        const z = Z(pz);
        bits.box(x, 0.75, z, w, 0.18, d, 0xa8744a);
        for (const s of [-1.1, 1.1]) bits.box(x + (sideways ? 0 : s), 0, z + (sideways ? s : 0), sideways ? 0.8 : 0.2, 0.75, sideways ? 0.2 : 0.8, C.dark);
        solids.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h: 0 });
    }
    const paints = [0xd84f45, 0xf2f0ea, 0x3f7fb5, 0x3c4248, 0xe7b53c, 0x9aa5ab, 0x5e8f6a];
    for (const [x0, z0, x1, z1] of LOTS) {
        for (let x = X(x0) + 4.6; x < X(x1) - 3; x += 3.2) {
            for (const z of [Z(z0) + 3.2, Z(z1) - 3.2]) {
                if (rand() < 0.45) continue;
                bits.box(x, 0.45, z, 1.9, 0.85, 4, paints[Math.floor(rand() * 7)]).box(x, 1.3, z, 1.65, 0.75, 2.1, C.glass).box(x, 2.02, z, 1.6, 0.12, 2, C.white);
                for (const [dx, dz] of [[-0.85, -1.2], [0.85, -1.2], [-0.85, 1.2], [0.85, 1.2]]) bits.box(x + dx, 0.1, z + dz, 0.35, 0.75, 0.75, C.dark);
                solids.push({ x0: x - 1, x1: x + 1, z0: z - 2.05, z1: z + 2.05, h: 0 });
            }
        }
    }
    bits.build();
}

const clouds = [];
{
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9fb4c0, fog: false, flatShading: true });
    for (let i = 0; i < 11; i++) {
        const puffs = [];
        for (let p = 0; p < 5; p++) puffs.push(new THREE.IcosahedronGeometry(4 + rand() * 4, 1).translate((p - 2) * 6, rand() * 3, rand() * 5));
        const cloud = new THREE.Mesh(mergeGeometries(puffs), material);
        cloud.position.set(-260 + i * 52, 62 + rand() * 26, -150 - rand() * 130);
        scene.add(cloud);
        clouds.push(cloud);
    }
}

// ---------- blocky people ----------
function faceTexture(skin, grin) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const draw = (blink) => {
        g.fillStyle = skin;
        g.fillRect(0, 0, 128, 128);
        g.fillStyle = '#1d1512';
        for (const x of [40, 88]) g.fillRect(x - 6, blink ? 60 : 50, 12, blink ? 4 : 20);
        g.fillRect(28, 36, 25, 7);
        g.fillRect(75, 36, 25, 7);
        g.strokeStyle = '#1d1512';
        g.lineWidth = 4;
        g.beginPath();
        if (grin) {
            g.fillStyle = '#ffffff';
            g.moveTo(42, 84);
            g.quadraticCurveTo(64, 112, 86, 84);
            g.closePath();
            g.fill();
        } else {
            g.arc(64, 78, 14, 0.4, Math.PI - 0.4);
        }
        g.stroke();
    };
    draw(false);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { texture, blink(on) { draw(on); texture.needsUpdate = true; } };
}

function person({ skin, shirt, jacket, trousers, shoes, hair, cap }) {
    const box = (parent, w, h, d, color, x, y, z) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    };
    const joint = (parent, x, y, z) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        parent.add(g);
        return g;
    };
    const root = new THREE.Group();
    const chest = joint(root, 0, 0.95, 0);
    box(chest, 0.96, 0.98, 0.5, jacket ?? shirt, 0, 0.49, 0);
    if (jacket) {
        box(chest, 0.34, 0.9, 0.04, shirt, 0, 0.5, 0.25);
        for (const s of [-1, 1]) { // lapels and zip
            box(chest, 0.13, 0.42, 0.05, 0x3a3d42, s * 0.22, 0.76, 0.265).rotation.z = s * 0.25;
            box(chest, 0.03, 0.55, 0.03, 0xc9ced2, s * 0.19, 0.3, 0.262);
        }
    }
    const head = joint(chest, 0, 1, 0);
    const face = faceTexture(`#${new THREE.Color(skin).getHexString()}`, Boolean(cap));
    const skull = box(head, 0.68, 0.64, 0.62, skin, 0, 0.36, 0);
    const m = skull.material;
    skull.material = [m, m, m, m, new THREE.MeshLambertMaterial({ map: face.texture }), m]; // the front side is the face
    box(head, 0.72, 0.3, 0.42, hair, 0, 0.5, -0.13);
    if (cap) { // flat cap
        box(head, 0.82, 0.2, 0.8, cap, 0, 0.74, 0.02);
        box(head, 0.68, 0.12, 0.62, cap, 0, 0.89, -0.03);
        box(head, 0.74, 0.07, 0.26, 0x57504a, 0, 0.67, 0.46).rotation.x = 0.18;
        box(head, 0.12, 0.06, 0.12, cap, 0, 0.98, -0.03);
    } else {
        box(head, 0.74, 0.16, 0.68, hair, 0, 0.72, -0.01);
    }
    const limb = (parent, x, y, w, h, color, end, endColor) => {
        const g = joint(parent, x, y, 0);
        box(g, w, h, w, color, 0, -h / 2, 0);
        box(g, w * 1.04, 0.2, end, endColor, 0, -h - 0.08, (end - w) / 2);
        return g;
    };
    return {
        root, chest, head, face,
        arms: [-1, 1].map((s) => limb(chest, s * 0.68, 0.92, 0.36, 0.72, jacket ?? shirt, 0.37, skin)),
        legs: [-1, 1].map((s) => limb(root, s * 0.25, 0.97, 0.42, 0.76, trousers, 0.56, shoes)),
    };
}

const hero = person({ skin: 0xc98a5e, shirt: 0xf6cfd6, jacket: 0x23262b, trousers: 0x35507a, shoes: 0xf2f0ea, hair: 0x1f1916, cap: 0x8a8178 });
hero.root.scale.setScalar(1.12);
scene.add(hero.root);

// a few students standing around, like in the photos
const students = [
    [272, 372, 0.9, { skin: 0xe8b48c, shirt: 0x2e6fb0, trousers: 0x3b3f46, shoes: 0xffffff, hair: 0x5a3b26 }],
    [275.5, 369, -1.4, { skin: 0x8d5a3b, shirt: 0xf4b61b, trousers: 0x4a5a74, shoes: 0x2b2b2b, hair: 0x17110e }],
    [276, 375, -2.4, { skin: 0xf0c7a4, shirt: 0xd9574b, trousers: 0x2f3338, shoes: 0xe8e4da, hair: 0xb07a3c }],
    [392, 266, 0.4, { skin: 0xb87a50, shirt: 0x5b9a72, trousers: 0x39404a, shoes: 0xffffff, hair: 0x1d1613 }],
    [371, 398, 2.6, { skin: 0xe2ab82, shirt: 0x7b62a8, trousers: 0x55606b, shoes: 0xffffff, hair: 0x2c201a }],
].map(([px, pz, turn, outfit], i) => {
    const p = person(outfit);
    p.root.position.set(X(px), 0.1, Z(pz));
    p.root.rotation.y = turn;
    p.offset = i * 1.7;
    scene.add(p.root);
    rounds.push({ x: X(px), z: Z(pz), r: 0.5 });
    return p;
});

// ---------- controls ----------
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'run', ShiftRight: 'run' };
const held = new Set();
const stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
const look = { id: null, x: 0, y: 0, yaw: 0, pitch: 0.24, distance: 21 };

addEventListener('keydown', (e) => {
    if (!KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    held.add(e.code);
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());

const surface = renderer.domElement;
const knob = $('stick').firstElementChild;
surface.addEventListener('pointerdown', (e) => {
    surface.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch' && e.clientX < innerWidth / 2 && stick.id === null) {
        Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
        $('stick').style.left = `${e.clientX}px`;
        $('stick').style.top = `${e.clientY}px`;
        knob.style.transform = '';
        $('stick').hidden = false;
    } else if (look.id === null) {
        Object.assign(look, { id: e.pointerId, x: e.clientX, y: e.clientY });
    }
});
surface.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) {
        const dx = e.clientX - stick.ox;
        const dy = e.clientY - stick.oy;
        const reach = Math.max(45, Math.hypot(dx, dy));
        stick.x = dx / reach;
        stick.y = dy / reach;
        knob.style.transform = `translate(${stick.x * 45}px, ${stick.y * 45}px)`;
    } else if (e.pointerId === look.id) {
        look.yaw -= (e.clientX - look.x) * 0.005;
        look.pitch = clamp(look.pitch + (e.clientY - look.y) * 0.004, 0.12, 1.25);
        look.x = e.clientX;
        look.y = e.clientY;
    }
});
const release = (e) => {
    if (e.pointerId === stick.id) {
        Object.assign(stick, { id: null, x: 0, y: 0 });
        $('stick').hidden = true;
    }
    if (e.pointerId === look.id) look.id = null;
};
surface.addEventListener('pointerup', release);
surface.addEventListener('pointercancel', release);
surface.addEventListener('wheel', (e) => {
    e.preventDefault();
    look.distance = clamp(look.distance * Math.exp(e.deltaY * 0.001), 9, 60);
}, { passive: false });

// ---------- movement ----------
const WALK = 7.5;
const RUN = 15;
const RADIUS = 0.65;
const EDGE = { x0: X(8), x1: X(546), z0: Z(4), z1: Z(538) };
const pos = new THREE.Vector3(X(277), 0, Z(462));
const velocity = new THREE.Vector3();
let heading = 0; // facing the camera until the first step
let stride = 0;
let effort = 0; // builds up while running, spent on catching breath

// Trees and people first, walls last, so a tree can never push the character into a wall
function collideOnce(p) {
    for (const r of rounds) {
        const dx = p.x - r.x;
        const dz = p.z - r.z;
        const d = Math.hypot(dx, dz) || 0.001;
        const min = r.r + RADIUS;
        if (d < min) {
            p.x = r.x + (dx / d) * min;
            p.z = r.z + (dz / d) * min;
        }
    }
    for (const s of solids) {
        const cx = clamp(p.x, s.x0, s.x1);
        const cz = clamp(p.z, s.z0, s.z1);
        const dx = p.x - cx;
        const dz = p.z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= RADIUS) continue;
        if (d > 0.0001) {
            p.x = cx + (dx / d) * RADIUS;
            p.z = cz + (dz / d) * RADIUS;
        } else { // inside: leave through the nearest wall
            const [, axis, to] = [
                [p.x - s.x0, 'x', s.x0 - RADIUS], [s.x1 - p.x, 'x', s.x1 + RADIUS],
                [p.z - s.z0, 'z', s.z0 - RADIUS], [s.z1 - p.z, 'z', s.z1 + RADIUS],
            ].sort((a, b) => a[0] - b[0])[0];
            p[axis] = to;
        }
    }
    p.x = clamp(p.x, EDGE.x0, EDGE.x1);
    p.z = clamp(p.z, EDGE.z0, EDGE.z1);
}

function collide(p) {
    for (let i = 0; i < 3; i++) collideOnce(p);
}

function move(dt) {
    const on = (name) => [...held].some((code) => KEYS[code] === name);
    let ix = on('right') - on('left') + stick.x;
    let iz = on('down') - on('up') + stick.y;
    const push = Math.hypot(ix, iz);
    if (push > 1) { ix /= push; iz /= push; }
    const running = on('run') || Math.hypot(stick.x, stick.y) > 0.95;
    const speed = running ? RUN : WALK;
    // "up" is always away from the camera
    const sin = Math.sin(look.yaw);
    const cos = Math.cos(look.yaw);
    const wx = ix * cos + iz * sin;
    const wz = iz * cos - ix * sin;
    const ease = 1 - Math.exp(-dt * 10);
    velocity.x += (wx * speed - velocity.x) * ease;
    velocity.z += (wz * speed - velocity.z) * ease;
    if (push > 0.05) {
        const turn = Math.atan2(wx, wz) - heading;
        heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 12));
        $('hint').classList.add('gone');
    }
    const { x, z } = pos;
    const steps = Math.ceil((velocity.length() * dt) / 0.4) || 1; // short steps, so nothing is skipped through
    for (let i = 0; i < steps; i++) {
        pos.addScaledVector(velocity, dt / steps);
        collide(pos);
    }
    const actual = Math.hypot(pos.x - x, pos.z - z) / Math.max(dt, 0.001);
    effort = clamp(effort + (running && actual > 9 ? dt : actual > 1 ? -dt * 0.3 : -dt * 0.8), 0, 4);
    return actual;
}

function pose(p, time, speed) {
    const gait = Math.min(1, speed / WALK);
    const still = 1 - gait;
    const fast = clamp((speed - WALK) / (RUN - WALK), 0, 1);
    const swing = Math.sin(stride) * (0.75 + fast * 0.4) * gait;
    const pant = p === hero ? Math.min(1, effort / 2) * still : 0;
    const breath = Math.sin(time * 1.8) * (1 - pant) + Math.sin(time * 11) * pant;
    p.legs[0].rotation.x = swing;
    p.legs[1].rotation.x = -swing;
    p.arms[0].rotation.set(-swing * 0.9 - fast * 0.5, 0, -0.06 - breath * 0.02 * still - pant * 0.1);
    p.arms[1].rotation.set(swing * 0.9 - fast * 0.5, 0, 0.06 + breath * 0.02 * still + pant * 0.1);
    p.chest.position.y = 0.95 + Math.abs(Math.cos(stride)) * 0.09 * gait + breath * (0.012 + pant * 0.03) * still;
    p.chest.rotation.x = 0.06 * gait + fast * 0.16 + pant * 0.25;
    p.head.rotation.x = -pant * 0.12;
    p.head.rotation.y = Math.sin(time * 0.55) * Math.sin(time * 0.23) * 0.55 * still * (1 - pant);
}

// leaves drifting down around the character
const drift = new THREE.InstancedMesh(new THREE.CircleGeometry(0.15, 5).scale(1, 0.65, 1), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), CALM ? 0 : 110);
drift.frustumCulled = false;
const flakes = Array.from({ length: drift.count }, (_, i) => {
    drift.setColorAt(i, new THREE.Color(AUTUMN[i % 6]));
    return { x: Math.random() * 60, y: Math.random() * 12, z: Math.random() * 60, fall: 0.6 + Math.random() * 0.7, spin: Math.random() * 6 };
});
scene.add(drift);
const flake = new THREE.Object3D();
function driftLeaves(time) {
    const wrap = (v, around) => around - 30 + ((((v - around) % 60) + 60) % 60);
    flakes.forEach((f, i) => {
        const y = 12 - ((time * f.fall + f.y) % 12);
        flake.position.set(wrap(f.x + time * 0.9 + Math.sin(time + f.spin) * 0.8, focus.x), y, wrap(f.z + Math.cos(time * 0.8 + f.spin) * 0.8, focus.z));
        flake.rotation.set(time * 1.4 + f.spin, f.spin, time + f.spin);
        flake.updateMatrix();
        drift.setMatrixAt(i, flake.matrix);
    });
    drift.instanceMatrix.needsUpdate = true;
}

// leaves kicked up by running feet
const dust = Array.from({ length: 14 }, (_, i) => {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.4, 1), new THREE.MeshLambertMaterial({ color: AUTUMN[i % 6], transparent: true, opacity: 0 }));
    mesh.userData.life = 0;
    scene.add(mesh);
    return mesh;
});
let nextPuff = 0;

// ---------- camera and see-through buildings ----------
// Does the line from the camera to the character pass through this block?
function hides(s, from, to) {
    let near = 0;
    let far = 1;
    for (const [a, b, lo, hi] of [[from.x, to.x, s.x0, s.x1], [from.y, to.y, 0, s.h], [from.z, to.z, s.z0, s.z1]]) {
        const d = b - a || 1e-6;
        const t0 = (lo - a) / d;
        const t1 = (hi - a) / d;
        near = Math.max(near, Math.min(t0, t1));
        far = Math.min(far, Math.max(t0, t1));
    }
    return near < far;
}
const walls = solids.filter((s) => s.material);
const fading = [...new Set(walls.map((s) => s.material))];
const focus = pos.clone();
const chestAt = new THREE.Vector3();
const bubble = new THREE.Vector3();

function follow(dt) {
    focus.lerp(pos, 1 - Math.exp(-dt * 7));
    const flat = Math.cos(look.pitch) * look.distance;
    camera.position.set(focus.x + Math.sin(look.yaw) * flat, 1.6 + Math.sin(look.pitch) * look.distance, focus.z + Math.cos(look.yaw) * flat);
    camera.lookAt(focus.x, 2.6, focus.z);

    chestAt.set(pos.x, 1.6, pos.z);
    camera.updateMatrixWorld();
    heroAt.value.copy(chestAt).applyMatrix4(camera.matrixWorldInverse);
    const hiding = new Set(walls.filter((s) => hides(s, camera.position, chestAt)).map((s) => s.material));
    for (const m of fading) {
        const goal = hiding.has(m) ? 0.16 : 1;
        m.opacity = Math.abs(m.opacity - goal) < 0.004 ? goal : m.opacity + (goal - m.opacity) * (1 - Math.exp(-dt * 9));
        const clear = m.opacity < 1;
        if (m.transparent !== clear) {
            m.transparent = clear;
            m.depthWrite = !clear;
            m.needsUpdate = true;
        }
    }
    // the shadow area follows in whole steps, so shadow edges don't shimmer
    const sx = Math.round(focus.x / 4) * 4;
    const sz = Math.round(focus.z / 4) * 4;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + 58, 64, sz + 44);
}

function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = innerWidth < innerHeight ? 58 : 42;
    camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let blinkAt = 2;
let last = performance.now();
renderer.setAnimationLoop((now) => {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    const time = now / 1000;
    if (!CALM) sway.value = time * 1.3;

    const speed = move(dt);
    stride += speed * dt * (speed > WALK * 1.2 ? 1.05 : 1.45);
    pose(hero, time, speed);
    hero.root.position.set(pos.x, 0.12, pos.z);
    hero.root.rotation.y = heading;
    if (time > blinkAt) {
        hero.face.blink(true);
        setTimeout(() => hero.face.blink(false), 130);
        blinkAt = time + 2 + Math.random() * 3.5;
    }
    for (const s of students) pose(s, time + s.offset, 0);

    if (speed > WALK * 1.3 && time > nextPuff) {
        const puff = dust.find((d) => d.userData.life <= 0);
        if (puff) {
            puff.position.set(pos.x - Math.sin(heading) * 0.6 + (Math.random() - 0.5) * 0.6, 0.3, pos.z - Math.cos(heading) * 0.6 + (Math.random() - 0.5) * 0.6);
            puff.userData.life = 1;
        }
        nextPuff = time + 0.07;
    }
    for (const d of dust) {
        if (d.userData.life <= 0) continue;
        d.userData.life -= dt * 1.7;
        d.position.y += dt * 0.9;
        d.rotation.x += dt * 5;
        d.scale.setScalar(1.7 - d.userData.life);
        d.material.opacity = Math.max(0, d.userData.life);
    }
    if (!CALM) {
        for (const c of clouds) {
            c.position.x += dt * 1.6;
            if (c.position.x > 320) c.position.x = -320;
        }
        driftLeaves(time);
    }
    follow(dt);

    // catching some breath after a run
    const tired = effort > 0.6 && speed < 0.5;
    $('huss').classList.toggle('show', tired);
    if (tired) {
        $('huss').textContent = ['huss', 'huss huss', 'huss huss huss'][Math.floor(time * 2.4) % 3];
        bubble.set(pos.x, 3.3, pos.z).project(camera);
        $('huss').style.transform = `translate(${((bubble.x + 1) / 2) * innerWidth + 14}px, ${((1 - bubble.y) / 2) * innerHeight - 34}px)`;
    }
    renderer.render(scene, camera);
});
