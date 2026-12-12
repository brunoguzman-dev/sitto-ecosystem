# WS-SPRINT-03 (Post-MVP) — Espacios Aliados, Servicios Tercerizados B2B y Pasarelas de Pago

> **Estado:** **DIFERIDO A POST-MVP** — Oculto y bloqueado hasta firma de acuerdos comerciales.
> **Flags en `false` durante todo el MVP:** `SITTO_SPACES_ENABLED=false`, `SITTO_WALLET_ENABLED=false`, `SITTO_MARKETPLACE_ENABLED=false`, `SITTO_PAYMENTS_GATEWAY_ENABLED=false`.

---

## Alcance Reservado para Activación Post-MVP

1. **Espacios Aliados (`SRS Workspace 04`, `FIN-06`, `RISK-18`):**
   - Guard de solape horario intra-día (`tstzrange`) en `ws_reservations` (`409 SLOT_OVERLAP`).
   - CRUD administrativo de espacios, Portal de Hosts para validación QR/PIN y liquidaciones PG a locales aliados con `ErpDecimal`.
2. **Servicios Tercerizados B2B (`SRS Workspace 05`, `Blueprint 01 §S4.2`):**
   - Tablas `ws_b2b_providers`, `ws_b2b_service_packages`, `ws_b2b_contracts`, `ws_b2b_milestones`, `ws_b2b_reviews`.
   - Flujo RFQ → Cotización → Escrow Wallet (`HOLD_LOCK` + `Idempotency-Key`) → Hitos → `HOLD_SETTLE` + comisión `bps` → Reseñas.
3. **Pasarelas de Pago Locales + Sitto Wallet Comercial (`SRS Workspace 06`, `RISK-08`):**
   - Webhooks idempotentes **Bancard / Pagopar** + conciliación automática SIPAP para recargas Wallet y renovación automática de `ws_org_subscriptions`.
   - Separación contable estricta mandato vs. comisión en ERP Operador (`ARCH-05`).
4. **Escala Tramo 2 (`Blueprint 05 §S4`):**
   - Outbox Worker `SKIP LOCKED` (`NO_SHOW`, notificaciones email/WA), Storage S3/R2 para adjuntos pesados y sincronización real-time (`WebSockets / Redis`) de tableros.
