"use client";

import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import type { Group } from "three";
import type { RiskLevel } from "@/lib/colors";

const RISK_HEX: Record<RiskLevel, string> = {
  green: "#32A467",
  amber: "#D4A574",
  red: "#E76A6E",
};

const WARM = "#D4A574";
const WARM_DIM = "#A07850";

type Props = {
  riskLevel?: RiskLevel;
};

export function BusHologram({ riskLevel }: Props) {
  const color = riskLevel ? RISK_HEX[riskLevel] : WARM;

  return (
    <div className="w-full h-full relative">
      {/* Hologram base glow */}
      <div
        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[140px] h-[35px] z-0"
        style={{
          background: `radial-gradient(ellipse at center, ${color}18 0%, transparent 70%)`,
        }}
      />

      {/* Label */}
      <div className="absolute bottom-0 left-0 right-0 text-center z-10">
        <span className="text-[7px] font-mono uppercase tracking-[0.2em] text-[var(--accent-gold-dim)]">
          {riskLevel ? `${riskLevel.toUpperCase()}` : "STANDBY"}
        </span>
      </div>

      {/* 3D Canvas */}
      <Canvas
        camera={{ position: [3, 2, 3], fov: 35, near: 0.1, far: 100 }}
        style={{ background: "transparent" }}
        gl={{ alpha: true, antialias: true }}
        dpr={[1, 2]}
      >
        <ambientLight intensity={0.25} />
        <pointLight position={[5, 5, 5]} intensity={0.7} color={color} />
        <pointLight position={[-3, 2, -3]} intensity={0.3} color={WARM_DIM} />

        <Float speed={1.5} rotationIntensity={0.2} floatIntensity={0.4}>
          <BusModel color={color} />
        </Float>

        {/* Platform ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.6, 0]}>
          <ringGeometry args={[1.2, 1.35, 32]} />
          <meshBasicMaterial color={color} transparent opacity={0.1} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.6, 0]}>
          <ringGeometry args={[0.8, 0.85, 32]} />
          <meshBasicMaterial color={color} transparent opacity={0.06} />
        </mesh>
      </Canvas>
    </div>
  );
}

function BusModel({ color }: { color: string }) {
  const groupRef = useRef<Group>(null);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.4;
    }
  });

  return (
    <group ref={groupRef} scale={0.6}>
      {/* Main body */}
      <mesh position={[0, 0.15, 0]}>
        <boxGeometry args={[2.4, 0.7, 0.8]} />
        <meshStandardMaterial
          color={color}
          transparent
          opacity={0.2}
          wireframe
        />
      </mesh>

      {/* Solid inner body */}
      <mesh position={[0, 0.15, 0]}>
        <boxGeometry args={[2.3, 0.6, 0.7]} />
        <meshStandardMaterial
          color={color}
          transparent
          opacity={0.06}
        />
      </mesh>

      {/* Upper deck */}
      <mesh position={[0, 0.65, 0]}>
        <boxGeometry args={[2.2, 0.5, 0.75]} />
        <meshStandardMaterial
          color={color}
          transparent
          opacity={0.15}
          wireframe
        />
      </mesh>

      {/* Roof */}
      <mesh position={[0, 0.95, 0]}>
        <boxGeometry args={[2.1, 0.08, 0.7]} />
        <meshStandardMaterial color={color} transparent opacity={0.25} />
      </mesh>

      {/* Windshield front */}
      <mesh position={[1.15, 0.5, 0]}>
        <boxGeometry args={[0.05, 0.8, 0.65]} />
        <meshStandardMaterial color={WARM} transparent opacity={0.12} />
      </mesh>

      {/* Windshield rear */}
      <mesh position={[-1.15, 0.5, 0]}>
        <boxGeometry args={[0.05, 0.8, 0.65]} />
        <meshStandardMaterial color={WARM} transparent opacity={0.08} />
      </mesh>

      {/* Windows - left side */}
      {[-0.7, -0.2, 0.3, 0.8].map((x, i) => (
        <mesh key={`wl-${i}`} position={[x, 0.55, 0.38]}>
          <boxGeometry args={[0.35, 0.3, 0.02]} />
          <meshStandardMaterial color={WARM} transparent opacity={0.1} />
        </mesh>
      ))}

      {/* Windows - right side */}
      {[-0.7, -0.2, 0.3, 0.8].map((x, i) => (
        <mesh key={`wr-${i}`} position={[x, 0.55, -0.38]}>
          <boxGeometry args={[0.35, 0.3, 0.02]} />
          <meshStandardMaterial color={WARM} transparent opacity={0.1} />
        </mesh>
      ))}

      {/* Wheels */}
      {[
        [0.8, -0.25, 0.42],
        [0.8, -0.25, -0.42],
        [-0.7, -0.25, 0.42],
        [-0.7, -0.25, -0.42],
      ].map(([x, y, z], i) => (
        <mesh key={`wheel-${i}`} position={[x, y, z]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 0.06, 12]} />
          <meshStandardMaterial color={color} transparent opacity={0.35} />
        </mesh>
      ))}

      {/* Headlights — warm glow */}
      <mesh position={[1.2, 0.05, 0.25]}>
        <sphereGeometry args={[0.05, 8, 8]} />
        <meshStandardMaterial color={WARM} emissive={WARM} emissiveIntensity={1.5} />
      </mesh>
      <mesh position={[1.2, 0.05, -0.25]}>
        <sphereGeometry args={[0.05, 8, 8]} />
        <meshStandardMaterial color={WARM} emissive={WARM} emissiveIntensity={1.5} />
      </mesh>
    </group>
  );
}
