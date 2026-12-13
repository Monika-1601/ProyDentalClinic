# Plan técnico — HU-001 (HU v2.4 / RTM v3.2)

La especificación funcional (reglas, Gherkin y catálogo de mensajes) no se duplica aquí: está en la HU v2.4.

## Arquitectura

| Capa | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| HTTP | `src/server.ts` | Rutas, sesión, roles, archivos estáticos, endpoints de prueba |
| Dominio | `src/services.ts` | Fichas, agenda, pagos, duplicidad, resolución, cancelación, plazos |
| Soporte | `src/notifications.ts`, `src/reports.ts` | Canales simulados; reportes y exportación |
| Base | `src/db.ts`, `src/clock.ts`, `src/errors.ts`, `src/validation.ts` | SQLite, reloj, catálogo, formatos |
| UI | `public/` | SPA sin framework; texto siempre con `textContent` |

Atomicidad: Node es de un solo hilo y `node:sqlite` es síncrono; cada operación crítica corre en una transacción sin `await` intermedio.

## API

| Método y ruta | Rol | RF |
| :--- | :--- | :--- |
| `POST /api/login` | — | RNF-11, RNF-12 |
| `POST /api/patients` · `GET /api/patients/search` | Recepcionista | RF-01, RF-02 |
| `GET /api/appointments` · `GET /api/appointments/:id` | Autenticado | RF-19 |
| `POST /api/appointments` | Recepcionista | RF-03, RF-04, RF-22 |
| `POST /api/appointments/:id/confirm` | Recepcionista | RF-06, RF-07, RF-21 |
| `POST /api/appointments/:id/cancel` | Recepcionista | RF-16 a RF-18 |
| `POST /api/appointments/:id/resend` · `/notice` | Recepcionista | RF-12, RF-19 |
| `GET /api/supervisor/duplicates[/:id]` · `POST .../:id/approve` · `.../reject` | Supervisor, Admin | RF-08 a RF-10, RF-20 |
| `GET /api/catalog` · `POST /api/catalog/entities` | Autenticado · Admin | RF-05 |
| `GET /api/inbox` | Autenticado | RF-10, RF-20 |
| `GET /api/reports/:tipo[/export]` (`confirmed`, `cancelled`, `incidents`) | Supervisor, Admin | RF-13 a RF-15 |

## Supuestos de implementación `[SUPUESTO]`

Vacíos que la HU v2.4 no cubre:

| ID | Supuesto |
| :--- | :--- |
| I-01 | Correo y WhatsApp son simuladores (OK, timeout, 5xx) con bandeja de salida en BD. No hay proveedor real. |
| I-02 | Código `HOR-04` (422): inicio que no es hora en punto y sin cruce. Se evalúa después de los cruces, porque TC-033 exige `HOR-01` para 09:30. |
| I-03 | Código `EST-01` (409): la acción no aplica al estado actual de la cita. |
| I-04 | Código `CAN-05` (422): `Reprogramación de Cita` exige el nuevo horario. |
| I-05 | Código `ROL-01` (403): rol sin permiso fuera de los casos con código propio. |
| I-06 | Reprogramar una cita `Pendiente de Aprobación` crea una nueva `Programada` sin pago. |
| I-07 | Los intentos hechos con la cuenta bloqueada no extienden el bloqueo. |
| I-08 | El reenvío idempotente se basa en `idempotency_key`; la UI además desactiva el botón. |
| I-09 | El comprobante enmascara el N° de operación como `******` + últimos 4. |

## No cubierto en esta versión

- **RNF-03:** no hay TLS ni cifrado en reposo; la app es local (`127.0.0.1`). Obligatorio antes de usar datos reales.
- Proceso de alta de usuarios: solo existen los usuarios semilla.

## Tareas

- [x] T1 Base: BD, reloj, errores, validaciones
- [x] T2 Autenticación, roles, sesión y bloqueo
- [x] T3 Fichas (HU-001-01) y agenda (HU-001-02)
- [x] T4 Pago, notificaciones y duplicidad (HU-001-03/04/05)
- [x] T5 Resolución, cancelación y plazos (HU-001-06/07)
- [x] T6 Reportes y exportación (HU-001-08/09)
- [x] T7 UI
- [x] T8 Automatización Playwright + POM (TC-001 a TC-168)
