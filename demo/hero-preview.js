/**
 * Interactive Live 3D HM08 Sculpture Hero for the Home Page (/).
 *
 * Reconstructs MakeHuman's exact HM08 base mesh synchronously (~30ms, zero external OBJ fetch!)
 * so visitors can rotate the real 3D mesh and toggle Clay, Quad Wireframe, Symmetry, and
 * 163-Bone Skeleton right inside the landing page hero.
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createMakeHumanBaseMesh } from "../src/index.js";

const host = document.getElementById("hero-3d-canvas");
if (host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 30);
  camera.position.set(0.52, 1.06, 2.38);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 1.15;
  controls.maxDistance = 3.8;
  controls.target.set(0, 0.88, 0);
  controls.update();

  // Warm museum sculpture lighting
  scene.add(new THREE.HemisphereLight(0xf6f3ee, 0x1a1c22, 0.92));

  const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.1);
  keyLight.position.set(2.4, 3.2, 2.6);
  scene.add(keyLight);

  const rimCoral = new THREE.DirectionalLight(0xff8c6b, 1.05);
  rimCoral.position.set(-2.4, 2.2, -2.0);
  scene.add(rimCoral);

  const rimCool = new THREE.DirectionalLight(0x9ee7dc, 0.85);
  rimCool.position.set(2.2, 1.4, -2.4);
  scene.add(rimCool);

  // Subtle architectural turntable pedestal ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.475, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  scene.add(ring);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 64),
    new THREE.MeshStandardMaterial({ color: 0x121216, roughness: 0.92, metalness: 0.08 })
  );
  disc.rotation.x = -Math.PI / 2;
  scene.add(disc);

  const clayMat = new THREE.MeshStandardMaterial({
    color: 0xe6e1d9,
    roughness: 0.56,
    metalness: 0.05,
  });

  const symmetryMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.05,
  });

  const ghostMat = new THREE.MeshStandardMaterial({
    color: 0xd9d5ce,
    roughness: 0.65,
    metalness: 0.05,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  // Synchronously reconstruct exact HM08 topology right on first paint
  const bundle = createMakeHumanBaseMesh({
    mode: "body",
    scale: 0.1,
    centerToGround: true,
    splitUVSeams: false,
    includeSymmetryColors: true,
    material: clayMat,
    includeQuadWireframe: true,
    includePoles: true,
    includeJoints: true,
    includeLandmarks: false,
  });

  // Refine wireframe line color for obsidian atelier look
  if (bundle.wireframe?.material) {
    bundle.wireframe.material.color.setHex(0x2dd4bf);
    bundle.wireframe.material.opacity = 0.52;
    bundle.wireframe.visible = false;
  }
  if (bundle.poles) bundle.poles.visible = false;
  if (bundle.joints) bundle.joints.visible = false;

  scene.add(bundle.group);

  let autoRotate = true;
  controls.addEventListener("start", () => {
    autoRotate = false;
  });

  // Hero mode switcher buttons (Clay / Quad Wire / Symmetry / 163-Bone Rig)
  const modeBtns = document.querySelectorAll("[data-hero-mode]");
  const modeReadout = document.getElementById("hero-mode-readout");

  function setHeroMode(mode) {
    modeBtns.forEach((b) => b.classList.toggle("active", b.dataset.heroMode === mode));
    bundle.mesh.material = clayMat;
    if (bundle.wireframe) bundle.wireframe.visible = false;
    if (bundle.poles) bundle.poles.visible = false;
    if (bundle.joints) bundle.joints.visible = false;

    if (mode === "clay") {
      if (modeReadout) modeReadout.textContent = "13,380v · 13,378 Pure Quads · Sculpt Clay";
    } else if (mode === "wire") {
      if (bundle.wireframe) bundle.wireframe.visible = true;
      if (bundle.poles) bundle.poles.visible = true;
      if (modeReadout) modeReadout.textContent = "26,756 Quad Edges · 164 N-Poles · 156 E-Poles";
    } else if (mode === "symmetry") {
      bundle.mesh.material = symmetryMat;
      if (modeReadout) modeReadout.textContent = "Exact Bilateral X-Mirror · 0.0000 dm Error";
    } else if (mode === "rig") {
      bundle.mesh.material = ghostMat;
      if (bundle.joints) bundle.joints.visible = true;
      if (modeReadout) modeReadout.textContent = "125 Joint Cubes · 163 rig.default Bones";
    }
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => setHeroMode(btn.dataset.heroMode));
  });
  setHeroMode("clay");

  function resize() {
    const rect = host.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  function tick() {
    requestAnimationFrame(tick);
    if (autoRotate) {
      bundle.group.rotation.y += 0.0042;
    }
    controls.update();
    renderer.render(scene, camera);
  }
  tick();
}
