# Constitución del proyecto (Spec Driven Development)

1. **La especificación manda.** Fuentes, en orden: `HU-001_Especificacion_Historia_Usuario_v2.4.md` → `Lista_Requerimientos_y_RTM_HU-001_v3.2.md` → `specs/plan.md`. El código no inventa reglas; los vacíos se anotan en `plan.md` como `[SUPUESTO]`.
2. **Flujo:** especificar → planificar → tareas → implementar → verificar contra la matriz de casos (TC-001 a TC-168).
3. **Una regla, un lugar.** Mensajes en `src/errors.ts`, validaciones en `src/validation.ts`, reglas de negocio en `src/services.ts`.
4. **El servidor es la autoridad.** La validación del cliente es solo ayuda visual.
5. **Tiempo inyectable.** Ninguna regla usa `Date.now()` directamente; todo pasa por `src/clock.ts` (huso `America/Lima`).
6. **Pocas dependencias, sin paso de compilación.** Node 22 (TypeScript nativo y `node:sqlite`).
7. **Pruebas con POM.** Los selectores viven solo en `tests/pages`. Cada prueba se llama como su caso (`TC-xxx`) y se puede ejecutar sola.
8. **Datos de prueba ficticios.** Los endpoints `/__test__/*` existen únicamente con `TEST_MODE=1` y solo escuchan en `127.0.0.1`.
