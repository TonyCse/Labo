'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { srgb } from '../canvas/srgb';
import { colorRuntime } from '../colors';
import type { QualityTier } from '../config';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { layoutBubbles } from './bubbles';
import { flaskRuntime } from './flaskRuntime';
import { MODEL } from './geometry';
import { burstRuntime } from '../burst';
import { burstEnvelope, flaskMotion } from './motion';

// Bulles de la fiole : billboards instanciés dans le repère du liquide (centre du ballon, verticale du
// monde), dessinés entre le corps de la fiole et sa surface. Bulles « venimeuses » : contour mou et
// bosselé qui ondule (harmoniques tirées par bulle, bas qui pend comme une goutte de gel), intérieur
// transparent, reflets blancs nets en traits brisés. Mousse : poches de verre bordées d'un gel vif épais
// et irrégulier, pleines de liquide sous la ligne d'eau, traits noirs épais côté ombre ; amas sous la
// surface : trait presque noir côté ombre, foyer lumineux opposé ; colonne et éparses : contours cassés
// en traits clairs, presque vides. Animées, rien ne stagne : mousse et amas vivent un cycle (arrivée par dessous en grossissant,
// montée, éclatement : le film se déchire en anneau et projette des gouttelettes ; la suivante naît un
// peu plus loin), colonne et éparses éclatent en touchant la surface, des gouttes sautent au-dessus de la
// mousse. Figées (`?freeze`, mouvement réduit) : pose de repos du tirage. Elles suivent la surface qui
// ballotte ; gerbe au clic (et tout s'accélère), goutte à la lèvre.

const QUALITY_SHARE: Record<QualityTier, number> = { high: 1, medium: 0.75, low: 0.5 };

const BUBBLE_VS = /* glsl */ `
attribute vec4 aBubble;
attribute vec4 aMotion;
uniform float uTime;
uniform float uLife;
uniform float uFoamLife;
uniform float uPopTime;
uniform float uFoamTop;
uniform float uFlow;
uniform float uHeave;
uniform float uLevel;
uniform float uBottom;
uniform float uScale;
uniform float uJiggle;
uniform float uCone;
uniform float uSlope;
uniform float uSlide;
uniform float uCavity;
uniform float uBurstAge;
uniform vec4 uDrop;
uniform vec4 uFall[4];
uniform float uDeform;
varying vec2 vUv;
varying float vKind;
varying float vFade;
varying float vPop;
varying float vSeed;
varying float vWater;

// Surface du liquide (plan qui penche avec le ballottement)
float surfaceAt(float x) {
  return uLevel + uSlope * x;
}

// Garde la bulle dans la cavite (disque de la sphere a sa hauteur)
vec3 inCavity(vec3 c, float r) {
  float rc = sqrt(max(uCavity * uCavity - c.y * c.y, 0.0)) - r * 0.9;
  float d = length(c.xz);
  if (d > rc) c.xz *= max(rc, 0.0) / max(d, 1e-4);
  return c;
}

float hash(float n) {
  return fract(sin(n * 12.9898 + 4.1414) * 43758.5453);
}

void main() {
  vec3 c = aBubble.xyz;
  float r = aBubble.w;
  float kind = aMotion.x;
  float seed = aMotion.z;
  float fade = 1.0;
  float pop = 0.0;
  // Tirage de l'aspect (lumiere, croissant sombre) : change a chaque nouvelle bulle
  float look = seed;
  if (kind < 0.5) {
    // Mousse. Animee : cycle de vie (nait par dessous en grossissant, s'ecarte du centre vers la paroi
    // avec le courant qui monte de la colonne, grossit (les petites se vident dans les grosses), eclate ;
    // la suivante nait un peu plus loin, d'une autre taille) ; la couche ondule d'un bloc. Sinon : pose
    // du tirage.
    if (uLife > 0.5) {
      float period = uFoamLife * aMotion.y;
      float cyc = uTime / period + seed;
      float n = floor(cyc);
      float life = cyc - n;
      float age = life * period;
      c.x += (hash(seed * 91.7 + n * 7.31) - 0.5) * r * 1.4;
      c.z += (hash(seed * 53.3 + n * 3.17) - 0.5) * r * 1.4;
      c.xz *= 1.0 + uFlow * (life - 0.5);
      r *= (0.75 + 0.5 * hash(seed * 17.9 + n * 5.71)) * (0.85 + 0.3 * life);
      float grow = smoothstep(0.0, 0.45, age);
      c.y -= r * 0.7 * (1.0 - life) + (1.0 - grow) * r;
      r *= 0.3 + 0.7 * grow;
      pop = 1.0 - clamp((period - age) / uPopTime, 0.0, 1.0);
      look = fract(seed + n * 0.618);
    }
    // Houle de la couche (d'un bloc, nulle a t = 0), fremissement, surface qui penche, glissement
    c.y += uHeave * (sin(c.x * 9.0 + uTime * 1.7) - sin(c.x * 9.0) + 0.6 * (sin(c.z * 7.0 - uTime * 1.1) - sin(c.z * 7.0)));
    float ph = seed * 6.2832;
    c.x += uJiggle * 0.004 * (sin(uTime * 0.9 + ph) - sin(ph));
    c.y += uJiggle * 0.003 * (sin(uTime * 1.3 + ph * 1.7) - sin(ph * 1.7));
    c.x += uSlide;
    c.y += uSlope * c.x;
    c = inCavity(c, r);
  } else if (kind > 3.5 && kind < 4.5) {
    // Amas sous la mousse : flux continu. Animees, les grosses bulles montent du haut de la colonne
    // (resserrees vers l'axe, ralentissent en arrivant sous la mousse), s'ecartent sous elle en touchant
    // la surface, puis y crevent ; la pose du tirage est le milieu du trajet.
    if (uLife > 0.5) {
      float period = uFoamLife * 0.5 * aMotion.y;
      float cyc = uTime / period + seed;
      float n = floor(cyc);
      float life = cyc - n;
      float age = life * period;
      c.x += (hash(seed * 61.3 + n * 7.31) - 0.5) * r;
      c.z += (hash(seed * 29.1 + n * 3.17) - 0.5) * r;
      r *= 0.8 + 0.4 * hash(seed * 11.9 + n * 5.71);
      vec3 rest = c;
      float depth = 0.12 + 0.1 * hash(seed * 4.7 + n * 2.3);
      float k1 = clamp(life / 0.6, 0.0, 1.0);
      float up = 1.0 - (1.0 - k1) * (1.0 - k1);
      c.xz = rest.xz * mix(0.45, 1.0, up);
      c.y = rest.y - depth * (1.0 - up);
      float k2 = clamp((life - 0.6) / 0.4, 0.0, 1.0);
      c.xz *= 1.0 + 0.4 * k2;
      c.y = mix(c.y, surfaceAt(c.x) - r * 0.6, k2 * k2);
      r *= 0.4 + 0.6 * smoothstep(0.0, 0.3, age);
      pop = 1.0 - clamp((period - age) / uPopTime, 0.0, 1.0);
      look = fract(seed + n * 0.618);
    }
    float ph = seed * 6.2832;
    c.x += uJiggle * 0.004 * (sin(uTime * 1.4 + ph) - sin(ph));
    c.x += uSlide;
    c.y += uSlope * c.x;
    c = inCavity(c, r);
  } else if (kind < 2.5) {
    // Colonne et eparses : montent du fond a la surface, en boucle ; la colonne s'evase en montant.
    // Animees, la course se prolonge de la duree de l'eclatement (la bulle creve a la surface).
    float bottom = kind < 1.5 ? uBottom : uBottom * 0.75;
    float span = max(uLevel - bottom, 1e-3);
    float run = uLife * aMotion.y * uPopTime;
    float total = span + run;
    float travel = seed * total + aMotion.y * uTime;
    float y = mod(travel, total);
    // Accelerent en montant (lentes pres du fond, vives sous la surface)
    if (y < span) y = span * pow(y / span, 1.35);
    float k = min(y / span, 1.0);
    if (kind < 1.5) {
      c.xz *= mix(uCone, 1.0, k);
      r *= 0.65 + 0.5 * k;
    }
    // Zigzag qui s'amplifie en montant
    c.x += aMotion.w * (1.0 + 2.0 * k) * (sin(uTime * 2.6 + seed * 20.0) - sin(seed * 20.0));
    float top = surfaceAt(c.x) - bottom;
    fade = smoothstep(0.0, 0.06, k);
    if (uLife > 0.5) {
      if (y + r > top) {
        pop = (y + r - top) / max(run, 1e-4);
        y = top - r;
        if (pop >= 1.0) r = 0.0;
      }
      look = fract(seed + floor(travel / total) * 0.618);
    } else {
      fade *= 1.0 - smoothstep(0.93, 1.0, (y + r) / max(top, 1e-3));
      if (y + r > top) r = 0.0;
    }
    c.y = bottom + y;
  } else if (kind < 3.5) {
    // Gouttes au-dessus de la mousse. Animees : sautent du haut de la mousse et y retombent, de temps
    // en temps (eclaboussures des bulles qui crevent)
    if (uLife > 0.5) {
      float period = 1.2 + 2.4 * hash(seed * 13.1);
      float cyc = uTime / period + seed;
      float n = floor(cyc);
      float age = (cyc - n) * period;
      float v = aMotion.y * (0.75 + 0.5 * hash(seed * 7.7 + n * 1.93));
      float h = v * age - 1.25 * age * age;
      c.x += (hash(seed * 3.3 + n * 4.07) - 0.5) * 0.12 + aMotion.w * age;
      c.y = uLevel + uFoamTop + max(h, 0.0);
      fade = smoothstep(0.0, 0.012, h);
      if (h <= 0.0) r = 0.0;
    }
    c.x += uSlide;
    c.y += uSlope * c.x;
    c = inCavity(c, r);
  } else if (kind < 5.5) {
    // Gerbe du clic : montent vite du fond en s'ecartant, crevent a la surface
    float age = uBurstAge - seed * 0.35;
    if (age > 0.0 && age < 3.0) {
      c.xz *= 1.0 + age * 1.4;
      c.y += aMotion.y * age + 0.45 * age * age;
      c.x += aMotion.w * sin(age * 9.0 + seed * 20.0);
      r *= 0.7 + 0.5 * min(age * 2.0, 1.0);
      c = inCavity(c, r);
      float top = surfaceAt(c.x);
      fade = smoothstep(0.0, 0.08, age);
      if (c.y + r > top) {
        pop = (c.y + r - top) / (r * 4.0 + 1e-4);
        c.y = top - r;
        if (pop >= 1.0) r = 0.0;
      }
    } else {
      r = 0.0;
    }
  } else if (kind < 6.5) {
    // Gouttes projetees par la gerbe : parabole au-dessus de la mousse
    float age = uBurstAge - 0.12 - seed * 0.3;
    float h = aMotion.y * age - 1.25 * age * age;
    if (age > 0.0 && h > 0.0) {
      c.x += aMotion.w * age + uSlide;
      c.y += uSlope * c.x + h;
      c = inCavity(c, r);
      fade = smoothstep(0.0, 0.02, h);
    } else {
      r = 0.0;
    }
  } else if (kind < 7.5) {
    // Goutte qui perle a la levre (aMotion.y 0), puis celles qui s'en detachent et tombent (1 a 4)
    vec4 dr = uDrop;
    if (aMotion.y > 3.5) dr = uFall[3];
    else if (aMotion.y > 2.5) dr = uFall[2];
    else if (aMotion.y > 1.5) dr = uFall[1];
    else if (aMotion.y > 0.5) dr = uFall[0];
    c = dr.xyz;
    r = dr.w;
  } else {
    // Petillement : micro-bulles sur le dessus de la mousse, qui naissent et crevent vite, ailleurs a
    // chaque fois
    if (uLife > 0.5) {
      float period = uFoamLife * 0.22 * aMotion.y;
      float cyc = uTime / period + seed;
      float n = floor(cyc);
      float age = (cyc - n) * period;
      c.x += (hash(seed * 13.7 + n * 7.31) - 0.5) * 0.16;
      c.z += (hash(seed * 31.3 + n * 3.17) - 0.5) * 0.12;
      c.y += (hash(seed * 7.1 + n * 5.71) - 0.5) * 0.03;
      r *= 0.3 + 0.7 * smoothstep(0.0, 0.15, age);
      pop = 1.0 - clamp((period - age) / (uPopTime * 0.6), 0.0, 1.0);
      look = fract(seed + n * 0.618);
    }
    c.y += uHeave * (sin(c.x * 9.0 + uTime * 1.7) - sin(c.x * 9.0));
    c.x += uSlide;
    c.y += uSlope * c.x;
    c = inCavity(c, r);
  }
  // Quad agrandi : contour deforme (bosses, bas qui pend), eclatement (anneau qui s'elargit,
  // gouttelettes) ; la goutte de la levre pend
  float span2 = pop > 0.0 ? 2.0 : 1.0 + 2.0 * uDeform;
  bool hang = kind > 6.5 && kind < 7.5;
  vec2 stretch = hang ? vec2(1.0, 1.22) : vec2(1.0);
  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  mv.xy += position.xy * 2.0 * r * uScale * stretch * span2;
  if (hang) mv.y -= r * uScale * 0.22;
  vUv = position.xy * 2.0 * span2;
  vKind = kind;
  vFade = r > 0.0 ? fade : 0.0;
  vPop = pop;
  vSeed = look;
  // Ligne d'eau dans le repere de la bulle (en rayons ; > 0 : centre sous la surface)
  vWater = r > 0.0 ? (surfaceAt(c.x) - c.y) / r : 0.0;
  gl_Position = projectionMatrix * mv;
}`;

const BUBBLE_FS = /* glsl */ `
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uAccent;
uniform float uTime;
uniform float uDeform;
uniform float uFilm;
uniform float uOutline;
uniform float uRimLight;
uniform float uInner;
uniform float uFoamInner;
uniform float uFoamWhite;
varying vec2 vUv;
varying float vKind;
varying float vFade;
varying float vPop;
varying float vSeed;
varying float vWater;

// Couche par-dessus, en premultiplie
vec4 over(vec4 dst, vec3 c, float a) {
  return vec4(c * a, a) + dst * (1.0 - a);
}

float band(float x, float a, float b, float s) {
  return smoothstep(a - s, a + s, x) * (1.0 - smoothstep(b - s, b + s, x));
}

float disc(vec2 p, float rad, float s) {
  return 1.0 - smoothstep(rad - s, rad + s, length(p));
}

vec2 turn(vec2 p, float a) {
  float cs = cos(a);
  float sn = sin(a);
  return vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
}

// Variation le long du contour (0 a 1), periodique en angle, propre a chaque bulle, qui ondule
float wave(float ang, float seed, float k) {
  return 0.5 + 0.5 * sin(ang * 2.0 + seed * k + uTime * 0.6) * cos(ang * 3.0 - seed * (k + 7.0) - uTime * 0.4);
}

// Contour mou : harmoniques tirees par bulle qui ondulent, bas affaisse (goutte de gel qui pend)
float shapeAt(vec2 d, float ang, float seed, float amt) {
  float s = (0.45 + 0.55 * fract(seed * 3.71)) * 0.5 * cos(2.0 * ang + seed * 17.0 + uTime * 0.9)
    + fract(seed * 5.13) * 0.35 * cos(3.0 * ang + seed * 29.0 - uTime * 1.3)
    + fract(seed * 9.37) * 0.2 * cos(5.0 * ang + seed * 41.0 + uTime * 1.7);
  float sag = 0.6 * fract(seed * 2.17) * smoothstep(0.2, 1.0, -d.y);
  return 1.0 + amt * (s + sag);
}

void main() {
  bool foam = vKind < 0.5 || vKind > 7.5;
  bool deep = vKind > 3.5 && vKind < 4.5;
  bool drop = (vKind > 2.5 && vKind < 3.5) || (vKind > 5.5 && vKind < 7.5);
  // Forme : distance ramenee au contour deforme (1 sur le bord), coordonnees du disque unite
  float r0 = length(vUv);
  vec2 dir = vUv / max(r0, 1e-4);
  float ang = atan(vUv.y, vUv.x);
  float amt = uDeform * (foam ? 1.15 : (deep ? 0.8 : (drop ? 0.45 : 1.2)));
  float r = r0 / shapeAt(dir, ang, vSeed, amt);
  vec2 q = dir * r;
  float aa = max(fwidth(r), 1e-3);
  // Tons : gel colore (vif), gel eclaire, interieur clair ; le coloris peut blanchir la mousse
  vec3 film = mix(mix(uAccent, uMid, 0.3), vec3(1.0), 0.6 * uFoamWhite);
  vec3 gelLit = mix(film, mix(uLight, vec3(1.0), 0.5), 0.6);
  vec3 pale = mix(mix(uLight, vec3(1.0), 0.6), vec3(1.0), uFoamWhite);
  // Lumiere en haut a gauche, un peu tournee d'une bulle a l'autre
  vec2 L = turn(normalize(vec2(-0.55, 0.85)), (vSeed - 0.5) * 0.9);
  float facing = dot(dir, L);
  vec4 o = vec4(0.0);

  if (vPop > 0.0) {
    // Eclatement : le film se dechire en anneau qui s'elargit, gouttelettes projetees vers le haut
    float p = vPop;
    float keep = smoothstep(p - 0.15, p + 0.15, wave(ang, vSeed * 3.0, 31.0));
    float outerR = 1.0 + 0.3 * p;
    o = over(o, foam ? film : pale, band(r, outerR - mix(0.16, 0.05, p), outerR, aa) * keep * (1.0 - p));
    o = over(o, vec3(1.0), uRimLight * (1.0 - smoothstep(0.0, 0.35, p)) * band(r, 0.8, 0.95, aa) * smoothstep(0.2, 0.8, facing));
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float a = 1.5708 + (fract(vSeed * 7.31 + fi * 0.382) - 0.5) * 2.6;
      float d = (0.9 + 0.8 * p) * (0.8 + 0.3 * fract(vSeed * 13.7 + fi * 0.61));
      vec2 pc = vec2(cos(a), sin(a)) * d - vec2(0.0, 0.7 * p * p);
      float s = (0.07 + 0.05 * fract(vSeed * 5.3 + fi * 0.27)) * (1.0 - 0.4 * p);
      o = over(o, film, disc(vUv - pc, s, aa) * (1.0 - smoothstep(0.65, 1.0, p)));
    }
    gl_FragColor = o * vFade * (1.0 - smoothstep(0.35, 0.7, aa));
    return;
  }

  if (r > 1.0) discard;
  float body = 1.0 - smoothstep(1.0 - 2.0 * aa, 1.0, r);
  // 1 cote ombre, 1 cote lumiere
  float shade = 1.0 - smoothstep(-0.85, -0.05, facing);
  float lit = smoothstep(0.2, 0.8, facing);
  if (drop) {
    // Goutte de liquide : pleine, eclairee en haut a gauche, bord sombre dessous
    float l = clamp(0.5 + 0.5 * dot(q, L), 0.0, 1.0);
    vec3 c = mix(mix(uDark, uMid, 0.55), mix(uLight, vec3(1.0), 0.35), l);
    o = over(o, mix(c, vec3(1.0), 0.5 * uFoamWhite), body);
    o = over(o, uDark * 0.3, 0.8 * uOutline * band(r, 0.75, 1.0, aa) * shade);
  } else if (foam) {
    // Mousse : poches de verre presque transparentes au-dessus de l'eau (on voit le fond), pleines de
    // liquide dessous ; gel epais et irregulier sur le contour (plus epais en bas, il coule), eclaire
    // cote lumiere ; traits noirs epais cote ombre sous l'eau et sur certaines ; reflets blancs en
    // traits brises qui suivent le contour, trait courbe a l'interieur
    float fr = r * r;
    float sub = smoothstep(-0.12, 0.12, vWater - vUv.y);
    vec3 inside = mix(pale, mix(uMid, uLight, 0.45), sub);
    o = over(o, inside, mix(uFoamInner * mix(0.15, 0.6, fr * fr), 0.85, sub) * body);
    float thick = uFilm * (0.1 + 0.22 * wave(ang, vSeed, 11.0) + 0.12 * smoothstep(0.0, 0.9, -dir.y));
    o = over(o, film, band(r, 1.0 - thick, 0.995, aa) * body);
    o = over(o, gelLit, 0.7 * band(r, 1.0 - 0.7 * thick, 0.97, aa) * smoothstep(0.1, 0.8, facing));
    float darkOne = max(step(0.55, fract(vSeed * 7.13)), sub);
    float dthick = 0.08 + 0.18 * wave(ang, vSeed, 23.0);
    o = over(o, uDark * 0.12, uOutline * darkOne * band(r, 1.0 - dthick, 0.995, aa) * shade);
    float seg = smoothstep(0.35, 0.6, wave(ang, vSeed, 5.0));
    o = over(o, vec3(1.0), uRimLight * band(r, 0.64, 0.84, aa) * smoothstep(-0.15, 0.6, facing) * seg);
    o = over(o, vec3(1.0), 0.9 * uRimLight * band(r, 0.38, 0.52, aa) * smoothstep(0.55, 0.85, wave(ang, vSeed, 13.0)) * smoothstep(-0.1, 0.6, facing));
  } else if (deep) {
    // Amas sous la surface : interieur plus clair que le liquide, foyer lumineux oppose a la lumiere
    // (la bulle fait lentille), trait noir epais et irregulier cote ombre, lisere clair cote lumiere
    o = over(o, mix(mix(uMid, uLight, 0.6), vec3(1.0), 0.1), uInner * mix(0.7, 1.0, r * r) * body);
    o = over(o, pale, 0.6 * band(r, 0.4, 0.62, 1.5 * aa) * smoothstep(0.35, 0.85, -facing));
    float dthick = 0.1 + 0.28 * wave(ang, vSeed, 23.0);
    o = over(o, uDark * 0.06, uOutline * band(r, 1.0 - dthick * shade, 0.995, aa) * step(0.02, shade));
    o = over(o, mix(uLight, vec3(1.0), 0.6), uRimLight * band(r, 0.86, 0.98, aa) * smoothstep(-0.2, 0.5, facing));
  } else {
    // Colonne, eparses, gerbe : presque vides, contour casse en traits clairs (gribouillis), fins et
    // sombres cote ombre, trait courbe a l'interieur, foyer lumineux oppose
    o = over(o, pale, uInner * 0.5 * mix(0.3, 1.0, r * r * r) * body);
    o = over(o, pale, 0.5 * band(r, 0.45, 0.62, 1.5 * aa) * smoothstep(0.4, 0.9, -facing));
    float seg = smoothstep(0.35, 0.6, wave(ang, vSeed, 7.0));
    o = over(o, mix(uLight, vec3(1.0), 0.8), uRimLight * band(r, 0.76, 0.98, aa) * mix(0.15, 1.0, seg) * (1.0 - 0.5 * shade));
    o = over(o, uDark * 0.3, 0.6 * uOutline * band(r, 0.88, 0.99, aa) * shade * (1.0 - seg));
    o = over(o, vec3(1.0), 0.85 * uRimLight * band(r, 0.42, 0.56, aa) * smoothstep(0.55, 0.85, wave(ang, vSeed, 19.0)));
  }
  // Reflets nets : point blanc cote lumiere, petit eclat oppose, arc de fenetre (deformes avec la bulle)
  float spec = disc(q - L * 0.52, drop ? 0.2 : 0.12, aa);
  spec = max(spec, 0.7 * disc(q + L * 0.6, 0.055, aa));
  if (!drop) spec = max(spec, 0.8 * band(r, 0.6, 0.7, aa) * smoothstep(0.86, 0.95, dot(dir, turn(L, 0.6))));
  o = over(o, vec3(1.0), uRimLight * spec * body);
  // Bulle de moins de 2 px de rayon : effacee (sinon un carre gris)
  gl_FragColor = o * vFade * (1.0 - smoothstep(0.35, 0.7, aa));
}`;

export function FlaskBubbles() {
  const quality = useBizarre((s) => s.quality);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const tuning = useBizarreTuning((s) => s.bubbles);
  const level = useBizarreTuning((s) => s.flask.level);
  const wall = useBizarreTuning((s) => s.flaskGlass.wall);
  const share = QUALITY_SHARE[quality];

  const geometry = useMemo(() => {
    const layout = layoutBubbles(
      MODEL.outerRadius * wall,
      level,
      {
        foam: Math.round(tuning.foam * share),
        cluster: Math.round(tuning.cluster * share),
        column: Math.round(tuning.column * share),
        scatter: Math.round(tuning.scatter * share),
        spray: Math.round(tuning.spray * share),
        burst: Math.round(tuning.burst * share),
        burstSpray: Math.round(tuning.burstSpray * share),
        fizz: Math.round(tuning.fizz * share),
      },
      { foam: tuning.foamSize, column: tuning.columnSize, foamHeight: tuning.foamHeight, columnSpread: tuning.columnSpread },
    );
    const plane = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('aBubble', new THREE.InstancedBufferAttribute(layout.bubbles, 4));
    geometry.setAttribute('aMotion', new THREE.InstancedBufferAttribute(layout.motion, 4));
    geometry.instanceCount = layout.count;
    return geometry;
  }, [
    tuning.foam,
    tuning.cluster,
    tuning.column,
    tuning.scatter,
    tuning.spray,
    tuning.burst,
    tuning.burstSpray,
    tuning.fizz,
    tuning.foamSize,
    tuning.columnSize,
    tuning.foamHeight,
    tuning.columnSpread,
    share,
    level,
    wall,
  ]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BUBBLE_VS,
        fragmentShader: BUBBLE_FS,
        uniforms: {
          uTime: { value: 0 },
          uLife: { value: 0 },
          uFoamLife: { value: 6 },
          uPopTime: { value: 0.2 },
          uFoamTop: { value: 0.05 },
          uFlow: { value: 0 },
          uHeave: { value: 0 },
          uLevel: { value: 0 },
          uBottom: { value: -0.5 },
          uScale: { value: 1 },
          uJiggle: { value: 1 },
          uCone: { value: 0.4 },
          uSlope: { value: 0 },
          uSlide: { value: 0 },
          uCavity: { value: 0.5 },
          uBurstAge: { value: 99 },
          uDrop: { value: new THREE.Vector4() },
          uFall: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
          uDark: { value: new THREE.Vector3() },
          uMid: { value: new THREE.Vector3() },
          uLight: { value: new THREE.Vector3() },
          uAccent: { value: new THREE.Vector3() },
          uDeform: { value: 0 },
          uFilm: { value: 1 },
          uOutline: { value: 1 },
          uRimLight: { value: 1 },
          uInner: { value: 0.3 },
          uFoamInner: { value: 0.6 },
          uFoamWhite: { value: 0 },
        },
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.NormalBlending,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  const mesh = useRef<THREE.Mesh>(null);
  const clock = useRef(0);

  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    const state = useBizarre.getState();
    const { bubbles, flask, flaskGlass, motion, burst: end } = useBizarreTuning.getState();
    const animate = !state.freeze && !state.reducedMotion;
    // Fiole éclatée (fin de la page) : plus de bulles
    m.visible = visible && burstRuntime.t <= 0;
    // Gerbe du clic : tout s'agite (colonne plus rapide, mousse qui frémit davantage) ; la montée en
    // pression fait bouillonner
    const burst = burstEnvelope(flaskMotion.burstAge, motion.burstTime);
    const boil = 1 + motion.burstBoost * burst + end.boil * burstRuntime.pressure * burstRuntime.pressure;
    clock.current = animate ? clock.current + Math.min(delta, 0.1) * bubbles.speed * boil : 0;
    m.position.set(flaskRuntime.worldX, flaskRuntime.worldY, 0);
    m.scale.setScalar(flaskRuntime.scale);
    const u = material.uniforms;
    u.uTime.value = clock.current;
    u.uLife.value = animate ? 1 : 0;
    u.uFoamLife.value = bubbles.life;
    u.uPopTime.value = bubbles.popTime;
    u.uFoamTop.value = bubbles.foamHeight * 0.6;
    u.uFlow.value = bubbles.flow;
    u.uHeave.value = bubbles.heave;
    u.uLevel.value = flask.level;
    u.uBottom.value = -MODEL.outerRadius * flaskGlass.wall * 0.86;
    u.uScale.value = flaskRuntime.scale;
    u.uJiggle.value = bubbles.jiggle * (1 + 2 * burst);
    u.uCone.value = bubbles.cone;
    u.uSlope.value = flaskRuntime.slope;
    u.uSlide.value = flaskRuntime.slide;
    u.uCavity.value = MODEL.outerRadius * flaskGlass.wall;
    u.uBurstAge.value = Math.min(flaskMotion.burstAge, 99);
    const drop = flaskRuntime.drop;
    (u.uDrop.value as THREE.Vector4).set(drop.x, drop.y, drop.z, drop.r);
    const falls = flaskRuntime.falls;
    (u.uFall.value as THREE.Vector4[]).forEach((v, i) => v.set(falls[i * 4], falls[i * 4 + 1], falls[i * 4 + 2], falls[i * 4 + 3]));
    srgb(colorRuntime.dark, u.uDark.value as THREE.Vector3);
    srgb(colorRuntime.mid, u.uMid.value as THREE.Vector3);
    srgb(colorRuntime.light, u.uLight.value as THREE.Vector3);
    srgb(colorRuntime.accent, u.uAccent.value as THREE.Vector3);
    u.uFilm.value = bubbles.film;
    u.uDeform.value = bubbles.deform;
    u.uOutline.value = bubbles.outline;
    u.uRimLight.value = bubbles.rimLight;
    u.uInner.value = bubbles.inner;
    u.uFoamInner.value = bubbles.foamInner;
    u.uFoamWhite.value = flaskRuntime.tone.foam;
  }, -1);

  return <mesh ref={mesh} geometry={geometry} material={material} visible={visible} renderOrder={2} frustumCulled={false} />;
}
