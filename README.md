# SITTO OPS — Módulo de Orquestación de Equipos, Zonas y Tareas Logísticas

**Caso Operativo:** ATL Logística Paraguay — Operación Roche Diagnostics  
**Principio Rector:** *"Papel en Mano, Radar en Pantalla (1-Tap)"*  
**Arquitectura UI:** Bento SaaS Adaptativo (Desktop/Tablet para Supervisión · Mobile-First con Modo Guantes 2°C-8°C en Piso)  
**Stack:** Next.js 14 (App Router), React 18, TypeScript 5, Tailwind CSS, Zustand con persistencia `localStorage`.

---

## 1. Ejecución Rápida

```bash
# 1. Instalar dependencias
npm install

# 2. Iniciar servidor local
npm run dev

# 3. Verificación de tipos y linting
npm run lint
npx tsc --noEmit
```

Abre [`http://localhost:3000`](http://localhost:3000) en tu navegador.

---

## 2. Reglas de Negocio & Nomenclatura WMS

La aplicación incorpora validaciones activas según la infraestructura física de ATL Logística:
- **Afuera (Almacén Seco / Racks):** Nomenclatura `AMU-XXX-XXX-XXX` con terminación **IMPAR** (ej. `AMU-001-021-003`).
- **Adentro (Cámara de Frío 2°C - 8°C):** Nomenclatura `PKC-XXX-XXX-XXX` con terminación **PAR** (ej. `PKC-001-065-004`).
- **Identificación de Pallets:** Formato estandarizado `ROCHXXXX` (ej. `ROCH0108`, `ROCH0124`).
- **Control de Posta Packaging:** Tareas derivadas al equipo compartido de etiquetado con trazabilidad de entrega y devolución de custodia.

---

## 3. Arquitectura del Proyecto

```
src/
├── app/
│   ├── globals.css              # Variables de diseño Bento, paleta Sitto y estilos base
│   ├── layout.tsx               # Shell principal de la app
│   └── page.tsx                 # Enrutador reactivo según vista activa
├── components/
│   ├── brand/
│   │   ├── SittoIcon.tsx        # Sistema de iconos vectoriales optimizado
│   │   └── SittoLogo.tsx        # Logotipos, imagotipos y sellos de marca
│   ├── BandejaPackagingView.tsx # Vista exclusiva de Grupo Packaging compartido
│   ├── HeaderSitto.tsx          # Cabecera responsiva con selector de roles y notificaciones
│   ├── ModalesSitto.tsx         # Modales de Carga, Repositorio Nube y Reporte Osvaldo
│   ├── PlanoAlmacenView.tsx     # Mapa interactivo del almacén con posiciones AMU / PKC
│   ├── SidebarSitto.tsx         # Navegador lateral Bento para monitores de supervisión
│   ├── TelemetriaSittoView.tsx  # Motor de telemetría, mapa de fricción y exportador de logs
│   ├── TerminalPisoView.tsx     # Terminal móvil 1-Tap con Modo Guantes (2°C-8°C)
│   └── TorreControlView.tsx     # Torre de Control (Manila/Liz) con radar de zonas y bloqueos
├── data/
│   └── sitto-catalog.ts         # Catálogos de zonas, tareas macro, motivos y seed demo
├── lib/
│   └── ops-logic.ts             # Funciones puras de lógica WMS, paridad y cálculo de tiempos
├── store/
│   └── useSittoOpsStore.ts      # Estado global con Zustand, persistencia y notificaciones
└── types/
    └── sitto-ops.ts             # Contratos TypeScript oficiales del modelo operativo
```

---

## 4. Vistas Operativas & Actores

1. **Torre de Control (Supervisión — Manila y Liz):**
   - Radar de Zonas en tiempo real y asignación dinámica de operadores.
   - Monitor de bloqueos críticos (falta de sensor, diferencia de legajo) y destrabe con 1 clic.
   - Plano de guiado visual con ubicación WMS recomendada.
2. **Terminal de Piso Móvil (Operadores Roche — Bruno, Alex, Jorge, Matías, Franco, Néstor, Fernando):**
   - Interfaz simplificada con diseño para guantes térmicos (touch target >48px).
   - Confirmación de legajo físico en mano y checks rápidos (pallet, bultos, sensores de frío).
   - Aviso inmediato de bloqueos con foto o nota rápida.
3. **Bandeja de Packaging (Equipo Compartido ATL):**
   - Recepción rápida de pallets derivados desde Roche.
   - Control de etiquetado en curso y retorno de posta a recepción/almacén.
4. **Telemetría y Reporte Ejecutivo (Jefatura de Operaciones — Osvaldo):**
   - Métrica de fricción operativa y cumplimiento de cadena de frío.
   - Bitácora de eventos con exportador en CSV y JSON.

---

## 5. Definition of Done (DoD)

Para cualquier nuevo cambio o funcionalidad:
- **1-Tap First:** No más de 2 toques para acciones frecuentes de piso.
- **Ergonomía Térmica:** Elementos táctiles mínimos de 48x48 px.
- **Paridad WMS:** Cumplir regla impar (`AMU`) y par (`PKC`).
- **Tipado Estricto:** `npx tsc --noEmit` y `npm run lint` limpios (0 errores).
