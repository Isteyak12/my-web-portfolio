// Scenery for the CUSEC edition: an original, procedural winter night inspired by Montréal.
// Only downloaded when edition.js turns it on.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SKY = [[0, '#070b1f'], [0.3, '#141b3d'], [0.44, '#3a3560'], [0.5, '#8a5a6e'], [0.53, '#3c3f66'], [0.6, '#1b2342'], [1, '#0a0f22']];
export const RIVER = [[0, '#0d2440'], [0.9, '#173a5c'], [0.97, '#4d7396'], [1, '#8fb0cc']];
export const FIREWORKS = [[4, 0.5, 0.5], [0.4, 3.6, 0.9], [4, 3, 1], [4, 4, 4]];
export const RINGS = { normal: 0x8fd4ff, target: 0x46f08c, gold: 0xffd45a, miss: 0xd9606e };

export const STYLES = {
    sandstone: {
        wall: '#8a4334', slab: '#6b3025', frame: '#d9d2c4', recess: '#241c1a', wallGlow: '#140a08',
        windowColors: ['#ffc27a', '#ffd9a0', '#ffad5c'], lit: 0.6, balcony: true,
    },
    stucco: {
        wall: '#8d8f94', slab: '#6e7076', frame: '#c9ccd2', recess: '#22242a', wallGlow: '#101116',
        windowColors: ['#ffc98a', '#ffe0b0', '#ffb468'], lit: 0.55, balcony: false,
    },
    terracotta: {
        wall: '#6f3a30', slab: '#54281f', frame: '#b9ab98', recess: '#201917', wallGlow: '#120908',
        windowColors: ['#ffb566', '#ffcc88'], lit: 0.5, balcony: true,
    },
    glass: {
        glass: true, wall: '#22304f', slab: '#56657f', mullion: '#66779a', wallGlow: '#050810',
        windowColors: ['#ffd9a0', '#bcd8ff', '#ffc890', '#dfeaff'], floorLit: 0.5,
    },
};
// Triplex-height rows by the road. Nothing downtown is taller than the mountain, as in the real city.
export const VARIANTS = [
    { w: 16, d: 14, h: 10.5, style: 'sandstone', seed: 3, stairs: true },
    { w: 14, d: 12, h: 14, style: 'stucco', seed: 5, stairs: true },
    { w: 18, d: 16, h: 28, style: 'terracotta', seed: 9 },
    { w: 13, d: 13, h: 42, style: 'stucco', seed: 21 },
    { w: 15, d: 15, h: 82, style: 'glass', seed: 13, tower: true },
    { w: 17, d: 17, h: 112, style: 'glass', seed: 17, tower: true },
];

const FESTIVE = [0xff3b30, 0x35e06f, 0xffc23d, 0x4aa8ff, 0xfff0d0];
const spark = new THREE.OctahedronGeometry(1, 0);
const snowMat = new THREE.MeshStandardMaterial({ color: 0xc9d5ea, emissive: 0x141a2a, roughness: 1 });
const snowFlat = new THREE.MeshStandardMaterial({ color: 0xc9d5ea, emissive: 0x141a2a, roughness: 1, flatShading: true });

export function buildWinter({ world, skyGroup, scene, instanced, along, mat4, hdr, sr, OFFSETS, trees, reduceMotion }) {
    const lights = [];
    const addLight = (x, y, z, s, i) => lights.push({ m: mat4(x, y, z, s, s, s), c: FESTIVE[i % FESTIVE.length] });

    // ---------- fir trees with snowy edges and fairy lights ----------
    const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 9).translate(0, y, 0);
    const firGeo = mergeGeometries([cone(1.7, 2.8, 2.3), cone(1.35, 2.5, 3.9), cone(0.95, 2.2, 5.4)]);
    const capGeo = mergeGeometries([cone(1.05, 1.5, 2.98), cone(0.82, 1.35, 4.5), cone(0.6, 1.4, 5.86)]);
    const firs = trees.map((p) => mat4(p.x, 0, p.z, p.s, p.s, p.s, 0, p.ry));
    instanced(new THREE.CylinderGeometry(0.18, 0.24, 1.2, 6).translate(0, 0.6, 0), new THREE.MeshStandardMaterial({ color: 0x3d2a1c, roughness: 1 }), firs);
    instanced(firGeo, new THREE.MeshStandardMaterial({ color: 0x1c4a34, emissive: 0x07140e, roughness: 1, flatShading: true }), firs);
    instanced(capGeo, snowFlat, firs);
    trees.forEach((p, n) => {
        for (let i = 0; i < 9; i++) {
            const y = 1.3 + i * 0.55;
            const r = Math.max(0.2, 1.75 - i * 0.18);
            const a = i * 2.4 + n;
            addLight(p.x + Math.cos(a) * r * p.s, y * p.s, p.z + Math.sin(a) * r * p.s, 0.14, i + n);
        }
    });

    // garlands sagging between the promenade lamps, which are 10 units apart
    along(1.25, (z) => {
        const u = (((z + 500) % 10) / 10) * 2 - 1;
        const y = 4.1 - (1 - u * u) * 0.9;
        const i = Math.round((z + 500) / 1.25);
        OFFSETS.forEach((off) => {
            addLight(-9.4, y, z + off, 0.09, i);
            addLight(1.6, y, z + 5 + off, 0.09, i + 2);
        });
        return null;
    });

    // ---------- the big square tree ----------
    OFFSETS.forEach((off) => {
        const z = 150 + off;
        const tree = new THREE.Mesh(firGeo, new THREE.MeshStandardMaterial({ color: 0x1f5a3c, emissive: 0x0a2015, roughness: 1, flatShading: true }));
        tree.position.set(4, -2, z);
        tree.scale.setScalar(4.2);
        const star = new THREE.Mesh(spark, new THREE.MeshBasicMaterial({ color: hdr(0xffd45a, 5) }));
        star.position.set(4, 25.8, z);
        star.scale.set(0.9, 1.3, 0.9);
        world.add(tree, star);
        for (let i = 0; i < 130; i++) {
            const k = i / 130;
            const r = 6.6 * (1 - k) + 0.3;
            addLight(4 + Math.cos(i * 0.62) * r, 4 + k * 20, z + Math.sin(i * 0.62) * r, 0.2, i);
        }
    });

    const lightMesh = instanced(spark, new THREE.MeshBasicMaterial({ color: 0xffffff }), lights.map((l) => l.m));
    lights.forEach((l, i) => lightMesh.setColorAt(i, hdr(l.c, 2.6)));
    lightMesh.instanceColor.needsUpdate = true;

    // ---------- snowbanks and river ice ----------
    const bank = new THREE.IcosahedronGeometry(1, 1);
    instanced(bank, snowMat, along(2.6, (z) => [
        mat4(5.6, 0.05, z, sr(0.9, 1.5), sr(0.35, 0.75), sr(1.4, 2)),
        mat4(26.6, 0.05, z, sr(0.8, 1.3), sr(0.35, 0.8), sr(1.4, 2)),
    ]));
    instanced(new THREE.CylinderGeometry(1, 1, 0.3, 7), snowFlat, along(4, (z) => [
        mat4(-13 - sr(0, 9), -0.55, z, sr(1.2, 3), 1, sr(1.2, 3), 0, sr(0, 3)),
        mat4(-20 - sr(0, 60), -0.55, z, sr(1, 4.5), 1, sr(1, 4.5), 0, sr(0, 3)),
        mat4(-60 - sr(0, 200), -0.55, z, sr(2, 8), 1, sr(2, 8), 0, sr(0, 3)),
    ]));

    // ---------- the mountain and its cross (fixed on the horizon) ----------
    const hill = new THREE.PlaneGeometry(1500, 900, 60, 36).rotateX(-Math.PI / 2);
    const hp = hill.attributes.position;
    const hc = new Float32Array(hp.count * 3);
    const tone = new THREE.Color();
    for (let i = 0; i < hp.count; i++) {
        const x = hp.getX(i) / 640;
        const z = hp.getZ(i) / 400;
        const bump = Math.exp(-(x * x * 2.4 + z * z * 2)) + 0.45 * Math.exp(-((x - 0.62) ** 2 * 7 + z * z * 3));
        const rough = Math.sin(i * 12.9898) * 7;
        hp.setY(i, bump * 235 - 14 + rough * bump);
        tone.set(rough > 1.5 ? 0x59648c : 0x2c3558).multiplyScalar(0.55 + bump * 0.45);
        hc.set([tone.r, tone.g, tone.b], i * 3);
    }
    hill.setAttribute('color', new THREE.BufferAttribute(hc, 3));
    const mountain = new THREE.Group();
    mountain.position.set(190, 0, -1350);
    mountain.scale.set(0.62, 1.15, 1);
    mountain.add(new THREE.Mesh(hill, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })));
    const crossMat = new THREE.MeshBasicMaterial({ color: hdr(0xfff4e0, 3), fog: false });
    const upright = new THREE.Mesh(new THREE.BoxGeometry(5, 62, 5), crossMat);
    upright.position.y = 246;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(34, 5, 5), crossMat);
    arm.position.y = 260;
    mountain.add(upright, arm);
    skyGroup.add(mountain);

    // ---------- a steel cantilever bridge across the river, outlined in lights ----------
    const deck = [];
    const steel = [];
    const X0 = -1500;
    const X1 = -130;
    const top = (x) => {
        const u = (x - X0) / (X1 - X0);
        const peak = Math.max(Math.exp(-(((u - 0.45) / 0.08) ** 2)), Math.exp(-(((u - 0.75) / 0.08) ** 2)));
        return 62 + peak * 85;
    };
    for (let x = X0; x <= X1; x += 9) {
        deck.push(x, 50, 0);
        steel.push(x, top(x), 0);
    }
    const bridge = new THREE.Group();
    bridge.position.z = -1050;
    const lit = (arr, color, size) => {
        const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        bridge.add(new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false, depthWrite: false })));
    };
    lit(deck, hdr(0xffc890, 2), 2.4);
    lit(steel, hdr(0x6fb4ff, 2.2), 2.8);
    const lattice = [];
    for (let x = X0, up = false; x < X1; x += 18, up = !up) {
        lattice.push(x, up ? top(x) : 50, 0, x + 18, up ? 50 : top(x + 18), 0);
        lattice.push(x, 50, 0, x + 18, 50, 0, x, top(x), 0, x + 18, top(x + 18), 0);
    }
    [0.45, 0.75].forEach((u) => { const x = X0 + u * (X1 - X0); lattice.push(x - 8, 0, 0, x - 8, 50, 0, x + 8, 0, 0, x + 8, 50, 0); });
    bridge.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lattice, 3)),
        new THREE.LineBasicMaterial({ color: 0x5f78a8, fog: false }),
    ));
    skyGroup.add(bridge);

    // ---------- Ferris wheel on the old port ----------
    const R = 27;
    const rimMat = new THREE.MeshBasicMaterial({ color: hdr(0xbfe0ff, 1.7) });
    const spokeMat = new THREE.MeshStandardMaterial({ color: 0xdfe8f5, emissive: 0x33405a });
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff5a48, emissiveIntensity: 0.8 });
    const wheels = OFFSETS.map((off) => {
        const g = new THREE.Group();
        g.position.set(-62, R + 5, -200 + off);
        g.rotation.y = 0.35;
        const wheel = new THREE.Group();
        [-1.2, 1.2].forEach((z) => {
            const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.22, 6, 72), rimMat);
            rim.position.z = z;
            wheel.add(rim);
        });
        const cabins = [];
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(R, 0.12, 0.12), spokeMat);
            spoke.position.set((Math.cos(a) * R) / 2, (Math.sin(a) * R) / 2, 0);
            spoke.rotation.z = a;
            const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 2.2), cabinMat);
            cabin.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
            wheel.add(spoke, cabin);
            cabins.push(cabin);
        }
        g.add(wheel);
        [-1, 1].forEach((s) => {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, R + 8, 0.7), spokeMat);
            leg.position.set(s * 7, -R / 2 - 1, 0);
            leg.rotation.z = s * 0.45;
            g.add(leg);
        });
        const quay = new THREE.Mesh(new THREE.BoxGeometry(100, 1.2, 26), snowMat);
        quay.position.set(-62 + 0, -0.1, -200 + off);
        world.add(g, quay);
        return { wheel, cabins };
    });

    // ---------- snowfall: a box of flakes wrapped around the camera in the vertex shader ----------
    const count = reduceMotion ? 900 : 4200;
    const seeds = new Float32Array(count * 3).map(() => Math.random());
    const snowGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const snow = new THREE.Points(snowGeo, new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, dpr: { value: 1 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `
            uniform float time; uniform float dpr; varying float vFade;
            const vec3 BOX = vec3(90.0, 50.0, 90.0);
            void main() {
                vec3 p = position * BOX;
                p.y -= time * (2.5 + position.x * 2.5);
                p.x += time * 1.2 + sin(time * 0.8 + position.z * 40.0) * 0.8;
                p = mod(p - cameraPosition, BOX) - BOX * 0.5;
                vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
                float d = -mv.z;
                vFade = smoothstep(1.0, 5.0, d) * (1.0 - smoothstep(30.0, 45.0, d));
                gl_PointSize = dpr * clamp((50.0 + 70.0 * position.y) / max(d, 1.0), 1.5, 11.0);
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            varying float vFade;
            void main() {
                float a = 1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - 0.5));
                gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a * vFade * 0.85);
            }`,
    }));
    snow.frustumCulled = false;
    snow.onBeforeRender = (renderer) => { snow.material.uniforms.dpr.value = renderer.getPixelRatio(); };
    scene.add(snow);

    return function animate(t) {
        snow.material.uniforms.time.value = t;
        wheels.forEach(({ wheel, cabins }) => {
            wheel.rotation.z = t * 0.08;
            cabins.forEach((c) => { c.rotation.z = -wheel.rotation.z; });
        });
        lightMesh.material.color.setScalar(0.85 + Math.sin(t * 2.2) * 0.15);
    };
}

// Montréal's outdoor staircases: from the sidewalk up to the second-floor door.
export function stairs(v) {
    const parts = [];
    const x = -v.w / 2;
    for (let i = 0; i < 12; i++) parts.push(new THREE.BoxGeometry(0.45, 0.12, 1.3).translate(x - 0.6 - (11 - i) * 0.42, 0.35 * (i + 1), 1.5));
    [0.85, 2.15].forEach((z) => parts.push(new THREE.BoxGeometry(6.4, 0.1, 0.08).rotateZ(Math.atan2(4.2, 5)).translate(x - 3, 3.2, z)));
    parts.push(new THREE.BoxGeometry(1.4, 0.15, 5).translate(x - 0.6, 4.3, 0));
    parts.push(new THREE.BoxGeometry(0.08, 0.9, 5).translate(x - 1.25, 4.8, 0));
    return mergeGeometries(parts);
}

// ---------- wreath around each portal, and a hat for the drone ----------
const wreathGeo = (() => {
    const parts = [];
    for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        parts.push(new THREE.ConeGeometry(0.05, 0.24, 5)
            .rotateZ(a + (i % 2 ? 0.5 : 2.6))
            .translate(Math.cos(a) * (1.12 + (i % 3) * 0.025), Math.sin(a) * (1.12 + (i % 3) * 0.025), ((i % 3) - 1) * 0.04));
    }
    return mergeGeometries(parts);
})();
const berryGeo = (() => {
    const parts = [];
    for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.1;
        parts.push(new THREE.IcosahedronGeometry(0.035, 0).translate(Math.cos(a) * 1.14, Math.sin(a) * 1.14, 0.09));
    }
    return mergeGeometries(parts);
})();
const needleMat = new THREE.MeshStandardMaterial({ color: 0x2c7a4b, emissive: 0x0d3a20, roughness: 1, flatShading: true });
const berryMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b30).multiplyScalar(2) });

export const wreath = () => [new THREE.Mesh(wreathGeo, needleMat), new THREE.Mesh(berryGeo, berryMat)];

export function santaHat() {
    const hat = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x444a55, roughness: 1 });
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 8, 20).rotateX(Math.PI / 2), white);
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.4, 16).translate(0, 0.2, 0), new THREE.MeshStandardMaterial({ color: 0xd8202a, emissive: 0x4a0508, roughness: 0.9 }));
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), white);
    pom.position.y = 0.42;
    hat.add(brim, body, pom);
    hat.position.set(0, 0.2, -0.1);
    hat.rotation.x = 0.25;
    return hat;
}
