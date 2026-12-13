# Sistema de Citas Odontológicas (HU-001)

Aplicación web y automatización Playwright (POM), desarrolladas con Spec Driven Development. Especificaciones en [`specs/`](specs/).

Requisitos: Node 22.18 o superior y Google Chrome instalado (para Edge: `$env:BROWSER_CHANNEL = 'msedge'`).

## Instalar y ejecutar la aplicación

```powershell
npm install
```

```powershell
npm start
```

Abrir http://127.0.0.1:3000

| Usuario | Rol |
| :--- | :--- |
| `rec1`, `rec2` | Recepcionista |
| `sup1` | Supervisor |
| `adm1` | Admin |

La clave de los usuarios semilla está en `src/db.ts` (`SEED_PASSWORD`). Es solo para uso local. Los datos se guardan en `data/citas.db`.

Antes de programar una cita hay que registrar la ficha del paciente.

## Pruebas

Las pruebas levantan su propio servidor (puerto 3100, base en memoria, reloj controlable).

Suite completa (168 casos, unos 4 minutos):

```powershell
npm test
```

### Ejecución a demanda

Casos sueltos:

```powershell
npm run tc -- TC-094 TC-095 TC-101
```

Un rango:

```powershell
npm run tc -- TC-057..TC-082
```

Por historia (`01` a `09`, o `SEG`) y/o prioridad (`P1` a `P4`):

```powershell
npm run tc -- --hu 05
```

```powershell
npm run tc -- --p P1 --hu 06
```

Solo ver qué se ejecutaría:

```powershell
npm run tc -- --list --p P2
```

Viendo el navegador:

```powershell
npm run tc -- TC-137 --headed
```

Si PowerShell descarta el `--`, use `node scripts/tc.mjs TC-094`.

## Reportes

- Suite completa: `npm run report` (carpeta `reportes/completa/`, con capturas y `resultados.json`).
- A demanda: cada ejecución crea `reportes/a-demanda/<fecha>/` y muestra el comando para abrirlo.

## Estructura de la automatización

| Carpeta | Contenido |
| :--- | :--- |
| `tests/pages/` | Page Objects: único lugar con selectores |
| `tests/specs/` | Un archivo por historia; cada prueba es un `TC-xxx` |
| `tests/support/` | Fixtures, cliente API para precondiciones, lectura de xlsx/pdf |
| `tests/data/` | Datos maestros y `cases.json` (título, prioridad e historia, tomados de las matrices CSV) |

La mayoría de los casos se ejecutan por la UI. Los de concurrencia, permisos, idempotencia y manipulación van por API.

## Límites de las pruebas

- Correo y WhatsApp son simulados.
- Los casos de "concurrencia" lanzan solicitudes a la vez contra un servidor de un solo proceso: no prueban un despliegue con varias instancias.
- Los tiempos (2 s, 10 s, 60 s) se miden en local y no sustituyen una prueba de rendimiento.
- No hay TLS ni cifrado en reposo (RNF-03). Antes de usar datos reales hay que resolverlo.
