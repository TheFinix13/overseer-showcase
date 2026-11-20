/* The Overseer's Sea: a 3D night archipelago.
   The Overseer is the lighthouse; its beam sweeps over every island. Islands are the agents, grouped as on the whiteboard:
   group 1 the loop (Reels, Brain Box, Raphael), group 2 money (Trading, Portfolio, Dividend), group 3 career (Job, PhD).
   Every visual is a real number: one cottage per check (lit = passing, amber = goal missed or watching, red = needs you,
   unlit = not measured), one crate per 10 reels, a green or red flag per idea outcome, a boat only where there is a real flow.
   Built with three.js (vendored in look/vendor/three). Nothing here is invented. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const fmt = n => n == null ? "n/a" : Number(n).toLocaleString("en-GB");
const dur = m => m == null ? "n/a" : m < 90 ? Math.round(m) + " min" : m < 2880 ? (m / 60).toFixed(1) + " h" : (m / 1440).toFixed(1) + " days";
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- noise and terrain ---------- */
const hash = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v); }
const fbm = (x, y) => vnoise(x, y) * .6 + vnoise(x * 2.1, y * 2.1) * .28 + vnoise(x * 4.3, y * 4.3) * .12;
function heightAt(R, H, seed, x, z) { const r = Math.hypot(x, z) / R, n = fbm(x * .16 + seed, z * .16 + seed * 1.7), edge = clamp(1 - r * (.9 + .35 * (n - .5)), 0, 1); return Math.pow(edge, 1.2) * H * (.7 + .6 * n) - .45; }
function makeIsland(R, H, seed) {
  const seg = 140, g = new THREE.PlaneGeometry(R * 2.7, R * 2.7, seg, seg); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = heightAt(R, H, seed, x, z); pos.setY(i, h);
    const n = vnoise(x * .9 + seed, z * .9);
    const sl = Math.abs(heightAt(R, H, seed, x + .5, z) - h) + Math.abs(heightAt(R, H, seed, x, z + .5) - h);
    if (h < 0) c.set("#232a2e"); else if (h < .5) c.set("#cdb98e").lerp(new THREE.Color("#a99870"), n); else if (sl > .55 || h > H * .62) c.set("#5d6068").lerp(new THREE.Color("#8a8d94"), n); else c.set("#2c5a3a").lerp(new THREE.Color("#5a7a3a"), n * n);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .93, metalness: 0 }));
}

/* ---------- shaders: ocean, sky, beam, soft sprite ---------- */
const NL = 12;
const OCEAN_V = `uniform float uTime; varying vec3 vW; varying vec3 vN;
vec3 wave(vec2 p){ float h=0.; vec2 d=vec2(0.);
  vec2 D[4]; D[0]=normalize(vec2(1.,.4)); D[1]=normalize(vec2(-.6,1.)); D[2]=normalize(vec2(.3,-1.)); D[3]=normalize(vec2(-1.,-.2));
  float K[4]; K[0]=.35;K[1]=.6;K[2]=1.1;K[3]=1.9; float A[4]; A[0]=.32;A[1]=.18;A[2]=.08;A[3]=.04; float S[4]; S[0]=.8;S[1]=1.1;S[2]=1.6;S[3]=2.3;
  for(int i=0;i<4;i++){ float ph=dot(D[i],p)*K[i]+uTime*S[i]; h+=sin(ph)*A[i]; d+=D[i]*cos(ph)*A[i]*K[i]; }
  return vec3(h,d); }
void main(){ vec3 p=position; vec3 w=wave(p.xz); p.y+=w.x; vN=normalize(vec3(-w.y,1.,-w.z)); vec4 wp=modelMatrix*vec4(p,1.); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;
const OCEAN_F = `uniform float uTime; uniform vec3 uCam; uniform vec3 uMoon; uniform vec3 uLP[${NL}]; uniform vec3 uLC[${NL}]; uniform float uLR[${NL}];
varying vec3 vW; varying vec3 vN;
vec3 sky(vec3 r){ float t=clamp(r.y,0.,1.); vec3 hor=vec3(.10,.13,.24); vec3 top=vec3(.012,.02,.06); vec3 c=mix(hor,top,pow(t,.5)); return c; }
void main(){ vec3 n=normalize(vN); vec3 v=normalize(uCam-vW); float f=pow(1.-max(dot(n,v),0.),3.);
  vec3 deep=vec3(.008,.028,.055), shallow=vec3(.02,.09,.12); vec3 base=mix(deep,shallow,.3+.3*n.y*.0);
  vec3 r=reflect(-v,n); vec3 col=mix(base,sky(r)*1.3,clamp(f*.95+.06,0.,1.));
  vec3 L=normalize(uMoon); float sp=pow(max(dot(reflect(-L,n),v),0.),420.); col+=vec3(.7,.8,1.)*sp*.9;
  for(int i=0;i<${NL};i++){ vec2 dd=vW.xz-uLP[i].xz; float d2=dot(dd,dd); float g=exp(-d2/uLR[i]); float sparkle=.8+.2*sin(uTime*1.3+float(i)*1.7+length(dd)*.35); col+=uLC[i]*g*sparkle*.8; }
  float dist=length(vW-uCam); float fog=1.-exp(-dist*.0055); col=mix(col,vec3(.035,.055,.11),clamp(fog,0.,.92));
  gl_FragColor=vec4(col,1.); }`;
const SKY_V = `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const SKY_F = `varying vec3 vP; void main(){ vec3 d=normalize(vP); float t=clamp(d.y,-.05,1.); vec3 hor=vec3(.14,.17,.31); vec3 mid=vec3(.045,.065,.15); vec3 top=vec3(.012,.018,.05);
  vec3 c=mix(hor,mid,smoothstep(0.,.25,t)); c=mix(c,top,smoothstep(.2,.9,t)); float band=exp(-pow((d.y-.02)*9.,2.)); c+=vec3(.26,.14,.16)*band*.55; gl_FragColor=vec4(c,1.); }`;
const BEAM_V = `varying vec2 vUv; varying vec3 vNn; varying vec3 vV; void main(){ vUv=uv; vNn=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`;
const BEAM_F = `uniform vec3 uCol; uniform float uInt; varying vec2 vUv; varying vec3 vNn; varying vec3 vV; void main(){ float along=1.-vUv.y; float edge=pow(max(dot(normalize(vNn),normalize(vV)),0.),1.6); float a=edge*(1.-smoothstep(.0,1.,along))*uInt; gl_FragColor=vec4(uCol*a*1.6,a*.8); }`;
function softTex() { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; }

/* ---------- data helpers (shared with the flat wall) ---------- */
const COLS = { ok: "#ffd9a0", warn: "#ffae42", bad: "#ff5a5a", none: "#3a4254" };
const BEAM = { ok: "#bfeee6", warn: "#ffd27a", bad: "#ff8080", none: "#8aa0b8" };

export function mountSea(opts) {
  const { stage, D, api, onPick } = opts, DEPTS = api.DEPTS, GROUPS = api.GROUPS;
  const W0 = () => stage.clientWidth, H0 = () => stage.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(W0(), H0()); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  stage.querySelector(".sea-canvas").appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x0a1226, .0048);
  const camera = new THREE.PerspectiveCamera(42, W0() / H0(), .5, 2000); const HOME = { p: new THREE.Vector3(6, 58, 116), t: new THREE.Vector3(6, 0, -4) }; camera.position.copy(HOME.p);
  const controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(HOME.t); controls.enableDamping = true; controls.dampingFactor = .06; controls.maxPolarAngle = 1.46; controls.minDistance = 12; controls.maxDistance = 190; controls.autoRotate = !reduce; controls.autoRotateSpeed = .22;
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera)); const bloom = new UnrealBloomPass(new THREE.Vector2(W0(), H0()), .62, .55, .82); composer.addPass(bloom); composer.addPass(new OutputPass());

  /* sky, stars, moon, light */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, fog: false })); scene.add(sky);
  const sp = new Float32Array(1400 * 3); for (let i = 0; i < 1400; i++) { const a = Math.random() * 6.283, e = Math.acos(Math.random() * .96 + .04); sp.set([Math.sin(e) * Math.cos(a) * 850, Math.cos(e) * 850, Math.sin(e) * Math.sin(a) * 850], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3)); const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: .8, fog: false })); scene.add(stars);
  const moonDir = new THREE.Vector3(-.55, .5, -.75).normalize(); const moon = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color("#e8eeff").multiplyScalar(1.6), fog: false })); moon.position.copy(moonDir.clone().multiplyScalar(700)); scene.add(moon);
  const moonL = new THREE.DirectionalLight(0x9fb4ff, 1.25); moonL.position.copy(moonDir.clone().multiplyScalar(120)); moonL.castShadow = true; moonL.shadow.mapSize.set(2048, 2048); Object.assign(moonL.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 10, far: 330 }); moonL.shadow.bias = -.0004; moonL.shadow.normalBias = .4; scene.add(moonL); scene.add(new THREE.HemisphereLight(0x3a4a7a, 0x10131c, .55));

  /* ocean */
  const lp = Array.from({ length: NL }, () => new THREE.Vector3(9999, 0, 9999)), lc = Array.from({ length: NL }, () => new THREE.Color(0, 0, 0)), lr = new Array(NL).fill(1);
  const oceanMat = new THREE.ShaderMaterial({ vertexShader: OCEAN_V, fragmentShader: OCEAN_F, uniforms: { uTime: { value: 0 }, uCam: { value: camera.position }, uMoon: { value: moonDir }, uLP: { value: lp }, uLC: { value: lc }, uLR: { value: lr } } });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 220, 220).rotateX(-Math.PI / 2), oceanMat); scene.add(ocean);

  /* ---------- textures and foam ---------- */
  function canvasTex(w, h, draw, rep) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]); t.anisotropy = 4; return t; }
  const grain = (x, w, h, a) => { for (let i = 0; i < w * h / 6; i++) { x.fillStyle = "rgba(" + (Math.random() < .5 ? "255,255,255" : "0,0,0") + "," + (Math.random() * a) + ")"; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); } };
  const wallTex = canvasTex(128, 128, (x, w, h) => { x.fillStyle = "#d8d0bf"; x.fillRect(0, 0, w, h); grain(x, w, h, .12); x.strokeStyle = "rgba(90,70,50,.18)"; for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo(0, i * 16 + 8); x.lineTo(w, i * 16 + 8); x.stroke(); } });
  const roofTex = canvasTex(128, 128, (x, w, h) => { x.fillStyle = "#5a3a34"; x.fillRect(0, 0, w, h); for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { x.fillStyle = "rgba(" + (60 + Math.random() * 40) + ",35,30,1)"; x.fillRect(c * 16 + (r % 2) * 8 - 8, r * 16, 15, 14); } grain(x, w, h, .1); });
  const crateTex = canvasTex(128, 128, (x, w, h) => { x.fillStyle = "#b8602c"; x.fillRect(0, 0, w, h); x.strokeStyle = "rgba(60,25,10,.55)"; x.lineWidth = 3; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(0, i * 32 + 4); x.lineTo(w, i * 32 + 4); x.stroke(); } x.strokeRect(2, 2, w - 4, h - 4); grain(x, w, h, .14); });
  const foamMats = [];
  function foamRing(sp) { // a foam strip that follows the real shoreline (where the terrain crosses the water)
    const N = 160, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); let r = sp.R * 1.5; while (r > 0 && heightAt(sp.R, sp.H, sp.seed, ca * r, sa * r) < 0) r -= .08; r += .08; pos.push(ca * (r - .5), .06, sa * (r - .5), ca * (r + 1.1), .06, sa * (r + 1.1)); uv.push(i / N, 0, i / N, 1); if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 } }, vertexShader: "varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform float uT; varying vec2 vU; void main(){ float e=smoothstep(0.,.35,vU.y)*(1.-smoothstep(.45,1.,vU.y)); float w=.55+.45*sin(vU.x*190.+uT*1.6+vU.y*6.)*sin(vU.x*77.-uT*1.1); float a=e*w*.75; gl_FragColor=vec4(vec3(.82,.9,.95)*a*1.2,a); }" }); foamMats.push(m); return new THREE.Mesh(g, m); }

  /* ---------- the archipelago ---------- */
  const SPEC = {
    overseer: { x: 0, z: 0, R: 4.4, H: 3.4, seed: 3 },
    reels: { x: -40, z: 10, R: 10.5, H: 6.5, seed: 11 }, brainbox: { x: -18, z: 34, R: 6.4, H: 4.2, seed: 17 }, raphael: { x: -15, z: -18, R: 7.2, H: 4.6, seed: 23 },
    trading: { x: 36, z: 8, R: 7.4, H: 4.6, seed: 31 }, portfolio: { x: 56, z: 30, R: 4.8, H: 3.2, seed: 37 }, dividend: { x: 52, z: -16, R: 3.6, H: 2.4, seed: 41 },
    job: { x: -4, z: -56, R: 3.0, H: 2.2, seed: 47 }, phd: { x: 16, z: -66, R: 3.0, H: 2.2, seed: 53 },
  };
  const islands = {}, pick = [], flares = [], boosters = [], cottageHits = [];
  const soft = softTex();
  function stateOf(k) { const d = DEPTS[k], cs = api.checksOf(d); return { cs, s: cs.length ? api.state(cs) : "none", ok: cs.filter(c => c.ok === true).length }; }
  const cstate = c => c.ok == null ? "none" : c.ok ? "ok" : (c.alert && c.say ? "bad" : "warn");
  const treeGeo = new THREE.ConeGeometry(.45, 1.5, 6).translate(0, .75, 0), treeMat = new THREE.MeshStandardMaterial({ color: 0x1f4a35, roughness: .9 });
  const wallGeo = new THREE.BoxGeometry(1.1, .8, .9).translate(0, .4, 0), roofGeo = new THREE.ConeGeometry(.95, .55, 4).rotateY(Math.PI / 4).translate(0, 1.05, 0), winGeo = new THREE.BoxGeometry(.34, .3, .05).translate(0, .45, .47);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: .85 }), roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: .8 });

  function buildIsland(k) {
    const sp = SPEC[k], g = new THREE.Group(); g.position.set(sp.x, 0, sp.z); scene.add(g);
    const mesh = makeIsland(sp.R, sp.H, sp.seed); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); g.add(foamRing(sp));
    const { cs, s } = stateOf(k), winMats = {}, flareList = [];
    const wm = st => winMats[st] || (winMats[st] = { m: new THREE.MeshBasicMaterial({ color: new THREE.Color(COLS[st]).multiplyScalar(st === "none" ? .6 : 2.1) }), base: new THREE.Color(COLS[st]).multiplyScalar(st === "none" ? .6 : 2.1), st });
    // trees
    const nT = Math.round(sp.R * 3.2), trees = new THREE.InstancedMesh(treeGeo, treeMat, nT), M = new THREE.Matrix4(); let tc = 0;
    for (let i = 0; i < nT * 4 && tc < nT; i++) { const a = Math.random() * 6.283, r = (.2 + Math.random() * .7) * sp.R, x = Math.cos(a) * r, z = Math.sin(a) * r, h = heightAt(sp.R, sp.H, sp.seed, x, z); if (h > .7 && h < sp.H * .55) { const sc = .6 + Math.random() * .9; M.compose(new THREE.Vector3(x, h, z), new THREE.Quaternion(), new THREE.Vector3(sc, sc * (1 + Math.random() * .5), sc)); trees.setMatrixAt(tc++, M); } }
    trees.count = tc; trees.castShadow = true; g.add(trees);
    // one cottage per check
    const placed = [];
    function spot() { for (let t = 0; t < 120; t++) { const a = Math.random() * 6.283, r = (.15 + Math.random() * .62) * sp.R, x = Math.cos(a) * r, z = Math.sin(a) * r, h = heightAt(sp.R, sp.H, sp.seed, x, z); if (h > .8 && placed.every(p => Math.hypot(p[0] - x, p[1] - z) > 1.7)) { placed.push([x, z]); return [x, z, h, a]; } } return null; }
    if (k !== "overseer") cs.forEach(c => { const p = spot(); if (!p) return; const st = cstate(c), cot = new THREE.Group(); cot.position.set(p[0], p[2] - .08, p[1]); cot.rotation.y = -p[3] + Math.PI / 2 + (Math.random() - .5) * .4; const s0 = .75 + Math.random() * .25; cot.scale.setScalar(s0);
      const wMesh = new THREE.Mesh(wallGeo, wallMat), rMesh = new THREE.Mesh(roofGeo, roofMat); wMesh.castShadow = rMesh.castShadow = true; wMesh.userData = { k, cid: c.id, label: c.label, v: api.val(c), st }; cot.add(wMesh, rMesh); cottageHits.push(wMesh); const w = new THREE.Mesh(winGeo, wm(st).m); cot.add(w); g.add(cot);
      if (st !== "none") { const pl = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: COLS[st], transparent: true, opacity: .5, depthWrite: false, blending: THREE.AdditiveBlending })); pl.scale.setScalar(2.4); pl.position.set(p[0], p[2] + .5, p[1]); g.add(pl); flareList.push(pl); } });
    // beacon on the highest ground
    let best = [0, 0, -9]; for (let i = 0; i < 200; i++) { const a = Math.random() * 6.283, r = Math.random() * sp.R * .5, x = Math.cos(a) * r, z = Math.sin(a) * r, h = heightAt(sp.R, sp.H, sp.seed, x, z); if (h > best[2]) best = [x, z, h]; }
    const bcol = new THREE.Color(s === "none" ? "#5a6478" : COLS[s]); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x777f8c })); pole.position.set(best[0], best[2] + 1.0, best[1]); g.add(pole);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(.26, 12, 8), new THREE.MeshBasicMaterial({ color: bcol.clone().multiplyScalar(s === "none" ? .8 : 3) })); lamp.position.set(best[0], best[2] + 2.2, best[1]); g.add(lamp);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: bcol, transparent: true, opacity: s === "none" ? .15 : .75, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(s === "none" ? 3 : 6); halo.position.copy(lamp.position); g.add(halo);
    // water-light pool under the island (the ocean shader draws it)
    const idx = Object.keys(islands).length; if (idx < NL) { lp[idx].set(sp.x, 0, sp.z); lc[idx].set(s === "none" ? "#1b2230" : COLS[s]).multiplyScalar(s === "none" ? .4 : .55); lr[idx] = sp.R * sp.R * 2.2; }
    const pickMesh = new THREE.Mesh(new THREE.CylinderGeometry(sp.R * 1.05, sp.R * 1.05, 9, 16), new THREE.MeshBasicMaterial({ visible: false })); pickMesh.position.y = 3; pickMesh.userData.key = k; g.add(pickMesh); pick.push(pickMesh);
    const o = { k, g, sp, winMats, flares: flareList, halo, lamp, top: new THREE.Vector3(sp.x + best[0], best[2] + 3, sp.z + best[1]), s, cs, hover: 0 };
    islands[k] = o; return o;
  }
  Object.keys(SPEC).forEach(k => k !== "overseer" && buildIsland(k)); const ovI = buildIsland("overseer");

  /* real counts as objects */
  const H_ = D.health || {}, A_ = D.applications || {}, tradeTrials = ["trials_r1", "trials_r2", "trials_r3", "trials_r4"].reduce((a, i) => a + (((D.projects["trading-research"] || { checks: [] }).checks.find(c => c.id === i)) || {}).value || 0, 0);
  // crates on the Reels dock: one per 10 reels
  { const R = islands.reels, n = Math.round((H_.library || 0) / 10), crate = new THREE.InstancedMesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshStandardMaterial({ map: crateTex, roughness: .7 }), n), M = new THREE.Matrix4(); let placed = 0;
    const gx = 22, gz = 10; for (let i = 0; placed < n && i < 5000; i++) { const ix = i % gx, iz = Math.floor(i / gx) % gz, iy = Math.floor(i / (gx * gz)); const x = -5 + ix * .55 + R.sp.x * 0, z = 12.2 + iz * .55; const px = x - 4, h = heightAt(R.sp.R, R.sp.H, R.sp.seed, px, z - 11); if (iy > 4) break; M.compose(new THREE.Vector3(px, Math.max(h, .1) + .27 + iy * .52, z - 11), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (Math.random() - .5) * .2, 0)), new THREE.Vector3(1, 1, 1)); crate.setMatrixAt(placed++, M); }
    crate.count = placed; crate.castShadow = true; R.g.add(crate); R.crates = placed; }
  // trading dock: one barrel per ten registered research trials
  { const R = islands.trading, n = Math.round(tradeTrials / 10), bar = new THREE.InstancedMesh(new THREE.CylinderGeometry(.26, .26, .55, 10), new THREE.MeshStandardMaterial({ map: crateTex, color: 0xd8c28a, roughness: .6 }), Math.max(1, n)), M = new THREE.Matrix4(); let p = 0;
    for (let i = 0; i < n * 12 && p < n; i++) { const x = (Math.random() - .5) * R.sp.R * 1.3, z = (Math.random() * .5 + .1) * R.sp.R, h = heightAt(R.sp.R, R.sp.H, R.sp.seed, x, z); if (h > .2 && h < 1.6) { M.setPosition(x, h + .28, z); bar.setMatrixAt(p++, M); } } bar.count = p; bar.castShadow = true; R.g.add(bar); R.barrels = p; }
  // lighthouse
  const lh = new THREE.Group(); lh.position.set(0, 2.2, 0); ovI.g.add(lh); const bandC = [0xe9e4da, 0xb23a3a]; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(1.45 - i * .1, 1.55 - i * .1, 2.1, 24), new THREE.MeshStandardMaterial({ color: bandC[i % 2], roughness: .6 })); m.position.y = 1.05 + i * 2.1; lh.add(m); }
  const gal = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, .22, 24), new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: .5, roughness: .4 })); gal.position.y = 12.7; lh.add(gal);
  const ovS = stateOf("overseer").s, beamCol = new THREE.Color(BEAM[ovS === "none" ? "ok" : ovS]);
  const lant = new THREE.Mesh(new THREE.CylinderGeometry(.85, .85, 1.5, 20), new THREE.MeshBasicMaterial({ color: beamCol.clone().multiplyScalar(3.4) })); lant.position.y = 13.6; lh.add(lant);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.1, 20), new THREE.MeshStandardMaterial({ color: 0xb23a3a, roughness: .5 })); cap.position.y = 14.9; lh.add(cap);
  const lampL = new THREE.PointLight(beamCol, 60, 70, 1.6); lampL.position.y = 13.6; lh.add(lampL);
  const beamPivot = new THREE.Group(); beamPivot.position.set(0, 2.2 + 13.6, 0); ovI.g.add(beamPivot);
  const beamMat = new THREE.ShaderMaterial({ vertexShader: BEAM_V, fragmentShader: BEAM_F, uniforms: { uCol: { value: beamCol }, uInt: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  [0, Math.PI].forEach(a => { const geo = new THREE.ConeGeometry(9, 110, 32, 1, true); geo.translate(0, -55, 0); geo.rotateZ(Math.PI / 2); const b = new THREE.Mesh(geo, beamMat); b.rotation.y = a; b.rotation.z = -.03; beamPivot.add(b); });
  const spot = new THREE.SpotLight(beamCol, 900, 130, .17, .5, 1.4); spot.position.set(0, 0, 0); beamPivot.add(spot); const spotT = new THREE.Object3D(); spotT.position.set(60, -16, 0); beamPivot.add(spotT); spot.target = spotT;

  /* Brain Box: fog bank (nothing measured, so nothing is shown clearly) and far islands in mist */
  const fogSprites = []; function mist(k, n, spread, op) { const sp = SPEC[k]; for (let i = 0; i < n; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: 0x8da0bf, transparent: true, opacity: op * (.5 + Math.random() * .6), depthWrite: false })); s.scale.setScalar(spread * (.7 + Math.random())); s.position.set(sp.x + (Math.random() - .5) * spread * 1.6, 1 + Math.random() * 5, sp.z + (Math.random() - .5) * spread * 1.6); s.userData = { b: s.position.clone(), p: Math.random() * 6.28, o: s.material.opacity }; scene.add(s); fogSprites.push(s); } }
  mist("brainbox", 10, 9, .10); mist("job", 12, 8, .22); mist("phd", 12, 8, .22); mist("dividend", 8, 7, .12);

  /* group rings on the water: the whiteboard groups, drawn */
  const gcol = { 1: "#ef7a45", 2: "#c4a35a", 3: "#9aa6b5" }, groupCenters = {};
  GROUPS.forEach(g => { const pts = g.keys.map(k => SPEC[k]), cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cz = pts.reduce((a, p) => a + p.z, 0) / pts.length, r = Math.max.apply(null, pts.map(p => Math.hypot(p.x - cx, p.z - cz) + p.R)) + 5; groupCenters[g.id] = { x: cx, z: cz, r };
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - .18, r, 96), new THREE.MeshBasicMaterial({ color: gcol[g.id], transparent: true, opacity: g.id === 1 ? .42 : .22, side: THREE.DoubleSide, depthWrite: false, fog: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(cx, .12, cz); scene.add(ring);
    const dash = new THREE.Mesh(new THREE.RingGeometry(r - 2.4, r - 2.3, 96, 1), new THREE.MeshBasicMaterial({ color: gcol[g.id], transparent: true, opacity: .08, side: THREE.DoubleSide, depthWrite: false, fog: false })); dash.rotation.x = -Math.PI / 2; dash.position.set(cx, .1, cz); scene.add(dash); });

  /* boats on real flows */
  function hullShape() { const s = new THREE.Shape(); s.moveTo(-1.6, -.5); s.lineTo(1.1, -.55); s.quadraticCurveTo(2.0, 0, 2.5, 0); s.quadraticCurveTo(2.0, 0, 1.1, .55); s.lineTo(-1.6, .5); s.closePath(); return s; }
  const hullGeo = new THREE.ExtrudeGeometry(hullShape(), { depth: .55, bevelEnabled: true, bevelSize: .06, bevelThickness: .05, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, 0, .28);
  function boat(color, ghost) { const b = new THREE.Group(), hm = new THREE.MeshStandardMaterial({ color, roughness: .55, transparent: !!ghost, opacity: ghost ? .38 : 1 }); b.add(new THREE.Mesh(hullGeo, hm)); const cab = new THREE.Mesh(new THREE.BoxGeometry(.9, .5, .7), new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: .7, transparent: !!ghost, opacity: ghost ? .38 : 1 })); cab.position.set(-.6, .85, 0); b.add(cab); if (!ghost) { const lamp = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe3a8").multiplyScalar(3) })); lamp.position.set(-.6, 1.25, 0); b.add(lamp); const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: 0xffd9a0, transparent: true, opacity: .6, depthWrite: false, blending: THREE.AdditiveBlending })); gl.scale.setScalar(2.2); gl.position.copy(lamp.position); b.add(gl); } return b; }
  const dock = (k, ang, off) => { const sp = SPEC[k]; return new THREE.Vector3(sp.x + Math.cos(ang) * (sp.R + off), 0, sp.z + Math.sin(ang) * (sp.R + off)); };
  const fresh = (D.sources.find(s => s.id === "m3") || {}).state === "live";
  const boats = [], loop1 = { reels: dock("reels", -.35, 2.5), bb: dock("brainbox", Math.PI * .85, 2.2), rap: dock("raphael", Math.PI * 1.55, 2.4) };
  function leg(a, b, bulge) { const m = a.clone().add(b).multiplyScalar(.5), d = b.clone().sub(a), nrm = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(bulge); return new THREE.CatmullRomCurve3([a, m.add(nrm), b]); }
  const legs = [leg(loop1.reels, loop1.bb, 5), leg(loop1.bb, loop1.rap, 5), leg(loop1.rap, loop1.reels, 5)];
  // leg 1: Reels -> Brain Box, a barge carrying one cube per adopted idea
  { const b = boat(0x2c5b66, false); const n = H_.adopt || 0, cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(.22, .22, .22), new THREE.MeshStandardMaterial({ color: 0xe8e1d0, roughness: .5, emissive: 0x332b1c }), n), M = new THREE.Matrix4(); for (let i = 0; i < n; i++) { M.setPosition(.4 + (i % 7) * .27, 1.0 + Math.floor(i / 49) * .25 + 0, -.8 + (Math.floor(i / 7) % 7) * .27 * 0.55 - 0); cubes.setMatrixAt(i, M); } b.add(cubes); b.scale.setScalar(1.15); scene.add(b); boats.push({ b, curve: legs[0], speed: fresh ? .028 : 0, live: fresh, label: fmt(H_.library) + " reels → " + fmt(H_.adopt) + " adopted (one cube each)", t: .1 }); }
  // leg 2: Brain Box -> Raphael: no flow counter, so a ghost boat, moored
  { const b = boat(0x556070, true); scene.add(b); boats.push({ b, curve: legs[1], speed: 0, live: false, label: "no flow counter yet", t: .5 }); }
  // leg 3: Raphael -> Reels: a flag per tried idea, green worked, red failed
  { const b = boat(0x7a3f2a, false); for (let i = 0; i < (A_.worked || 0) + (A_.failed || 0); i++) { const ok = i < (A_.worked || 0), f = new THREE.Mesh(new THREE.BoxGeometry(.28, .2, .02), new THREE.MeshBasicMaterial({ color: new THREE.Color(ok ? "#5fe0a8" : "#ff6a6a").multiplyScalar(2) })), pole = new THREE.Mesh(new THREE.CylinderGeometry(.015, .015, .7, 4), new THREE.MeshStandardMaterial({ color: 0xcccccc })); const x = .5 + (i % 7) * .3, z = -.45 + Math.floor(i / 7) * .45; pole.position.set(x, 1.0, z); f.position.set(x + .15, 1.25, z); b.add(pole, f); } b.scale.setScalar(1.15); scene.add(b); boats.push({ b, curve: legs[2], speed: fresh ? .026 : 0, live: fresh, label: (A_.worked || 0) + " worked, " + (A_.failed || 0) + " failed (one flag each)", t: .6 }); }
  // loop 2: moored, unlit dinghies, not built
  [["trading", "portfolio"], ["portfolio", "dividend"], ["dividend", "trading"]].forEach(([a, c], i) => { const A0 = dock(a, i * 2.1 + .4, 2.2), B0 = dock(c, i * 2.1 + 2.6, 2.2), cv = leg(A0, B0, -4), b = boat(0x3b4350, true); b.scale.setScalar(.8); scene.add(b); boats.push({ b, curve: cv, speed: 0, live: false, label: "not built", t: .5, dim: true }); });

  /* ---------- labels ---------- */
  const lblLayer = stage.querySelector(".sea-labels"), lbls = [];
  function addLabel(cls, html, getPos, o) { const el = document.createElement("div"); el.className = "sl " + cls; el.innerHTML = html; if (o && o.k) { el.dataset.k = o.k; el.onclick = () => flyTo(o.k, true); } lblLayer.appendChild(el); lbls.push({ el, getPos, o: o || {} }); }
  const FACT = {
    reels: () => fmt(H_.library) + " reels · " + islands.reels.crates + " crates", brainbox: () => { const n = k => (api.checksOf(DEPTS.brainbox).find(c => c.id === k) || {}).value; return n("notes_school") + " school · " + n("notes_life") + " life · " + n("notes_work") + " work notes"; }, raphael: () => (A_.worked || 0) + " worked · lessons " + dur((api.checksOf(DEPTS.raphael).find(c => c.id === "lessons_age") || {}).value) + " old",
    trading: () => fmt(tradeTrials) + " trials · research only", portfolio: () => "waiting on Bamboo API", dividend: () => "nothing built", job: () => "not watched", phd: () => "not watched",
  };
  Object.keys(SPEC).filter(k => k !== "overseer").forEach(k => { const o = islands[k], d = DEPTS[k]; addLabel("isl" + (d.dim ? " dim" : ""), '<b>' + esc(d.name) + "</b><i>" + esc(FACT[k]()) + "</i>", () => o.top.clone().add(new THREE.Vector3(0, 3.5, 0)), { k }); });
  addLabel("isl ov", "<b>Overseer</b><i>the lighthouse: " + (stateOf("overseer").ok) + " of " + stateOf("overseer").cs.length + " checks passing</i>", () => new THREE.Vector3(0, 22, 0), { k: "overseer" });
  GROUPS.forEach(g => addLabel("grp g" + g.id, "<span>GROUP " + g.id + "</span>" + esc(g.name) + "<em>" + esc(g.sub.split(" · ")[1] || "") + "</em>", () => new THREE.Vector3(groupCenters[g.id].x, 1, groupCenters[g.id].z + groupCenters[g.id].r + 1.5)));
  boats.forEach(bt => addLabel("boat" + (bt.dim ? " dim" : "") + (bt.live ? " live" : ""), esc(bt.label), () => bt.b.position.clone().add(new THREE.Vector3(0, 3.6, 0))));

  /* ---------- interaction ---------- */
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(9, 9); mouse.px = 0; mouse.py = 0; let hoverKey = null, hoverCot = null, fly = null, userActive = 0;
  const tip = stage.querySelector(".sea-tip");
  renderer.domElement.addEventListener("pointermove", e => { const r = renderer.domElement.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); mouse.px = e.clientX - r.left; mouse.py = e.clientY - r.top; });
  renderer.domElement.addEventListener("pointerleave", () => { mouse.set(9, 9); });
  let downAt = null; renderer.domElement.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; userActive = performance.now(); controls.autoRotate = false; });
  renderer.domElement.addEventListener("pointerup", e => { if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5 && hoverKey) flyTo(hoverKey, true, hoverCot && hoverCot.userData.cid); downAt = null; });
  function flyTo(k, open, cid) {
    const o = islands[k]; if (!o) return; const R = o.sp.R, target = new THREE.Vector3(o.sp.x, k === "overseer" ? 10 : 2, o.sp.z), dir = new THREE.Vector3(o.sp.x, 0, o.sp.z).normalize(); if (dir.lengthSq() < .01) dir.set(0, 0, 1);
    const cp = target.clone().add(new THREE.Vector3(0, R * 1.35 + 9, 0)).add(new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar(R * .3)).add(dir.clone().multiplyScalar(R * 2.4 + 12));
    startFly(cp, target, 1.5, () => { if (open && onPick) onPick(k, cid); });
  }
  function startFly(p, t, secs, done) { fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: p, t1: t, s: performance.now(), d: secs * 1000, done }; controls.enabled = false; controls.autoRotate = false; }
  function home() { startFly(HOME.p.clone(), HOME.t.clone(), 1.6); }
  document.addEventListener("scene-closed", () => { if (!tour.on) home(); });

  /* guided tour */
  const tour = { on: false, i: 0 };
  const steps = () => [
    { k: "overseer", title: "The lighthouse is the Overseer", text: "It looks at everything every 30 minutes. Its beam colour is the overall state: " + (D.open.length ? D.open.length + " thing needs you." : "nothing needs you.") },
    { k: "reels", title: "Group 1 · Reels", text: "One cottage per check; a lit window passes. Each crate is ten reels: " + fmt(H_.library) + " reels, " + islands.reels.crates + " crates." },
    { k: "brainbox", title: "Brain Box", text: "Fiyin's notes and the Jarvis city, served from the M3. Cottages are its checks; click Open to visit it." },
    { k: "raphael", title: "Raphael", text: "The flag boat brings back one flag per idea tried: " + (A_.worked || 0) + " green worked, " + (A_.failed || 0) + " red failed." },
    { k: "trading", title: "Group 2 · Money", text: "Trading is a research programme, no live trading: one barrel per ten registered trials, " + fmt(tradeTrials) + " trials so far. Portfolio waits on the Bamboo API; Dividend is not built." },
    { k: "job", title: "Group 3 · Career", text: "Job and PhD are on the whiteboard but not watched yet, so they sit dark in the mist." },
  ];
  const nar = stage.querySelector(".sea-nar");
  function showStep() { const s = steps()[tour.i]; nar.innerHTML = '<div class="nk">TOUR ' + (tour.i + 1) + " / " + steps().length + "</div><h3>" + esc(s.title) + "</h3><p>" + esc(s.text) + '</p><div class="nb"><button data-a="prev">← Back</button><button data-a="next">' + (tour.i === steps().length - 1 ? "Finish" : "Next →") + '</button><button data-a="open">Open details</button><button data-a="x">Exit tour</button></div>'; nar.classList.add("on"); flyTo(s.k, false); }
  nar.onclick = e => { const a = e.target.dataset && e.target.dataset.a; if (!a) return; const n = steps().length; if (a === "next") { if (tour.i >= n - 1) { endTour(); } else { tour.i++; showStep(); } } else if (a === "prev") { tour.i = Math.max(0, tour.i - 1); showStep(); } else if (a === "x") endTour(); else if (a === "open") { const k = steps()[tour.i].k; onPick && onPick(k); } };
  function endTour() { tour.on = false; nar.classList.remove("on"); home(); }
  stage.querySelector("[data-act=tour]").onclick = () => { tour.on = true; tour.i = 0; showStep(); };
  stage.querySelector("[data-act=home]").onclick = () => { tour.on = false; nar.classList.remove("on"); home(); };
  stage.querySelector("[data-act=legend]").onclick = () => stage.querySelector(".sea-legend").classList.toggle("on");

  /* ---------- watching: the scan and the live HUD ---------- */
  const ringMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false, fog: false });
  function scan() { scanT = 3.2; Object.values(islands).forEach((o, i) => { setTimeout(() => { const col = o.k === "overseer" ? beamCol : new THREE.Color(o.s === "none" ? "#64748b" : COLS[o.s]); const r = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 64), ringMat(col)); r.rotation.x = -Math.PI / 2; r.position.set(o.sp.x, .15, o.sp.z); r.userData = { t: 0, R: o.sp.R * 2.6 + 6 }; scene.add(r); ripples.push(r); }, i * 230); }); }
  const hud = stage.querySelector(".sea-watch"), m3src = D.sources.find(s => s.id === "m3") || {}; let lastLook = D.generated - (m3src.age_min || 0) * 60, looksToday = (D.series.uptime[D.series.uptime.length - 1] || {}).runs || 0;
  const RING = 2 * Math.PI * 21; function ringSvg(frac, col) { return '<svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="21" fill="none" stroke="#ffffff18" stroke-width="3"/><circle cx="25" cy="25" r="21" fill="none" stroke="' + col + '" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + RING.toFixed(1) + '" stroke-dashoffset="' + (RING * (1 - clamp(frac, 0, 1))).toFixed(1) + '" transform="rotate(-90 25 25)"/></svg>'; }
  function drawHud() { const now = Date.now() / 1000, ago = (now - lastLook) / 60, left = 30 - ago; hud.innerHTML = '<div class="wh"><i class="eye"></i>WATCHING</div><div class="wr">' + ringSvg(ago / 30, "#5eead4") + '<span><b>' + (ago < 1 ? "just now" : dur(Math.round(ago)) + " ago") + '</b>last look</span></div><div class="wr">' + ringSvg(left > 0 ? 1 - left / 30 : 1, left > 0 ? "#c4a35a" : "#d4707f") + '<span><b>' + (left > 0 ? "in " + dur(Math.round(left)) : "due now") + '</b>next look</span></div><div class="wr">' + ringSvg(looksToday / 48, "#8b7ec8") + '<span><b>' + looksToday + '</b>looks today</span></div><button data-act="look">Look now</button>'; }
  setInterval(drawHud, 5000); drawHud();
  async function lookNow() { scan(); try { const r = await fetch("data.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) { const nd = await r.json(); const m = (nd.sources.find(s => s.id === "m3") || {}); lastLook = nd.generated - (m.age_min || 0) * 60; looksToday = (nd.series.uptime[nd.series.uptime.length - 1] || {}).runs || looksToday; drawHud(); } } catch (e) { } }
  hud.addEventListener("click", e => { if (e.target.dataset && e.target.dataset.act === "look") lookNow(); });
  setInterval(lookNow, 90000); setTimeout(scan, 2500);

  /* ---------- loop ---------- */
  let homed = false;
  function resize() { const w = W0(), h = H0(), asp = w / h, k = asp < 1 ? 1 + (1 - asp) * 1.9 : 1; HOME.p.set(6, 58 * k, 116 * k); if (!homed) { camera.position.copy(HOME.p); homed = true; } renderer.setSize(w, h); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(stage); resize();
  const v3 = new THREE.Vector3(); let last = performance.now(), T = 0, beamAng = 0, scanT = 0; const ripples = [];
  function frame(now) {
    requestAnimationFrame(frame); if (document.hidden) return; const dt = Math.min(.05, (now - last) / 1000); last = now; T += reduce ? 0 : dt; oceanMat.uniforms.uTime.value = T;
    if (fly) { const k = clamp((now - fly.s) / fly.d, 0, 1), e = ease(k); camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e); if (k >= 1) { const d = fly.done; fly = null; controls.enabled = true; if (d) d(); } }
    controls.update();
    if (!reduce && !fly && !tour.on && !controls.autoRotate && performance.now() - userActive > 14000 && !document.getElementById("scene").classList.contains("on")) controls.autoRotate = true;
    foamMats.forEach(m => m.uniforms.uT.value = T); scanT = Math.max(0, scanT - dt); beamAng += (reduce ? 0 : dt * (.42 + (scanT > 0 ? 5.5 * Math.min(1, scanT) : 0))); beamPivot.rotation.y = beamAng; stars.rotation.y = T * .002; stars.material.opacity = .65 + .15 * Math.sin(T * 1.7);
    // beam boosts the windows of whichever island it is passing
    const bd = new THREE.Vector3(Math.cos(-beamAng), 0, Math.sin(-beamAng));
    Object.values(islands).forEach(o => { if (o.k === "overseer") return; const to = new THREE.Vector3(o.sp.x, 0, o.sp.z).normalize(), dot = Math.max(bd.dot(to), bd.clone().negate().dot(to)), boost = Math.max(Math.pow(Math.max(0, dot), 40), scanT > 0 ? .5 + .5 * Math.sin(T * 14 + o.sp.x) : 0); o.boost = lerp(o.boost || 0, boost, .25); Object.values(o.winMats).forEach(w => { w.m.color.copy(w.base).multiplyScalar(1 + o.boost * 1.6); }); o.flares.forEach(f => f.material.opacity = .5 + o.boost * .5); o.halo.material.opacity = (o.s === "none" ? .15 : .75) + o.boost * .25; });
    // boats
    boats.forEach((bt, i) => { if (bt.live && !reduce) bt.t = (bt.t + bt.speed * dt * 4) % 1; const t = bt.t, p = bt.curve.getPointAt(t), q = bt.curve.getPointAt(Math.min(.999, t + .01)); bt.b.position.set(p.x, Math.sin(T * 1.3 + i) * .12 + .05, p.z); bt.b.rotation.y = -Math.atan2(q.z - p.z, q.x - p.x); bt.b.rotation.z = Math.sin(T * 1.1 + i * 2) * .04; const edge = Math.min(t, 1 - t) * 8; bt.b.scale.setScalar(clamp(edge, 0, 1) * (bt.dim ? 1.4 : 2.0) + .001); if (!bt.live && !bt.dim) bt.b.scale.setScalar(1.7); });
    for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i], u = r.userData; u.t += dt / 2.2; const k = Math.min(1, u.t); r.scale.setScalar(1 + k * u.R); r.material.opacity = .8 * (1 - k); if (k >= 1) { scene.remove(r); ripples.splice(i, 1); } }
    fogSprites.forEach(s => { const u = s.userData; s.position.x = u.b.x + Math.sin(T * .12 + u.p) * 2.2; s.position.y = u.b.y + Math.sin(T * .2 + u.p) * .5; });
    // hover
    ray.setFromCamera(mouse, camera); const near = camera.position.distanceTo(controls.target) < 72, cHit = mouse.x > 5 || !near || fly ? [] : ray.intersectObjects(cottageHits, false), hit = mouse.x > 5 || fly ? [] : ray.intersectObjects(pick, false);
    const hc = cHit.length ? cHit[0].object : null, hk = hc ? hc.userData.k : (hit.length ? hit[0].object.userData.key : null);
    if (hc !== hoverCot) { if (hoverCot) hoverCot.parent.scale.multiplyScalar(1 / 1.18); hoverCot = hc; if (hc) hc.parent.scale.multiplyScalar(1.18); }
    if (hk !== hoverKey) { hoverKey = hk; renderer.domElement.style.cursor = hk ? "pointer" : "grab"; }
    if (hoverCot) { const u = hoverCot.userData; tip.innerHTML = "<b>" + esc(DEPTS[u.k].name) + " · one check</b>" + esc(u.label) + "<span>" + ({ ok: "passing", warn: "goal missed or watching", bad: "needs you", none: "not measured" })[u.st] + " · " + esc(u.v) + " · click for its history</span>"; tip.style.opacity = 1; tip.style.transform = "translate(" + (mouse.px + 16) + "px," + (mouse.py + 16) + "px)"; }
    else if (hoverKey) { const d = DEPTS[hoverKey], si = stateOf(hoverKey); tip.innerHTML = "<b>" + esc(d.name) + "</b>" + (si.cs.length ? si.ok + " of " + si.cs.length + " checks passing" : "nothing measured here") + "<span>click to fly in</span>"; tip.style.opacity = 1; tip.style.transform = "translate(" + (mouse.px + 16) + "px," + (mouse.py + 16) + "px)"; } else tip.style.opacity = 0;
    // labels
    const w = W0(), h = H0(); lbls.forEach(l => { const p = l.getPos(); v3.copy(p).project(camera); const vis = v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15; const dist = camera.position.distanceTo(p); let op = vis ? 1 : 0; if (l.el.classList.contains("boat")) op *= dist < 150 ? 1 : 0; if (l.el.classList.contains("isl") && dist > 150) op *= .0; if (l.o.k === hoverKey) l.el.classList.add("hov"); else l.el.classList.remove("hov"); l.el.style.opacity = op; l.el.style.transform = "translate(" + ((v3.x * .5 + .5) * w) + "px," + ((-v3.y * .5 + .5) * h) + "px) translate(-50%,-100%)"; });
    composer.render();
  }
  requestAnimationFrame(frame);
  return { flyTo, home, startTour: () => stage.querySelector("[data-act=tour]").click() };
}
