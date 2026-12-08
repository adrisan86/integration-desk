# Integration Desk Demo

Un laboratorio ejecutable para el triaje de una bandeja de un equipo de integraciones. Clasifica mensajes ficticios por prioridad, identifica preguntas repetidas y propone borradores que requieren revisión humana. No necesita cuenta, servidor, token ni modelo de IA.

```sh
git clone https://github.com/adrisan86/integration-desk-demo.git
cd integration-desk-demo
npm test
npm run demo
```

Requiere Node.js 20 o posterior. No hay dependencias npm ni instalación previa. `npm run demo -- samples/inbox.json` acepta otro archivo local con una lista de hasta 200 objetos `{ "id": "...", "subject": "...", "body": "..." }`. Usa solo datos de prueba.

| Caso ficticio | Resultado esperado |
| --- | --- |
| API de producción que bloquea el lanzamiento | P1: incidencia |
| Preparar onboarding y acceso a sandbox | P2: petición de partner |
| Dos preguntas sobre firmas de webhooks | P2: candidato a FAQ, con recuento 2 |
| Boletín o actualización informativa | P3: informativo, sin archivar automáticamente |
| Mensaje sin contexto | P3: para revisión manual |

El registro de salida retiene ID sintético, prioridad, categoría, motivo y un posible borrador genérico; no copia asunto, cuerpo ni direcciones. Las reglas son heurísticas, no una clasificación para producción: las señales textuales no verifican ni impacto, ni identidad ni autorización. El flujo no envía, etiqueta ni archiva nada.

## n8n

Importa [`n8n/integration-desk-demo.json`](n8n/integration-desk-demo.json) con **Import from File**, deja el flujo sin publicar y pulsa **Execute workflow**. El nodo **Mock inbox** carga las mismas muestras; **Triage and audit preview** devuelve decisiones por ítem. El workflow solo tiene un disparador manual y nodos de código locales, sin credenciales ni conexiones externas. No se incluye n8n ni hace falta para utilizar el ejemplo de consola.

`node scripts/build-workflow.mjs` regenera el JSON a partir de las reglas y muestras del repositorio. Los tests comprueban que el JSON versionado ejecuta la misma lógica que la consola.
