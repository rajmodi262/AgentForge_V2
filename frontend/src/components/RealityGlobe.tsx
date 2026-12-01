/**
 * Reality Globe — every project is a bar on a 3D globe.
 *
 * Ghost (translucent) bar height = announced MW. Solid inner bar = reality-
 * weighted MW (announced × reality score). The gap between the two is the
 * "phantom" capacity. Click a bar to open the project dossier.
 */
import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { fmtMW, scoreColor } from '../services/phantom';

/** The few fields the globe needs — so the dashboard, the time machine and the power view can all feed it. */
export interface GlobeItem {
  id: string; name: string; lat: number | null; lon: number | null; capacity_mw: number | null; reality_score: number;
  stage_name?: string; city?: string | null; country?: string | null;
}
type PhProject = GlobeItem;
export interface GlobeStyle {
  /** colour of the solid bar and base ring (default: by reality score) */
  colorOf?: (p: GlobeItem) => string;
  /** how much of the announced bar is filled, 0–1 (default: the reality score) */
  fillOf?: (p: GlobeItem) => number;
  /** second line of the hover card */
  detailOf?: (p: GlobeItem) => string;
  legend?: React.ReactNode;
}

const R = 2;

function toVec(lat: number, lon: number, r = R) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** A country name as a sprite. drei's <Html> made one React root per label, and those threw on unmount when you left the page. */
function Label({ text, at, hot }: { text: string; at: THREE.Vector3; hot: boolean }) {
  const [tex, w, h] = useMemo(() => {
    const px = (hot ? 11 : 9) * 4, c = document.createElement('canvas'), ctx = c.getContext('2d')!;
    const font = `${px}px "JetBrains Mono", monospace`;
    ctx.font = font;
    const spaced = text.split('').join(' ');
    c.width = Math.ceil(ctx.measureText(spaced).width) + px; c.height = Math.ceil(px * 1.6);
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#000'; ctx.shadowBlur = px / 2;
    ctx.fillStyle = hot ? '#c4b5fd' : '#4b4670';
    ctx.fillText(spaced, c.width / 2, c.height / 2);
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
  return (
    <group>
      <mesh>
        <sphereGeometry args={[R, 64, 64]} />
        <meshStandardMaterial color="#0b0a1a" emissive="#1a1038" emissiveIntensity={0.35} roughness={0.9} />
      </mesh>
      <lineSegments geometry={grid}>
        <lineBasicMaterial color="#4c3b9e" transparent opacity={0.35} />
      </lineSegments>
      {[['INDIA', 22, 79], ['MALAYSIA', 4.2, 101.9], ['SINGAPORE', 1.35, 103.8], ['INDONESIA', -2, 113], ['THAILAND', 15.5, 101]].map(([label, lat, lon]) => {
        const hot = label === 'INDIA' || label === 'MALAYSIA';
        return <Label key={label as string} text={label as string} at={toVec(lat as number, lon as number, R * 1.01)} hot={hot} />;
      })}
      <points geometry={dots}>
        <pointsMaterial color="#3b2d7a" size={0.012} transparent opacity={0.8} />
      </points>
      <mesh>
        <sphereGeometry args={[R * 1.06, 64, 64]} />
        <meshBasicMaterial color="#7c3aed" transparent opacity={0.06} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

function Bar({ p, maxMw, onPick, hovered, setHovered, look }: { p: PhProject; maxMw: number; onPick: (id: string) => void; hovered: string | null; setHovered: (id: string | null) => void; look: GlobeStyle }) {
  const base = toVec(p.lat!, p.lon!);
  const up = base.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  const mw = p.capacity_mw || 40;
  const hA = 0.06 + 1.1 * Math.sqrt(mw / maxMw);
  const fill = look.fillOf ? look.fillOf(p) : p.reality_score || 0;
  const hR = Math.max(0.02, hA * fill);
  const col = look.colorOf ? look.colorOf(p) : scoreColor(p.reality_score || 0);
  const isH = hovered === p.id;
  return (
    <group position={base} quaternion={q}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(p.id); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHovered(null); document.body.style.cursor = 'default'; }}
      onClick={(e) => { e.stopPropagation(); onPick(p.id); }}>
      <mesh position={[0, hA / 2, 0]}>
        <cylinderGeometry args={[0.022, 0.022, hA, 10]} />
        <meshBasicMaterial color="#c4b5fd" transparent opacity={isH ? 0.45 : 0.18} />
      </mesh>
      <mesh position={[0, hR / 2, 0]}>
        <cylinderGeometry args={[0.014, 0.014, hR, 10]} />
        <meshBasicMaterial color={col} />
      </mesh>
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.03, 0.045, 24]} />
        <meshBasicMaterial color={col} transparent opacity={0.8} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function Spinner({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  // gentle sway around South/South-East Asia instead of a full spin, so the region stays in view
  useFrame(({ clock }) => { if (g.current) g.current.rotation.y = Math.sin(clock.elapsedTime * 0.15) * 0.25; });
  return <group ref={g}>{children}</group>;
}

export default function RealityGlobe({ projects, onPick, height = 460, look = {} }: { projects: PhProject[]; onPick: (id: string) => void; height?: number; look?: GlobeStyle }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const placed = useMemo(() => projects.filter((p) => p.lat != null && p.lon != null), [projects]);
  // jitter projects that share a city so their bars don't overlap
  const jittered = useMemo(() => {
    const seen: Record<string, number> = {};
    return placed.map((p) => {
      const k = `${p.lat},${p.lon}`; const n = (seen[k] = (seen[k] || 0) + 1) - 1;
      const a = n * 2.4, d = n ? 0.25 + 0.12 * Math.sqrt(n) : 0;
      return { ...p, lat: p.lat! + Math.sin(a) * d, lon: p.lon! + Math.cos(a) * d };
    });
  }, [placed]);
  const maxMw = Math.max(200, ...placed.map((p) => p.capacity_mw || 0));
  // look at South / South-East Asia
  const cam = toVec(14, 92, 4.6);
  // the hover card follows the mouse through a ref, so moving the mouse never re-renders the globe
  const mouse = useRef({ x: 0, y: 0 });
  const tip = useRef<HTMLDivElement>(null);
  const hp = hovered ? jittered.find((p) => p.id === hovered) : undefined;
  const hcol = hp ? (look.colorOf ? look.colorOf(hp) : scoreColor(hp.reality_score || 0)) : '';
  return (
    <div style={{ height, borderRadius: 16, overflow: 'hidden', background: 'radial-gradient(ellipse at center, #140d2e 0%, #05040b 70%)', position: 'relative' }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mouse.current = { x: e.clientX - r.left, y: e.clientY - r.top };
        if (tip.current) { tip.current.style.left = `${mouse.current.x}px`; tip.current.style.top = `${mouse.current.y - 14}px`; }
      }}>
      <Canvas camera={{ position: [cam.x, cam.y, cam.z], fov: 40 }} onPointerMissed={() => setHovered(null)}>
        <ambientLight intensity={0.6} />
        <pointLight position={[5, 5, 5]} intensity={40} color="#a78bfa" />
        <Spinner>
          <Earth />
          {jittered.map((p) => <Bar key={p.id} p={p} maxMw={maxMw} onPick={onPick} hovered={hovered} setHovered={setHovered} look={look} />)}
        </Spinner>
        <OrbitControls enablePan={false} minDistance={3} maxDistance={8} rotateSpeed={0.5} />
      </Canvas>
      {hp && (
        <div ref={tip} style={{ position: 'absolute', left: mouse.current.x, top: mouse.current.y - 14, transform: 'translate(-50%, -100%)', pointerEvents: 'none', background: 'rgba(10,8,20,0.92)', border: `1px solid ${hcol}`, borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 12, whiteSpace: 'nowrap', fontFamily: 'Inter, sans-serif' }}>
          <b>{hp.name}</b><br />
          {hp.capacity_mw ? `${fmtMW(hp.capacity_mw)} announced` : 'size not stated'} ·<span style={{ color: hcol }}>{look.detailOf ? look.detailOf(hp) : `${Math.round((hp.reality_score || 0) * 100)}% real`}</span><br />
          <span style={{ color: '#94a3b8' }}>{[hp.stage_name, hp.city || hp.country].filter(Boolean).join(' · ')}</span>
        </div>
      )}
      <div style={{ position: 'absolute', left: 14, bottom: 12, fontSize: 11, color: '#94a3b8', fontFamily: 'JetBrains Mono, monospace', lineHeight: 1.6 }}>
        {look.legend ?? (<>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#c4b5fd', opacity: 0.4, marginRight: 6 }} />announced MW
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#10b981', margin: '0 6px 0 14px' }} />reality-weighted MW · drag to rotate · click a bar
        </>)}
      </div>
    </div>
  );
}
