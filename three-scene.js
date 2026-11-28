import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// =====================================
// SETUP
// =====================================

const canvas = document.querySelector("#hero-canvas");
if (!canvas) throw new Error("Hero canvas was not found.");

const BG = 0x010403;
const GREEN = new THREE.Color(0x39ff24);

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.FogExp2(BG, 0.035);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 0, 10);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const IS_PHONE = window.innerWidth <= 700;
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

renderer.setPixelRatio(Math.min(window.devicePixelRatio, IS_PHONE ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;

// =====================================
// ENVIRONMENT (this is what makes glass look real)
// A tiny dark "room" with neon strips. The glass reflects it.
// =====================================

function buildEnvironment() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x000000);

    const neon = new THREE.MeshBasicMaterial({
        color: GREEN.clone().multiplyScalar(3)
    });

    for (let i = 0; i < 12; i++) {
        const side = i % 2 ? 1 : -1;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 7, 0.15), neon);
        strip.position.set(side * (5 + (i % 3)), 0, -9 + i * 1.7);
        envScene.add(strip);
    }

    const softbox = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 1.5),
        new THREE.MeshBasicMaterial({
            color: new THREE.Color(0xcfffe0).multiplyScalar(0.5),
            side: THREE.DoubleSide
        })
    );
    softbox.position.set(0, 8, 0);
    softbox.rotation.x = Math.PI / 2;
    envScene.add(softbox);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    return target.texture;
}

scene.environment = buildEnvironment();
scene.environmentIntensity = 0.35;

// =====================================
// LIGHTING (low and moody, no flat ambient)
// =====================================

const coreLight = new THREE.PointLight(0x2bff1a, 9, 5, 2);
coreLight.position.set(0, 1.0, 0);
scene.add(coreLight);

const rimLight = new THREE.PointLight(0xbfffd0, 6, 12, 2);
rimLight.position.set(-4, 3, 3);
scene.add(rimLight);

const fillLight = new THREE.PointLight(0x2a4bff, 3, 10, 2);
fillLight.position.set(3, -2, -3);
scene.add(fillLight);

// =====================================
// GROUPS
// =====================================

const world = new THREE.Group();
scene.add(world);

const centrepiece = new THREE.Group();
centrepiece.rotation.x = 0.5;
centrepiece.rotation.y = -0.7;
world.add(centrepiece);

// Shared time uniform for every shader
const uTime = { value: 0 };

// =====================================
// MATERIALS
// =====================================

const darkGlass = new THREE.MeshPhysicalMaterial({
    color: 0x010302,
    metalness: 0.15,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.8,
    transparent: true,
    opacity: 0.95
});

function neonLineMaterial(boost = 3) {
    return new THREE.LineBasicMaterial({
        color: GREEN.clone().multiplyScalar(boost),
        transparent: true,
        opacity: 0.9
    });
}

// =====================================
// LAYERED GLASS PLATES
// =====================================

const plates = [
    { size: 6.2, y: -0.55, rot: 0 },
    { size: 5.6, y: -0.9, rot: 0.14 },
    { size: 5.0, y: -1.25, rot: -0.1 }
];

plates.forEach(({ size, y, rot }, i) => {
    const group = new THREE.Group();
    group.position.y = y;
    group.rotation.y = rot;

    const slab = new THREE.Mesh(
        new RoundedBoxGeometry(size, 0.08, size, 3, 0.03),
        darkGlass
    );
    group.add(slab);

    const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(size, 0.08, size)),
        neonLineMaterial(i === 0 ? 1.7 : 1.15)
    );
    group.add(edge);

    centrepiece.add(group);
});

// =====================================
// CIRCUIT FLOOR, SCAN RING AND GROUND GLOW
// =====================================

function makeCircuitTexture(size = 1024) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");

    g.fillStyle = "#000";
    g.fillRect(0, 0, size, size);

    const cells = 32;
    const step = size / cells;

    // Fine grid
    g.strokeStyle = "rgba(80, 255, 60, 0.18)";
    g.lineWidth = 1;
    for (let i = 0; i <= cells; i++) {
        g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, size); g.stroke();
        g.beginPath(); g.moveTo(0, i * step); g.lineTo(size, i * step); g.stroke();
    }

    // Right-angle circuit traces ending in small nodes
    g.strokeStyle = "rgba(110, 255, 90, 0.85)";
    g.fillStyle = "#9dff8a";
    g.lineWidth = 2;

    for (let n = 0; n < 28; n++) {
        let x = Math.floor(Math.random() * cells) * step;
        let y = Math.floor(Math.random() * cells) * step;
        let horizontal = Math.random() < 0.5;

        g.beginPath();
        g.moveTo(x, y);

        const segments = 3 + Math.floor(Math.random() * 4);
        for (let k = 0; k < segments; k++) {
            const len = (1 + Math.floor(Math.random() * 5)) * step * (Math.random() < 0.5 ? -1 : 1);
            if (horizontal) x += len; else y += len;
            x = Math.max(0, Math.min(size, x));
            y = Math.max(0, Math.min(size, y));
            g.lineTo(x, y);
            horizontal = !horizontal;
        }

        g.stroke();
        g.beginPath();
        g.arc(x, y, 5, 0, Math.PI * 2);
        g.fill();
    }

    // Fade the pattern out towards the edges of the plate
    const fade = g.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.5);
    fade.addColorStop(0, "rgba(0, 0, 0, 0)");
    fade.addColorStop(1, "rgba(0, 0, 0, 1)");
    g.fillStyle = fade;
    g.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
}

const circuitMat = new THREE.MeshBasicMaterial({
    map: makeCircuitTexture(),
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false
});

const circuit = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 5.9), circuitMat);
circuit.rotation.x = -Math.PI / 2;
circuit.position.y = -0.505;
centrepiece.add(circuit);

// Ring of light that expands outward from the block, over and over
const scanRingMat = new THREE.MeshBasicMaterial({
    color: GREEN.clone().multiplyScalar(2),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
});

const scanRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.0, 96), scanRingMat);
scanRing.rotation.x = -Math.PI / 2;
scanRing.position.y = -0.49;
centrepiece.add(scanRing);

// Soft green pool of light under everything
function makeGlowTexture(size = 512) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(60, 255, 40, 0.9)");
    grad.addColorStop(0.35, "rgba(30, 180, 20, 0.35)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

const glowMat = new THREE.MeshBasicMaterial({
    map: makeGlowTexture(),
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false
});

const groundGlow = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), glowMat);
groundGlow.rotation.x = -Math.PI / 2;
groundGlow.position.y = -1.9;
centrepiece.add(groundGlow);

// =====================================
// CRACKED GLASS BLOCK
// =====================================

function makeCrackTexture(size = 1024) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");

    g.fillStyle = "#000";
    g.fillRect(0, 0, size, size);
    g.lineCap = "round";
    g.strokeStyle = "#5dff45";

    function crack(x, y, angle, len, w, depth) {
        if (len < 14 || depth > 5) return;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);

        let cx = x, cy = y, a = angle;
        const steps = Math.floor(len / 14);

        for (let i = 0; i < steps; i++) {
            a += (Math.random() - 0.5) * 0.7;
            cx += Math.cos(a) * 14;
            cy += Math.sin(a) * 14;
            g.lineTo(cx, cy);

            if (Math.random() < 0.12) {
                crack(cx, cy, a + (Math.random() - 0.5) * 2, len * 0.5, w * 0.6, depth + 1);
            }
        }
        g.stroke();
    }

    for (let i = 0; i < 16; i++) {
        crack(Math.random() * size, Math.random() * size, Math.random() * Math.PI * 2, 280, 3, 0);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
}

const crackTex = makeCrackTexture();

const blockMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x050907,
    metalness: 0.6,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    envMapIntensity: 0.8,
    emissive: 0x2bff1a,
    emissiveMap: crackTex,
    emissiveIntensity: 1.6,
    bumpMap: crackTex,
    bumpScale: 1.5
});

const block = new THREE.Mesh(
    new RoundedBoxGeometry(1.8, 1.2, 1.8, 5, 0.05),
    blockMaterial
);
block.position.y = 0.09;
centrepiece.add(block);

const blockEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.8, 1.2, 1.8)),
    neonLineMaterial(1.5)
);
blockEdges.position.copy(block.position);
centrepiece.add(blockEdges);

// =====================================
// LIGHT BEAM RISING FROM THE BLOCK
// =====================================

const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 1.0, 3.2, 4, 1, true),
    new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uTime },
        vertexShader: `
            varying vec3 vPos;
            varying vec2 vUv;
            void main() {
                vPos = position;
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uTime;
            varying vec3 vPos;
            varying vec2 vUv;
            void main() {
                float h = clamp(vUv.y, 0.0, 1.0);
                float fade = pow(1.0 - h, 1.6) * smoothstep(0.0, 0.08, h);
                float lines = smoothstep(0.55, 1.0, sin((vPos.x + vPos.z) * 38.0) * 0.5 + 0.5);
                float flow = 0.6 + 0.4 * sin(vPos.y * 6.0 - uTime * 2.0);
                vec3 col = vec3(0.22, 1.0, 0.14);
                gl_FragColor = vec4(col * lines * flow * fade * 0.9, 1.0);
            }
        `
    })
);
beam.rotation.y = Math.PI / 4;
beam.position.y = 0.09 + 0.6 + 1.6;
centrepiece.add(beam);

// =====================================
// ENERGY STREAMS FLOWING ACROSS THE PLATE
// =====================================

const streamVertex = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const streamFragment = `
    uniform float uTime;
    uniform float uOffset;
    varying vec2 vUv;
    void main() {
        float t = vUv.x;
        float pulse = pow(fract(t * 3.0 - uTime * 0.25 - uOffset), 6.0);
        float base = 0.25 * (1.0 - t);
        float a = (base + pulse * 1.4) * (1.0 - smoothstep(0.7, 1.0, t));
        gl_FragColor = vec4(vec3(0.25, 1.0, 0.15) * a * 1.1, 1.0);
    }
`;

function makeStrand(angle, offset) {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const r = 1.3 + t * 2.1;
        const sway = Math.sin(t * 5 + angle * 3) * 0.7 * t + offset;
        const a = angle + sway * 0.35;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }

    const curve = new THREE.CatmullRomCurve3(pts);

    const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 120, 0.011, 6, false),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: { uTime, uOffset: { value: Math.random() } },
            vertexShader: streamVertex,
            fragmentShader: streamFragment
        })
    );

    mesh.position.y = -0.48;
    return mesh;
}

for (let s = 0; s < 6; s++) {
    for (let j = 0; j < 4; j++) {
        centrepiece.add(makeStrand((s / 6) * Math.PI * 2 + 0.3, (j - 1.5) * 0.12));
    }
}

// =====================================
// FLOATING TECH PANELS (glass cards)
// =====================================

function createPanel(label, color) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d");

    ctx.fillStyle = "rgba(6, 12, 9, 0.75)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, 12, 488, 232, 24);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(55, 75, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 60px Arial";
    ctx.fillText(label, 55, 165);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const group = new THREE.Group();

    const glass = new THREE.Mesh(
        new RoundedBoxGeometry(1.3, 0.66, 0.05, 3, 0.02),
        darkGlass
    );
    group.add(glass);

    const face = new THREE.Mesh(
        new THREE.PlaneGeometry(1.25, 0.63),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: new THREE.Color(0.8, 0.8, 0.8) })
    );
    face.position.z = 0.03;
    group.add(face);

    return group;
}

const panels = [
    createPanel("JS", "#f7df1e"),
    createPanel("PYTHON", "#4da5ff"),
    createPanel("NODE.JS", "#80d85b"),
    createPanel("3D", "#9b83ff")
];

// Panels sit on a ring around the platform, above it, so the glass slabs
// never cover them. They rotate with the scene and always face the camera.
const panelHeights = [1.5, 2.3, 1.8, 2.4];

const panelPositions = panelHeights.map((y, i) => {
    const a = i * (Math.PI / 2) + Math.PI / 4;
    return [Math.cos(a) * 3.7, y, Math.sin(a) * 3.7];
});

panels.forEach((panel, i) => {
    panel.position.set(...panelPositions[i]);
    panel.scale.setScalar(0.8);
    centrepiece.add(panel);
});

// =====================================
// PARTICLES (drifting up, additive)
// =====================================

const particleCount = IS_PHONE ? 200 : 350;
const particlePositions = new Float32Array(particleCount * 3);

for (let i = 0; i < particleCount; i++) {
    particlePositions[i * 3] = (Math.random() - 0.5) * 9;
    particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 7;
    particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 5;
}

const particleGeometry = new THREE.BufferGeometry();
particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));

const particles = new THREE.Points(
    particleGeometry,
    new THREE.PointsMaterial({
        color: GREEN.clone().multiplyScalar(1.6),
        size: 0.03,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    })
);
world.add(particles);

// =====================================
// POST PROCESSING (bloom = real neon glow)
// =====================================

const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4
});

const composer = new EffectComposer(renderer, composerTarget);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.3, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// =====================================
// MOUSE INTERACTION
// =====================================

let mouseX = 0;
let mouseY = 0;

window.addEventListener("pointermove", (event) => {
    mouseX = (event.clientX / window.innerWidth - 0.5) * 2;
    mouseY = (event.clientY / window.innerHeight - 0.5) * 2;
});

// =====================================
// RESPONSIVE POSITIONING
// =====================================

function resizeScene() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setSize(width, height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    bloom.setSize(width, height);

    // The small tech panels get clipped on narrow screens, so hide them on phones
    panels.forEach((panel) => {
        panel.visible = window.innerWidth > 700;
    });

    if (window.innerWidth <= 700) {
        // Phone: the scene is centred and fills the whole hero as a background
        world.position.set(0, -0.3, 0);
        world.scale.setScalar(0.9);
    } else if (window.innerWidth <= 1000) {
        world.position.set(1.2, -0.2, 0);
        world.scale.setScalar(0.85);
    } else {
        // Laptop: a big scene filling the hero, leaning right so the text stays clear
        world.position.set(2.4, -0.2, 0);
        world.scale.setScalar(1.05);
    }
}

const resizeObserver = new ResizeObserver(resizeScene);
resizeObserver.observe(canvas);
resizeScene();

// =====================================
// DRAG / TOUCH ROTATION
// Listens on the hero section, because the canvas sits
// behind the text and has pointer-events: none.
// =====================================

const hero = canvas.closest(".hero") || canvas;
hero.style.touchAction = "pan-y"; // vertical swipe still scrolls the page

const BASE_YAW = -0.7;
const BASE_PITCH = 0.5;

let dragYaw = 0;
let dragPitch = 0;
let yawVelocity = 0;
let dragging = false;
let activePointer = null;
let lastX = 0;
let lastY = 0;
let resumeAt = 0;
let idle = 1; // 1 = gentle sway on, 0 = off while the user is rotating

hero.addEventListener("pointerdown", (event) => {
    if (event.target.closest("a, button")) return;

    dragging = true;
    activePointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    yawVelocity = 0;
    document.body.style.userSelect = "none";
});

window.addEventListener("pointermove", (event) => {
    if (!dragging || event.pointerId !== activePointer) return;

    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;

    yawVelocity = dx * 0.008;
    dragYaw += dx * 0.008;

    // Vertical tilt for mouse only. On touch, vertical swipes scroll the page.
    if (event.pointerType === "mouse") {
        dragPitch = THREE.MathUtils.clamp(dragPitch + dy * 0.005, -0.45, 0.7);
    }
});

function endDrag(event) {
    if (!dragging || event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    resumeAt = performance.now() + 2500;
    document.body.style.userSelect = "";
}

window.addEventListener("pointerup", endDrag);
window.addEventListener("pointercancel", endDrag);

// =====================================
// ANIMATION
// =====================================

// Stop rendering while the hero is off screen (saves battery and keeps scrolling smooth)
let heroVisible = true;
new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
}).observe(hero);

let scrollY = window.scrollY;
window.addEventListener("scroll", () => {
    scrollY = window.scrollY;
}, { passive: true });

// Opening move: the scene glides in and spins into place
const introStart = performance.now();
const INTRO_MS = REDUCED_MOTION ? 1 : 2400;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    if (!heroVisible) return;

    const elapsed = clock.getElapsedTime();
    uTime.value = elapsed;

    const intro = easeOutCubic(Math.min((performance.now() - introStart) / INTRO_MS, 1));
    const scrollProgress = Math.min(scrollY / Math.max(window.innerHeight, 1), 1.5);

    camera.position.z = 10 + (1 - intro) * 4;

    // Slow sway instead of constant spin, feels heavier and more real
    // Rotation: user drag + inertia, with the idle sway fading back in after a pause
    if (!dragging) {
        dragYaw += yawVelocity;
        yawVelocity *= 0.94;
        dragPitch *= 0.995;
    }

    const wantIdle = REDUCED_MOTION || dragging || performance.now() < resumeAt ? 0 : 1;
    idle += (wantIdle - idle) * 0.03;

    // The scene also turns as the page scrolls, so it flows into the next section
    centrepiece.rotation.y =
        BASE_YAW + dragYaw + (1 - intro) * 1.4 + scrollProgress * 0.6 +
        Math.sin(elapsed * 0.2) * 0.18 * idle;
    centrepiece.rotation.x = BASE_PITCH + dragPitch - scrollProgress * 0.12;
    // As the page scrolls past, the scene sinks, shrinks a little and fades into the dark
    const leaving = Math.min(scrollProgress, 1);

    centrepiece.position.y = Math.sin(elapsed * 0.7) * 0.08 - leaving * 0.9;
    centrepiece.scale.setScalar(1 - leaving * 0.1);

    const baseOpacity = window.innerWidth <= 700 ? 0.85 : 1;
    canvas.style.opacity = String(baseOpacity * (1 - leaving * 0.8));

    // Core light breathes
    coreLight.intensity = 8 + Math.sin(elapsed * 1.6) * 2;
    blockMaterial.emissiveIntensity = 1.5 + Math.sin(elapsed * 1.6) * 0.4;

    // Floating panels
    centrepiece.updateMatrixWorld(true);

    panels.forEach((panel, i) => {
        panel.position.y = panelPositions[i][1] + Math.sin(elapsed * 0.8 + i) * 0.1;
        panel.lookAt(camera.position);
    });

    // Particles drift upward and wrap
    const pos = particleGeometry.attributes.position;
    for (let i = 0; i < particleCount; i++) {
        let y = pos.getY(i) + 0.003 + (i % 5) * 0.0006;
        if (y > 3.5) y = -3.5;
        pos.setY(i, y);
    }
    pos.needsUpdate = true;

    // Mouse-responsive movement
    world.rotation.y += (mouseX * 0.12 - world.rotation.y) * 0.025;
    world.rotation.x += (-mouseY * 0.08 - world.rotation.x) * 0.025;

    // Circuit floor breathes, ring of light expands, glow pulses
    circuitMat.opacity = 0.45 + Math.sin(elapsed * 1.2) * 0.12;
    glowMat.opacity = 0.4 + Math.sin(elapsed * 1.6) * 0.08;

    const ringPhase = (elapsed % 4) / 4;
    scanRing.scale.setScalar(1.1 + ringPhase * 2.0);
    scanRingMat.opacity = Math.pow(1 - ringPhase, 1.5) * 0.9;

    // Glow builds up during the intro
    bloom.strength = 0.55 * (0.3 + 0.7 * intro) * (1 - leaving * 0.5);

    composer.render();
}

animate();

// =====================================
// CLEANUP
// =====================================

window.addEventListener("pagehide", () => {
    resizeObserver.disconnect();
    composer.dispose();
    renderer.dispose();
});
