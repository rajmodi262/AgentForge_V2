/**
 * Reality Globe — every project is a bar on a 3D globe.
 *
 * Ghost (lavender-grey) bar height = announced MW. Solid inner bar = reality-
 * weighted MW (announced × reality score): powder blue, peach when it is a
 * phantom risk. Click a bar to open the project dossier.
 *
 * The mouse wheel scrolls the page; Ctrl + wheel (or the + / − buttons) zooms the globe.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { fmtMW } from '../services/phantom';
import { colors, radii, shadow } from '../styles/tokens';

/** The few fields the globe needs — so the dashboard, the time machine and the power view can all feed it. */
export interface GlobeItem {
  id: string; name: string; lat: number | null; lon: number | null; capacity_mw: number | null; reality_score: number;
  stage_name?: string; city?: string | null; country?: string | null;
}
type PhProject = GlobeItem;
export interface GlobeStyle {
  /** colour of the solid bar and base ring (default: blue, peach below 45%) */
  colorOf?: (p: GlobeItem) => string;
  /** how much of the announced bar is filled, 0–1 (default: the reality score) */
  fillOf?: (p: GlobeItem) => number;
  /** second line of the hover card */
  detailOf?: (p: GlobeItem) => string;
  legend?: React.ReactNode;
}

const R = 2;
const GHOST = '#A9A6D2';   // announced: lavender-grey
const barColor = (s: number) => (s < 0.45 ? colors.peachDeep : colors.blueDeep);

/** Projects that share a city sit on a small sunflower spiral, about one bar apart, so each bar can be seen and clicked. */
export function spreadSpot(lat: number, lon: number, n: number): [number, number] {
  if (!n) return [lat, lon];
  const a = n * 2.39996, d = 0.42 * Math.sqrt(n);
  return [lat + Math.sin(a) * d, lon + Math.cos(a) * d];
}

// Rough coastlines of the four countries and their neighbours ([lat, lon]), so the bars stand on recognisable land.
// shortcut: hand-drawn at about 1° detail; swap in Natural Earth 1:110m data if the globe ever needs to be precise
const COASTS: [number, number][][] = [
  // India
  [[23.6, 68.2], [22.3, 69.1], [21.0, 72.6], [19.0, 72.8], [15.5, 73.8], [12.9, 74.8], [10.0, 76.2], [8.1, 77.5], [9.3, 79.2], [10.3, 79.9], [13.1, 80.3], [15.8, 81.0], [17.7, 83.3], [19.8, 85.8], [21.6, 87.4], [22.0, 88.9], [21.9, 89.6]],
  [[30.0, 81.0], [27.5, 88.5], [27.0, 92.0], [28.2, 97.3], [24.0, 94.2], [22.0, 92.6], [23.7, 91.2], [24.2, 89.0], [21.9, 89.6]],
  [[23.6, 68.2], [24.5, 71.0], [27.8, 70.1], [30.4, 73.9], [32.5, 74.6], [35.0, 74.1], [35.5, 77.8], [32.7, 79.3], [30.0, 81.0]],
  // Sri Lanka
  [[9.8, 80.2], [8.3, 81.4], [6.4, 81.8], [5.9, 80.6], [6.9, 79.9], [8.5, 79.8], [9.8, 80.2]],
  // Myanmar, Thailand and the Malay Peninsula
  [[21.9, 89.6], [22.0, 92.6], [20.2, 92.9], [16.4, 94.6], [16.4, 97.6], [13.0, 98.6], [9.8, 98.5], [7.9, 98.3], [6.4, 100.1], [4.6, 100.6], [2.7, 101.4], [1.4, 103.5], [1.4, 104.2], [2.8, 103.4], [4.2, 103.4], [6.1, 102.2], [6.9, 101.0], [8.4, 100.2], [10.4, 99.2], [12.6, 100.0], [13.5, 100.6], [12.6, 102.2], [10.5, 104.0], [8.6, 104.8], [10.4, 106.7], [12.2, 109.2], [16.0, 108.2], [19.0, 105.7], [21.5, 108.0]],
  // Sumatra
  [[5.6, 95.3], [3.7, 96.4], [1.0, 98.6], [-1.0, 100.4], [-3.6, 102.3], [-5.9, 104.6], [-5.6, 105.8], [-3.0, 106.1], [-1.0, 104.4], [1.6, 102.0], [2.9, 100.0], [4.3, 98.3], [5.6, 95.3]],
  // Java
  [[-6.0, 106.0], [-6.1, 108.4], [-6.8, 110.6], [-6.9, 112.6], [-7.7, 114.4], [-8.7, 114.4], [-8.2, 111.0], [-7.8, 108.7], [-7.3, 106.4], [-6.8, 105.3], [-6.0, 106.0]],
  // Borneo
  [[7.0, 116.8], [5.4, 115.4], [4.0, 113.9], [2.8, 111.4], [1.6, 110.0], [0.8, 109.0], [-1.3, 110.0], [-3.0, 111.8], [-3.5, 114.6], [-4.0, 116.1], [-2.0, 116.5], [0.6, 117.8], [1.6, 118.9], [3.8, 117.8], [5.0, 119.2], [6.9, 117.6], [7.0, 116.8]],
  // Sulawesi
  [[1.4, 125.1], [0.5, 120.2], [-0.8, 119.8], [-3.6, 119.5], [-5.6, 119.5], [-5.2, 120.4], [-2.6, 121.1], [-4.6, 123.0], [-1.0, 123.3], [0.9, 122.0], [1.4, 125.1]],
];

function toVec(lat: number, lon: number, r = R) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** A country name as a sprite. drei's <Html> made one React root per label, and those threw on unmount when you left the page. */
function Label({ text, at, hot }: { text: string; at: THREE.Vector3; hot: boolean }) {
  const [tex, w, h] = useMemo(() => {
    const px = (hot ? 11 : 9) * 4, c = document.createElement('canvas'), ctx = c.getContext('2d')!;
    const font = `600 ${px}px Inter, sans-serif`;
    ctx.font = font;
    c.width = Math.ceil(ctx.measureText(text).width) + px; c.height = Math.ceil(px * 1.6);
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#fff'; ctx.shadowBlur = px / 2;
    ctx.fillStyle = hot ? colors.textMuted : '#9A9CC0';
    ctx.fillText(text, c.width / 2, c.height / 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return [t, c.width, c.height];
  }, [text, hot]);
  const k = 0.006 / 4; // ≈ world units per screen pixel at the default zoom, canvas drawn at 4×
  return (
    <sprite position={at} scale={[w * k, h * k, 1]}>
      <spriteMaterial map={tex} transparent depthWrite={false} />
    </sprite>
  );
}

function Earth() {
  const dots = useMemo(() => {
    const pts: number[] = [];
    for (let i = 0; i < 6000; i++) {
      const y = 1 - (i / 5999) * 2, rad = Math.sqrt(1 - y * y), th = Math.PI * (3 - Math.sqrt(5)) * i;
      pts.push(Math.cos(th) * rad * R * 1.001, y * R * 1.001, Math.sin(th) * rad * R * 1.001);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  const grid = useMemo(() => {
    const pts: number[] = [];
    const seg = (a: THREE.Vector3, b: THREE.Vector3) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let lat = -75; lat <= 75; lat += 15)
      for (let lon = -180; lon < 180; lon += 3) seg(toVec(lat, lon, R * 1.002), toVec(lat, lon + 3, R * 1.002));
    for (let lon = -180; lon < 180; lon += 15)
      for (let lat = -84; lat < 84; lat += 3) seg(toVec(lat, lon, R * 1.002), toVec(lat + 3, lon, R * 1.002));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  const coast = useMemo(() => {
    const pts: number[] = [];
    for (const line of COASTS)
      for (let i = 1; i < line.length; i++) {
        const a = toVec(line[i - 1][0], line[i - 1][1], R * 1.003), b = toVec(line[i][0], line[i][1], R * 1.003);
        pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  return (
    <group>
      <mesh>
        <sphereGeometry args={[R, 64, 64]} />
        <meshBasicMaterial color="#F7F6FD" />
      </mesh>
      <lineSegments geometry={coast}>
        <lineBasicMaterial color="#6B6E9E" transparent opacity={0.75} />
      </lineSegments>
      <lineSegments geometry={grid}>
        <lineBasicMaterial color="#C9C7EA" transparent opacity={0.6} />
      </lineSegments>
      {[['India', 22, 79], ['Malaysia', 4.2, 101.9], ['Singapore', 1.35, 103.8], ['Indonesia', -2, 113], ['Thailand', 15.5, 101]].map(([label, lat, lon]) => {
        const hot = label !== 'Thailand';
        return <Label key={label as string} text={label as string} at={toVec(lat as number, lon as number, R * 1.04)} hot={hot} />;
      })}
      <points geometry={dots}>
        <pointsMaterial color="#B8B5E0" size={0.012} transparent opacity={0.8} />
      </points>
      <mesh>
        <sphereGeometry args={[R * 1.06, 64, 64]} />
        <meshBasicMaterial color={colors.blue} transparent opacity={0.08} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

const Bar = memo(function Bar({ p, maxMw, onPick, isH, setHovered, look }: { p: PhProject; maxMw: number; onPick: (id: string) => void; isH: boolean; setHovered: (id: string | null) => void; look: GlobeStyle }) {
  const [base, q] = useMemo(() => {
    const b = toVec(p.lat!, p.lon!);
    return [b, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().normalize())];
  }, [p.lat, p.lon]);
  const mw = p.capacity_mw || 40;
  const hA = 0.06 + 1.1 * Math.sqrt(mw / maxMw);
  const fill = look.fillOf ? look.fillOf(p) : p.reality_score || 0;
  const hR = Math.max(0.02, hA * fill);
  const col = look.colorOf ? look.colorOf(p) : barColor(p.reality_score || 0);
  return (
    <group position={base} quaternion={q}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(p.id); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHovered(null); document.body.style.cursor = 'default'; }}
      onClick={(e) => { e.stopPropagation(); onPick(p.id); }}>
      <mesh position={[0, hA / 2, 0]}>
        <cylinderGeometry args={[isH ? 0.02 : 0.012, isH ? 0.02 : 0.012, hA, 8]} />
        <meshBasicMaterial color={isH ? colors.ink : GHOST} transparent opacity={isH ? 0.45 : 0.55} />
      </mesh>
      <mesh position={[0, hR / 2, 0]}>
        <cylinderGeometry args={[0.009, 0.009, hR, 8]} />
        <meshBasicMaterial color={col} />
      </mesh>
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={isH ? [0.04, 0.06, 24] : [0.014, 0.022, 16]} />
        <meshBasicMaterial color={isH ? colors.ink : col} transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
});

const NO_LOOK: GlobeStyle = {};

function Spinner({ still, children }: { still: boolean; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  // gentle sway around South/South-East Asia instead of a full spin; it settles while a project is focused
  useFrame(({ clock }) => {
    if (!g.current) return;
    const want = still ? 0 : Math.sin(clock.elapsedTime * 0.15) * 0.25;
    g.current.rotation.y += (want - g.current.rotation.y) * (still ? 0.1 : 1);
  });
  return <group ref={g}>{children}</group>;
}

/** Moves the camera to `dir` (or keeps its direction) at distance `dist`, then hands control back to the user. */
function Rig({ dir, dist }: { dir: THREE.Vector3 | null; dist: number }) {
  const { camera, controls } = useThree();
  const goal = useRef<THREE.Vector3 | null>(null);
  useEffect(() => { goal.current = (dir ? dir.clone() : camera.position.clone()).normalize().multiplyScalar(dist); }, [dir, dist, camera]);
  useFrame(() => {
    const g = goal.current;
    if (!g) return;
    camera.position.lerp(g, 0.1);
    if (camera.position.distanceTo(g) < 0.01) goal.current = null;
    camera.lookAt(0, 0, 0);
    (controls as unknown as { update?: () => void } | null)?.update?.();
  });
  return null;
}

const zoomBtn: React.CSSProperties = { width: 32, height: 32, borderRadius: radii.pill, border: `1px solid ${colors.borderLight}`, background: colors.white, color: colors.ink, fontSize: 18, lineHeight: 1, cursor: 'pointer', boxShadow: shadow };

export default function RealityGlobe({ projects, onPick, height = 460, look = NO_LOOK, focusId = null, radius = 16 }: {
  projects: PhProject[]; onPick: (id: string) => void; height?: number | string; look?: GlobeStyle;
  /** fly to this project and keep the globe still (Explore) */
  focusId?: string | null;
  radius?: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [dist, setDist] = useState(6);
  const box = useRef<HTMLDivElement>(null);
  // Ctrl + wheel zooms (as on maps); a plain wheel keeps scrolling the page. Native listener: React's wheel handler is passive.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setDist((d) => Math.min(8, Math.max(3, d + Math.sign(e.deltaY) * 0.4)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); document.body.style.cursor = 'default'; };
  }, []);
  const placed = useMemo(() => projects.filter((p) => p.lat != null && p.lon != null), [projects]);
  // jitter projects that share a city so their bars don't overlap
  const jittered = useMemo(() => {
    const seen: Record<string, number> = {};
    return placed.map((p) => {
      const k = `${p.lat},${p.lon}`; const n = (seen[k] = (seen[k] || 0) + 1) - 1;
      const [lat, lon] = spreadSpot(p.lat!, p.lon!, n);
      return { ...p, lat, lon };
    });
  }, [placed]);
  const maxMw = Math.max(200, ...placed.map((p) => p.capacity_mw || 0));
  // look at South / South-East Asia
  const cam = toVec(14, 92, 6);
  const focused = focusId ? jittered.find((p) => p.id === focusId) : undefined;
  const dir = useMemo(() => (focused ? toVec(focused.lat!, focused.lon!) : null), [focused?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusId) setDist((d) => Math.min(d, 4.4)); }, [focusId]);
  // shortcut: the canvas stayed at its 300×150 default until the window resized, so nudge one resize after mount;
  // replace with the root cause if it is found in @react-three/fiber's measuring
  useEffect(() => { const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 60); return () => clearTimeout(t); }, []);
  // the hover card follows the mouse through a ref, so moving the mouse never re-renders the globe
  const mouse = useRef({ x: 0, y: 0 });
  const tip = useRef<HTMLDivElement>(null);
  const hp = hovered ? jittered.find((p) => p.id === hovered) : undefined;
  const hcol = hp ? (look.colorOf ? look.colorOf(hp) : barColor(hp.reality_score || 0)) : '';
  return (
    <div ref={box} role="img" aria-label={`3D globe with ${placed.length} projects as bars. Use the project list to open one.`} style={{ height, borderRadius: radius, overflow: 'hidden', background: `radial-gradient(ellipse at center, #FFFFFF 0%, ${colors.lavender} 75%)`, position: 'relative' }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mouse.current = { x: e.clientX - r.left, y: e.clientY - r.top };
        if (tip.current) { tip.current.style.left = `${mouse.current.x}px`; tip.current.style.top = `${mouse.current.y - 14}px`; }
      }}>
      <Canvas flat camera={{ position: [cam.x, cam.y, cam.z], fov: 40 }} onPointerMissed={() => setHovered(null)}>
        <ambientLight intensity={1.6} />
        <directionalLight position={[5, 5, 5]} intensity={0.8} />
        <Spinner still={!!focusId}>
          <Earth />
          {jittered.map((p) => <Bar key={p.id} p={p} maxMw={maxMw} onPick={onPick} isH={(hovered ?? focusId) === p.id} setHovered={setHovered} look={look} />)}
        </Spinner>
        {/* enableZoom off: OrbitControls leaves the wheel alone; Ctrl + wheel is handled above */}
        <OrbitControls makeDefault enablePan={false} enableZoom={false} rotateSpeed={0.5} />
        <Rig dir={dir} dist={dist} />
      </Canvas>
      <div style={{ position: 'absolute', left: 12, top: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button type="button" aria-label="Zoom in" style={zoomBtn} onClick={() => setDist((d) => Math.max(3, d - 0.5))}>+</button>
        <button type="button" aria-label="Zoom out" style={zoomBtn} onClick={() => setDist((d) => Math.min(8, d + 0.5))}>−</button>
      </div>
      {hp && (
        <div ref={tip} style={{ position: 'absolute', left: mouse.current.x, top: mouse.current.y - 14, transform: 'translate(-50%, -100%)', pointerEvents: 'none', background: colors.white, boxShadow: shadow, border: `1px solid ${colors.borderLight}`, borderRadius: 12, padding: '8px 12px', color: colors.ink, fontSize: 12.5, whiteSpace: 'nowrap', fontFamily: 'Inter, sans-serif', lineHeight: 1.5 }}>
          <b>{hp.name}</b><br />
          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: hcol, marginRight: 6 }} />
          {hp.capacity_mw ? `${fmtMW(hp.capacity_mw)} announced` : 'size not stated'} · {look.detailOf ? look.detailOf(hp) : `${Math.round((hp.reality_score || 0) * 100)}% real`}<br />
          <span style={{ color: colors.textMuted }}>{[hp.stage_name, hp.city || hp.country].filter(Boolean).join(' · ')}</span>
        </div>
      )}
      <div style={{ position: 'absolute', left: 14, right: 14, bottom: 12, width: 'fit-content', maxWidth: 'calc(100% - 28px)', fontSize: 12.5, color: colors.ink, lineHeight: 1.6, background: 'rgba(255,255,255,0.9)', borderRadius: 14, padding: '5px 14px', boxShadow: shadow }}>
        {look.legend ?? (<>
          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: GHOST, marginRight: 6 }} />announced MW (pale bar)
          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: colors.blueDeep, margin: '0 6px 0 14px' }} />reality-weighted MW (solid bar and ring)
          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: colors.peachDeep, margin: '0 6px 0 14px' }} />phantom risk: score under 45%
        </>)}
        <div style={{ color: colors.textMuted }}>Drag to rotate · Ctrl + wheel or + / − to zoom · click a bar to open it · the dark ring marks the chosen project</div>
      </div>
    </div>
  );
}
