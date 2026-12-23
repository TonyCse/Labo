import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Scène R3F : uniforms, attributs et objets three sont mutés dans useFrame (motif idiomatique
  // de R3F, sans re-render). La règle « immutability » du React Compiler l'interdit à tort ici.
  {
    files: [
      "src/components/{canvas,flask,background,words,tunnel,universe}/**/*.{ts,tsx}",
      // Fin du parcours : voile commun et scènes des variantes du contact
      "src/components/contact/{ExitVeil.tsx,variants/**/*.{ts,tsx}}",
      // Bizarre Studio (/bizarre) : scène et fiole
      "src/features/bizarre/{canvas,flask}/**/*.{ts,tsx}",
    ],
    rules: { "react-hooks/immutability": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Code archivé (variante « yeux ») : conservé, jamais importé
    "src/components/contact/variants/_archive/**",
  ]),
]);

export default eslintConfig;
