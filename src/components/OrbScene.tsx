import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactElement, type RefObject } from "react";
import {
  CanvasTexture,
  Color,
  PMREMGenerator,
  SphereGeometry,
  type Mesh,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

export interface OrbSceneProps {
  orbState: OrbState;
  animate: boolean;
  speakingLevelRef?: RefObject<number>;
  onContextLost: () => void;
}

function createContactShadowTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(10, 22, 48, 0.36)");
    grad.addColorStop(0.55, "rgba(10, 22, 48, 0.14)");
    grad.addColorStop(1, "rgba(10, 22, 48, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Smooth continuous 3D harmonic noise displacement (periodic, seamless normals). */
function harmonicNoise(x: number, y: number, z: number, t: number): number {
  return (
    Math.sin(x * 2.2 + t * 1.15) * Math.cos(y * 2.1 - t * 0.9) * 0.5 +
    Math.sin(z * 2.7 + t * 0.85) * Math.cos(x * 1.9 + y * 1.7 + t * 0.6) * 0.32 +
    Math.sin((x + y + z) * 3.1 - t * 1.35) * 0.18
  );
}

function pickSegments(gl?: { getContext: () => WebGLRenderingContext | WebGL2RenderingContext }): [number, number] {
  if (typeof window === "undefined") return [24, 18];
  const lowCores = typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 4;
  const smallScreen = window.innerWidth <= 720;
  let software = false;
  if (gl) {
    try {
      const ctx = gl.getContext();
      const dbg = ctx.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const renderer = String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
        software = /swiftshader|llvmpipe|software|mesa offscreen/i.test(renderer);
      }
    } catch {
      // Ignore restricted renderer queries.
    }
  }
  if (software) return [16, 12];
  return lowCores || smallScreen ? [20, 14] : [28, 20];
}

function LocalEnvironment(): null {
  const { gl, scene, invalidate } = useThree();

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const target = pmrem.fromScene(roomEnv, 0.04);
    const prevEnv = scene.environment;
    scene.environment = target.texture;
    // Trigger a frame immediately so frameloop="demand" (reduced motion / paused) paints the lit orb.
    invalidate();

    return () => {
      scene.environment = prevEnv;
      target.dispose();
      roomEnv.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);

  return null;
}

interface OrbRigProps {
  orbState: OrbState;
  animate: boolean;
  speakingLevelRef?: RefObject<number>;
}

function OrbRig({ orbState, animate, speakingLevelRef }: OrbRigProps): ReactElement {
  const { gl } = useThree();
  const outerMeshRef = useRef<Mesh>(null);
  const coreMeshRef = useRef<Mesh>(null);
  const outerMatRef = useRef<MeshPhysicalMaterial>(null);
  const coreMatRef = useRef<MeshStandardMaterial>(null);
  const smoothLevelRef = useRef(0);
  const phaseRef = useRef(0);
  const noiseAccumRef = useRef(0);

  const [wSeg, hSeg] = useMemo(() => pickSegments(gl), [gl]);

  const geometryData = useMemo(() => {
    const outerGeo = new SphereGeometry(1.02, wSeg, hSeg);
    const coreGeo = new SphereGeometry(0.56, Math.max(16, Math.floor(wSeg * 0.6)), Math.max(12, Math.floor(hSeg * 0.6)));
    const posAttr = outerGeo.getAttribute("position");
    const basePositions = new Float32Array(posAttr.array as Float32Array);
    return { outerGeo, coreGeo, basePositions };
  }, [wSeg, hSeg]);

  const shadowTex = useMemo(() => createContactShadowTexture(), []);

  const targetColors = useMemo(() => ({
    idle: new Color("#3f78d8"),
    listening: new Color("#2563c9"),
    thinking: new Color("#5790e6"),
    speaking: new Color("#0a7c65"),
  }), []);

  const coreColors = useMemo(() => ({
    idle: new Color("#8bb8ff"),
    listening: new Color("#ff7456"),
    thinking: new Color("#5790e6"),
    speaking: new Color("#2cd3b1"),
  }), []);

  useEffect(() => {
    return () => {
      geometryData.outerGeo.dispose();
      geometryData.coreGeo.dispose();
      shadowTex.dispose();
    };
  }, [geometryData, shadowTex]);

  useFrame((_, rawDelta) => {
    const outer = outerMeshRef.current;
    const core = coreMeshRef.current;
    if (!outer || !core) return;

    const delta = Math.min(rawDelta, 0.05);
    let rawLevel = 0;
    if (orbState === "listening") {
      rawLevel = Number(document.documentElement.style.getPropertyValue("--mic-level")) || 0;
    } else if (orbState === "speaking") {
      rawLevel = speakingLevelRef?.current ?? 0;
    }
    smoothLevelRef.current += (rawLevel - smoothLevelRef.current) * Math.min(1, delta * 14);
    const lvl = animate ? smoothLevelRef.current : 0;

    const speed =
      orbState === "thinking" ? 2.4
        : orbState === "speaking" ? 1.55 + lvl * 1.4
          : orbState === "listening" ? 1.2 + lvl * 1.6
            : 0.55;

    if (animate) {
      phaseRef.current += delta * speed;
    }
    const t = phaseRef.current;

    const dispAmp =
      orbState === "thinking" ? 0.11
        : orbState === "speaking" ? 0.045 + lvl * 0.16
          : orbState === "listening" ? 0.035 + lvl * 0.14
            : 0.028;

    const posAttr = geometryData.outerGeo.getAttribute("position");
    const arr = posAttr.array as Float32Array;
    const base = geometryData.basePositions;

    if (animate) {
      noiseAccumRef.current += delta;
      // Only mutate vertices when actively reacting (listening/thinking/speaking), throttled to ~24 fps
      // so mid-range phones stay cool and smooth while idle breathes via GPU transform.
      if (orbState !== "idle" && noiseAccumRef.current >= 1 / 24) {
        noiseAccumRef.current = 0;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = base[i] ?? 0;
          const by = base[i + 1] ?? 0;
          const bz = base[i + 2] ?? 0;
          const n = harmonicNoise(bx, by, bz, t);
          const factor = 1 + n * dispAmp;
          arr[i] = bx * factor;
          arr[i + 1] = by * factor;
          arr[i + 2] = bz * factor;
        }
        posAttr.needsUpdate = true;
        geometryData.outerGeo.computeVertexNormals();
      }
    }

    const breath = animate
      ? (orbState === "idle" ? 1 + Math.sin(t * 1.4) * 0.03 : 1 + lvl * 0.09)
      : 1;
    outer.scale.setScalar(breath);

    if (animate) {
      outer.rotation.y += delta * (orbState === "thinking" ? 0.9 : 0.28);
      outer.rotation.x = Math.sin(t * 0.5) * (orbState === "thinking" ? 0.26 : 0.08);
      core.rotation.y -= delta * (orbState === "thinking" ? 1.3 : 0.35);
    }

    const coreScale = 0.94 + Math.sin(t * 1.8) * 0.05 + lvl * 0.18;
    core.scale.setScalar(animate ? coreScale : 1);

    if (outerMatRef.current) {
      outerMatRef.current.color.lerp(targetColors[orbState], animate ? Math.min(1, delta * 5) : 1);
    }
    if (coreMatRef.current) {
      coreMatRef.current.color.lerp(coreColors[orbState], animate ? Math.min(1, delta * 5) : 1);
      coreMatRef.current.emissive.lerp(coreColors[orbState], animate ? Math.min(1, delta * 5) : 1);
      coreMatRef.current.emissiveIntensity =
        orbState === "idle" ? 0.85 : orbState === "thinking" ? 1.35 : 0.95 + lvl * 1.25;
    }
  });

  return (
    <group position={[0, 0.08, 0]}>
      <mesh ref={outerMeshRef} geometry={geometryData.outerGeo}>
        <meshPhysicalMaterial
          ref={outerMatRef}
          color="#3f78d8"
          roughness={0.22}
          metalness={0.08}
          clearcoat={1}
          clearcoatRoughness={0.12}
          iridescence={0.6}
          iridescenceIOR={1.35}
          iridescenceThicknessRange={[120, 420]}
          transparent
          opacity={0.86}
        />
      </mesh>
      <mesh ref={coreMeshRef} geometry={geometryData.coreGeo}>
        <meshStandardMaterial
          ref={coreMatRef}
          color="#8bb8ff"
          emissive="#8bb8ff"
          emissiveIntensity={0.85}
          roughness={0.25}
          metalness={0}
          transparent
          opacity={0.9}
        />
      </mesh>
      <mesh position={[0, -1.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.1, 2.1]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

export default function OrbScene({
  orbState,
  animate,
  speakingLevelRef,
  onContextLost,
}: OrbSceneProps): ReactElement {
  return (
    <Canvas
      camera={{ position: [0, 0.06, 3.65], fov: 44 }}
      dpr={[1, 1.5]}
      frameloop={animate ? "always" : "demand"}
      gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
      aria-hidden="true"
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (ev) => {
          ev.preventDefault();
          onContextLost();
        });
      }}
    >
      <LocalEnvironment />
      <ambientLight intensity={0.45} />
      <directionalLight position={[3, 4, 3]} intensity={1.25} color="#ffffff" />
      {/* Cool rim light separating the orb from deep navy or light backgrounds */}
      <directionalLight position={[-3.5, 2.2, -3]} intensity={1.4} color="#8bb8ff" />
      <pointLight position={[2.2, -2, -1.5]} intensity={0.7} color="#2cd3b1" />
      <OrbRig orbState={orbState} animate={animate} speakingLevelRef={speakingLevelRef} />
    </Canvas>
  );
}
