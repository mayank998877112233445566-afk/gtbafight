/* =====================================================================
   GTBA FIGHT – game.js
   3D fighting game built with Three.js (r128, loaded in game.html)
   Features: 4 fighters · 2 3D arenas · punch / kick / block · CPU opponent
             health bars · keyboard + touch controls · synthesized sounds
   ===================================================================== */
(() => {
  'use strict';

  /* ------------------------------------------------------------------
     SETTINGS – easy things to tweak
  ------------------------------------------------------------------ */
  const ROUND_TIME = 60;        // seconds per round
  const ROUNDS_TO_WIN = 2;      // best of 3
  const ARENA_HALF = 6.2;       // how far fighters can walk from center

  // Set to true once you add real sound files to assets/sounds/
  // (punch.mp3, kick.mp3, block.mp3, whoosh.mp3, jump.mp3, ko.mp3, bell.mp3, win.mp3).
  // When false, sounds are generated in the browser – no files needed.
  const USE_SOUND_FILES = false;
  const SOUND_DIR = 'assets/sounds/';

  const FIGHTERS = [
    { id: 'blaze', name: 'BLAZE', desc: 'Balanced all-rounder', color: 0xd32f2f, accent: 0xffc107, skin: 0xf1c27d, speed: 4.4, power: 1.0,  hp: 100, scale: 1.0,  jump: 8.5 },
    { id: 'titan', name: 'TITAN', desc: 'Slow, hits very hard',  color: 0x1565c0, accent: 0xeeeeee, skin: 0x8d5524, speed: 3.3, power: 1.35, hp: 120, scale: 1.18, jump: 7.5 },
    { id: 'viper', name: 'VIPER', desc: 'Fast and fragile',      color: 0x2e7d32, accent: 0xb2ff59, skin: 0xe0ac69, speed: 5.4, power: 0.85, hp: 90,  scale: 0.96, jump: 9.5 },
    { id: 'nova',  name: 'NOVA',  desc: 'Quick and agile',       color: 0x7b1fa2, accent: 0xff80ab, skin: 0xc68642, speed: 4.8, power: 1.0,  hp: 95,  scale: 1.0,  jump: 9.0 }
  ];

  const ARENAS = [
    { id: 'neon',   name: 'Neon Ring',   bg: 0x06061a, ground: 0x0b0b22, apron: 0x15153a, floor: '#17174a', line: '#2dd4ff', planks: false, rope: 0xff2d75, post: 0x2a2a5a, l1: 0xff2d75, l2: 0x2dd4ff, crowd: [0x3949ab, 0x8e24aa, 0x00acc1, 0xd81b60, 0x5e35b1], banner: '#ff2d75' },
    { id: 'sunset', name: 'Sunset Dojo', bg: 0x2a1226, ground: 0x2d1a14, apron: 0x5a3a24, floor: '#9a6a3c', line: '#fff3c4', planks: true,  rope: 0xffd54f, post: 0x4e342e, l1: 0xff7043, l2: 0xffca28, crowd: [0xbf360c, 0xff8f00, 0x6d4c41, 0xf4511e, 0xffb300], banner: '#ffca28' }
  ];

  const DIFFS = {
    easy:   { react: 0.60, block: 0.20, aggr: 0.35 },
    normal: { react: 0.34, block: 0.50, aggr: 0.55 },
    hard:   { react: 0.16, block: 0.80, aggr: 0.75 }
  };

  const MOVES = {
    punch: { name: 'punch', dur: 0.36, a0: 0.30, a1: 0.62, dmg: 8,  range: 1.9, stun: 0.28, sfx: 'punch' },
    kick:  { name: 'kick',  dur: 0.56, a0: 0.38, a1: 0.64, dmg: 13, range: 2.5, stun: 0.40, sfx: 'kick' }
  };

  /* ------------------------------------------------------------------
     HELPERS
  ------------------------------------------------------------------ */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const NOCTRL = Object.freeze({ move: 0, block: false, jump: false, punch: false, kick: false });

  /* ------------------------------------------------------------------
     SOUND  (Web Audio synth, optional real files)
  ------------------------------------------------------------------ */
  let actx = null, master = null, noiseBuf = null, muted = false;
  const audioFiles = {};

  function initAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain();
      master.gain.value = 0.7;
      master.connect(actx.destination);
      noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { actx = null; }
  }

  function noise(dur, type, f0, vol, f1) {
    if (!actx) return;
    const t = actx.currentTime;
    const src = actx.createBufferSource(); src.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = actx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur);
  }

  function tone(f0, f1, dur, type, vol, delay = 0) {
    if (!actx) return;
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = actx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const SYNTH = {
    punch()  { noise(0.12, 'lowpass', 1400, 0.9, 300); tone(180, 60, 0.12, 'sine', 0.8); },
    kick()   { noise(0.20, 'lowpass', 1000, 1.0, 200); tone(130, 40, 0.20, 'sine', 1.0); },
    block()  { tone(900, 500, 0.09, 'square', 0.22); noise(0.08, 'highpass', 3000, 0.35); },
    whoosh() { noise(0.18, 'bandpass', 500, 0.22, 2600); },
    jump()   { tone(250, 520, 0.12, 'triangle', 0.18); },
    ko()     { noise(0.55, 'lowpass', 700, 1.0, 100); tone(220, 35, 0.9, 'sawtooth', 0.5); },
    bell()   { tone(880, 880, 1.0, 'triangle', 0.45); tone(1320, 1320, 0.8, 'sine', 0.18); },
    win()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.28, 'square', 0.16, i * 0.15)); }
  };

  if (USE_SOUND_FILES) {
    Object.keys(SYNTH).forEach((k) => {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('canplaythrough', () => { audioFiles[k] = a; }, { once: true });
      a.src = SOUND_DIR + k + '.mp3';
    });
  }

  function sfx(name) {
    if (muted) return;
    const file = audioFiles[name];
    if (file) { const c = file.cloneNode(); c.volume = 0.8; c.play().catch(() => {}); return; }
    if (actx && SYNTH[name]) SYNTH[name]();
  }

  /* ------------------------------------------------------------------
     THREE.JS SCENE
  ------------------------------------------------------------------ */
  const container = $('game-container');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    $('rotate-hint').classList.toggle('hidden', !(state !== 'menu' && h > w && document.body.classList.contains('touch')));
  }
  window.addEventListener('resize', resize);

  /* ---------------- Arena ---------------- */
  let arenaGroup = null;
  const crowd = [];

  function makeFloorTexture(t) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 576;
    const g = c.getContext('2d');
    g.fillStyle = t.floor; g.fillRect(0, 0, c.width, c.height);
    if (t.planks) {
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3;
      for (let y = 0; y < c.height; y += 36) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    }
    g.strokeStyle = t.line; g.lineWidth = 10; g.strokeRect(30, 30, 964, 516);
    g.font = 'bold 150px Impact, "Arial Black", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = t.line; g.globalAlpha = 0.32;
    g.fillText('GTBA FIGHT', 512, 288);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function makeBannerTexture(color) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    const g = c.getContext('2d');
    g.font = 'italic bold 190px Impact, "Arial Black", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 40; g.fillStyle = color;
    g.fillText('GTBA FIGHT', 512, 135);
    g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = 0.85;
    g.fillText('GTBA FIGHT', 512, 135);
    return new THREE.CanvasTexture(c);
  }

  function buildArena(t) {
    if (arenaGroup) scene.remove(arenaGroup);
    crowd.length = 0;
    arenaGroup = new THREE.Group();
    scene.add(arenaGroup);

    scene.background = new THREE.Color(t.bg);
    scene.fog = new THREE.Fog(t.bg, 20, 70);

    // Lights
    arenaGroup.add(new THREE.HemisphereLight(0xffffff, t.bg, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(4, 12, 8);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    Object.assign(dir.shadow.camera, { left: -12, right: 12, top: 8, bottom: -8, near: 1, far: 40 });
    arenaGroup.add(dir);
    const s1 = new THREE.PointLight(t.l1, 1.3, 34); s1.position.set(-9, 8, 4); arenaGroup.add(s1);
    const s2 = new THREE.PointLight(t.l2, 1.3, 34); s2.position.set(9, 8, 4); arenaGroup.add(s2);

    // Outer ground
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ color: t.ground, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; ground.receiveShadow = true;
    arenaGroup.add(ground);

    // Ring platform
    const apron = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.5, 9.4), new THREE.MeshStandardMaterial({ color: t.apron, roughness: 0.8 }));
    apron.position.y = -0.25; apron.receiveShadow = true;
    arenaGroup.add(apron);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshStandardMaterial({ map: makeFloorTexture(t), roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true;
    arenaGroup.add(floor);

    // Posts and ropes (front side left open so the camera can see)
    const postMat = new THREE.MeshStandardMaterial({ color: t.post, roughness: 0.5 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: t.rope, emissive: t.rope, emissiveIntensity: 0.35 });
    const cx = 7.7, cz = 4.3;
    [[-cx, -cz], [cx, -cz], [-cx, cz], [cx, cz]].forEach(([x, z]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.3, 12), postMat);
      p.position.set(x, 1.15, z); p.castShadow = true; arenaGroup.add(p);
    });
    [0.7, 1.25, 1.8].forEach((y) => {
      const back = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, cx * 2, 8), ropeMat);
      back.rotation.z = Math.PI / 2; back.position.set(0, y, -cz); arenaGroup.add(back);
      [-cx, cx].forEach((x) => {
        const side = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, cz * 2, 8), ropeMat);
        side.rotation.x = Math.PI / 2; side.position.set(x, y, 0); arenaGroup.add(side);
      });
    });

    // Crowd in stepped rows behind the ring
    const crowdGeo = new THREE.BoxGeometry(0.7, 0.9, 0.5);
    for (let r = 0; r < 4; r++) {
      const z = -8 - r * 1.8, y = 0.4 + r * 1.2;
      const step = new THREE.Mesh(new THREE.BoxGeometry(44, 1 + r * 1.2, 1.7), new THREE.MeshStandardMaterial({ color: 0x14141f, roughness: 1 }));
      step.position.set(0, (1 + r * 1.2) / 2 - 0.5, z - 0.2); arenaGroup.add(step);
      for (let x = -19; x <= 19; x += 1.15) {
        const col = t.crowd[Math.floor(Math.random() * t.crowd.length)];
        const m = new THREE.Mesh(crowdGeo, new THREE.MeshLambertMaterial({ color: col }));
        const by = y + 0.45 + 0.5 * (1 + r * 0.1);
        m.position.set(x + (Math.random() - 0.5) * 0.3, by, z);
        arenaGroup.add(m);
        crowd.push({ m, base: by, phase: Math.random() * 6.28, speed: 2 + Math.random() * 3 });
      }
    }

    // Neon banner
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 5.5),
      new THREE.MeshBasicMaterial({ map: makeBannerTexture(t.banner), transparent: true, fog: false })
    );
    banner.position.set(0, 12, -17);
    arenaGroup.add(banner);
  }

  /* ------------------------------------------------------------------
     SPARKS (hit effects)
  ------------------------------------------------------------------ */
  const sparkGeo = new THREE.SphereGeometry(0.07, 6, 6);
  const sparks = [];

  function spawnSparks(pos, color, n) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.copy(pos);
      scene.add(m);
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 4;
      sparks.push({ m, vx: Math.cos(a) * sp, vy: 1 + Math.random() * 4, vz: (Math.random() - 0.5) * 3, life: 0.45 });
    }
  }

  function updateSparks(dt) {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt;
      s.vy -= 12 * dt;
      s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt;
      s.m.material.opacity = Math.max(0, s.life / 0.45);
      if (s.life <= 0) { scene.remove(s.m); s.m.material.dispose(); sparks.splice(i, 1); }
    }
  }

  /* ------------------------------------------------------------------
     FIGHTER
  ------------------------------------------------------------------ */
  class Fighter {
    constructor(def, side) {
      this.def = def;
      this.side = side;
      this.root = new THREE.Group();
      this.body = new THREE.Group();
      this.root.add(this.body);
      this.buildModel();
      scene.add(this.root);
      this.reset(side === 0 ? -2.6 : 2.6, side === 0 ? 1 : -1);
    }

    buildModel() {
      const d = this.def;
      this.body.scale.setScalar(d.scale);
      const cloth = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.6 });
      const accent = new THREE.MeshStandardMaterial({ color: d.accent, roughness: 0.5 });
      const skin = new THREE.MeshStandardMaterial({ color: d.skin, roughness: 0.8 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x111111 });
      const add = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };

      // Legs
      this.legs = [];
      [-1, 1].forEach((sx) => {
        const piv = new THREE.Group();
        piv.position.set(sx * 0.24, 1.0, 0);
        this.body.add(piv);
        add(new THREE.CylinderGeometry(0.17, 0.14, 0.85, 10), skin, piv).position.y = -0.43;
        const boot = add(new THREE.BoxGeometry(0.3, 0.2, 0.5), accent, piv);
        boot.position.set(0, -0.92, 0.08);
        this.legs.push(piv);
      });

      // Upper body pivots at the hips so we can lean
      this.upper = new THREE.Group();
      this.upper.position.y = 1.0;
      this.body.add(this.upper);

      add(new THREE.BoxGeometry(0.66, 0.4, 0.46), cloth, this.upper).position.y = 0.0;      // shorts
      add(new THREE.BoxGeometry(0.88, 0.1, 0.5), accent, this.upper).position.y = 0.18;     // belt
      add(new THREE.BoxGeometry(0.85, 0.8, 0.45), cloth, this.upper).position.y = 0.62;     // torso
      add(new THREE.CylinderGeometry(0.1, 0.12, 0.15, 8), skin, this.upper).position.y = 1.08; // neck

      const head = add(new THREE.SphereGeometry(0.29, 16, 14), skin, this.upper);
      head.position.y = 1.32;
      const band = add(new THREE.TorusGeometry(0.29, 0.045, 8, 20), accent, this.upper);
      band.position.y = 1.42; band.rotation.x = Math.PI / 2;
      [-1, 1].forEach((sx) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 6), dark);
        eye.position.set(sx * 0.1, 1.35, 0.26); this.upper.add(eye);
      });

      // Arms (upper arm + forearm with glove)
      this.arms = [];
      [-1, 1].forEach((sx) => {
        const sh = new THREE.Group();
        sh.position.set(sx * 0.56, 0.95, 0);
        this.upper.add(sh);
        add(new THREE.CylinderGeometry(0.12, 0.1, 0.5, 8), skin, sh).position.y = -0.25;
        const el = new THREE.Group();
        el.position.y = -0.5;
        sh.add(el);
        add(new THREE.CylinderGeometry(0.1, 0.09, 0.45, 8), skin, el).position.y = -0.225;
        add(new THREE.SphereGeometry(0.17, 10, 10), accent, el).position.y = -0.52;
        this.arms.push({ sh, el });
      });
    }

    reset(x, facing) {
      this.x = x; this.y = 0; this.vy = 0; this.kx = 0;
      this.hp = this.def.hp;
      this.state = 'idle'; this.stateT = 0; this.stun = 0.3;
      this.face = facing;
      this.yaw = facing * Math.PI / 2;
      this.atk = null; this.hasHit = false; this.atkId = 0; this.punchHand = 0;
      this.winPose = false; this.walkPhase = 0;
      this.cur = { uL: -0.5, fL: -1.9, uR: -0.55, fR: -1.8, legL: 0.28, legR: -0.28, lean: 0.05, fall: 0 };
    }

    get grounded() { return this.y <= 0.001; }

    startAttack(name) {
      this.atk = MOVES[name];
      this.state = 'attack';
      this.stateT = 0;
      this.hasHit = false;
      this.atkId++;
      if (name === 'punch') this.punchHand ^= 1;
      sfx('whoosh');
    }

    tryHit(opp, dir) {
      const m = this.atk;
      const front = (opp.x - this.x) * dir;
      if (front > -0.2 && front <= m.range && Math.abs(opp.y - this.y) < 1.1 && opp.state !== 'ko') {
        this.hasHit = true;
        opp.receive(m, this, dir);
      }
    }

    receive(m, from, dir) {
      const dmg = m.dmg * from.def.power * (0.9 + Math.random() * 0.2);
      const at = new THREE.Vector3(this.x - dir * 0.2, this.y + 1.7, 0.4);

      if (this.state === 'block' && this.grounded) {
        this.hp -= dmg * 0.12;                 // chip damage only
        this.kx = dir * 2.5;
        from.kx = -dir * 1.5;
        sfx('block');
        spawnSparks(at, 0x88ccff, 6);
        game.shake = Math.max(game.shake, 0.05);
      } else {
        this.hp -= dmg;
        this.state = 'hit';
        this.stateT = 0;
        this.stun = m.stun;
        this.atk = null;
        this.kx = dir * (m.name === 'kick' ? 7 : 4.5);
        if (!this.grounded) this.vy = Math.max(this.vy, 3);
        sfx(m.sfx);
        spawnSparks(at, 0xffee88, 12);
        game.shake = Math.max(game.shake, m.name === 'kick' ? 0.25 : 0.15);
      }

      if (this.hp <= 0) {
        this.hp = 0;
        this.state = 'ko';
        this.stateT = 0;
        this.atk = null;
        this.kx = dir * 6;
        sfx('ko');
      }
    }

    update(dt, c, opp) {
      this.stateT += dt;
      const dir = opp.x >= this.x ? 1 : -1;
      if (this.state !== 'ko') this.face = dir;

      // Gravity
      if (this.y > 0 || this.vy > 0) {
        this.vy -= 24 * dt;
        this.y += this.vy * dt;
        if (this.y <= 0) { this.y = 0; this.vy = 0; }
      }

      if (this.state === 'attack') {
        const m = this.atk, p = this.stateT / m.dur;
        if (!this.hasHit && p >= m.a0 && p <= m.a1) this.tryHit(opp, dir);
        if (p >= 1) { this.state = 'idle'; this.atk = null; }
      } else if (this.state === 'hit') {
        if (this.stateT >= this.stun) this.state = 'idle';
      } else if (this.state !== 'ko') {
        if (c.block && this.grounded) {
          this.state = 'block';
        } else {
          if (this.state === 'block') this.state = 'idle';
          if (c.punch) this.startAttack('punch');
          else if (c.kick) this.startAttack('kick');
          else {
            if (c.jump && this.grounded) { this.vy = this.def.jump; sfx('jump'); }
            if (c.move !== 0) {
              const forward = c.move === dir;
              this.x += c.move * this.def.speed * (forward ? 1 : 0.8) * dt;
              this.state = 'walk';
              this.walkPhase += dt * 10;
            } else {
              this.state = 'idle';
            }
          }
        }
      }

      // Knockback slide
      this.x += this.kx * dt;
      this.kx -= this.kx * Math.min(1, 9 * dt);
      this.x = clamp(this.x, -ARENA_HALF, ARENA_HALF);

      // Apply transform + pose
      this.root.position.set(this.x, this.y, 0);
      this.yaw += (this.face * Math.PI / 2 - this.yaw) * Math.min(1, 14 * dt);
      this.root.rotation.y = this.yaw;
      this.applyPose(dt);
    }

    applyPose(dt) {
      const t = { uL: -0.5, fL: -1.9, uR: -0.55, fR: -1.8, legL: 0.28, legR: -0.28, lean: 0.05, fall: 0 };
      const time = performance.now() / 1000;
      const br = Math.sin(time * 5 + this.side * 2) * 0.05;
      t.uL += br; t.uR -= br;

      switch (this.state) {
        case 'walk': {
          const sw = Math.sin(this.walkPhase) * 0.6;
          t.legL = sw; t.legR = -sw; t.lean = 0.12;
          break;
        }
        case 'block':
          t.uL = -0.9; t.fL = -2.1; t.uR = -1.0; t.fR = -2.0; t.lean = 0.25;
          break;
        case 'hit':
          t.lean = -0.45; t.uL = 0.3; t.fL = -0.4; t.uR = 0.2; t.fR = -0.4;
          break;
        case 'ko':
          t.fall = 1; t.uL = -0.2; t.fL = -0.3; t.uR = -0.2; t.fR = -0.3;
          break;
        case 'attack': {
          const m = this.atk, p = clamp(this.stateT / m.dur, 0, 1);
          let ext = p < m.a0 ? p / m.a0 : (p < m.a1 ? 1 : 1 - (p - m.a1) / (1 - m.a1));
          ext = clamp(ext, 0, 1); ext = ext * ext * (3 - 2 * ext);
          if (m.name === 'punch') {
            const k = this.punchHand ? 'R' : 'L';
            t['u' + k] = lerp(-0.5, -1.55, ext);
            t['f' + k] = lerp(-1.9, -0.05, ext);
            t.lean = 0.05 + 0.25 * ext;
          } else {
            t.legR = lerp(-0.28, -1.55, ext);
            t.legL = 0.3;
            t.lean = -0.3 * ext;
          }
          break;
        }
      }

      if (this.winPose && this.state !== 'ko') {
        t.uL = -3.0; t.uR = -3.0; t.fL = 0; t.fR = 0; t.legL = 0.15; t.legR = -0.15; t.lean = -0.05;
      }
      if (!this.grounded && this.state !== 'ko' && this.state !== 'attack') {
        t.legL = -0.7; t.legR = 0.25;
      }

      const k = Math.min(1, dt * (this.state === 'attack' ? 40 : 16));
      const c = this.cur;
      for (const key in t) c[key] += (t[key] - c[key]) * k;

      this.arms[0].sh.rotation.x = c.uL; this.arms[0].el.rotation.x = c.fL;
      this.arms[1].sh.rotation.x = c.uR; this.arms[1].el.rotation.x = c.fR;
      this.legs[0].rotation.x = c.legL;  this.legs[1].rotation.x = c.legR;
      this.upper.rotation.x = c.lean;
      this.body.rotation.x = -c.fall * Math.PI / 2;
      this.body.position.y = c.fall * 0.28;
    }
  }

  /* ------------------------------------------------------------------
     CPU OPPONENT
  ------------------------------------------------------------------ */
  function aiControl(dt) {
    const { player, cpu, ai } = game;
    const c = { move: 0, block: false, jump: false, punch: false, kick: false };
    if (cpu.state === 'ko' || cpu.state === 'hit') return c;

    const d = ai.d;
    const dist = Math.abs(player.x - cpu.x);
    const dir = Math.sign(player.x - cpu.x) || 1;
    ai.t -= dt;

    // React to incoming attacks (once per attack)
    if (player.state === 'attack' && player.atkId !== ai.seen && dist < 3) {
      ai.seen = player.atkId;
      if (Math.random() < d.block) { ai.action = 'block'; ai.t = 0.45; }
    }

    if (ai.t <= 0) {
      ai.t = d.react * (0.6 + Math.random() * 0.8);
      if (dist > 2.2) {
        ai.action = Math.random() < 0.12 ? 'idle' : 'approach';
      } else {
        const r = Math.random();
        if (r < d.aggr) ai.action = Math.random() < 0.6 ? 'punch' : 'kick';
        else if (r < d.aggr + 0.18) ai.action = 'retreat';
        else if (r < d.aggr + 0.24) ai.action = 'jump';
        else ai.action = 'idle';
      }
    }

    switch (ai.action) {
      case 'approach': c.move = dir; break;
      case 'retreat':  c.move = -dir; break;
      case 'block':    c.block = true; break;
      case 'jump':     c.jump = true; ai.action = 'idle'; break;
      case 'punch':
        if (dist < 1.7) { c.punch = true; ai.action = 'idle'; } else c.move = dir;
        break;
      case 'kick':
        if (dist < 2.2) { c.kick = true; ai.action = 'idle'; } else c.move = dir;
        break;
    }
    return c;
  }

  /* ------------------------------------------------------------------
     INPUT  (keyboard + touch share the same state)
  ------------------------------------------------------------------ */
  const input = { left: false, right: false, block: false };
  const buf = { punch: 0, kick: 0, jump: 0 };   // short buffers so quick taps are never lost

  function press(act) {
    if (act === 'left' || act === 'right' || act === 'block') input[act] = true;
    else buf[act] = 0.18;
  }
  function release(act) {
    if (act === 'left' || act === 'right' || act === 'block') input[act] = false;
  }

  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowDown: 'block', KeyS: 'block', KeyL: 'block',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
    KeyJ: 'punch', KeyF: 'punch',
    KeyK: 'kick', KeyG: 'kick'
  };

  window.addEventListener('keydown', (e) => {
    const act = KEYS[e.code];
    if (!act || game.state === 'menu') return;
    e.preventDefault();
    if (e.repeat && (act === 'jump' || act === 'punch' || act === 'kick')) return;
    press(act);
  });
  window.addEventListener('keyup', (e) => {
    const act = KEYS[e.code];
    if (act) release(act);
  });
  window.addEventListener('blur', () => { input.left = input.right = input.block = false; });

  document.querySelectorAll('#touch [data-act]').forEach((btn) => {
    const act = btn.dataset.act;
    const down = (e) => { e.preventDefault(); btn.classList.add('down'); initAudio(); press(act); };
    const up = (e) => { e.preventDefault(); btn.classList.remove('down'); release(act); };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (isTouchDevice) document.body.classList.add('touch');

  function playerControl() {
    const c = {
      move: (input.right ? 1 : 0) - (input.left ? 1 : 0),
      block: input.block,
      jump: buf.jump > 0,
      punch: buf.punch > 0,
      kick: buf.kick > 0
    };
    buf.jump = 0;
    return c;
  }

  /* ------------------------------------------------------------------
     GAME STATE
  ------------------------------------------------------------------ */
  const game = {
    state: 'menu',      // menu | intro | fight | roundover | over
    player: null, cpu: null, ai: null, preview: null,
    round: 1, wins: [0, 0], timer: ROUND_TIME,
    seq: 0, slow: 1, shake: 0,
    sel: { fighter: 'blaze', arena: 0, diff: 'normal' },
    trail: [100, 100],
    lastAtkId: 0,
    camX: 0, camD: 12
  };
  Object.defineProperty(window, '__gtba', { value: game }); // handy for debugging
  let state; // mirror used by resize()
  Object.defineProperty(game, 'state', {
    get() { return state; },
    set(v) { state = v; resize(); }
  });
  game.state = 'menu';

  function after(ms, fn) {
    const token = game.seq;
    setTimeout(() => { if (token === game.seq) fn(); }, ms);
  }

  function showMsg(text, cls) {
    const m = $('message');
    m.className = '';
    void m.offsetWidth;            // restart animation
    m.textContent = text;
    m.className = 'show ' + (cls || '');
  }
  function hideMsg() { $('message').className = ''; }

  function updateWins() {
    const dots = (n) => Array.from({ length: ROUNDS_TO_WIN }, (_, i) => (i < n ? '\u25CF' : '\u25CB')).join(' ');
    $('p1Wins').textContent = dots(game.wins[0]);
    $('p2Wins').textContent = dots(game.wins[1]);
  }

  /* ---------------- Menu ---------------- */
  function buildMenu() {
    const roster = $('roster');
    roster.innerHTML = '';
    FIGHTERS.forEach((f) => {
      const b = document.createElement('button');
      b.className = 'card' + (f.id === game.sel.fighter ? ' selected' : '');
      const hex = (n) => '#' + n.toString(16).padStart(6, '0');
      b.innerHTML =
        `<div class="swatch" style="background:linear-gradient(90deg,${hex(f.color)},${hex(f.accent)})"></div>` +
        `<div class="card-name">${f.name}</div><div class="card-desc">${f.desc}</div>` +
        stat('SPD', f.speed / 5.4) + stat('PWR', f.power / 1.35) + stat('HP', f.hp / 120);
      b.addEventListener('click', () => {
        game.sel.fighter = f.id;
        roster.querySelectorAll('.card').forEach((c) => c.classList.remove('selected'));
        b.classList.add('selected');
        makePreview();
      });
      roster.appendChild(b);
    });

    segment($('arenaSeg'), ARENAS.map((a, i) => [i, a.name]), () => game.sel.arena, (v) => { game.sel.arena = v; buildArena(ARENAS[v]); });
    segment($('diffSeg'), [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => game.sel.diff, (v) => { game.sel.diff = v; });
  }

  function stat(label, v) {
    return `<div class="stat"><span>${label}</span><i><b style="width:${Math.round(clamp(v, 0.1, 1) * 100)}%"></b></i></div>`;
  }

  function segment(el, items, get, set) {
    el.innerHTML = '';
    items.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.className = get() === val ? 'on' : '';
      b.addEventListener('click', () => {
        set(val);
        el.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      });
      el.appendChild(b);
    });
  }

  function makePreview() {
    if (game.preview) scene.remove(game.preview.root);
    const def = FIGHTERS.find((f) => f.id === game.sel.fighter);
    game.preview = new Fighter(def, 0);
    game.preview.reset(0, 1);
  }

  function showMenu() {
    game.seq++;                         // cancel pending timeouts
    game.state = 'menu';
    ['hud', 'touch'].forEach((id) => $(id).classList.add('hidden'));
    $('result').classList.add('hidden');
    $('menu').classList.remove('hidden');
    if (game.player) { scene.remove(game.player.root); scene.remove(game.cpu.root); game.player = game.cpu = null; }
    buildArena(ARENAS[game.sel.arena]);
    makePreview();
  }

  /* ---------------- Match flow ---------------- */
  function startMatch() {
    initAudio();
    if (game.preview) { scene.remove(game.preview.root); game.preview = null; }
    if (game.player) { scene.remove(game.player.root); scene.remove(game.cpu.root); }

    const pDef = FIGHTERS.find((f) => f.id === game.sel.fighter);
    const others = FIGHTERS.filter((f) => f !== pDef);
    const cDef = others[Math.floor(Math.random() * others.length)];

    game.player = new Fighter(pDef, 0);
    game.cpu = new Fighter(cDef, 1);
    game.ai = { d: DIFFS[game.sel.diff], t: 0.4, action: 'idle', seen: 0 };
    game.wins = [0, 0];
    game.round = 1;
    game.trail = [100, 100];

    $('p1Name').textContent = pDef.name;
    $('p2Name').textContent = 'CPU ' + cDef.name;
    $('menu').classList.add('hidden');
    $('result').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('touch').classList.remove('hidden');

    startRound();
  }

  function startRound() {
    game.seq++;
    game.state = 'intro';
    game.timer = ROUND_TIME;
    game.slow = 1;
    game.player.reset(-2.6, 1);
    game.cpu.reset(2.6, -1);
    game.ai.action = 'idle'; game.ai.t = 0.6;
    game.trail = [100, 100];
    buf.punch = buf.kick = buf.jump = 0;
    $('roundLabel').textContent = 'ROUND ' + game.round;
    updateWins();
    showMsg('ROUND ' + game.round);
    after(1200, () => {
      showMsg('FIGHT!', 'fight');
      sfx('bell');
      game.state = 'fight';
      after(800, hideMsg);
    });
  }

  function endRound(winner, byKO) {
    game.state = 'roundover';
    if (byKO) {
      showMsg('K.O.!', 'ko');
      game.slow = 0.3;
      after(900, () => { game.slow = 1; });
    } else {
      showMsg(winner < 0 ? 'DRAW' : 'TIME!');
    }
    if (winner >= 0) {
      game.wins[winner]++;
      (winner === 0 ? game.player : game.cpu).winPose = true;
    }
    updateWins();

    after(2500, () => {
      hideMsg();
      if (game.wins[0] >= ROUNDS_TO_WIN || game.wins[1] >= ROUNDS_TO_WIN) matchOver();
      else { game.round++; startRound(); }
    });
  }

  function matchOver() {
    game.state = 'over';
    const won = game.wins[0] > game.wins[1];
    const t = $('resultTitle');
    t.textContent = won ? 'YOU WIN' : 'YOU LOSE';
    t.className = won ? 'win' : 'lose';
    $('resultSub').textContent = won
      ? game.player.def.name + ' takes the match ' + game.wins[0] + '\u2013' + game.wins[1] + '.'
      : game.cpu.def.name + ' wins ' + game.wins[1] + '\u2013' + game.wins[0] + '. Try again?';
    sfx(won ? 'win' : 'ko');
    $('touch').classList.add('hidden');
    $('result').classList.remove('hidden');
  }

  /* ---------------- Per-frame helpers ---------------- */
  function separateFighters() {
    const a = game.player, b = game.cpu;
    const dx = b.x - a.x, min = 0.95;
    if (Math.abs(dx) < min && a.y < 0.9 && b.y < 0.9) {
      const push = (min - Math.abs(dx)) / 2, s = dx >= 0 ? 1 : -1;
      a.x = clamp(a.x - s * push, -ARENA_HALF, ARENA_HALF);
      b.x = clamp(b.x + s * push, -ARENA_HALF, ARENA_HALF);
    }
  }

  function updateHud(dt) {
    const pct = [game.player.hp / game.player.def.hp * 100, game.cpu.hp / game.cpu.def.hp * 100];
    [['p1Bar', 'p1Trail'], ['p2Bar', 'p2Trail']].forEach(([barId, trailId], i) => {
      const bar = $(barId);
      bar.style.width = pct[i] + '%';
      bar.className = 'bar-fill' + (pct[i] < 25 ? ' low' : pct[i] < 50 ? ' mid' : '');
      game.trail[i] = Math.max(pct[i], game.trail[i] - 30 * dt);
      $(trailId).style.width = game.trail[i] + '%';
    });
    $('timer').textContent = Math.max(0, Math.ceil(game.timer));
  }

  function updateCamera(dt, realDt, time) {
    let tx, ty, tz, lookY;
    if (game.state === 'menu') {
      tx = Math.sin(time * 0.3) * 1.2; ty = 1.9; tz = 6.8; lookY = -0.2;
      camera.position.x = lerp(camera.position.x, tx, 0.05);
      camera.position.y = lerp(camera.position.y, ty, 0.05);
      camera.position.z = lerp(camera.position.z, tz, 0.05);
      camera.lookAt(0, lookY, 0);
      return;
    }
    const a = game.player, b = game.cpu;
    const mid = (a.x + b.x) / 2, sep = Math.abs(a.x - b.x);
    const halfW = Math.max(5, sep / 2 + 3.2);
    const vf = THREE.MathUtils.degToRad(camera.fov);
    const need = Math.max(8.5, halfW / (Math.tan(vf / 2) * camera.aspect));
    const k = Math.min(1, 5 * realDt);
    game.camX += (mid * 0.85 - game.camX) * k;
    game.camD += (need - game.camD) * k;
    game.shake = Math.max(0, game.shake - realDt * 0.9);
    const sx = (Math.random() - 0.5) * game.shake, sy = (Math.random() - 0.5) * game.shake;
    camera.position.set(game.camX + sx, 3.0 + game.camD * 0.07 + sy, game.camD);
    camera.lookAt(game.camX, 1.5, 0);
  }

  /* ------------------------------------------------------------------
     MAIN LOOP
  ------------------------------------------------------------------ */
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const realDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const dt = realDt * game.slow;
    const time = now / 1000;

    // buffers
    buf.punch = Math.max(0, buf.punch - realDt);
    buf.kick = Math.max(0, buf.kick - realDt);

    if (game.state === 'menu') {
      if (game.preview) {
        game.preview.update(realDt, NOCTRL, { x: 5, y: 0, state: 'idle' });
        game.preview.root.rotation.y = time * 0.7;
      }
    } else {
      const { player, cpu } = game;
      if (game.state === 'fight') {
        game.timer -= dt;
        player.update(dt, playerControl(), cpu);
        if (player.atkId !== game.lastAtkId) { game.lastAtkId = player.atkId; buf.punch = buf.kick = 0; }
        cpu.update(dt, aiControl(dt), player);
        separateFighters();

        if (player.state === 'ko' || cpu.state === 'ko') {
          endRound(player.state === 'ko' ? 1 : 0, true);
        } else if (game.timer <= 0) {
          const a = player.hp / player.def.hp, b = cpu.hp / cpu.def.hp;
          endRound(Math.abs(a - b) < 0.001 ? -1 : (a > b ? 0 : 1), false);
        }
      } else {
        buf.punch = buf.kick = buf.jump = 0;
        player.update(dt, NOCTRL, cpu);
        cpu.update(dt, NOCTRL, player);
        separateFighters();
      }
      updateHud(realDt);
    }

    // crowd bobbing
    for (const c of crowd) c.m.position.y = c.base + Math.abs(Math.sin(time * c.speed + c.phase)) * 0.18;

    updateSparks(dt);
    updateCamera(dt, realDt, time);
    renderer.render(scene, camera);
  }

  /* ------------------------------------------------------------------
     UI WIRING + BOOT
  ------------------------------------------------------------------ */
  $('btnStart').addEventListener('click', startMatch);
  $('btnRematch').addEventListener('click', startMatch);
  $('btnChange').addEventListener('click', showMenu);
  $('btnMenu').addEventListener('click', showMenu);
  $('btnMute').addEventListener('click', () => {
    muted = !muted;
    $('btnMute').textContent = muted ? 'Sound off' : 'Sound on';
  });

  // Unlock audio on first interaction (browser autoplay rules)
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, initAudio, { once: true }));

  resize();
  buildMenu();
  buildArena(ARENAS[game.sel.arena]);
  makePreview();
  requestAnimationFrame(frame);
})();
