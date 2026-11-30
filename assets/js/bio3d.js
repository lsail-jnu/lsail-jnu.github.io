/* ==========================================================
   LSAIL — glassy 3D biology objects (DNA double helix, molecule)
   Renders into any element with  data-bio3d="dna" | "molecule".
   Uses three.js from a CDN; falls back to a 2D canvas drawing
   if WebGL or the CDN is unavailable.
   ========================================================== */

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const hosts = Array.from(document.querySelectorAll('[data-bio3d]'))
  .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Pearl-white glass with a faint sage tint (quiet, low-colour)
const PALETTE = {
  lime: '#f4f7f5',        // strand A top  — near white
  limeSoft: '#ffffff',    // pure white rungs
  mint: '#dfe8e2',        // strand B top  — pale grey-green
  emerald: '#a9c2b3',     // soft sage
  emeraldDeep: '#c6d6cc', // strand A bottom
  teal: '#7e9e8c',        // one deeper sage for contrast
};

if (hosts.length) boot();

async function boot() {
  let THREE;
  try {
    THREE = await import(THREE_URL);
  } catch (err) {
    hosts.forEach(drawFallback);
    return;
  }

  const scenes = [];
  for (const host of hosts) {
    try {
      scenes.push(createScene(THREE, host));
    } catch (err) {
      drawFallback(host);
    }
  }
  if (!scenes.length) return;

  // Pause rendering for off-screen canvases
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const s = scenes.find((x) => x.host === e.target);
        if (s) s.visible = e.isIntersecting;
      });
    }, { rootMargin: '120px' });
    scenes.forEach((s) => io.observe(s.host));
  }

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = now / 1000;
    for (const s of scenes) {
      if (!s.visible) continue;
      s.object.update(t, dt);
      s.renderer.render(s.scene, s.camera);
      if (!s.ready) {
        s.ready = true;
        s.host.classList.add('is-ready');
      }
    }
    if (!reduceMotion) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (reduceMotion) {
    // Static render; re-render on resize only
    window.addEventListener('resize', () => scenes.forEach((s) => s.renderer.render(s.scene, s.camera)));
  }
}

/* ---------------- Scene ---------------- */
function createScene(THREE, host) {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.environment = makeEnvironment(THREE, renderer);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8e9692, 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(4, 6, 8);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xeef3f0, 0.8);
  rim.position.set(-6, -2, -5);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  const kind = host.dataset.bio3d;
  const object = kind === 'molecule'
    ? buildMolecule(THREE)
    : buildDNA(THREE, { digital: kind === 'dna-ai' });
  scene.add(object.root);

  // Fit object to the canvas
  const box = new THREE.Box3().setFromObject(object.root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  object.root.position.sub(center);
  object.base = object.root.position.clone();

  const fit = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const vf = THREE.MathUtils.degToRad(camera.fov);
    const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    const pad = object.pad || 1.12;
    const dv = (size.y / 2) / Math.tan(vf / 2);
    const dh = (Math.max(size.x, size.z) / 2) / Math.tan(hf / 2);
    camera.position.set(0, 0, Math.max(dv, dh) * pad + Math.max(size.x, size.z) / 2);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };
  fit();
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(host);
  else window.addEventListener('resize', fit);

  return { host, renderer, scene, camera, object, visible: true, ready: false };
}

/* Soft studio environment for glossy reflections (no external HDR needed) */
function makeEnvironment(THREE, renderer) {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(12, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x5f6763, side: THREE.BackSide })
  );
  env.add(room);
  const panel = (w, h, color, intensity, pos, rot) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    env.add(m);
  };
  panel(8, 3, 0xffffff, 4.5, [0, 5.5, 0], [Math.PI / 2, 0, 0]);      // top softbox
  panel(2.5, 6, 0xffffff, 3, [-5.8, 0.5, 1], [0, Math.PI / 2, 0]);    // left strip
  panel(2.5, 5, 0xf1f6f3, 2, [5.8, -0.5, -1], [0, -Math.PI / 2, 0]);  // right strip
  panel(5, 2.5, 0xdfe9e3, 1.2, [0, -1.5, -5.8], [0, 0, 0]);           // back, faint sage
  panel(4, 2, 0xffffff, 1.6, [0, 0, 5.8], [0, Math.PI, 0]);           // front fill

  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  return tex;
}

function glass(THREE, opts) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: 0xffffff,
    roughness: 0.16,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    iridescence: 0.22,
    iridescenceIOR: 1.3,
    sheen: 0.25,
    sheenRoughness: 0.4,
    sheenColor: new THREE.Color('#ffffff'),
    envMapIntensity: 1.15,
  }, opts));
}

/* Gradient vertex colors by height */
function paintByHeight(THREE, geo, c0, c1, height) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color(c0);
  const b = new THREE.Color(c1);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp(pos.getY(i) / height + 0.5, 0, 1);
    c.copy(a).lerp(b, t * t * (3 - 2 * t));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function rodBetween(THREE, a, b, radius, material, geoCache) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = geoCache || new THREE.CylinderGeometry(radius, radius, 1, 18, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.set(1, len, 1);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/* Small deterministic random generator so the network looks the same on every visit */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- DNA double helix ----------------
   opts.digital = true → the upper half dissolves into a neural-network
   style graph (nodes + connections + travelling signals):
   "life science, computed".                                         */
function buildDNA(THREE, opts = {}) {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);

  const digital = !!opts.digital;
  const split = digital ? 0.5 : 1;  // how much of the helix stays solid glass

  const H = 6.4;          // helix height
  const R = 1.15;         // helix radius
  const turns = 1.55;
  const phase = Math.PI * 0.78; // offset of 2nd strand → major/minor grooves
  const tubeR = 0.19;

  const pointAt = (t, ph) => {
    const a = t * turns * Math.PI * 2 + ph;
    return new THREE.Vector3(Math.cos(a) * R, (t - 0.5) * H, Math.sin(a) * R);
  };
  const curve = (ph) => {
    const pts = [];
    const n = Math.round(260 * split);
    for (let i = 0; i <= n; i++) pts.push(pointAt((i / n) * split, ph));
    return new THREE.CatmullRomCurve3(pts);
  };

  const strand = (ph, c0, c1) => {
    const geo = new THREE.TubeGeometry(curve(ph), Math.round(420 * split), tubeR, 28, false);
    paintByHeight(THREE, geo, c0, c1, H);
    spin.add(new THREE.Mesh(geo, glass(THREE, { vertexColors: true })));
    const capGeo = new THREE.SphereGeometry(tubeR, 28, 18);
    [[0, c0], [split, c1]].forEach(([t, c]) => {
      const cap = new THREE.Mesh(capGeo, glass(THREE, { color: c }));
      cap.position.copy(pointAt(t, ph));
      spin.add(cap);
    });
  };
  strand(0, PALETTE.emeraldDeep, PALETTE.lime);
  strand(phase, PALETTE.teal, PALETTE.mint);

  // Base pairs (A–T, G–C …) as two-tone rungs
  const pairColors = [
    [PALETTE.limeSoft, PALETTE.emerald],
    [PALETTE.mint, PALETTE.teal],
    [PALETTE.lime, PALETTE.emeraldDeep],
    [PALETTE.teal, PALETTE.limeSoft],
  ];
  const mats = {};
  const mat = (hex) => (mats[hex] = mats[hex] || glass(THREE, { color: hex, iridescence: 0.3 }));
  const rodGeo = new THREE.CylinderGeometry(0.075, 0.075, 1, 18, 1);
  const beadGeo = new THREE.SphereGeometry(0.11, 20, 14);
  const count = 19;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count;
    if (t > split - 0.02) break;
    const a = pointAt(t, 0);
    const b = pointAt(t, phase);
    const mid = a.clone().lerp(b, 0.5);
    const [ca, cb] = pairColors[k % pairColors.length];
    const gapA = mid.clone().lerp(a, 0.05);
    const gapB = mid.clone().lerp(b, 0.05);
    spin.add(rodBetween(THREE, a, gapA, 0.075, mat(ca), rodGeo));
    spin.add(rodBetween(THREE, b, gapB, 0.075, mat(cb), rodGeo));
    const beadA = new THREE.Mesh(beadGeo, mat(ca));
    beadA.position.copy(gapA);
    const beadB = new THREE.Mesh(beadGeo, mat(cb));
    beadB.position.copy(gapB);
    spin.add(beadA, beadB);
  }

  const net = digital ? buildNetwork(THREE, spin, { pointAt, split, phase, H, R, tubeR }) : null;

  root.rotation.set(0.22, 0, -0.38);

  return {
    root,
    pad: digital ? 1.02 : 1.06,
    update(t, dt) {
      spin.rotation.y += dt * 0.42;
      if (this.base) root.position.y = this.base.y + Math.sin(t * 0.9) * 0.07;
      if (net) net.update(t, dt);
    },
  };
}

/* The "computational" half: helix → nodes & connections → floating network */
function buildNetwork(THREE, parent, { pointAt, split, phase, H, R, tubeR }) {
  const rand = seeded(11);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const nodeGeo = new THREE.SphereGeometry(1, 18, 12);
  const edgeGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
  const inkMat = new THREE.MeshStandardMaterial({ color: '#4d5853', roughness: 0.35, metalness: 0.1 });
  const accentMat = new THREE.MeshStandardMaterial({ color: '#2f6a4f', roughness: 0.3, emissive: '#2f6a4f', emissiveIntensity: 0.3 });
  const sageMat = glass(THREE, { color: '#b9cdc1' });
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#8f9993', transparent: true, opacity: 0.55 });
  const pulseMat = new THREE.MeshBasicMaterial({ color: '#3d8a64' });

  const nodes = [];
  const addNode = (p, r, mat) => {
    let mesh = null;
    if (mat) {
      mesh = new THREE.Mesh(nodeGeo, mat);
      mesh.position.copy(p);
      mesh.scale.setScalar(r);
      parent.add(mesh);
    }
    nodes.push({ p, r, mesh, ph: rand() * Math.PI * 2 });
    return nodes.length - 1;
  };
  const edges = [];
  const seen = new Set();
  const addEdge = (i, j, w) => {
    const key = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (i === j || seen.has(key)) return;
    seen.add(key);
    const e = rodBetween(THREE, nodes[i].p, nodes[j].p, 1, edgeMat, edgeGeo);
    e.scale.x = w;
    e.scale.z = w;
    parent.add(e);
    edges.push([i, j]);
  };

  // 1) Each strand continues as a chain of nodes that gradually scatters
  const steps = 20;
  const chains = [0, phase].map((ph) => {
    const list = [addNode(pointAt(split, ph), tubeR, null)]; // joins the glass tube's end cap
    for (let i = 1; i <= steps; i++) {
      const s = i / steps;
      const t = split + s * (1 - split);
      const p = pointAt(t, ph);
      const j = Math.pow(s, 1.5) * 0.6;
      p.x += (rand() - 0.5) * 2 * j;
      p.y += (rand() - 0.5) * j;
      p.z += (rand() - 0.5) * 2 * j;
      const mat = i % 7 === 3 ? accentMat : i % 3 === 0 ? sageMat : inkMat;
      list.push(addNode(p, 0.12 - 0.065 * s, mat));
    }
    return list;
  });
  chains.forEach((list) => list.forEach((n, i) => { if (i) addEdge(list[i - 1], n, 0.014); }));
  for (let i = 2; i <= steps; i += 2) addEdge(chains[0][i], chains[1][i], 0.01); // base-pair links

  // 2) Floating nodes around the upper helix, wired to their nearest neighbours
  const yLo = pointAt(split, 0).y + 0.2;
  const yHi = H / 2 + 0.7;
  const floating = [];
  for (let k = 0; k < 20; k++) {
    const ang = rand() * Math.PI * 2;
    const rad = R * (0.8 + rand() * 1.2);
    const y = yLo + rand() * (yHi - yLo);
    floating.push(addNode(V(Math.cos(ang) * rad, y, Math.sin(ang) * rad), 0.04 + rand() * 0.04, k % 6 === 0 ? accentMat : inkMat));
  }
  floating.forEach((i) => {
    nodes
      .map((n, j) => [j, n.p.distanceTo(nodes[i].p)])
      .filter(([j]) => j !== i)
      .sort((a, b) => a[1] - b[1])
      .slice(0, 2)
      .forEach(([j]) => addEdge(i, j, 0.008));
  });

  // 3) Small signals travelling along the connections
  const pulses = Array.from({ length: 6 }, () => {
    const m = new THREE.Mesh(nodeGeo, pulseMat);
    m.scale.setScalar(0.045);
    parent.add(m);
    return { m, e: edges[Math.floor(rand() * edges.length)], t: rand() };
  });
  const tmp = new THREE.Vector3();

  return {
    update(t, dt) {
      floating.forEach((i) => {
        const n = nodes[i];
        n.mesh.scale.setScalar(n.r * (1 + 0.18 * Math.sin(t * 2 + n.ph)));
      });
      pulses.forEach((p) => {
        p.t += dt * 0.7;
        if (p.t >= 1) {
          p.t = 0;
          p.e = edges[Math.floor(Math.random() * edges.length)];
        }
        tmp.copy(nodes[p.e[0]].p).lerp(nodes[p.e[1]].p, p.t);
        p.m.position.copy(tmp);
      });
    },
  };
}

/* ---------------- Small drug-like molecule (ball & stick) ---------------- */
function buildMolecule(THREE) {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    ring.push(V(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0));
  }
  const atoms = ring.map((p) => ({ p, r: 0.3, c: PALETTE.emerald }));
  const bonds = [];
  for (let i = 0; i < 6; i++) bonds.push([i, (i + 1) % 6, i % 2 === 0]);

  const out = (i, len) => atoms[i].p.clone().multiplyScalar((1.05 + len) / 1.05);
  const add = (p, r, c, from, dbl) => {
    atoms.push({ p, r, c });
    bonds.push([from, atoms.length - 1, !!dbl]);
    return atoms.length - 1;
  };
  const s1 = add(out(0, 1.0), 0.36, PALETTE.lime, 0);
  add(atoms[s1].p.clone().add(V(0.95, -0.45, 0.35)), 0.26, PALETTE.mint, s1, true);
  add(atoms[s1].p.clone().add(V(0.15, 1.0, -0.35)), 0.26, PALETTE.limeSoft, s1);
  const s2 = add(out(3, 0.98), 0.34, PALETTE.teal, 3);
  add(atoms[s2].p.clone().add(V(-0.75, -0.7, -0.35)), 0.24, PALETTE.lime, s2);
  add(out(4, 0.85), 0.22, PALETTE.mint, 4);
  add(out(2, 0.85), 0.22, PALETTE.limeSoft, 2);

  const sphere = new THREE.SphereGeometry(1, 36, 24);
  atoms.forEach(({ p, r, c }) => {
    const m = new THREE.Mesh(sphere, glass(THREE, { color: c }));
    m.position.copy(p);
    m.scale.setScalar(r);
    spin.add(m);
  });

  const bondMat = glass(THREE, { color: PALETTE.mint, iridescence: 0.25 });
  const rodGeo = new THREE.CylinderGeometry(0.085, 0.085, 1, 16, 1);
  const thinGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 14, 1);
  const centroid = V(0, 0, 0);
  bonds.forEach(([i, j, dbl]) => {
    const a = atoms[i].p;
    const b = atoms[j].p;
    spin.add(rodBetween(THREE, a, b, 0.085, bondMat, rodGeo));
    if (dbl) {
      // second, thinner bond line offset toward the ring centre / sideways
      const mid = a.clone().lerp(b, 0.5);
      let off = centroid.clone().sub(mid);
      if (off.length() < 0.01 || i >= 6 || j >= 6) off = V(0, 0, 1);
      off.normalize().multiplyScalar(0.2);
      const a2 = a.clone().lerp(b, 0.2).add(off);
      const b2 = a.clone().lerp(b, 0.8).add(off);
      spin.add(rodBetween(THREE, a2, b2, 0.06, bondMat, thinGeo));
    }
  });

  root.rotation.set(0.5, -0.3, 0.2);

  return {
    root,
    pad: 1.0,
    update(t, dt) {
      spin.rotation.y += dt * 0.5;
      spin.rotation.x = Math.sin(t * 0.45) * 0.35;
      if (this.base) root.position.y = this.base.y + Math.sin(t * 1.1 + 1) * 0.08;
    },
  };
}

/* ---------------- 2D fallback ---------------- */
function drawFallback(host) {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const w = host.clientWidth || 200;
  const h = host.clientHeight || 300;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);

  const cx = w / 2;
  const amp = Math.min(w, h) * 0.22;
  const top = h * 0.08;
  const bot = h * 0.92;
  const turns = 1.6;
  const phase = Math.PI * 0.78;
  const xAt = (y, ph) => cx + amp * Math.sin(((y - top) / (bot - top)) * turns * Math.PI * 2 + ph);

  const grad = g.createLinearGradient(0, top, 0, bot);
  grad.addColorStop(0, PALETTE.lime);
  grad.addColorStop(1, PALETTE.emeraldDeep);
  const grad2 = g.createLinearGradient(0, top, 0, bot);
  grad2.addColorStop(0, PALETTE.mint);
  grad2.addColorStop(1, PALETTE.teal);

  g.lineCap = 'round';
  g.lineWidth = 3;
  for (let k = 0; k < 18; k++) {
    const y = top + ((k + 0.5) / 18) * (bot - top);
    g.strokeStyle = k % 2 ? 'rgba(159,243,196,0.7)' : 'rgba(220,251,116,0.7)';
    g.beginPath();
    g.moveTo(xAt(y, 0), y);
    g.lineTo(xAt(y, phase), y);
    g.stroke();
  }
  [[0, grad], [phase, grad2]].forEach(([ph, style]) => {
    g.strokeStyle = style;
    g.lineWidth = 9;
    g.beginPath();
    for (let y = top; y <= bot; y += 2) {
      const x = xAt(y, ph);
      if (y === top) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  });
  host.classList.add('is-ready', 'is-fallback');
}
