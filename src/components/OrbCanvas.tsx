import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { Mesh } from "three";
import { usePageVisible } from "../hooks/usePageVisible";
import { useReducedMotion } from "../hooks/useReducedMotion";

interface OrbProps {
  active: boolean;
  reducedMotion: boolean;
}

function OrbMesh({ active, reducedMotion }: OrbProps) {
  const mesh = useRef<Mesh>(null);

  useFrame((state, delta) => {
    if (!mesh.current || reducedMotion) return;
    const speed = active ? 1.9 : 0.55;
    mesh.current.rotation.y += delta * speed * 0.5;
    mesh.current.rotation.x += delta * speed * 0.22;
    const pulse = active ? 1 + Math.sin(state.clock.elapsedTime * 4) * 0.06 : 1;
    mesh.current.scale.setScalar(pulse);
  });

  return (
    <mesh ref={mesh}>
      <icosahedronGeometry args={[1.15, 4]} />
      <meshStandardMaterial
        color={active ? "#5468ff" : "#7b8aff"}
        roughness={0.32}
        metalness={0.12}
        wireframe={false}
      />
    </mesh>
  );
}

export function OrbCanvas({ active }: { active: boolean }): ReactElement {
  const reducedMotion = useReducedMotion();
  const visible = usePageVisible();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      setInView(entries[0]?.isIntersecting ?? true);
    });
    io.observe(el);
    return () => { io.disconnect(); };
  }, []);

  const animate = visible && inView && !reducedMotion;

  return (
    <div ref={wrapRef} className="orb-canvas-wrap" data-animating={animate ? "true" : "false"}>
      <Canvas
        camera={{ position: [0, 0, 3.6], fov: 45 }}
        dpr={[1, 1.5]}
        frameloop={animate ? "always" : "demand"}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        aria-hidden="true"
      >
        <ambientLight intensity={0.9} />
        <directionalLight position={[3, 4, 3]} intensity={1.4} />
        <pointLight position={[-3, -2, 2]} intensity={0.7} color="#0fae8e" />
        <OrbMesh active={active} reducedMotion={reducedMotion} />
      </Canvas>
    </div>
  );
}
