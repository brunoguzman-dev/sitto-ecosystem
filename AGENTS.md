# Instrucciones del Repositorio Sitto para Agentes de IA

Todo agente de IA que diseñe, refactorice o cree nuevas pantallas, componentes o flujos en **Sitto** (App Principal o Landing Independiente) debe cumplir obligatoriamente:

1. **Leer primero [DESIGN.md](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/DESIGN.md)** antes de escribir cualquier interfaz JSX/TSX o CSS.
2. **Seguir los 10 Mandamientos UI/UX** definidos en [.agents/rules/sitto-ui-ux-mandamientos.md](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/.agents/rules/sitto-ui-ux-mandamientos.md).
3. **Respetar las reglas de producto de [PRODUCT.md](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/PRODUCT.md)**:
   - Separación total entre **Sitto ERP (`/erp`)**, **Sitto Workspaces (`/workspaces`)** y **Sitto ID (`/acceso`)**.
   - **No tocar `docs/external/DocumentacionSifen/`** ni implementar facturación electrónica SIFEN sin aprobación explícita.
   - Autenticación exclusiva por credenciales Sitto ID (`@handle` o correo + contraseña + MFA TOTP; sin botones de Google/Microsoft/Atlassian).
4. **Temas estrictos**: Solo existe **Dark Mode** (`html.sitto-dark` / Obsidian `#090A0C`) y **White/Light Mode** (`#F7F8FA` / `#FFFFFF`). Prohibido crear selectores entre distintos estilos visuales.
5. **Verificación obligatoria tras cambios de UI**: ejecutar `npx tsc --noEmit`, `npm run lint`, pruebas (`CI=1 npm test` en la app principal) y `NODE_ENV=production npm run build`.
6. **Arquitectura y Protocolo SDLC Token-Eficiente**: cumplir los 15 invariantes y la tabla de enrutamiento en [.agents/rules/sitto-architecture-gate.md](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/.agents/rules/sitto-architecture-gate.md) (y activar el skill [.agents/skills/sitto-architect-sdlc/SKILL.md](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/.agents/skills/sitto-architect-sdlc/SKILL.md) en tareas técnicas). Cargar únicamente la sección relevante de [docs/architecture/blueprint/](file:///Users/brguzz/Desktop/WIREFRAMES-SITTO-PRUEBA/docs/architecture/blueprint/00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md) según la tarea para minimizar el consumo de tokens.
