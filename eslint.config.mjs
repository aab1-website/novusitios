import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Acceso único a datos: fuera de `lib/tenancy` solo se importan la puerta (`repositorio`), la resolución y el contexto.
// La regla vale para todo el código; las excepciones son explícitas.
const DATA_ACCESS_EXCEPTIONS = ["lib/tenancy/**", "tests/**", "scripts/**", "**/fixtures/**", "**/*.test.{ts,tsx,mts,cts,js,jsx,mjs}"];
const DATA_ACCESS_PATTERNS = [
  { regex: "(^|/)fixtures(/|$)", message: "Los datos de ejemplo solo se usan en pruebas y en lib/tenancy." },
  { regex: "(^@novusitios/comercio|/comercio/src)/simulado(\\.ts)?$", message: "El comercio se obtiene con getCommerce de lib/tenancy/repositorio." },
  { regex: "(^|/)tenancy/(?!(repositorio|resolucion|contexto)(\\.ts)?$)", message: "El acceso a datos pasa por lib/tenancy/repositorio." },
  { regex: "(^@novusitios/comercio|/comercio/src)/almacen-pedidos(\\.ts)?$", message: "Los pedidos se obtienen con getCheckout de lib/tenancy/repositorio." },
  { regex: "(^@novusitios/comercio|/comercio/src)/(servicio|pagos-simulado)(\\.ts)?$", message: "Los pedidos se obtienen con getCheckout de lib/tenancy/repositorio." },
];
// El `proxy` necesita además la ruta interna; ningún otro archivo de fuera de `lib/tenancy` la importa.
const PROXY_DATA_ACCESS_PATTERNS = [
  ...DATA_ACCESS_PATTERNS.slice(0, 2),
  { regex: "(^|/)tenancy/(?!(repositorio|resolucion|contexto|ruta-interna)(\\.ts)?$)", message: DATA_ACCESS_PATTERNS[2].message },
  ...DATA_ACCESS_PATTERNS.slice(3),
];
const INTERNAL_ROUTE_PATTERN = {
  regex: "(^|/)tenancy/resolucion(\\.ts)?$",
  importNames: ["contextFromInternalRoute"],
  message: "contextFromInternalRoute solo se usa en app/sitio-interno.",
};
// El almacén ligado a cada contexto es interno de `lib/tenancy`; `admitsInternalPath` lo usa además el `proxy`.
const STORE_BINDING_PATTERN = {
  regex: "(^|/)tenancy/contexto(\\.ts)?$",
  importNames: ["bindStore", "storeOf"],
  message: "bindStore y storeOf solo se usan en lib/tenancy.",
};
const ADMITS_PATH_PATTERN = {
  regex: "(^|/)tenancy/resolucion(\\.ts)?$",
  importNames: ["admitsInternalPath"],
  message: "admitsInternalPath solo se usa en proxy.ts.",
};
// El código de producción no depende del de pruebas ni de las herramientas.
const TEST_CODE_PATTERN = {
  regex: "^(@|[.]{1,2})/(.*/)?(tests|scripts)(/|$)",
  message: "El código de producción no importa desde tests/ ni scripts/.",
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
// Un argumento que no es literal impide comprobar qué se carga: se prohíbe.
const NON_LITERAL_IMPORT_MESSAGE = "import() solo admite una cadena literal.";
const NON_LITERAL_IMPORT_SELECTORS = [
  { selector: "ImportExpression[source.type!='Literal'][source.type!='TemplateLiteral']", message: NON_LITERAL_IMPORT_MESSAGE },
  { selector: "ImportExpression > TemplateLiteral.source[expressions.length>0]", message: NON_LITERAL_IMPORT_MESSAGE },
];
const restrictImports = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
  "no-restricted-syntax": ["error", ...NON_LITERAL_IMPORT_SELECTORS, ...patterns.flatMap(dynamicImportSelectors)],
});

// El SDK de Firestore solo se usa dentro de `paquetes/almacen`. Es una regla propia para no reemplazar las opciones de
// `no-restricted-imports` de los demás bloques; cubre `import`, reexportaciones, `import()` y `require`.
const firestoreSdkRule = {
  create(context) {
    const check = (node) => {
      const source = node?.type === "TemplateLiteral" ? node.quasis[0]?.value.cooked : node?.value;
      if (typeof source === "string" && /^@google-cloud\/firestore(\/|$)/.test(source)) {
        context.report({ node, message: "@google-cloud/firestore solo se importa dentro de paquetes/almacen." });
      }
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source ?? node.argument?.literal),
      "CallExpression[callee.name='require']": (node) => check(node.arguments[0]),
    };
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs}"],
    ignores: DATA_ACCESS_EXCEPTIONS,
    rules: restrictImports([...DATA_ACCESS_PATTERNS, ADMITS_PATH_PATTERN, INTERNAL_ROUTE_PATTERN, STORE_BINDING_PATTERN, TEST_CODE_PATTERN]),
  },
  {
    files: ["proxy.ts"],
    rules: restrictImports([...PROXY_DATA_ACCESS_PATTERNS, INTERNAL_ROUTE_PATTERN, STORE_BINDING_PATTERN, TEST_CODE_PATTERN]),
  },
  {
    files: ["app/sitio-interno/**/*.{ts,tsx}"],
    rules: {
      ...restrictImports([...DATA_ACCESS_PATTERNS, STORE_BINDING_PATTERN, TEST_CODE_PATTERN]),
      // Solo estático: `import()` de la resolución está admitido aquí y su selector no distingue nombres.
      "no-restricted-imports": ["error", { patterns: [...DATA_ACCESS_PATTERNS, ADMITS_PATH_PATTERN, STORE_BINDING_PATTERN, TEST_CODE_PATTERN] }],
    },
  },
  {
    // Exento de las reglas de acceso a datos, no de esta.
    files: ["lib/tenancy/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: restrictImports([TEST_CODE_PATTERN]),
  },
  {
    files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    ignores: ["paquetes/almacen/**"],
    plugins: { almacen: { rules: { "firestore-sdk": firestoreSdkRule } } },
    rules: { "almacen/firestore-sdk": "error" },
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
