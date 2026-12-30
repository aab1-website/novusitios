# @novusitios/comercio

Reglas de venta sin Next: catálogo validado, cotización y entrada del formulario de contacto. No lee datos por su cuenta.

| Entrada | Contenido |
|---|---|
| `@novusitios/comercio` | `validateCatalog` y los esquemas del catálogo, `quoteCart` y los esquemas del carrito, `ContactInputSchema`, el puerto `CommerceProvider`. |
| `@novusitios/comercio/almacen-pedidos` | El puerto `OrderStore` y su implementación en memoria. |
| `@novusitios/comercio/simulado` | Comercio simulado en memoria, para `local` y `staging`; en otro ambiente no se crea. |
| `@novusitios/comercio/fixtures` | Catálogos ficticios A, B y C (C repite los identificadores de A con otros precios). |

- El catálogo se valida registro por registro: uno inválido se descarta, no tumba el resto.
- Los montos son centavos de boliviano enteros. El precio sale solo del catálogo; una petición con campos de más se rechaza.
- El carrito admite hasta 30 líneas y 10 unidades por producto; las líneas repetidas se suman antes de aplicar el tope.
- De un mensaje de contacto el simulado solo cuenta que llegó. Los pedidos de prueba se guardan en el `OrderStore` que recibe: en memoria (por instancia) o en Firestore (`@novusitios/almacen`).
- Candado: pedido y pago de prueba solo con `APP_ENV` (contexto y proceso) en `local` o `staging`; en producción no existen y ninguna variable lo abre.

El adaptador del comercio real implementa `CommerceProvider` (fase 1). La aplicación crea una instancia por comercio en
`lib/tenancy/repositorio.ts`, con su secreto.
