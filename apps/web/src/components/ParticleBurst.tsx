import { useEffect, useState } from 'react';
import Particles, { initParticlesEngine } from '@tsparticles/react';
import { loadSlim } from '@tsparticles/slim';

let engineReady = false;

export function ParticleBurst({ active }: { active: boolean }) {
  const [ready, setReady] = useState(engineReady);

  useEffect(() => {
    if (engineReady) return;
    initParticlesEngine(async (engine) => {
      await loadSlim(engine);
    }).then(() => {
      engineReady = true;
      setReady(true);
    });
  }, []);

  if (!active || !ready) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      <Particles
        id="duozen-match-burst"
        options={{
          fullScreen: { enable: false },
          fpsLimit: 60,
          particles: {
            number: { value: 45 },
            color: { value: ['#9d4edd', '#c77dff', '#ff79c6', '#e0def4'] },
            shape: { type: 'circle' },
            opacity: {
              value: { min: 0.2, max: 0.9 },
              animation: { enable: true, speed: 1.5, destroy: 'min' },
            },
            size: { value: { min: 3, max: 8 } },
            move: {
              enable: true,
              speed: { min: 6, max: 16 },
              direction: 'none',
              outModes: { default: 'destroy' },
              gravity: { enable: true, acceleration: 8 },
            },
          },
          detectRetina: true,
        }}
        className="h-full w-full"
      />
    </div>
  );
}
