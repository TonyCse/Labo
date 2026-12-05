import { StatsGl } from '@react-three/drei';

/**
 * Moniteur de performance (chargé uniquement avec ?debug).
 * r3f-perf était prévu mais casse Turbopack (police binaire dans un module .mjs) : repli sur StatsGl.
 */
export default function DebugPerf() {
  return <StatsGl className="lab-stats" />;
}
