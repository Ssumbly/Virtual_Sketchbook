"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type * as THREE from "three";
import { COVER_LIP, COVER_T, PAGE_H, PAGE_W } from "@/lib/book-math";
import { BookModel } from "@/lib/book-model";
import type { Cover } from "@/lib/covers";
import type { Drawing } from "@/lib/drawings";

interface Props {
  drawings: Drawing[];
  position: number;
  cover: Cover;
  title: string;
}

function Book({ drawings, position, cover, title }: Props) {
  const invalidate = useThree((state) => state.invalidate);
  const holder = useRef<THREE.Group>(null);
  const book = useRef<BookModel | null>(null);
  const turns = useRef<number[]>([]); // kept when the drawings change, so the book stays open
  const moving = useRef(false);

  useEffect(() => {
    const model = new BookModel(drawings, invalidate, turns.current);
    const parent = holder.current;
    book.current = model;
    parent?.add(model.group);
    return () => {
      turns.current = model.turns;
      parent?.remove(model.group);
      model.dispose();
    };
  }, [drawings, invalidate]);

  useEffect(() => {
    book.current?.setCover(cover, title);
    invalidate();
  }, [drawings, cover, title, invalidate]);

  useEffect(() => {
    book.current?.goTo(position);
    invalidate();
  }, [drawings, position, invalidate]);

  useFrame((_, delta) => {
    // After an idle spell the first delta covers the whole spell, so ignore it. Later ones are
    // capped generously: a slow computer should drop frames, not flip in slow motion.
    const dt = moving.current ? Math.min(delta, 0.1) : 1 / 60;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    moving.current = book.current?.step(still ? 100 : dt) ?? false;
    if (moving.current) invalidate();
  });

  return <group ref={holder} />;
}

/** Stand far enough back to fit the open book in any window. */
function Framing() {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const { width, height } = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const forHeight = (PAGE_H + 1.5) / 2 / half;
    const forWidth = (PAGE_W + COVER_LIP + 0.6) / half / (width / height);
    const distance = Math.max(forHeight, forWidth);
    camera.position.set(0, -distance * 0.3, distance * 0.955);
    camera.lookAt(0, 0.1, 0);
    invalidate();
  }, [camera, width, height, invalidate]);
  return null;
}

export default function BookScene(props: Props) {
  return (
    <Canvas flat shadows="percentage" frameloop="demand" dpr={[1, 2]} camera={{ fov: 32 }}>
      <ambientLight intensity={1.75} />
      <directionalLight
        position={[-4, 5, 9]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-camera-far={20}
        shadow-normalBias={0.02}
        shadow-radius={5}
      />
      <mesh position={[0, 0, -COVER_T / 2 - 0.004]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        {/* Only the shadow is drawn, so the page itself is the desk. */}
        <shadowMaterial color="#3a2a20" opacity={0.3} />
      </mesh>
      <Framing />
      <Book {...props} />
    </Canvas>
  );
}
