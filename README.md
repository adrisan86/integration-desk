# Integration Desk

**Un mismo triaje para API, consola y n8n.** El ejemplo simula la bandeja de un equipo de integraciones. Distingue incidentes de producción, dudas de partners y avisos informativos. Cada resultado explica la prioridad y, si hace falta intervenir, propone un borrador para revisión humana.

[Contrato OpenAPI 3.1](openapi.json) · [Workflow de n8n](n8n/integration-desk-demo.json) · [Casos de prueba](samples) · [Pruebas HTTP](test/api.test.mjs)

## Prueba rápida

Necesitas Node.js 20 o posterior. El proyecto funciona sin instalar paquetes, configurar credenciales ni llamar a servicios externos.

```sh
git clone https://github.com/adrisan86/integration-desk.git
cd integration-desk
npm test
npm run demo
npm run demo -- samples/status-updates.json
```

| Mensaje de ejemplo | Prioridad | Decisión |
| --- | --- | --- |
| No se puede entrar en producción | P1 | Pedir entorno, hora e identificador anonimizado |
| Producción operativa. Caída solo en sandbox | P2 | Investigar la incidencia de pruebas |
| HTTP 429 en sandbox | P2 | Revisar frecuencia de envío y `Retry-After` |
| How do we handle rate limits? | P2 | Revisar documentación y contar consultas sobre el tema |
| No hay caída en producción | P3 | Revisar como actualización informativa |
| Resolved: production outage. No action needed. | P3 | Dejar para revisión, sin archivar automáticamente |

## Integrar por HTTP

Arranca la API con `npm run api`. En otra terminal, desde la raíz del proyecto, consulta el contrato y ejecuta el lote bilingüe.

```sh
curl -sS http://127.0.0.1:3030/openapi.json
curl -sS http://127.0.0.1:3030/v1/triage \
  -H 'Content-Type: application/json' \
  --data-binary @samples/rate-limits.json
```

La respuesta conserva el orden. En esta muestra verás un P1 y dos P2. El segundo y el tercer mensaje comparten `faq_topic: "rate-limits"` y `faq_occurrences: 2`. El recuento empieza desde cero en cada petición.

El lote admite entre 1 y 200 objetos. Cada uno lleva un `id` sintético único de 1 a 48 caracteres ASCII (letras, cifras, guion y guion bajo), un `subject` obligatorio y un `body` opcional. Cada texto admite hasta 10 000 caracteres. Un fallo invalida el lote completo.

```sh
curl -i http://127.0.0.1:3030/v1/triage \
  -H 'Content-Type: application/json' \
  -d '[{"id":"test","subject":"Hello"},{"id":"test","subject":"Repeated"}]'
```

El ejemplo devuelve HTTP 422 con `code: "DUPLICATE_ID"` y `row: 2`. Las filas se numeran desde 1. Los errores usan `application/problem+json` y omiten el texto recibido.

| HTTP | Cómo corregir la petición |
| --- | --- |
| 400 | Comprueba la sintaxis JSON y la codificación UTF-8 |
| 413 | Divide el lote en peticiones de hasta 256 KiB |
| 415 | Usa `Content-Type: application/json` |
| 422 | Revisa el tamaño del lote, los tipos de datos y los identificadores |

## n8n y pruebas

Importa [el archivo del workflow](n8n/integration-desk-demo.json) con **Import from File**, deja el flujo sin publicar y pulsa **Execute workflow**. El nodo **Mock inbox** carga [la bandeja ficticia](samples/inbox.json). **Triage and audit preview** devuelve una decisión por mensaje. Funciona de forma independiente de la API local.

Cuando cambies [las reglas](src/triage.mjs) o la bandeja, regenera el archivo con `node scripts/build-workflow.mjs`. Las pruebas ejecutan el código del nodo en Node.js con una entrada simulada y comparan los tres lotes de ejemplo con la CLI y un servidor HTTP local. La importación en una instancia real de n8n se comprueba por separado.

## Límites de la demo

Usa solo datos sintéticos. La API escucha en `127.0.0.1:3030`, carece de autenticación y está pensada para pruebas locales. Conserva el ID en la respuesta, omite el asunto y el cuerpo y no persiste los mensajes. Ninguna vía envía respuestas, añade etiquetas ni archiva correos.

Las reglas son heurísticas. Para marcar P1 buscan una señal de bloqueo y una referencia a producción en la misma frase o cláusula. Pueden pasar por alto incidencias descritas en varias frases o interpretar mal una negación. El equipo debe verificar el impacto real y revisar cada decisión.
