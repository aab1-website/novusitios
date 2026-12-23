import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Acceso único a datos: fuera de `lib/tenancy` solo se importan la puerta (`repositorio`), la resolución y el contexto.
const DATA_ACCESS_PATTERNS = [
  { regex: "(^|/)fixtures(/|$)", message: "Los datos de ejemplo solo se usan en pruebas y en lib/tenancy." },
  { regex: "(^@novusitios/comercio|/comercio/src)/simulado(\\.ts)?$", message: "El comercio se obtiene con getCommerce de lib/tenancy/repositorio." },
  { regex: "(^|/)tenancy/(?!(repositorio|resolucion|contexto)(\\.ts)?$)", message: "El acceso a datos pasa por lib/tenancy/repositorio." },
];
const INTERNAL_ROUTE_PATTERN = {
  regex: "(^|/)tenancy/resolucion(\\.ts)?$",
  importNames: ["contextFromInternalRoute"],
  message: "contextFromInternalRoute solo se usa en app/sitio-interno.",
};
// `no-restricted-imports` no mira `import()`: las mismas reglas se repiten como selectores sobre el argumento literal
// (cadena o plantilla sin interpolaciones). En un selector, la barra de la expresión se escribe como `\u002F`.
const dynamicImportSelectors = ({ regex, message }) => {
  const source = regex.replaceAll("/", "\\u002F");
  return [
    { selector: `ImportExpression > Literal[value=/${source}/]`, message },
    { selector: `ImportExpression > TemplateLiteral > TemplateElement[value.cooked=/${source}/]`, message },
  ];
};
const restrictImports = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
  "no-restricted-syntax": ["error", ...patterns.flatMap(dynamicImportSelectors)],
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "proxy.ts", "paquetes/render/src/**/*.{ts,tsx}"],
    ignores: ["lib/tenancy/**", "paquetes/render/src/**/*.test.{ts,tsx}", "paquetes/render/src/fixtures/**"],
    rules: restrictImports([...DATA_ACCESS_PATTERNS, INTERNAL_ROUTE_PATTERN]),
  },
  {
    files: ["app/sitio-interno/**/*.{ts,tsx}"],
    rules: restrictImports(DATA_ACCESS_PATTERNS),
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Datos del comercio de referencia (solo en el equipo, ignorados por git): no se analizan.
    ".referencia/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
