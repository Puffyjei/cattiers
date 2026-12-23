/* CATTIERS skin renderer: dibuja el busto 3D de un jugador con three.js r128.
   Uso: <img data-skin="NombreDeMinecraft">  (se rellena solo al verse en pantalla) */
(() => {
  "use strict";
  const SIZE = 384;                 // resolución interna del render
  const MAX_REQUESTS = 4;           // jugadores que se cargan a la vez

  // La pose de CATTIERS (grados). Cambia estos números para probar otras.
  const POSE = {
    body:     [14, 24, 0],
    head:     [-3, -9, 0],
    rightArm: [3, 0, -5],
    leftArm:  [-3, 0, 5]
  };

  // [x, y, ancho, alto, fondo] dentro de la textura de 64x64
  const PARTS = {
    head:     {base: [0, 0],   over: [32, 0],  size: [8, 8, 8],  grow: 1},
    body:     {base: [16, 16], over: [16, 32], size: [8, 12, 4], grow: .5},
    rightArm: {base: [40, 16], over: [40, 32], size: [4, 12, 4], grow: .5},
    leftArm:  {base: [32, 48], over: [48, 48], size: [4, 12, 4], grow: .5}
  };

  const cache = new Map();
  const waiting = [];
  let active = 0, gl = null;

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Textura no válida"));
      img.src = src;
    });
  }

  // Deja cualquier skin en formato cuadrado moderno.
  function prepareSkin(img) {
    const s = img.width / 64;       // 1 en skins normales, mayor en skins HD
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = img.width;
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);

    if (img.height < img.width) {   // skin antigua de 64x32
      const hat = ctx.getImageData(32 * s, 0, 32 * s, 16 * s).data;
      let hasHoles = false;
      for (let i = 3; i < hat.length; i += 4) if (hat[i] < 255) { hasHoles = true; break; }
      if (!hasHoles) ctx.clearRect(32 * s, 0, 32 * s, 16 * s);   // evita el "casco negro"

      // El brazo izquierdo es el derecho en espejo.
      const mirror = (sx, sy, w, h, dx, dy) => {
        ctx.save();
        ctx.translate((dx + w) * s, dy * s);
        ctx.scale(-1, 1);
        ctx.drawImage(img, sx * s, sy * s, w * s, h * s, 0, 0, w * s, h * s);
        ctx.restore();
      };
      mirror(44, 16, 4, 4, 36, 48);
      mirror(48, 16, 4, 4, 40, 48);
      mirror(40, 20, 4, 12, 40, 52);
      mirror(44, 20, 4, 12, 36, 52);
      mirror(48, 20, 4, 12, 32, 52);
      mirror(52, 20, 4, 12, 44, 52);
    }
    return canvas;
  }

  // Coloca en cada cara del cubo su trozo de la skin.
  function mapBox(geometry, [u, v], [w, h, d]) {
    const faces = [                 // mismo orden que BoxGeometry
      [u + d + w, v + d, d, h],     // lado izquierdo del personaje
      [u, v + d, d, h],             // lado derecho
      [u + d, v, w, d],             // arriba
      [u + d + w, v, w, d],         // abajo
      [u + d, v + d, w, h],         // frente
      [u + 2 * d + w, v + d, w, h]  // espalda
    ];
    const uv = geometry.attributes.uv;
    faces.forEach(([x, y, fw, fh], face) => {
      const e = .02;                  // margen para que no se cuele el píxel vecino
      [[x + e, y + e], [x + fw - e, y + e], [x + e, y + fh - e], [x + fw - e, y + fh - e]].forEach(([px, py], corner) => {
        uv.setXY(face * 4 + corner, px / 64, 1 - py / 64);
      });
    });
  }

  function buildModel(texture, slim, disposables) {
    const solid = new THREE.MeshLambertMaterial({map: texture});
    const layer = new THREE.MeshLambertMaterial({map: texture, transparent: true, alphaTest: .1, side: THREE.DoubleSide});
    disposables.push(solid, layer);

    const make = name => {
      const part = PARTS[name];
      const size = [...part.size];
      if (slim && name.endsWith("Arm")) size[0] = 3;
      const group = new THREE.Group();
      [[part.base, 0, solid], [part.over, part.grow, layer]].forEach(([origin, grow, material]) => {
        const geometry = new THREE.BoxGeometry(size[0] + grow, size[1] + grow, size[2] + grow);
        mapBox(geometry, origin, size);
        disposables.push(geometry);
        group.add(new THREE.Mesh(geometry, material));
      });
      group.rotation.set(...(POSE[name] || [0, 0, 0]).map(THREE.MathUtils.degToRad));
      return group;
    };

    const model = new THREE.Group();
    const body = make("body");
    body.rotation.set(0, 0, 0);
    model.add(body);

    const head = make("head");      // gira desde el cuello
    head.children.forEach(mesh => { mesh.position.y = 4; });
    head.position.y = 6;
    model.add(head);

    const armWidth = slim ? 3 : 4;
    [["rightArm", -1], ["leftArm", 1]].forEach(([name, side]) => {
      const arm = make(name);       // gira desde el hombro
      arm.children.forEach(mesh => { mesh.position.y = -4; });
      arm.position.set(side * (4 + armWidth / 2), 4, 0);
      model.add(arm);
    });

    model.rotation.set(...POSE.body.map(THREE.MathUtils.degToRad));
    return model;
  }

  function getRenderer() {
    if (gl) return gl;
    const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true});
    renderer.setSize(SIZE, SIZE, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 500);
    camera.position.set(0, 4, 70);
    camera.lookAt(0, 4, 0);
    scene.add(new THREE.AmbientLight(0xffffff, .72));
    const sun = new THREE.DirectionalLight(0xffffff, .5);
    sun.position.set(30, 50, 60);
    scene.add(sun);
    gl = {renderer, scene, camera};
    return gl;
  }

  // Recorta los márgenes transparentes.
  function trim(source) {
    const copy = document.createElement("canvas");
    copy.width = copy.height = SIZE;
    const ctx = copy.getContext("2d", {willReadFrequently: true});
    ctx.drawImage(source, 0, 0);
    const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
    let left = SIZE, top = SIZE, right = 0, bottom = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      if (data[(y * SIZE + x) * 4 + 3] > 20) {
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    const out = document.createElement("canvas");
    out.width = right - left + 1;
    out.height = bottom - top + 1;
    out.getContext("2d").drawImage(copy, left, top, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }

  async function draw(name) {
    const response = await fetch("/api/skin-texture?embed=1&username=" + encodeURIComponent(name));
    if (!response.ok) throw new Error("Skin no disponible");
    const {texture: src, slim} = await response.json();
    const skin = prepareSkin(await loadImage(src));

    const {renderer, scene, camera} = getRenderer();
    const texture = new THREE.CanvasTexture(skin);
    texture.magFilter = texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    const disposables = [texture];
    const model = buildModel(texture, slim, disposables);
    scene.add(model);
    try {
      renderer.render(scene, camera);
      return trim(renderer.domElement);
    } finally {
      scene.remove(model);
      disposables.forEach(item => item.dispose());
    }
  }

  function next() {
    if (active >= MAX_REQUESTS || !waiting.length) return;
    const job = waiting.shift();
    active++;
    draw(job.name).then(job.resolve, job.reject).finally(() => { active--; next(); });
    next();
  }

  function render(name) {
    const key = name.toLowerCase();
    if (!cache.has(key)) {
      const result = new Promise((resolve, reject) => { waiting.push({name, resolve, reject}); next(); });
      result.catch(() => cache.delete(key));
      cache.set(key, result);
    }
    return cache.get(key);
  }

  function fill(img) {
    render(img.dataset.skin)
      .then(url => { img.src = url; })
      .catch(error => console.warn("Skin de " + img.dataset.skin + ":", error.message)); // se queda la cabeza por defecto
  }

  const visible = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      visible.unobserve(entry.target);
      fill(entry.target);
    });
  }, {rootMargin: "200px"});

  const watch = root => {
    if (root.nodeType !== 1) return;
    if (root.matches("img[data-skin]")) visible.observe(root);
    root.querySelectorAll("img[data-skin]").forEach(img => visible.observe(img));
  };

  new MutationObserver(changes => changes.forEach(change => change.addedNodes.forEach(watch)))
    .observe(document.documentElement, {childList: true, subtree: true});
  watch(document.documentElement);

  window.CattiersSkins = {render};
})();
