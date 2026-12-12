import { Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { holdSceneReady } from '@/components/canvas/readiness';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { FLASK } from '@/components/flask/flask.constants';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { DISPLAY_FONT_URL, MANIFESTO_WORDS, PALETTE } from '@/config/experience';
import { mix } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { WORD_ENTER, WORD_EXIT, WORD_HOLD_END, wordPop, wordReducedOpacity, wordScreenY, type WordKeys } from './wordTimeline';

// Mots géants du manifeste : textes troika DANS la scène, derrière le ballon, pour que le
// verre les réfracte (effet loupe) en plus de leur passage visible autour de la fiole.

/** Fiole au repos (repère monde) : centre du ballon et sommet de la lèvre. */
const REST_OFFSET_Y = -(FLASK.topY + FLASK.bottomY) / 2;
const BALL_REST_Y = REST_OFFSET_Y;
const TOP_REST_Y = FLASK.topY + REST_OFFSET_Y;
/** Marge sous l'en-tête (fraction de hauteur d'écran). */
const HEADER_SAFE = 0.085;

/** Glyphes préparés d'avance (atlas SDF) : aucun calcul au premier passage d'un mot. */
const CHARACTERS = Array.from(new Set(MANIFESTO_WORDS.map((word) => word.text).join(''))).join('');

/** Sous-ensemble utile de l'objet troika (non typé par drei). */
interface TroikaText extends THREE.Mesh {
  fillOpacity: number;
  color: THREE.Color | string | number;
  textRenderInfo?: { blockBounds: [number, number, number, number] };
}

export function ManifestoWords() {
  const meshes = useRef<(TroikaText | null)[]>([]);
  const bounds = useRef(MANIFESTO_WORDS.map(() => ({ width: 0, height: 0 })));
  const keys = useRef<WordKeys>({ enter: 0, below: 0, ball: 0, top: 0, exit: 0 });
  // Précompilation des shaders seulement une fois les textes synchronisés (matériau troika stable)
  const releaseHold = useRef<(() => void) | null>(null);
  const releaseIfSynced = () => {
    if (bounds.current.every((box) => box.width > 0)) releaseHold.current?.();
  };
  useEffect(() => {
    releaseHold.current = holdSceneReady();
    releaseIfSynced();
    return () => releaseHold.current?.();
  }, []);
  const colors = useMemo(
    () => ({ ink: new THREE.Color(PALETTE.ink), light: new THREE.Color('#E6E6EE'), current: new THREE.Color() }),
    [],
  );

  useFrame((_, delta) => {
    const tuning = useTuning.getState().words;
    const reduced = useLab.getState().reducedMotion;
    const progress = scrollRuntime.manifesto;
    const leave = THREE.MathUtils.smoothstep(scrollRuntime.recipe, 0.05, 0.7);
    const view = viewRuntime;
    // Hauteur visible au plan des mots et au plan de la fiole (z = 0)
    const height = 2 * (view.distance - tuning.depth) * view.tanHalfFov;
    const height0 = 2 * view.distance * view.tanHalfFov;
    const ballY = (BALL_REST_Y - view.targetY) / height0;
    const ballRadius = FLASK.ball.outerRadius / height0;
    const flaskTop = (TOP_REST_Y - view.targetY) / height0;
    const widthFill = mix(tuning.widthFill, tuning.widthFillPortrait, view.portrait);
    // Encre en clair, blanc lunaire en sombre (sous le seuil du bloom)
    colors.current.copy(colors.ink).lerp(colors.light, flaskRuntime.theme);

    let overlap = 0;
    MANIFESTO_WORDS.forEach((_, index) => {
      const mesh = meshes.current[index];
      const box = bounds.current[index];
      if (!mesh) return;
      // Le dernier mot reste posé au-dessus de la fiole, puis s'envole quand la recette arrive
      const t =
        index === MANIFESTO_WORDS.length - 1
          ? Math.min(progress - index, WORD_HOLD_END) + leave * (WORD_EXIT - WORD_HOLD_END)
          : progress - index;
      const visible = box.width > 0 && t > WORD_ENTER && t < WORD_EXIT;
      mesh.visible = visible;
      if (!visible) return;

      // Largeur visée, hauteur plafonnée (mots courts)
      const scale = Math.min((widthFill * height * view.aspect) / box.width, (tuning.maxHeight * height) / box.height);
      const h = (box.height * scale) / height;
      const k = keys.current;
      k.enter = -0.5 - h / 2 - 0.02;
      k.below = Math.max(ballY - ballRadius * 1.05, -0.5 + h / 2 + 0.05);
      k.ball = ballY;
      k.top = Math.min(flaskTop + h / 2 + 0.02, 0.5 - h / 2 - HEADER_SAFE);
      k.exit = 0.5 + h / 2 + 0.02;

      const y = reduced ? k.top : wordScreenY(t, k);
      const pop = reduced ? 0 : wordPop(t) * 0.06;
      // Plongée de la caméra : le centre de l'écran descend au plan des mots (derrière la fiole)
      mesh.position.set(0, view.targetY + tuning.depth * view.pitch + y * height, tuning.depth);
      mesh.scale.setScalar(scale * (1 + pop));
      mesh.fillOpacity = reduced ? wordReducedOpacity(t) : 1;
      mesh.color = colors.current;

      // Recouvrement avec le ballon : pilote l'effet loupe du verre et la transparence du liquide
      if (!reduced) {
        const distance = Math.abs(y - ballY);
        overlap = Math.max(overlap, 1 - THREE.MathUtils.smoothstep(distance, 0, ballRadius + h * 0.5));
      }
    });
    flaskRuntime.wordOverlap = THREE.MathUtils.damp(flaskRuntime.wordOverlap, overlap, 8, Math.min(delta, 1 / 30));
  });

  return (
    <group>
      {MANIFESTO_WORDS.map((word, index) => (
        <Text
          key={word.text}
          ref={(instance: TroikaText | null) => {
            meshes.current[index] = instance;
          }}
          font={DISPLAY_FONT_URL}
          characters={CHARACTERS}
          fontSize={1}
          letterSpacing={-0.035}
          anchorX="center"
          anchorY="middle"
          sdfGlyphSize={128}
          renderOrder={-400}
          visible={false}
          onSync={(troika: TroikaText) => {
            const b = troika.textRenderInfo?.blockBounds;
            if (b) bounds.current[index] = { width: b[2] - b[0], height: b[3] - b[1] };
            releaseIfSynced();
          }}
        >
          {word.text}
        </Text>
      ))}
    </group>
  );
}
