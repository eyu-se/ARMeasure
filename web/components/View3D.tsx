'use client';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { solids, type Shown } from '../../shared/src/model.ts';

export default function View3D({ room }: { room: Shown }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setFailed(true); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3f5f7');
    scene.add(new THREE.HemisphereLight('#ffffff', '#8794a1', 2.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(4, 9, 6);
    scene.add(sun);

    const box = new THREE.Box3();
    const looks = { Walls: ['#ffffff', 0.82], Floor: ['#c9b9a6', 1], Ceiling: ['#ffffff', 0.12], Columns: ['#aeb7bf', 1], Beams: ['#a98f6f', 0.9] } as const;
    for (const part of solids(room)) {
      const [color, opacity] = looks[part.name];
      const shape = new THREE.BufferGeometry();
      shape.setAttribute('position', new THREE.Float32BufferAttribute(part.triangles.flat(2), 3));
      shape.computeVertexNormals();
      scene.add(new THREE.Mesh(shape, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })));
      const lines = new THREE.BufferGeometry();
      lines.setAttribute('position', new THREE.Float32BufferAttribute(part.edges.flat(2), 3));
      scene.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#16202b', transparent: true, opacity: 0.35 })));
      box.expandByObject(scene.children[scene.children.length - 2]);
    }
    const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    camera.position.set(mid.x + size * 0.55, mid.y + size * 0.85, mid.z + size * 0.85);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(mid);
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener('change', draw);
    const fit = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      controls.update();
      draw();
    });
    fit.observe(el);
    return () => {
      fit.disconnect();
      controls.dispose();
      scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [room]);
  return failed ? <p>This browser can’t show 3D.</p> : <div ref={host} className="sheet" style={{ touchAction: 'none' }} role="img" aria-label="Simple 3D view of the room. Drag to turn it." />;
}
