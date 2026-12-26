# VendGuard · Catálogo de Funcionalidades Pendientes y Roadmap Futuro**Documento:** `docs/features_pendientes.md`
**Fecha de Actualización:** Diciembre 2026

**Estado del Proyecto:** batería global: 506 suites · 20.950 aserciones, al 100 % en verde. Canal `new_engine`: 111 suites descubiertas y sincronizadas con `NewEngineChannelDocumentationTest.php` 9/9 (motor TLS/local según contrato; `run_all.php` no ejecuta este canal en la batería hermética; última corrida completa registrada 2026-12-26: 111 evaluadas · 104 verdes · 3 no ejecutables (SSL requerido en 127.0.0.1:5432) · 4 fallos preexistentes registrados (`PostgresDexAuditSchemaTest.php`, `RestockRoutePlannerConstitutionalTest.php` #7.6 hash congelado, `TroubleshootingGuideApiIntegrationTest.php` #4.17–4.18 y `UnitEconomicsBiQuarantineE2ETest.php` arranque Chromium) · 6.016 aserciones; `PoolerLatencyMeasurementTest` 30/30); `DexAuditPerformanceTest` 3/3 y p95 153,5 ms sobre el motor nativo (contrato propio `.env.local`, umbral de 250 ms intacto). Módulo 41 cerrado con las 15 tareas de alerta y retirada sanitaria transversal de lotes (tipos #62–#67, Tablas 59–61, doble radar `DIRECT_LIVE_SLOT`/`MIXED_RECENT_LOAD`, activación atómica con cuarentena y outbox `CRITICAL_SANITARY`, retirada unificada multi-campaña con Acta M29, furgonetas, depuración M33, bloqueo permanente en M33/M34/M04 y consola de Coordinación con Informe A4 y CSV BOM), certificado por `specs/41-haccp-batch-recall-quarantine/traceability-matrix.md`, 16 suites propias con 526 aserciones y `BatchRecallPerformanceTest` con p95 de 14,2 ms frente al umbral de 250 ms. Documento versionado (ya está en el índice pese a la regla de `.gitignore`), así que su cifra se audita junto con la del README por `DocMetricsGuard`. Módulo 39 cerrado con las 20 tareas de auditoría local EVA-DTS (`.dex`): parser ASCII determinista, las Tablas 52–54 y los tipos #51–#55, importación desde técnico, reponedor y coordinación con vínculo a visita/recaudación/avería, anulación inmutable, cola Offline de conflictos, consola de Coordinación con KPIs, filtros, visor de líneas, exportación CSV y volcado del original, certificado por `specs/39-eva-dts-dex-audit/traceability-matrix.md`, 14 suites propias con 515 aserciones y `DexAuditLayoutBrowserTest` 26/26 en Chromium real a 360 × 800 y 1440 × 900. Módulo 36 cerrado con las 12 tareas de sinergia reposición ↔ SAT (tipos #43/#44, pre-clasificación y resolución L1, escalado atómico al SAT en tres ramas, auto-escalado QR y reapertura < 48 h, Coincidencia en Sede, relevo de turno, cola Offline y triaje dual), certificado por `specs/36-restocker-sat-synergy/traceability-matrix.md`, 11 suites propias con 565 aserciones (API 59/59 tras H-36-06) y `RestockerSatLayoutBrowserTest` 22/22 a 360 × 800. Módulo 35 cerrado con las 12 tareas de recaudación de efectivo, carga de tubos de cambio y arqueo ciego (Tabla 49, tipo #42, entrega en conserjería, cola Offline y consola de tesorería con 6 KPIs) y las 9 remediaciones de auditoría (`FIX-35-01` a `FIX-35-09`), certificado por `specs/35-cash-collection-vault-audit/traceability-matrix.md`, `CashCollectionVaultAuditApiTest` (50/50), `CashCollectionVaultAuditConstitutionalTest` (25/25), `CashCollectionConcurrencyTest` (10/10) y `CashCollectionLayoutBrowserTest` (32/32 a 360 px). Módulo 34 cerrado con las 14 tareas de visita de reposición in situ (13 originales + `T-RVF-14`), Triple Cerrojo Sanitario con asignación automática del ticket térmico al SAT y alerta real en `notification_outbox`, FEFO de carril y furgoneta, checklist higiénico, cola Offline y consola de supervisión, certificado por `specs/34-in-situ-restock-visit/traceability-matrix.md`. Módulo 33 cerrado con las 13 tareas de órdenes de carga, picking con trazabilidad de frío, recepción móvil y liquidación al cierre. PR #11 consolidada (rama `reassignment-custody`) con cerrojo idiomático de custodia real y el resumen de custodia (`custody_summary`) y línea temporal interactiva en el modal de detalle; dos pruebas críticas preservadas con `DocMetricsGuard`.
**Conformidad Arquitectural:** [Constitución de VendGuard](../constitution.md) (Artículos I al VII), [AGENTS.md](../AGENTS.md), Dogma Vanilla (PHP 8.2+ OOP nativo, Vue 3 ES Modules sin bundlers en runtime).

---

## 📌 Resumen de Filtrado y Depuración de Features

Tras auditar el código fuente, la base de datos relacional y las suites de pruebas de VendGuard, **se han eliminado del catálogo de pendientes las siguientes funcionalidades que ya están 100% implementadas y operativas**:

| Feature Original | Módulo de VendGuard | Estado Actual en el Código |
| :--- | :--- | :--- |
| **🏷️ Generador de Códigos QR para Máquinas** | **Módulo 02:** `02-qr-codes` | **Implementado.** Generador vectorial SVG puro (ISO 18004 Reed-Solomon), impresión de etiquetas industriales A4, escaneo público sin login y reporte ciudadano directo. |
| **📊 Métricas y BI (MTTR y Auditoría)** | **Módulo 03:** `03-metrics-audit` | **Implementado.** MTTR global y personal por técnico, monitor de SLA < 4h para alimentos perecederos, tabla append-only `audit_log`, exportación CSV con UTF-8 BOM e informe ejecutivo A4. |
| **🏢 Panel CRUD de Administración Integral** | **Módulo 04:** `04-admin-crud` | **Implementado.** CRUD completo de Sedes con geocodificación, CRUD de Máquinas con transferencias auditadas y CRUD de Personal Interno con reseteo de credenciales. |
| **🧼 Mantenimiento Preventivo y Checklists Sanitarios** | **Módulo M1:** `05-preventive-maintenance` | **Implementado.** Frecuencias normativas por tipología, órdenes preventivas, checklist de inspección, cuarentena sanitaria automática y certificados higiénicos oficiales. |
| **📦 Catálogo y Control de Repuestos (*Spare Parts*)** | **Módulo M2:** `06-spare-parts` | **Implementado.** Catálogo maestro por modelo de máquina, pausa técnica estructurada, declaración de piezas sustituidas con *snapshot* inmutable de coste, destino `DESGUACE`/`TALLER` y analítica de fallos. |
| **🗺️ Mapa Interactivo de Rutas y Georreferenciación** | **Módulo M4:** `07-route-map` | **Implementado.** Proyección Web Mercator nativa sin librerías de terceros, optimización de ruta en 4 fases (Haversine esférico), modal móvil para técnico con enlaces GPS de Google Maps y mapa territorial de coordinación. |
| **💰 Reintegros e Importe Retenido (Dinero Tragado)** | **Módulo M5:** `08-refunds` | **Implementado.** Captura de reclamación en reporte QR, generación de PIN secreto de 4 dígitos, validación nativa de IBAN (Módulo 97 ISO 7064) y Bizum, custodia en recepción vs. caja central (> 10 €), validación en conserjería y panel de liquidación. |
| **🔍 Modal de Detalle Integral de Incidencia** | **Módulo 09:** `09-incident-detail-modal` | **Implementado.** Expediente unificado para Coordinador y Técnico, línea temporal inmutable, visor de evidencias fotográficas, repuestos declarados, checklist sanitario y costes asociados. |
| **💬 Hilo de Comentarios con Notas Internas** | **Módulo 10:** `10-incident-comments` | **Implementado.** Conversación bidireccional Sede-Técnico-Coordinación, segregación estricta de notas internas (`is_internal`), enmascaramiento de identidad técnica ante sede (Art. V.4), subida de fotos ($\le 5\text{ MB}$), paginación por cursor y sellado a 48h. |
| **⏸️ Pausa de SLA por Falta de Acceso (`PENDING_INFO`)** | **Módulo 11:** `11-pending-info-sla-pause` | **Implementado.** Estado operativo `PENDING_INFO` con causa tipificada y motivo $\ge 20$ chars, congelación y desplazamiento de SLA en horario hábil, doble reloj biológico (Art. II) con cuarentena automática a las 4h en perecederos vía barrido desatendido, reanudación manual e inactividad de 72h con máquina fuera de servicio (Art. V.1). |
| **☁️ Persistencia Cloud y Motor Único** | **Módulos 12 y 13:** `12-hybrid-supabase-migration`, `13-single-engine-supabase` | **Implementado.** Migración homogénea a PostgreSQL 16+ administrado en Supabase (pooler transaccional Supavisor en puerto 6543 con TLS verify-full) y motor único en local sin dependencias residuales de MariaDB/MySQL. |
| **🔔 Centro de Notificaciones y Outbox Transaccional** | **Módulo 14:** `14-notification-center-outbox` | **Implementado.** Cola transaccional `notification_outbox` con 6 estados canónicos, prioridades normativas, worker CLI (`bin/send_notifications.php`) y endpoint HTTP, reintentos exponenciales, rescate de lote, alertas sanitarias automáticas (2h/3h), canal corporativo webhook con validación anti-SSRF y modal interactivo para Coordinación. |
| **📱 Alertas de Asignación por Telegram** | **Módulo 15:** `15-telegram-technician-alerts` | **Implementado.** Aviso personal directo al técnico de guardia/ruta vía Bot API de Telegram (`api.telegram.org`) con botón interactivo de enlace profundo (*deep linking*) a la avería, vinculación de `telegram_chat_id` validada y auditada en usuarios, y relé edge Cloudflare Workers opcional. |
| **⚡ Avería Oportunista In Situ (Alta y Asunción en Ruta)** | **Módulo 16:** `16-opportunistic-incident` | **Implementado.** Alta in situ (`NEW`), asunción de ticket abierto (`ASSUMED`), traspaso con nota interna confidencial (`is_internal = TRUE`), reapertura en garantía in situ, sustitución atómica de 3.ª reincidencia (avería crónica), salvaguarda sanitaria de frío (Art. II), ventana de gracia de 30 min (+5 min), coexistencia en Parada #1, recordatorio QR para pagos/monedas sin capturar datos bancarios (Art. V.4) y métricas de desplazamientos evitados. |
| **🗺️ Zonificación Operativa y Asignación Asistida por Territorio** | **Módulo 17:** `17-operational-zones` | **Implementado.** Zonas operativas por código postal con herencia automática de sede y excepción manual auditada, cuadrante de titulares y suplentes con titularidad única por técnico, motor de sugerencia explicado (afinidad, presencia in situ, carga viva, pausas y guardia sanitaria), descarte del sugerido con justificación $\ge 20$ caracteres reales (Art. V.1), despacho en dos toques, filtro territorial coloreado en el mapa de coordinación y privacidad total de la zona frente a la sede (Art. V.4). |
| **🚐 Inventario de Repuestos en Furgoneta (Alcance Mínimo)** | **Módulo 18:** `18-van-stock` | **Implementado (Fase 1).** Stock por pareja `(técnico, pieza)` con cantidad y umbral mínimo, alta y ajuste absoluto desde Coordinación con auditoría del delta, descuento automático al declarar piezas en resoluciones correctivas y preventivas, soporte de saldo negativo (descuadre), alertas de bajo umbral por severidad y vista de solo lectura para el técnico. |
| **⭐ Encuesta de Satisfacción Post-Resolución (CSAT de Sede)** | **Módulo 20:** `20-csat-satisfaction-survey` | **Implementado.** Tabla 28 `incident_satisfaction_surveys` con una encuesta por episodio `(incident_id, resolution_at)`, inmutable y sin rectificación, nota entera 1–5 y comentario opcional ≤ 500; modal accesible en el Portal de Sede con aviso de pendientes y total real (tope de 20) y refresco tras cada envío; bloque CSAT en el Cuadro de Mandos con media, distribución por estrellas, tabla por sede, tabla por técnico con nombre congelado y tendencia mensual, siempre bajo el filtro temporal vigente. |
| **📶 Modo Offline PWA para Técnicos de Campo** | **Módulo 24:** `24-offline-pwa` | **Implementado.** Manifest instalable e iconos SVG, Service Worker con App Shell completo y `Network-Only` estricto para `/api/*`, copia local en `IndexedDB` aislada por técnico con vigencia 4 h/12 h, cola FIFO de las 9 operaciones de parada con idempotencia `client_mutation_id`, preservación exacta de Δt con reloj desajustado, precinto sanitario in situ (Art. II), cuota de 5 fotos / 25 MB con firma PNG exenta, volcado de conflictos en un toque (incluidas canceladas/cerradas y preventivas), retención de cuarentena, bloqueo de logout, re-autenticación del titular y volcado por baja de cuenta. |

---

## 📋 Catálogo de Funcionalidades Restantes (Ordenadas por Prioridad Operativa)

Las funcionalidades del roadmap se estructuran en **6 bloques ordenados por valor de negocio, impacto operativo y urgencia de implementación** (con los Bloques 1, 2, 3 y 4 concluidos al 100%, el nuevo **Bloque 6 de Evolución Operativa, Sanitaria, Económica y Auditoría Local sin Hardware IoT** en backlog propuesto post-M38 y el **Bloque 5 de Telemetría IoT** aparcado por dependencia de hardware físico):

```mermaid
flowchart TD
    B1["Bloque 1: Comunicación y Protección de SLAs<br>✅ (Completado al 100% · Módulos 10, 11, 14, 15)"] --> B2["Bloque 2: Calidad de Servicio, Validación y Logística<br>✅ (Completado al 100% · Módulos 17–21, 23 y 24)"]
    B2 --> B3["Bloque 3: Trazabilidad Avanzada, Taller y Eficiencia Operativa<br>✅ (Completado al 100% · Módulos 22 y 25–30)"]
    B3 --> B4["Bloque 4: Operativa de Carga, Reposición y Gestión de Reponedores<br>✅ (Completado al 100% · Módulos 31–38)"]
    B4 --> B6["Bloque 6: Evolución Post-M38 sin Hardware IoT<br>🟠 (Backlog Propuesto · Features 29–33)"]
    B6 --> B5["Bloque 5: Telemetría e Inteligencia Predictiva<br>🟣 (Fase Futura / Hardware IoT · Aparcada)"]
```

---

### 🔴 Bloque 1: Comunicación, Notificaciones y Protección de SLAs (Prioridad Alta · ✅ Concluido al 100%)

Funcionalidades críticas para garantizar la respuesta inmediata ante emergencias de frío (Art. II) y evitar penalizaciones injustas de SLA por causas atribuibles a la sede cliente. **Todas las funcionalidades de este bloque están 100% implementadas y operativas en producción.**

#### 1. 🔔 Centro de Notificaciones Multicanal y Patrón Transaccional Outbox
* **Estado:** ✅ **100% IMPLEMENTADO (Módulos 14 y 15: `14-notification-center-outbox` y `15-telegram-technician-alerts`)** — Cola transaccional `notification_outbox` con 6 estados canónicos, worker CLI (`bin/send_notifications.php`) y endpoint HTTP, reintentos progresivos con backoff, alertas de inminencia sanitaria (2h sin asignar / 3h sin iniciar), webhook corporativo con validación anti-SSRF, bot API de Telegram con alertas directas y deep linking al móvil del técnico, y panel reactivo en Coordinación al 100% en verde.
* **Propósito:** Alertas proactivas inmediatas sin bloquear peticiones HTTP de usuario ni sufrir pérdidas de mensajes por caídas de red o proveedores de correo.
* **Componentes Técnicos:**
  * Tabla transaccional `notification_outbox` (`id`, `channel`, `recipient`, `template`, `payload_json`, `status`, `attempts`, `created_at`, `processed_at`).
  * Worker CLI en segundo plano (`bin/send_notifications.php`) ejecutable vía cron/demonio.
  * Canal Email (SMTP/PHPMailer nativo) y Webhooks configurables (Slack, Discord o Telegram).
* **Casos de Uso de Negocio:**
  * **Alerta Inmediata de Frío (Art. II):** Notificación prioritaria a coordinador y técnico de guardia ante averías de máquinas con perecederos.
  * **Aviso de Asignación:** El técnico recibe un mensaje inmediato con los datos del nuevo ticket asignado.
  * **Alerta de Inminencia de SLA:** Aviso urgente al coordinador si un ticket perecedero lleva $> 2$ horas sin asignación o $> 3$ horas sin inicio.
  * **Confirmación Ciudadana/Sede:** Notificación con enlace de seguimiento al reportador.
* **Complejidad:** Implementado.

#### 2. ⏸️ Estado Operativo "Pendiente de Información" (`PENDING_INFO`) con Pausa de SLA
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 11: `11-pending-info-sla-pause`)** — Batería de pruebas unitarias, integración HTTP (`PendingInfoApiTest`, `PendingInfoConstitutionalTest`), frontend Vue 3 ESM, barrido sanitario automatizado (`SanitaryClockSweepService`) y certificación de extremo a extremo al 100% en verde.
* **Propósito:** Evitar penalizaciones indebidas en el cálculo de MTTR y cumplimiento de SLA cuando la intervención está bloqueada por factores del cliente (p. ej., edificio cerrado, falta de acceso, corte eléctrico del inmueble).
* **Componentes Técnicos:**
  * Nuevo estado `PENDING_INFO` en el enum `IncidentStatus` con motivo obligatorio ($\ge 20$ caracteres).
  * Lógica de reloj en `IncidentPauseService` y `MetricsCalculationService`: desconectar del cómputo de SLA la duración acumulada en intervalos `PENDING_INFO` en horario hábil comercial.
  * Doble reloj (Art. II): reloj comercial congelado vs. reloj biológico 24/7 continuo con cuarentena sanitaria a las 4 horas naturales en perecederos.
  * Transición automática a reactivación cuando la sede responde o el técnico reanuda in situ.
* **Valor para el Cliente:** Mayor equidad y rigor contractual en reuniones de seguimiento de SLA con grandes cuentas.
* **Complejidad:** Implementado.

#### 3. 💬 Hilo de Comentarios Bidireccional con Notas Internas Confidenciales
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 10: `10-incident-comments`)** — Batería de pruebas unitarias, integración HTTP, componentes front Vue 3 ESM y blindaje constitucional (Art. V.4) en verde.
* **Propósito:** Permitir un canal de comunicación directo entre la sede y el equipo técnico protegiendo la confidencialidad de datos internos (Art. V.4).
* **Componentes Técnicos:**
  * Aprovechar la columna existente `is_internal` en `incident_comments`.
  * Interfaz de conversación en el Portal de Sede: solo visualiza y crea comentarios públicos (`is_internal = 0`).
  * Interfaz en panel de Coordinación y vista móvil de Técnico: selector reactivo entre **"Mensaje para Sede"** (público) y **"Nota Interna de Taller"** (confidencial, `is_internal = 1`).
* **Valor para el Cliente:** Agiliza aclaraciones sobre el terreno ("la máquina está en el ala norte") sin exponer notas de taller a los clientes.
* **Complejidad:** Implementado.

---

### 🟡 Bloque 2: Calidad de Servicio, Validación y Logística Móvil (Prioridad Media · ✅ Concluido al 100%)

Herramientas para formalizar la entrega de trabajos en sede, evaluar la percepción del cliente, conectar el catálogo de repuestos con el vehículo del técnico y asegurar la continuidad de ruta ante ausencias. **Todas las funcionalidades de este bloque están 100% implementadas.**

#### 4. ✍️ Firma Digital en Móvil del Responsable de Sede y Albarán de Servicio
* **Estado:** ✅ **IMPLEMENTADO (Módulo 19: `19-digital-signature`)** — Bloque táctil de conformidad en el modal de resolución del técnico con dos vías excluyentes: firma manuscrita digitalizada (nombre, documento normalizado y trazo sobre `<canvas>` con seguimiento por `pointer` y captura) o atestación de ausencia con motivo ≥ 10 caracteres. La tinta se decide solo en el cliente (150 píxeles con luminancia < 200) y el servidor valida el PNG real con techo de 300 KiB y 2 Mpx. La hoja se escribe en la misma transacción que piezas, stock, transición y notificación, no admite `UPDATE` ni `DELETE` y congela un documento con ticket, fecha, sede, máquina, técnico, diagnóstico, acción y piezas por nombre y cantidad. El albarán A4 se imprime desde el navegador (`window.print()`), sirve la hoja histórica tras una reapertura y nunca incluye importes, notas internas ni SLA. Cada lectura deja un evento `VIEW_SERVICE_SHEET`. **Quedaron fuera del alcance:** firma en preventivas, contrafirma, envío por correo o Telegram, portal de sede, PDF generado en servidor y firma electrónica cualificada.
* **Propósito:** Certificar formalmente la asistencia presencial y conformidad del cliente antes de que el técnico abandone las instalaciones.
* **Componentes Técnicos:**
  * Componente táctil en Vue 3 sobre `<canvas>` HTML5 en el modal de resolución móvil para capturar trazo de firma, nombre y DNI del recepcionista/conserje.
  * Generación y descarga/impresión de Albarán de Intervención en formato A4 limpio (`service-sheet.css`), incluyendo diagnóstico, piezas sustituidas (sin importes económicos, Art. V.4) y firma digitalizada.
* **Valor para el Cliente:** Respaldo legal y justificante físico/digital ante administraciones públicas y hospitales.
* **Complejidad:** Media (2 días).

#### 5. 🚐 Inventario de Repuestos en Furgoneta (*Van Stock*)
* **Estado:** ✅ **IMPLEMENTADO CON ALCANCE MÍNIMO (Módulo 18: `18-van-stock`)** — Tabla `technician_van_stocks` por pareja única `(técnico, pieza)` con cantidad y umbral, alta y ajuste absoluto desde Coordinación con auditoría del delta, descuento automático al declarar una pieza del catálogo desde los dos caminos de resolución (correctivo y preventivo), saldo negativo admitido y marcado como descuadre, alerta de bajo umbral ordenada por severidad, y consulta de solo lectura para el técnico. La pieza fuera de catálogo no descuenta y el inventario nunca bloquea el cierre de una avería. **El albarán de reposición automática, los pedidos, el picking y la valoración monetaria NO se implementaron**: quedaron fuera del alcance mínimo que autorizó el Product Owner al cerrar la Fase 1. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Conectar el Catálogo de Repuestos (Módulo M2) con el stock físico transportado por cada técnico.
* **Componentes Técnicos:**
  * Tabla `technician_van_stocks` (`technician_id`, `spare_part_id`, `quantity_available`, `min_threshold`).
  * Descuento automático de inventario al resolver una avería declarando piezas sustituidas.
  * Alerta de stock bajo y generación automática de propuesta de albarán de reposición desde Base Central hacia la furgoneta.
* **Valor para el Cliente:** Evita desplazamientos innecesarios por falta de piezas y reduce el tiempo de resolución en primera visita.
* **Complejidad:** Media-Alta (3 días).

#### 6. ⭐ Encuesta de Satisfacción Post-Resolución (CSAT de Sede)
* **Estado:** ✅ **IMPLEMENTADO (Módulo 20: `20-csat-satisfaction-survey`)** — Tabla 28 `incident_satisfaction_surveys` con clave de episodio `(incident_id, resolution_at)`, disparadores de inmutabilidad y auditoría en la misma transacción; modal accesible en el Portal de Sede (estrellas 1–5, comentario ≤ 500, `409` que retira el episodio, error de red que conserva lo escrito) con aviso `Tiene N servicios por valorar` sobre `pending_total` real y refresco tras cada envío; bloque «⭐ Satisfacción del Cliente (CSAT)» en el Cuadro de Mandos con media, respuestas, distribución 5→1, tabla por sede, tabla por técnico con nombre congelado y tendencia mensual, siempre bajo el filtro temporal vigente y sin filtro territorial ni exportación. **El comentario cualitativo llegó con el alcance mínimo acordado (≤ 500 caracteres, sin datos personales solicitados)**; la rectificación de la nota quedó explícitamente fuera (R4); la superficie del técnico se entregó sola y de solo lectura en el incremento 20.1 (R6 revisada). Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Medir objetivamente la satisfacción del cliente una vez resuelto o cerrado formalmente el ticket.
* **Componentes Técnicos:**
  * Modal reactivo de valoración (1 a 5 estrellas + comentario cualitativo breve) visible en el Portal de Sede tras el cierre de la avería.
  * Tabla `incident_satisfaction_surveys`.
  * Métrica agregada en el Panel de Coordinación: Índice CSAT promedio por Sede, por Técnico y tendencia mensual.
* **Valor para el Cliente:** Demuestra compromiso formal de calidad y permite detectar fricciones antes de renovaciones de contrato.
* **Complejidad:** Baja (1–2 días).

#### 7. 📶 Modo Offline PWA para Técnicos de Campo
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 24: `24-offline-pwa`)** — Manifest e iconos SVG instalables, Service Worker con precache del App Shell completo y estrategia `Network-Only` para `/api/*` (nunca se cachean respuestas de API), copia local en `IndexedDB` aislada por `technician_id` con vigencia de 4 h (aviso ámbar) y 12 h (solo lectura), cola FIFO de las 9 operaciones de parada con `client_mutation_id` idempotente y doble sello temporal, preservación exacta de Δt incluso con el reloj del móvil desajustado, precinto físico obligatorio in situ ante riesgo sanitario (Art. II), cuota de 5 fotografías / 25 MB con la firma PNG exenta, volcado de conflictos en un toque como Nota Interna de Taller (incluidas averías canceladas o cerradas > 48 h y órdenes preventivas), retención innegociable de `SANITARY_QUARANTINE` a las 4 h, bloqueo de cierre de sesión con cola viva, re-autenticación del mismo técnico y volcado automático por baja de cuenta con limpieza del dispositivo. Certificado por las suites del Módulo 24 y por la matriz de trazabilidad `specs/24-offline-pwa/traceability-matrix.md`.
* **Propósito:** Permitir al técnico consultar su ruta, iniciar intervenciones, registrar inspecciones y documentar piezas en sótanos, aparcamientos subterráneos o zonas industriales sin cobertura 4G/5G.
* **Componentes Técnicos:**
  * Service Worker con estrategia de caché *Stale-While-Revalidate* para assets estáticos.
  * Almacenamiento local mediante `IndexedDB` nativo para guardar en cola las acciones pendientes (inicio, checklist, repuestos, resolución).
  * Sincronización automática en segundo plano (*Background Sync*) al recuperar la conexión a internet.
* **Valor para el Cliente:** Erradica bloqueos en la operativa técnica en ubicaciones con apantallamiento de señal móvil.
* **Complejidad:** Alta (3–4 días).

#### 8. 🗺️ Zonificación Operativa y Asignación Asistida de Técnicos por Territorio
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 17: `17-operational-zones`)** — Zonas por código postal con herencia automática y excepción manual, cuadrantes de cobertura con titularidad única, motor `TechnicianAssignmentSuggester` con ranking explicado y fallback Haversine, salvaguarda sanitaria de guardia (Art. II) con justificación obligatoria de 20 caracteres reales (Art. V.1), despacho del sugerido en dos toques, consola territorial de administración y filtro por zona en el mapa de coordinación, todo en verde y con la zona oculta al portal de sede (Art. V.4). Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Organizar el parque de sedes en áreas territoriales/zonas operativas (ej. *Zona Norte*, *Distrito Centro*, *Parque Tecnológico / Sur*), vincular técnicos habituales o titulares a cada demarcación, y sugerir de forma automática y prioritaria al técnico de la zona al asignar o triar una avería, reduciendo tiempos de desplazamiento y optimizando la logística de ruta.
* **Componentes Técnicos:**
  * **Base de Datos:**
    * Tabla `operational_zones` (`id`, `name`, `code`, `description`, `color_hex`, `is_active`, `created_at`, `updated_at`).
    * Columna `zone_id` en `locations` (FK a `operational_zones`, nullable para migración suave).
    * Tabla asociativa `technician_zone_assignments` (`id`, `technician_id`, `zone_id`, `is_primary`, `assigned_at`) con restricción de unicidad `(technician_id, zone_id)`.
  * **Servicios de Backend (Clean Architecture):**
    * Endpoints de gestión de zonas (`GET/POST/PUT/DELETE /api/coordinator/zones`) y asignación masiva de sedes.
    * Endpoint de recomendación `GET /api/coordinator/incidents/{id}/suggested-technicians`: analiza la zona de la sede, prioriza técnicos titulares (`is_primary = true`) frente a suplentes, evalúa su carga activa actual de tickets y estado de guardia 24/7 (`is_on_call`) para averías de frío (Art. II).
  * **Interfaz Frontend (Vue 3 ESM):**
    * Sección en Panel de Coordinación para configurar zonas, polígonos/códigos postales y cuadrantes de técnicos.
    * Modal de Asignación/Triaje con badge destacado: *"⭐ Sugerido por Zona (Titular Norte · 2 averías en cola)"* permitiendo asignar en 1 solo clic sin restringir la potestad del coordinador de elegir a otro operario (fail-safe no bloqueante).
    * Filtro reactivo por zona operativa en la pestaña *"Mapa Territorial"* (Módulo M4) para visualizar averías y paradas por demarcación geográfica.
* **Casos de Uso de Negocio:**
  * **Despacho Inmediato con Menor Desplazamiento:** Al recibir una avería en una sede, el coordinador ve sugerido al técnico que ya opera habitualmente en ese distrito y conoce los protocolos de acceso de la conserjería.
  * **Balanceo por Carga y Guardias:** Si el técnico titular de la zona tiene alta saturación (> 4 averías activas) o se trata de una emergencia de perecederos (Art. II), el recomendador destaca al técnico de guardia o al respaldo de zona adyacente.
* **Valor para el Negocio / Cliente:** Disminuye drásticamente los kilómetros recorridos por la flota, baja el MTTR global, reduce emisiones de CO2 y agiliza el triaje de averías a menos de 5 segundos por ticket.
* **Complejidad:** Media (2–3 días).

#### 9. 📦 Órdenes de Carga de Furgoneta y Cruce de Stock en Triaje (*Van Restock & Stock-Aware Dispatch*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 23: `23-van-restock-stock-aware-triage`)** — Órdenes de carga con ciclo `PENDING_PICKING` → `DISPATCHED` → `CONFIRMED_BY_TECH` / `CANCELLED`, orden abierta única por técnico, baja lógica de líneas (Art. III.1), cancelación con justificación de 20 caracteres reales (Art. V.1), propuesta de reposición por umbral y averías activas, generación en lote excluyendo ausentes y órdenes abiertas, Albarán de Picking A4 sin importes (Art. V.4), recepción móvil en un toque y cruce informativo de stock en el triaje en dos niveles sin alterar la puntuación territorial ni la prioridad sanitaria (Art. II). Certificado por la batería global y por el canal `new_engine`. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Completar la Fase 2 del Módulo 18 (`18-van-stock`) automatizando las órdenes matutinas de reposición desde Almacén Central hacia cada furgoneta y conectando la disponibilidad real de piezas compatibles con el motor de sugerencia de técnicos del Módulo 17 (`17-operational-zones`).
* **Componentes Técnicos:**
  * Tablas `van_restock_orders` (`id`, `technician_id`, `status` [`DRAFT`, `PENDING_PICKING`, `DISPATCHED`, `CONFIRMED_BY_TECH`], `created_by`, `created_at`, `confirmed_at`) y `van_restock_order_items` (`order_id`, `spare_part_id`, `requested_qty`, `dispatched_qty`).
  * Generador en un clic desde Coordinación de **Hoja de Carga Matutina (Picking A4)** agrupando todas las referencias donde `quantity_available < min_threshold` o con saldo negativo (descuadre) para restaurar el stock objetivo de la furgoneta.
  * Confirmación de recepción desde la vista móvil del técnico (`TechnicianRouteView.js`), incrementando de forma transaccional `technician_van_stocks` y registrando el evento en `audit_log` (Art. III).
  * Enriquecimiento informativo en `TechnicianAssignmentSuggester`: mostrar en la tarjeta del candidato si dispone en su furgoneta de stock de piezas críticas compatibles con el `machine.model` y `breakdown_type` reportado (ej. *"✅ Stock compatible en furgoneta"* vs *"⚠️ Sin repuestos de pago para este modelo"*), reduciendo las pausas por `WAITING_PARTS`.
* **Valor para el Cliente:** Incrementa la tasa de resolución en primera visita (*First-Time Fix Rate*) y elimina el cálculo manual de reposición en almacén cada mañana.
* **Complejidad:** Media (2 días).

#### 10. 🗓️ Gestión de Ausencias Temporales y Relevo de Fin de Turno (*Shift Handover & Absence Coverage*)
* **Estado:** ✅ **IMPLEMENTADO (Módulo 21: `21-absence-shift-handover`)** — Tablas 29 (`technician_absences`) y 30 (`technician_shifts`) con índice parcial `WHERE closed_at IS NULL` para soportar turno partido y múltiples sesiones diarias (R3); control de jornada móvil (`ON_SHIFT`, `MEAL_BREAK`, `OFF_SHIFT`) con permisión de cierre directo desde comida (R10); bloqueo estricto *fail-fast* ante averías en curso (`IN_PROGRESS`); traspaso atómico de tickets (`ASSIGNED`, `PENDING_PARTS`, `PENDING_INFO`) con cerrojo `SELECT ... FOR UPDATE`, detección de colisión concurrente (`409 CONFLICT`) y nota interna obligatoria confidencial (`is_internal = TRUE`, Art. V.4); Protocolo Sanitario Fail-Safe en 2 niveles (Art. II) para máquinas perecederas sin relevo manual (traspaso a guardia 24/7 o desasignación a `REGISTERED` con alarma crítica); integración en `TechnicianAssignmentSuggester` con promoción del suplente (`BACKUP`) a `RECOMENDADO ⭐`, insignia `NO_DISPONIBLE` y persistencia de guardia para emergencias de frío. **El cómputo de horas trabajadas y fichaje laboral quedó expresamente segregado a la Feature 20**. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Permitir gestionar vacaciones, bajas médicas, permisos o fin de turno de los técnicos sin tener que desactivar su cuenta (`is_active = false`), logrando que el recomendador territorial (Módulo 17) promueva automáticamente al técnico `BACKUP` de la zona y facilitando el traspaso ordenado de la cola pendiente al cerrar la jornada.
* **Componentes Técnicos:**
  * Tabla `technician_absences` (`id`, `technician_id`, `reason` [`VACATION`, `SICK_LEAVE`, `TRAINING`, `OFF_SHIFT`], `starts_at`, `ends_at`, `notes`, `created_by`, `created_at`).
  * Integración en `TechnicianAssignmentSuggester`: excluir o marcar como *"No disponible (Ausencia activa)"* a los técnicos con ventana vigente en `technician_absences`, elevando automáticamente al suplente (`BACKUP`) de la zona operativa al puesto `#1` del ranking sin requerir edición manual de los cuadrantes.
  * Acción **"Cerrar Turno / Relevo de Ruta"** en Coordinación y vista móvil: permite reasignar en bloque o individualmente las averías en estado `ASSIGNED` (aún no iniciadas) al técnico de guardia o suplente de zona, exigiendo una nota interna de contexto (`is_internal = TRUE`, oculta a la sede según Art. V.4).
* **Valor para el Cliente:** Evita que queden tickets asignados a técnicos que ya han finalizado su jornada o están de baja y automatiza las suplencias territoriales.
* **Complejidad:** Baja-Media (1.5–2 días).

---


### 🔵 Bloque 3: Trazabilidad Avanzada, Taller y Eficiencia Operativa (Prioridad Operativa · ✅ Concluido al 100%)

Refinamiento del análisis de averías, economía circular de taller, asistencia técnica sobre el terreno, trazabilidad documental APPCC y contratos diferenciados de SLA. **Todas las funcionalidades de este bloque están 100% implementadas y certificadas.**

#### 11. 🔍 Taxonomía de Causas Raíz y Soluciones Estandarizadas
* **Estado:** ✅ **100% IMPLEMENTADA (Módulo 25: `25-root-cause-taxonomy`)** — Catálogo maestro de 16 causas raíz y 34 soluciones estandarizadas con alta atómica de causa + solución predeterminada inicial, inmutabilidad de código/categoría/causa padre, guardas `409`/`422`, baja lógica y auditoría antes/después bajo `ROOT_CAUSE_TAXONOMY` (Art. III.1 y III.3). Selector obligatorio en toda resolución correctiva de técnico y coordinador, con priorización por categoría, conmutador «Mostrar todas» y preselección 1-Tap de la solución predeterminada, sin autorrellenar el diagnóstico ni la acción de 20 caracteres reales (Art. V.1). Copia local en el paquete offline, tolerancia a causas desactivadas durante la sincronización diferida y preservación en `conflict_dump`. Diagrama de Pareto 80/20 con fabricante normalizado, MTTR y coste de repuestos, gráfico combinado Chart.js local precacheado en `sw.js`, cierre exacto en `100.00%`, CSV UTF-8 BOM en dos secciones y aislamiento total frente a Sede/QR/Albarán A4 (Art. V.4). Certificado por la matriz `specs/25-root-cause-taxonomy/traceability-matrix.md` y la batería global al 100 % en verde. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Normalizar el diagnóstico técnico más allá del texto libre de $\ge 20$ caracteres para permitir análisis estadístico de fallos.
* **Componentes Técnicos:**
  * Catálogo maestro de causas raíz (ej. *Moneda doblada en selector*, *Sonda NTC descalibrada*, *Fuga de gas refrigerante*, *Atasco de espiral*).
  * Selector obligatorio en el modal de resolución técnica.
  * Métrica en el cuadro de mando de Coordinación: diagrama de Pareto de causas de avería agrupadas por modelo de máquina y fabricante.
* **Valor para el Cliente:** Permite reclamaciones fundamentadas en garantía a fabricantes de máquinas y monederos.
* **Complejidad:** Baja-Media (1–2 días).

#### 12. 🔄 Historial Completo de Reasignaciones y Cadena de Custodia
* **Propósito:** Visualizar de forma transparente la secuencia de traspasos de un ticket entre diferentes técnicos de ruta.
* **Componentes Técnicos:**
  * Tabla `incident_assignments` (`incident_id`, `technician_id`, `assigned_by`, `assigned_at`, `unassigned_at`, `reassignment_reason`).
  * Línea de tiempo interactiva en la ficha de detalle de la incidencia mostrando quién asignó a quién, tiempo de retención y motivo del cambio (ej. fin de jornada, falta de herramienta).
* **Valor para el Cliente:** Control de responsabilidades y detección de cuellos de botella en la asignación técnica.
* **Complejidad:** Baja (1–2 días).
* **Estado:** ✅ **100% IMPLEMENTADO Y CERTIFICADO (Módulo 26: `26-reassignment-custody-chain`)** — Tabla `incident_assignments` con snapshots inmutables y audit intacta, guardas `trg_no_delete_incident_assignments` / `trg_immutable_incident_assignments`, índice único de custodio activo por incidencia, proyección `custody_chain` exclusiva de Coordinación, cerramiento idiomático de custodia real (`intercept`) y el resumen `custody_summary` (código técnico, fechas efectivas de apertura, retención, cierre, cerrojo de ordinales de región y unnamedable-cancel). Línea temporal «🔄 Cadena de Custodia y Reasignaciones» permanente con tabla filtrada de hechos operativos (`CUSTODIA_RESERVADA` oculta a Sede/QR bajo Art. V.4), casillas de ciudadano con causa raíz, albarán A4 sin importes, verificación de reapertura por técnico asignado < 48 h (Art. V.6) y congelamiento de aperitivo, Ping de Guardia con bandera `is_evidence` no borrable, exportación CSV UTF-8 BOM, integración con `TechnicianAssignmentSuggester` (que clasifica ahora «Desvía de tejado por cadena de custodia completa»), reconciliación offline Mexánica en `26-offline-sync` y 4 pruebas críticas de edad (`CustodyClosureTest`, `CustodyChainValidityTest`, `CustodyMaterialUnattractivenessTest`, `CustodyChainEdgeCasesTest`) con el `DocMetricsGuard`. **Quedaron fuera del alcance:** métricas del fugitivo. **Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.**

#### 13. 🔀 Unificación y Fusión de Tickets Duplicados (`MERGED_DUPLICATE`)
* **Estado:** ✅ **CUBIERTA EN ORIGEN POR DISEÑO ARQUITECTÓNICO (Módulos 01 y 02 · Descartada por YAGNI / Art. IV)** — El problema de avisos concurrentes o duplicados por distintos canales ya está resuelto de raíz en dos niveles sin necesidad de ensuciar `IncidentStatus` con un estado terminal extra: (1) a nivel de motor PostgreSQL, el índice único parcial `uq_machine_active_ticket` (`ON incidents (machine_id) WHERE status NOT IN ('CLOSED', 'CANCELLED')`) serializa en el árbol B-Tree cualquier `INSERT` concurrente al microsegundo, haciendo físicamente imposible que nazcan dos filas activas para la misma máquina; y (2) a nivel de aplicación, `QrReportService::mergeIntoExistingIncident()` absorbe en caliente cualquier reporte ciudadano concurrente (`merged: true`), trasladando de forma transaccional sus observaciones, fotografía (`photo_path`), acuse por correo y reclamación de reintegro al expediente activo preexistente, mientras que el Portal de Sede bloquea el alta repetida (`409 Conflict`, Art. V.2) y el flujo oportunista in situ reconduce al técnico mediante asunción (`ASSUMED`, Módulo 16). Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Gestionar avisos concurrentes generados por diferentes usuarios antes de que entre el bloqueo atómico o reportados por distintos canales.
* **Componentes Técnicos:**
  * Acción de Coordinación: *"Fusionar en expediente matriz"*.
  * Traslado automático de comentarios y evidencias fotográficas del ticket secundario al principal.
  * Transición del ticket secundario al estado terminal `MERGED_DUPLICATE` con enlace permanente al ticket matriz para mantener la integridad histórica.
* **Valor para el Cliente:** Mantiene limpio el panel de control y evita que dos técnicos acudan a reparar el mismo problema.
* **Complejidad:** Media (2 días).

#### 14. 🛠️ Bandeja de Taller Central para Piezas Recuperadas (*Workshop Refurbishment Loop*)
* **Estado:** ✅ **100% COMPLETADO (Módulo 27: `27-workshop-refurbishment-loop`)** — Tabla `workshop_repair_items` con desglose unitario `1..N` y snapshots inmutables, máquina de estados de cinco etapas con bloqueo pesimista, dictamen terminal inmutable (`409 WORKSHOP_ITEM_ALREADY_RESOLVED`), reintegro atómico `+1` a furgoneta con guardas de catálogo/actividad/tope 9999, ahorro neto con suelo cero y aviso `zero_net_savings_warning`, baja por extravío sin recepción, bandeja de Coordinación con KPIs y filtros, exportación CSV de dos secciones y bloque de solo lectura de entregas pendientes en la furgoneta del técnico.
* **Propósito:** Cerrar el ciclo de economía circular iniciado en el Módulo M2 (`06-spare-parts`) cuando un técnico retira un componente averiado de alto valor (selectores MDB, lectores de billetes, placas electrónicas, grupos de café) y declara `OldPartDestination::WORKSHOP` (`TALLER`), evitando que dichas piezas queden en un limbo sin seguimiento tras cerrar la avería.
* **Componentes Técnicos:**
  * Tabla `workshop_repair_items` generada automáticamente al registrar un consumo en `incident_spare_parts` con `old_part_destination = 'WORKSHOP'`, con máquina de estados (`PENDING_DELIVERY`, `RECEIVED_IN_WORKSHOP`, `IN_BENCH_TEST`, `REFURBISHED_RESTORED`, `SCRAPPED_IRREPARABLE`).
  * Sub-pestaña **"Bandeja de Taller"** en el módulo de Repuestos de Coordinación para recepcionar piezas entregadas por los técnicos, anotar el diagnóstico de banco (`bench_diagnosis`, mín. 20 caracteres reales) y decidir su reacondicionamiento o desguace definitivo.
  * Al marcar `REFURBISHED_RESTORED`, opción de reincorporar la unidad reacondicionada al stock general o a una furgoneta (`technician_van_stocks`), calculando el **Ahorro por Reacondicionamiento** frente al `unit_cost` de reposición a nuevo (métrica financiera estrictamente interna, oculta al Portal de Sede según Art. V.4).
* **Valor para el Cliente:** Reduce entre un 20% y un 35% el gasto anual en compra de repuestos electrónicos y auditabiliza todas las piezas enviadas a taller.
* **Complejidad:** Media (2 días).

#### 15. 📖 Guías Rápidas de Diagnóstico por Modelo (*In-Situ Troubleshooting Playbooks*)
* **Estado:** ✅ **100% IMPLEMENTADA (Módulo 28: `28-troubleshooting-guides`)** — Catálogo de guías por pareja única `(modelo normalizado, categoría)` con 8 semillas reales del parque, migración `024`, entidad y validador con cotas `C1`–`C3`, servicio de emparejamiento y cobertura `QA 1`–`QA 3`, CRUD auditado antes/después, rutas REST con RBAC, bootstrap offline enriquecido, acordeón de ruta y detalle con alerta sanitaria, stock de furgoneta sin importes, causa raíz en un toque y panel de Coordinación con KPIs, filtros y baja/reactivación lógica. Certificado por la batería global y la matriz `specs/28-troubleshooting-guides/traceability-matrix.md`. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Asistir a los técnicos (especialmente a los suplentes `BACKUP` asignados fuera de su ruta habitual o técnicos de nueva incorporación) con fichas operativas de verificación rápida específicas para la combinación `(machine.model, breakdown_type)`, reduciendo errores de diagnóstico y reaperturas en garantía dentro de las 48h (Art. V.6).
* **Componentes Técnicos:**
  * Tabla `machine_troubleshooting_guides` (`id`, `machine_model`, `breakdown_type`, `title`, `error_codes_json`, `steps_markdown`, `recommended_spare_part_ids`, `updated_by`, `updated_at`).
  * Acordeón interactivo ligero **"📖 Guía Rápida de Modelo"** dentro de la tarjeta de parada activa en `TechnicianRouteView.js`, que muestra los códigos de error habituales del display, los 3–4 pasos de comprobación en orden de probabilidad y las referencias del catálogo recomendadas.
  * CRUD de guías en el panel de Coordinación/Administración alimentado con semillas reales para los modelos del parque (*Necta Korinto*, *Fas Fast 900*, *Jofemar Vision*, *Saeco Cristallo*).
* **Valor para el Cliente:** Disminuye el MTTR en intervenciones realizadas por técnicos suplentes y reduce la tasa de reincidencia por diagnósticos incompletos.
* **Complejidad:** Baja (1–1.5 días).

#### 16. ☣️ Acta de Merma y Destrucción de Lotes por Cuarentena Sanitaria (*HACCP Spoilage Log*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 29: `29-haccp-spoilage-log`)** — Tabla 40 `sanitary_spoilage_records` con inmutabilidad por disparador y `ON DELETE RESTRICT`, validador puro (techos térmicos de 4,0 / 8,0 °C por tipología, lotes con bloque alfanumérico real, coherencia `0 unidades ⇔ 0,00 €`), levantamiento atómico con acta numerada `ACTA-MERMA-AAAA-NNNN`, certificado higiénico, restitución a `OK` y desbloqueo del QR, Acta Oficial A4 sin importes, panel de Coordinación con 4 KPIs inmunes al filtro, listado completo sin paginación (contrato §3.4 v1.1, enmienda del 2026-11-06) y exportación CSV neutralizada frente a fórmulas. Suite `SanitarySpoilage*`, guardas de esquema PostgreSQL y guardas de diseño en verde.
* **Propósito:** Dotar de trazabilidad documental y sanitaria completa (normativa APPCC / HACCP) al levantamiento de cuarentenas en máquinas `FOOD_PERISHABLE` que hayan superado el umbral crítico de 4 horas sin frío (Art. II de la Constitución y Módulo 11), registrando los lotes retirados y destruidos antes de reabrir la máquina al consumo público.
* **Componentes Técnicos:**
  * Tabla `sanitary_spoilage_records` vinculada al ticket o inspección preventiva (`id`, `incident_id`, `maintenance_order_id`, `machine_id`, `technician_id`, `discarded_units_count`, `affected_batch_codes`, `cabin_temp_at_removal`, `disposal_method`, `evidence_photo_url`, `estimated_merchandise_loss_eur`, `created_at`).
  * Paso obligatorio al levantar una `SANITARY_QUARANTINE` motivada por pérdida de cadena de frío $> 4\text{ h}$: declaración de unidades desechadas (o confirmación explícita de máquina vacía), números de lote afectados y fotografía de retirada ($\le 5\text{ MB}$, validada por magic bytes según Art. V.5).
  * Generación de **Acta Oficial de Destrucción de Género Perecedero (A4 imprimible)** para auditorías de Sanidad, segregando el coste económico de la merma (`estimated_merchandise_loss_eur`) exclusivamente para Coordinación (Art. V.4).
* **Valor para el Cliente:** Blindaje jurídico-sanitario ante inspecciones de Salud Pública en hospitales, universidades y centros corporativos.
* **Complejidad:** Media (2 días).

#### 17. ⚖️ Perfiles de SLA Diferenciados por Tipo de Sede (*Tiered SLA Contracts*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 30: `30-tiered-sla-contracts`)** — 25.º tipo nativo `sla_tier`; matriz `SlaTier × UrgencyLevel` con techo sanitario de 240 min (Art. II); snapshot inmutable `sla_tier_snapshot`/`sla_target_minutes` y disparador de protección; sellado en QR, alta oportunista, Coordinación y Portal de Sede; recálculo C4 y reapertura QA 3; prelación `COLD_CHAIN`/`CONTRACTUAL_SLA` en ruta y bono `+60` del Escalado Contractual 24/7; visibilidad segregada con opacidad total en QR y A4; métricas/CSV ticket a ticket; matriz de trazabilidad en `specs/30-tiered-sla-contracts/traceability-matrix.md`.
* **Propósito:** Adaptar los objetivos de respuesta y resolución de máquinas no perecederas según el nivel de servicio contratado por cada sede (ej. Hospitales 24/7 vs. Oficinas estándar), manteniendo siempre innegociable el techo constitucional de **4.0 horas naturales** para alimentos perecederos (Art. II).
* **Componentes Técnicos:**
  * Enum `SlaTier` y columna `sla_tier` en `locations` (`STANDARD`, `PRIORITY_CORPORATE`, `CRITICAL_INFRASTRUCTURE_24_7`).
  * Matriz de umbrales objetivos de SLA por nivel contractual y prioridad (ej. en `CRITICAL_INFRASTRUCTURE_24_7`, las averías `HIGH` reducen su objetivo de resolución de 8h a 4h y operan en calendario continuo 24/7, mientras que `FOOD_PERISHABLE` conserva en todos los niveles el límite estricto de 4.0h del Art. II).
  * Integración en `MetricsCalculationService` (Módulo 03), `RouteOptimizationService` (Módulo M4) y `TechnicianAssignmentSuggester` (Módulo 17) para priorizar las paradas con vencimiento contractual más próximo.
* **Valor para el Cliente:** Permite comercializar contratos de mantenimiento *Gold / 24x7* con acuerdos de nivel de servicio diferenciados y medibles en el cuadro de mando.
* **Complejidad:** Baja-Media (1.5–2 días).

#### 20. ⏱️ Registro de Jornada y Cómputo de Horas Efectivas (*Technician Time Tracking & Work Hours*)
* **Estado:** ✅ **IMPLEMENTADO AL 100 % (Módulo 22: `22-technician-time-tracking`)** — Tabla 31 `technician_shift_logs` inmutable (sin `UPDATE` ni `DELETE`, Art. III.1 y III.3) con eventos `START_SHIFT`, `PAUSE_MEAL`, `RESUME_SHIFT`, `CLOSE_SHIFT`, `FORCE_CLOSE_SHIFT` y `ADJUST_SHIFT`, pausas múltiples acumuladas al segundo, cierre directo desde comida y preservación de `original_started_at`, `original_closed_at` y `original_meal_break_seconds`; informe por periodo con Horas Brutas, Comida, Horas Efectivas Netas, Intervención In Situ, Tiempo en Ruta con suelo cero, intervenciones resueltas, turnos `> 12h` y turnos abiertos huérfanos; rectificación auditada con validación cuádruple, anulación a `0s` sin borrado físico y motivo de 20 caracteres reales (Art. V.1); cierre forzado con `effective_closed_at` opcional que fecha el protocolo sanitario del Art. II con el instante real; CSV con UTF-8 BOM, separador `;` y dos secciones en `Europe/Madrid`; sub-pestaña «⏱️ Registro de Jornada y Horas» en Métricas y contador diario más «⏱️ Mis Horas» en el móvil, ambos aislados estrictamente por el `user_id` del token (Art. V.4). Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Aprovechar los eventos de inicio de turno, pausas (comida/descanso) y cierre de jornada registrados desde la vista móvil del técnico para calcular las horas de trabajo efectivas de la plantilla técnica, generando informes de presencia y cumplimiento laboral sin interferir con el flujo operativo del despacho de averías.
* **Componentes Técnicos:**
  * Tabla `technician_shift_logs` con marcas temporales auditadas de eventos (`START_SHIFT`, `PAUSE_MEAL`, `RESUME_SHIFT`, `CLOSE_SHIFT`).
  * Servicio de cálculo de intervalos de jornada descontando pausas de comida en `src/Application/Service/TechnicianWorkHoursService.php`.
  * Vista analítica en el Cuadro de Mandos de Coordinación con resumen mensual de horas por técnico y exportación CSV con UTF-8 BOM.
* **Valor para el Cliente:** Cumplimiento normativo de registro obligatorio de jornada laboral y medición de horas productivas vs. tiempos de pausa.
* **Complejidad:** Baja-Media (1.5–2 días).

---

### 🟢 Bloque 4: Operativa de Carga, Reposición de Producto y Gestión de Reponedores (Prioridad Operativa · ✅ Concluido al 100%)

Segunda pata operativa de **VendGuard** para cubrir el ciclo integral de explotación de máquinas de vending: gestión de la plantilla de **Cargadores / Reponedores de Ruta**, planogramas de producto y consumibles, órdenes de carga de furgoneta desde almacén y cámara frigorífica, control sanitario FEFO de caducidades in situ (Art. II), arqueo de efectivo y carga de tubos de cambio bajo confidencialidad estricta (Art. V.4), y sinergia directa con el equipo de Técnicos SAT para resolver incidencias de primer nivel o escalar averías electromecánicas.

#### 21. 👤 Rol de Cargador/Reponedor de Ruta (`RESTOCKER`), Zonificación de Carga y Control de Jornada
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 31: `31-restocker-role-zones-shifts`)** — Cuarto rol `RESTOCKER` con `operator_code`, rol inmutable y `is_on_call = FALSE`; Tabla 41 `restocker_zone_assignments` con titularidad única y baja lógica; cobertura determinista de 6 niveles con promoción automática del `BACKUP`; vista móvil `RestockerRouteView.js` con cierre directo de turno; e integración con filtro de rol en Zonas, Ausencias y Registro de Horas/CSV. El CRUD de Personal se expone en `/api/coordinator/staff` con la inmutabilidad de rol (`C1`) y el cierre de turno en baja (`C3`) certificados por HTTP (`RestockerStaffHttpTest` 18/18). Certificado por `specs/31-restocker-role-zones-shifts/traceability-matrix.md` y la batería global al 100 % en verde. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Incorporar en el dominio el cuarto actor operativo del sistema (**Cargador / Reponedor de Ruta**, `UserRole::RESTOCKER`) con permisos segregados del Técnico SAT (`TECHNICIAN`), asignado a demarcaciones territoriales (Módulo 17) y sujeto al control de turnos, pausas de comida, ausencias y relevo de ruta (Módulos 21 y 22).
* **Componentes Técnicos:**
  * Ampliación del enum nativo `user_role` y `UserRole` (`RESTOCKER`) con guardas RBAC en router y controladores para separar la vista móvil de reposición de la vista de reparación técnica SAT.
  * Tabla `restocker_zone_assignments` (`id`, `restocker_id`, `zone_id`, `role_in_zone` [`PRIMARY`, `BACKUP`], `assigned_at`) vinculada a `operational_zones` (Módulo 17), permitiendo que cada zona cuente simultáneamente con su Técnico SAT titular y su Reponedor titular sin colisionar en la regla de asignación única de averías (Art. V.3).
  * Reutilización de `technician_shifts`, `technician_shift_logs` y `technician_absences` (Módulos 21 y 22) para inicio de jornada móvil, pausa de comida, promoción automática del reponedor `BACKUP` ante ausencias y cómputo de horas efectivas trabajadas.
* **Valor para el Negocio / Cliente:** Estructura formalmente la plantilla de ruta de carga sin duplicar la arquitectura de turnos, zonas ni auditoría, manteniendo desacopladas las responsabilidades de mantenimiento (SAT) y abastecimiento (Reposición).
* **Complejidad:** Media (2 días).

#### 22. 🍫 Catálogo Maestro de Productos, Consumibles y Planograma por Máquina (*Machine Planogram & Slot Matrix*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 32: `32-product-catalog-planogram`)** — Tablas 42 `vending_products` y 43 `machine_planogram_slots` con tipos nativos, baja lógica y `prevent_hard_delete()`; CRUD auditado con `sku` inmutable, cotas por categoría y `affected_active_slots_count`; planograma por `UPSERT` sin `DELETE`, ordenación física de bandejas, semáforo de stock, presets por modelo y clonación con preservación de existencias; cerrojo sanitario bidireccional `MachineType × ProductCategory` en dominio y PostgreSQL; consola de Coordinación con catálogo y matriz de carriles; y consulta móvil del `RESTOCKER` limitada a sus zonas vivas, en solo lectura y sin `unit_cost_eur`. Certificado por `specs/32-product-catalog-planogram/traceability-matrix.md` y la batería global al 100 % en verde. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Modelar el surtido comercial y de consumibles que aloja cada máquina (refrescos, snacks, sándwiches/lácteos frescos, café en grano, leche en polvo, chocolate, azúcar, vasos y paletinas) y el mapa de carriles/selecciones (`slot_code`) con sus capacidades máximas y umbrales de rotura de stock (*stockout*).
* **Componentes Técnicos:**
  * Tabla `vending_products` (`id`, `sku`, `name`, `category` [`COLD_DRINK`, `SNACK`, `PERISHABLE_FOOD`, `HOT_BEVERAGE_INGREDIENT`, `CUP_STIRRER_CONSUMABLE`], `unit_type` [`UNIT`, `GRAMS`, `SLEEVE`], `requires_cold_chain`, `max_shelf_life_days`, `unit_cost_eur`, `sale_price_eur`, `is_active`, `created_at`, `updated_at`) con baja lógica obligatoria (Art. III.1 y III.2) y ocultación de `unit_cost_eur` frente a Sede/QR (Art. V.4).
  * Tabla `machine_planogram_slots` (`id`, `machine_id`, `slot_code` [ej. `11`..`68` para espirales o `HOPPER_COFFEE`, `HOPPER_MILK`, `TUBE_CUPS` para bebidas calientes], `product_id`, `max_capacity`, `current_estimated_qty`, `min_threshold`, `updated_at`) con restricción de unicidad `(machine_id, slot_code)`.
  * Plantillas de planograma por `machine.model` para clonar el mapa de carriles entre máquinas equivalentes desde el panel de Coordinación en un solo clic.
  * **Guarda Constitucional Art. II:** Validación de dominio y disparador SQL que bloquea la asignación de cualquier producto con `requires_cold_chain = TRUE` a una máquina cuya tipología (`MachineType`) no sea refrigerada apta para perecederos (`PERISHABLE_FOOD` o `COMBO`).
* **Valor para el Negocio / Cliente:** Estandariza la configuración de carriles de todo el parque y permite al reponedor saber qué referencias y cantidades exactas requiere cada máquina antes de abrirla.
* **Complejidad:** Media (2–2.5 días).

#### 23. 🚚 Órdenes de Carga de Furgoneta de Reposición y Picking con Trazabilidad de Frío (*Route Product Loading & Cold Chamber Picking*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 33: `33-product-loading-cold-picking`)** — Tablas 44, 45 y 46 con cerrojo de frío/lote y anti-borrado; propuesta `ALERTS_ONLY`/`ALL_GAPS`; emisión individual y en lote; Hoja de Picking A4 en dos secciones sin costes; despacho `DISPATCHED` con temperatura y vida útil; recepción móvil en 1 toque; liquidación `RECONCILED_AT_CLOSE` con descuadre auditado; stock FEFO y comprobante `C4` en `RestockerRouteView.js`. Certificado por `specs/33-product-loading-cold-picking/traceability-matrix.md` y la batería global al 100 % en verde. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Gestionar el abastecimiento matutino de cajas de producto, consumibles y lotes perecederos desde el Almacén Central y la Cámara Frigorífica hacia la furgoneta de cada reponedor, y cuadrar las existencias sobrantes o mermas al cierre del turno.
* **Componentes Técnicos:**
  * Tablas `restocker_van_product_stocks` (`id`, `restocker_id`, `product_id`, `batch_code`, `expiration_date`, `quantity_available`, `updated_at`) y `product_loading_orders` (`id`, `restocker_id`, `status` [`PENDING_PICKING`, `DISPATCHED`, `CONFIRMED_BY_RESTOCKER`, `RECONCILED_AT_CLOSE`, `CANCELLED`], `cold_chamber_exit_temp_celsius`, `created_by`, `created_at`, `confirmed_at`, `reconciled_at`) junto con `product_loading_order_items`.
  * Generador automático de **Hoja de Picking de Producto A4** calculando la demanda estimada de las máquinas programadas en la ruta del día más un colchón de seguridad configurable.
  * **Control de Cadena de Frío en Salida de Almacén (Art. II):** Cuando la orden incluye referencias `PERISHABLE_FOOD`, exige declarar el código de lote (`batch_code`), la fecha de caducidad (`expiration_date`) y la temperatura de salida de cámara frigorífica ($\le 4,0\,^\circ\text{C}$), bloqueando el despacho si el lote está caducado o fuera de rango térmico.
  * Liquidación de furgoneta al cierre de turno: contraste automático entre `stock_cargado - unidades_abastecidas_en_máquinas - mermas_retiradas = stock_retorno_en_furgoneta`, auditando cualquier descuadre de inventario en `audit_log` (Art. III.3).
* **Valor para el Negocio / Cliente:** Evita que el reponedor se quede sin producto o vasos a mitad de ruta y extiende la trazabilidad sanitaria de lotes perecederos desde la cámara frigorífica central hasta el carril de la máquina.
* **Complejidad:** Media-Alta (2.5–3 días).

#### 24. 📋 Visita de Reposición In Situ, Control FEFO de Caducidades y Limpieza Diaria (*In-Situ Restock Visit, FEFO Expiry Control & Daily Hygiene*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 34: `34-in-situ-restock-visit`)** — Tablas 47 y 48 inmutables con lote/caducidad vigentes en el carril; Triple Cerrojo Sanitario con bloqueo `409 SANITARY_RESTOCK_BLOCKED`, techo térmico de 4,0 °C / 8,0 °C y protocolo `ABORTED_THERMAL_BREACH` con precinto, foto, nota de 20 caracteres, cuarentena y ticket SAT `CRITICAL` idempotente, asignación automática al SAT disponible (o `REGISTERED`) y alerta real en `notification_outbox`; doble FEFO en carril y furgoneta; checklist diario adaptativo; cola Offline en `IndexedDB` por reponedor; y consola de supervisión con cinco KPIs y snapshot contable exclusivo de Coordinación. Certificado por `specs/34-in-situ-restock-visit/traceability-matrix.md` y la suite constitucional `InSituRestockVisitConstitutionalTest` (42/42); la certificación global se reejecutó en `FIX-34-07` con 432/432 suites y 16.381 aserciones en la batería hermética, y 60/60 suites y 1.972 aserciones en el canal `new_engine`, sin fallos. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Guiar al reponedor a pie de máquina desde su vista móvil (con soporte Offline PWA integrado en la arquitectura del Módulo 24) para ejecutar el llenado de carriles/tolvas, retirar productos caducados o próximos a caducar bajo el principio **FEFO** (*First Expired, First Out*) y certificar la limpieza diaria de ruta.
* **Componentes Técnicos:**
  * Tabla inmutable `machine_restock_visits` (`id`, `machine_id`, `restocker_id`, `route_schedule_id`, `started_at`, `completed_at`, `cabin_temp_celsius`, `hygiene_checklist_json`, `photo_evidence_url`, `internal_notes`, `client_mutation_id`) y líneas `machine_restock_visit_items` (`visit_id`, `slot_code`, `product_id`, `qty_before`, `qty_added`, `qty_withdrawn_expired`, `qty_withdrawn_damaged`, `loaded_batch_code`, `loaded_expiration_date`).
  * **Triple Cerrojo Sanitario Innegociable (Art. II):**
    1. **Bloqueo por Cuarentena o Fallo Térmico Activo:** Si la máquina se encuentra en `SANITARY_QUARANTINE` (Módulos 05, 11 o 29), en estado `OUT_OF_SERVICE` o con un ticket activo de rotura de frío, el sistema impide registrar la carga de productos perecederos (`409 SANITARY_RESTOCK_BLOCKED`), evitando que se introduzca género fresco en un equipo averiado.
    2. **Verificación Térmica en Apertura de Puerta:** En máquinas `PERISHABLE_FOOD` y `COMBO`, el reponedor debe registrar obligatoriamente `cabin_temp_celsius` al iniciar la visita; si supera los $4,0\,^\circ\text{C}$ ($8,0\,^\circ\text{C}$ en `COLD_DRINKS`), el sistema bloquea la carga de frescos, ordena el precintado preventivo y genera automáticamente una incidencia `CRITICAL` de cadena de frío para el Técnico SAT de la zona.
    3. **Retirada Obligatoria por Caducidad (FEFO):** El móvil alerta de los carriles con lotes cuya `expiration_date` sea anterior o igual a la próxima visita programada, obligando a declarar su retirada antes de cargar el nuevo lote y registrando el acta correspondiente en conexión con el Módulo 29 (diferenciando `COMMERCIAL_EXPIRY_IN_ROUTE` de `THERMAL_BREAKDOWN_SPOILAGE`).
  * **Checklist Rápido de Higiene Diaria de Ruta:** Verificación obligatoria en un toque de: (a) vaciado de cajón de marros/posos de café, (b) vaciado de cubo de residuos líquidos y limpieza de boya, (c) enjuague de batidores/conductos de mezcla y (d) limpieza de bandeja de erogación y frontal cristal.
* **Valor para el Negocio / Cliente:** Garantiza cero productos caducados a la venta, previene atascos y desbordamientos por falta de limpieza diaria y protege el cumplimiento APPCC en cada apertura de puerta.
* **Complejidad:** Alta (3–3.5 días).

#### 25. 🪙 Recaudación de Efectivo, Carga de Tubos de Cambio y Arqueo de Caja (*Cash Collection, Coin Changer Refill & Vault Audit*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 35: `35-cash-collection-vault-audit`)** — Tabla 49 `machine_cash_collections` con el tipo nativo #42 `cash_collection_status`, precinto único global e inmutabilidad por etapas (Art. III.1 y III.3); Arqueo Ciego con cálculo privado de `expected_cashbox_eur`, tolerancia de ±1,00 € y justificación real del descuadre (Art. V.1); primacía sanitaria en aplicación y PostgreSQL (Art. II.2); entrega atómica en conserjería de hasta 10,00 € vinculada a reintegros del Módulo 08; recibo opaco de nueve campos (Art. V.4); cola Offline `IndexedDB` con volcado de conflictos; y cuarta sub-vista de Coordinación con 6 KPIs, recepción en cámara, arqueo terminal y CSV UTF-8 BOM. Certificado por `specs/35-cash-collection-vault-audit/traceability-matrix.md`, las suites `CashCollectionVaultAuditApiTest` (50/50), `CashCollectionVaultAuditConstitutionalTest` (25/25), `CashCollectionConcurrencyTest` (10/10) y `CashCollectionLayoutBrowserTest` (32/32) y la batería global (`441/441` suites · `16.993` aserciones). Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Controlar la retirada de efectivo de la máquina (hucha de monedas y apilador de billetes) y la reposición de moneda fraccionaria en los tubos del monedero MDB durante la visita de carga, asegurando la trazabilidad por bolsa precintada y conectando con el fondo de devoluciones (Módulo 08) bajo confidencialidad absoluta frente a la sede (Art. V.4).
* **Componentes Técnicos:**
  * Tabla inmutable `machine_cash_collections` (`id`, `restock_visit_id`, `machine_id`, `restocker_id`, `bag_seal_code`, `change_tubes_loaded_eur`, `sales_counter_reading`, `vault_counted_eur`, `expected_cashbox_eur`, `discrepancy_eur`, `status` [`SEALED_IN_ROUTE`, `DELIVERED_TO_VAULT`, `RECONCILED_OK`, `DISCREPANCY_FLAGGED`], `vault_reconciled_by`, `vault_reconciled_at`, `discrepancy_justification`).
  * **Protocolo de Arqueo Ciego con Bolsa Precintada:** En ruta, el reponedor extrae la hucha, la introduce en una bolsa de seguridad numerada (`bag_seal_code` único), anota el importe recargado en los tubos de cambio (`change_tubes_loaded_eur`) y la lectura del contador de ventas; el recuento monetario real (`vault_counted_eur`) se registra exclusivamente en Administración/Caja Central al abrir el precinto, calculando automáticamente el descuadre (`discrepancy_eur`) y exigiendo justificación $\ge 20$ caracteres reales (Art. V.1) si supera la tolerancia permitida.
  * **Integración con Reintegros (Módulo M5 / `08-refunds`):** Permite al reponedor registrar entregas de efectivo en la conserjería de la sede para reponer la caja chica de devoluciones por dinero tragado ($\le 10\,\text{€}$), descontándolo del cambio de ruta con justificante digital.
  * **Blindaje Constitucional Art. V.4:** Opacidad total de importes recaudados, lecturas de contadores, bolsas precintadas y arqueos frente al Portal de Sede, vistas públicas QR y albaranes de visita externos.
* **Valor para el Negocio / Cliente:** Erradica las pérdidas desconocidas de recaudación en ruta, evita que las máquinas dejen de vender por falta de cambio ("Exact Change Only") y profesionaliza la auditoría de tesorería.
* **Complejidad:** Media-Alta (2.5–3 días).

#### 26. 🤝 Sinergia Operativa Reponedor ↔ Técnico SAT (Resolución de Nivel 1 y Escalado Técnico In Situ)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 36: `36-restocker-sat-synergy`)** — tipos nativos #43 `incident_dispatch_level` y #44 `level1_issue_type`, columnas y CHECK `chk_incidents_l1_dispatch_coherence` en `incidents`; pre-clasificación L1 en QR, Sede y Coordinación con las cuatro exclusiones sanitarias/económicas; resolución L1 sin repuestos ni albarán A4 y escalado atómico «⚡ Escalar Avería al SAT» en sus tres ramas con Nota Interna, foto ≤ 5 MB y `TechnicianAssignmentSuggester`; auto-escalado en absorción QR grave y reapertura < 48 h; Coincidencia en Sede bidireccional; relevo automático al cerrar turno o registrar ausencia; cola Offline `IndexedDB` con `client_mutation_id`, replay idempotente y volcado auditado; filtro/triaje dual L1/SAT y cómputo de horas del reponedor. Certificado por `specs/36-restocker-sat-synergy/traceability-matrix.md` y las suites `RestockerSatSynergyDomainModelsTest` (36/36), `RestockerSatSynergyValidatorTest` (46/46), `PostgresRestockerSatSynergySchemaTest` (30/30), `PdoRestockerSatSynergyGatewayTest` (24/24), `RestockerSatSynergyServiceTest` (34/34), `RestockerSatSynergyIntegrationsTest` (27/27), `RestockerSatSynergyApiTest` (59/59), `RestockerSatSynergyConstitutionalTest` (17/17), `technician_and_coordinator_synergy.test.mjs` (18/18) y `restocker_route_view.test.mjs` (236/236), con la batería global y el canal `new_engine` en verde. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Coordinar en tiempo real a los Reponedores y a los Técnicos SAT para que las incidencias operativas leves (falta de producto, falta de vasos, tubos de cambio vacíos o atascos simples de envase) las resuelva el propio reponedor en su ruta, mientras que las averías electromecánicas descubiertas al abrir la máquina se escalen al SAT con contexto técnico completo.
* **Componentes Técnicos:**
  * **Despacho de Primer Nivel Operativo (*Level-1 Restocker Dispatch*):** En el panel de Triaje y en la entrada de avisos QR/Sede, los reportes por *"Producto agotado / Carril vacío"*, *"Sin vasos / Sin azúcar / Sin paletinas"*, *"No devuelve cambio (tubos vacíos)"* o *"Atasco leve de producto en espiral"* pueden despacharse directamente a la cola del **Reponedor de la zona** sin ocupar la agenda del Técnico SAT especialista.
  * **Acción "⚡ Escalar Avería al SAT" desde la Parada de Carga:** Si durante una visita de reposición o al intentar resolver un aviso de Nivel 1 el reponedor detecta una avería técnica que requiere herramientas o repuestos (ej. motor de espiral quemado, electroválvula con fuga, monedero sin comunicación MDB, fallo de grupo de café), genera o reasigna en un toque el ticket hacia la cola de **Técnicos SAT**, adjuntando fotografía ($\le 5\text{ MB}$, Art. V.5) y **Nota Interna de Taller** (`is_internal = TRUE`, oculta a la sede según Art. V.4) con el síntoma observado a puerta abierta.
  * **Indicador de Coincidencia en Sede:** Si un Técnico SAT y un Reponedor tienen paradas activas en la misma sede y franja horaria, ambas vistas móviles muestran un aviso de coordinación interna para sincronizar la intervención y evitar dobles aperturas de máquina.
* **Valor para el Negocio / Cliente:** Libera entre un 25% y un 40% de la capacidad de los Técnicos SAT (que dejan de desplazarse por vasos agotados, falta de cambio o bolsas de snack mal colocadas) y reduce el MTTR global del parque.
* **Complejidad:** Media (2–2.5 días).

#### 27. 🗺️ Planificador de Rutas Periódicas de Carga y Priorización Dinámica por Demanda (*Recurring Restock Schedules & Dynamic Route Cadence*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 37: `37-restock-route-planner`)** — Tablas 50/51 `machine_restock_schedules` y `restock_route_daily_overrides` con versionado inmutable, índices únicos parciales y ciclo `ACTIVE`/`SUPERSEDED`/`REVOKED`; tipos #45–#50 y ampliaciones `TODAY_ROUTE`, `MACHINE_RESTOCK_SCHEDULE`, `RESTOCK_ROUTE_DAILY_OVERRIDE`, `RESTOCK_FEFO_STOP_SKIPPED_ALERT` y `SKIP_RESTOCK_STOP`; motor de ruta con cadencias DST-safe en `Europe/Madrid`, tres bloques FEFO/L1/agenda, Haversine con degradación sin GPS y bandeja de paradas sin cobertura; excepciones diarias con motivo de 20–500 caracteres reales, salvaguarda FEFO y sello `EXPIRED`; perímetro unificado M32–M36 y revocación automática del receptor; integración `TODAY_ROUTE` en M33 y enlace histórico `route_schedule_id` en M34; hoja móvil con mapa Web Mercator, cola Offline idempotente y consola de Coordinación con contadores de un único `service_date`. Certificado por `specs/37-restock-route-planner/traceability-matrix.md`, las 12 suites propias (604 aserciones, incluida `RestockRoutePlannerLayoutBrowserTest` 38/38 en Chromium real a `360 × 800`), la batería global (`448/448` suites · `17.428` aserciones) y el canal `new_engine` (`76/76` suites · `2.612` aserciones), con `CoordinatorTerritorialMapTab.js` y el DDL de `locations` intactos. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Automatizar la generación diaria de las hojas de ruta de cada reponedor según las frecuencias programadas por máquina (diaria, alterna L-M-V / M-J, semanal o quincenal), inyectando con prioridad las paradas urgentes por agotamiento de producto o caducidad inminente de perecederos.
* **Componentes Técnicos:**
  * Tabla `machine_restock_schedules` (`id`, `machine_id`, `zone_id`, `assigned_restocker_id`, `cadence_type` [`DAILY`, `MON_WED_FRI`, `TUE_THU`, `WEEKLY`, `BIWEEKLY`], `preferred_time_window`, `is_active`, `updated_at`).
  * Motor de generación y ordenación de ruta de carga conectado al servicio cartográfico Web Mercator / Haversine (Módulo M4 / `07-route-map`), que ordena las paradas del reponedor combinando:
    1. **Prioridad Sanitaria FEFO (Art. II):** Máquinas `PERISHABLE_FOOD` / `COMBO` con lotes que alcanzan su fecha de caducidad en el día en curso.
    2. **Prioridad Contractual y Demanda (Módulo 30):** Máquinas en sedes `CRITICAL_INFRASTRUCTURE_24_7` o `PRIORITY_CORPORATE` con avisos abiertos de *"Sin producto / Sin vasos / Sin cambio"*.
    3. **Optimización Geográfica:** Secuencia de mínima distancia esférica Haversine entre sedes de la zona operativa.
* **Valor para el Negocio / Cliente:** Garantiza el abastecimiento puntual en grandes cuentas 24/7 (hospitales, universidades), impide que queden lotes caducados sin retirar y minimiza el consumo de combustible de la flota de reposición.
* **Complejidad:** Media (2 días).

#### 28. 📊 Cuadro de Mando de Reposición, Roturas de Stock y Mermas Comerciales (*Restocking BI, Stockout Rate & Merchandising Analytics*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 38: `38-restocking-bi-analytics`)** — Sub-pestaña **«📦 Métricas de Carga y Reposición»** con barra de filtros propia y cascada zona/sede, nueve KPIs, dos gráficos Chart.js con conmutadores €/Unidades y Rotura/Caducidad × Máquina/Producto, tres tablas con insignias de baja y planograma sobredimensionado, aviso térmico no segmentable y descarga CSV autenticada de cinco secciones; motor BI de solo lectura sobre las 51 tablas canónicas, sin DDL, con RBAC `COORDINATOR` y auditoría `EXPORT_RESTOCKING_BI_CSV`. Certificado por `specs/38-restocking-bi-analytics/traceability-matrix.md`, las 7 suites propias (507 aserciones, incluida `restocking_bi_tab` 55/55 y `RestockingBiLayoutBrowserTest` 37/37 en Chromium real a `360 × 800` y escritorio), la batería global (453/453 suites · 17.831 aserciones) y el canal `new_engine` (78/78 suites · 2.718 aserciones); `ExecutiveReportModal.js`, `CoordinatorDashboardView.js`, `CoordinatorPlanogramTab.js` y las consolas M33/M37 quedaron intactos. Se conserva a continuación el diseño original de la propuesta para trazabilidad SDD.
* **Propósito:** Dotar al Coordinador de analítica ejecutiva sobre el desempeño de la red de reposición, la rotación real del surtido por máquina, las pérdidas por caducidad comercial y la fiabilidad de los arqueos de efectivo.
* **Componentes Técnicos:**
  * Sub-pestaña **"📦 Métricas de Carga y Reposición"** en el Cuadro de Mandos de Coordinación (Módulo 03), filtrable por rango de fechas, zona operativa, sede y reponedor.
  * Indicadores clave (KPIs) y gráficos:
    * **Tasa de Disponibilidad en Máquina (*In-Stock Rate %* vs. *Stockout Rate %*):** porcentaje de visitas donde las selecciones principales no habían llegado a cero existencias.
    * **Análisis Comparativo de Mermas (Caducidad Comercial vs. Avería Térmica):** desglose de unidades y coste de género desechado por baja rotación comercial (`COMMERCIAL_EXPIRY_IN_ROUTE`) frente a fallos técnicos de frío (`THERMAL_BREAKDOWN_SPOILAGE`), identificando máquinas con planograma sobredimensionado.
    * **Rendimiento Operativo por Reponedor:** máquinas abastecidas por turno, tiempo medio en parada, incidencias de Nivel 1 resueltas in situ y porcentaje de exactitud en arqueos de bolsas precintadas.
  * Exportación CSV con UTF-8 BOM (`;`) neutralizada contra inyección de fórmulas y confidencialidad estricta de importes financieros y costes de producto frente al Portal de Sede (Art. V.4).
* **Valor para el Negocio / Cliente:** Permite optimizar el planograma de cada máquina según su demanda real, reduciendo drásticamente la merma por caducidad de sándwiches/frescos y maximizando la facturación por punto de venta.
* **Complejidad:** Media (2 días).

---

### 🟣 Bloque 5: Telemetría e Inteligencia Predictiva (Fase Futura / IoT · Aparcada)

Ampliación a largo plazo para transformar el gestor de incidencias y reposición en una plataforma telemática autónoma conectada al bus de las máquinas.

#### 18. 📡 Ingesta Telemática IoT (Alarmas Térmicas MDB/DEX y Telemetría de Stock en Tiempo Real)
* **Propósito:** Detección de averías y agotamiento de carriles de forma desatendida mediante telemetría conectada a la máquina.
* **Componentes Técnicos:**
  * Endpoint seguro de ingesta (`POST /api/telemetry/events`) autenticado por token de gateway o máquina.
  * Detección de rotura de cadena de frío ($T > 8^\circ\text{C}$ durante $> 30\text{ min}$) con creación automática de ticket prioritario `CRITICAL` sin intervención humana.
  * Detección de eventos MDB/EVA-DTS (DEX): atasco de motor de entrega, error de monedero, tubos de cambio vacíos, falta de agua en caldera de café o lectura en tiempo real de ventas por selección para alimentar automáticamente `current_estimated_qty` en el planograma de los reponedores (Feature 22).
* **Complejidad:** Alta (4–5 días).

#### 19. 📈 Mantenimiento Predictivo por Ciclos de Venta y Dispensaciones
* **Propósito:** Anticipar averías por desgaste mecánico antes de que provoquen una parada del servicio.
* **Componentes Técnicos:**
  * Contadores telemáticos o manuales de servicios acumulados (ej. cafés servidos, ciclos de motor de espiral).
  * Algoritmo de predicción de vida útil: al alcanzar el 90% del límite normativo del componente (ej. 10.000 erogaciones para grupo de café), el sistema programa de forma proactiva una orden preventiva de sustitución.
* **Complejidad:** Media-Alta (3–4 días).

---

### 🟠 Bloque 6: Evolución Operativa, Trazabilidad APPCC, Rentabilidad y Auditoría Local (Sin Hardware IoT · Backlog Post-M38)

Nuevas capacidades funcionales propuestas sobre los 38 módulos existentes para cerrar bucles sanitarios, económicos, B2B y de mantenimiento preventivo basado en uso real **sin requerir conectividad telemática ni hardware IoT externo**.

#### 29. 🔧 Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta (*Usage-Based Preventive Maintenance without IoT*)
* **Estado:** ✅ **IMPLEMENTADO — Módulo 40** (15/15 tareas, certificado por [`specs/40-usage-based-preventive-maintenance/traceability-matrix.md`](../specs/40-usage-based-preventive-maintenance/traceability-matrix.md) · Vía sin hardware de la Feature 19)
* **Propósito:** Evolucionar la programación preventiva por calendario fijo (Módulo 05) hacia un mantenimiento basado en desgaste real, aprovechando los contadores manuales y movimientos ya capturados en ruta sin esperar a sensores IoT.
* **Componentes Técnicos:**
  * Configuración de umbrales de ciclos por modelo y componente crítico (ej. grupo de café, molinillo, electroválvula o motores de extracción).
  * Motor híbrido jerárquico de ciclos sin doble conteo: volcados `.dex` (Módulo 39) → lectura manual en unidades (Reponedor, Técnico o Coordinación) → respaldo automático solo de líneas `UNIT` de la visita M34, con absorción del tramo provisional y exclusiones explícitas de `GRAMS`/`SLEEVE`.
  * Generación automática de la orden `USAGE_WEAR` al alcanzar el umbral de aviso (90 % por defecto) o el techo de días —lo primero que venza—, con escalonamiento anti-bucle al diferir (`DEFERRED_WAIT_100` → `DEFERRED_MANUAL_ONLY`), anexión a la orden no iniciada y absoluto desacoplamiento del ciclo sanitario M05 (Art. II).
* **Tradeoffs y Consideraciones Constitucionales:**
  * Resuelve el núcleo de la Feature 19 sin hardware adicional y sin dependencias externas (Art. IV); como contrapartida, la precisión de la detección depende de la cadencia de paso del reponedor por la máquina.
* **Valor para el Negocio / Cliente:** Evita averías por fatiga mecánica en máquinas de alta rotación (hospitales, universidades) y optimiza visitas preventivas en equipos de baja demanda.
* **Complejidad:** Media (2–2.5 días).

#### 30. 🚨 Alerta y Retirada Sanitaria Transversal de Lotes (*HACCP Batch Recall & Automated Quarantine*)
* **Estado:** ✅ **IMPLEMENTADO (Módulo 41 · 2026-12-09)**
* **Propósito:** Ejecutar retiradas sanitarias de emergencia ante alertas alimentarias de proveedor o fabricante (ej. contaminación o defecto de fabricación en un lote concreto), localizando e inmovilizando en segundos todas las máquinas y furgonetas afectadas conforme al Art. II.
* **Componentes Técnicos:**
  * **Esquema:** migración `038_haccp_batch_recall_quarantine.sql` y convergencia en `supabase_init.sql` con 61 tablas, 67 tipos `ENUM` y las Tablas 59–61 (`batch_recall_campaigns`, `batch_recall_machine_targets` y `batch_recall_van_targets`), índices únicos parciales, `prevent_hard_delete()`, inmutabilidad por etapas y guardas de lote en M33/M34/M04.
  * **Radar y activación:** doble radar `DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD` sobre `machine_planogram_slots` y `machine_restock_visit_items`; preview *dry-run*, activación atómica con cuarentena, numeración `RET-AAAA-NNNN`, outbox `CRITICAL_SANITARY` (`BATCH_RECALL_INTERNAL_ALERT` y `BATCH_RECALL_SITE_QUARANTINE_NOTICE` sanitizada) y 16 endpoints REST entre Coordinación, Reponedor y Técnico SAT.
  * **Ejecución:** retirada unificada multi-campaña (`campaign_allocations[]`, `Q1=A`), Acta M29 `BATCH_RECALL` con `SanitaryCertificate`, vaciado total de carriles (`Q3=A`), retirada `VAN_STOCK`, depuración puntual de órdenes M33 (`Q2=A`), liquidación con `recalled_in_route_qty` (`QA-3`), cierre, anulación por falsa alarma e Informe Consolidado A4 sin importes.
  * **Interfaz:** consola `CoordinatorBatchRecallSubTab.js` con 4 KPIs globales, asistente de doble radar, detalle y acciones; banner y paradas `BATCH_RECALL_ALERT` en la ruta del Reponedor; respaldo SAT; A4 acotado (`QA-6`); CSV UTF-8 BOM; Service Worker `vendguard-app-shell-v38`.
  * **Certificación:** 16 suites propias con 526 aserciones, layout en Chromium a `360 × 800` y `1440 × 900`, y `BatchRecallPerformanceTest` con p95 de 14,2 ms frente al presupuesto de 250 ms.
* **Tradeoffs y Consideraciones Constitucionales:**
  * Refuerza la primacía sanitaria absoluta del Art. II con mínimo impacto de esquema al reutilizar `batch_code`, cuarentenas y el outbox existente; exige coordinar con rigor las guardas concurrentes entre M29, M33 y M34.
  * Los importes económicos quedan restringidos a Coordinación y al CSV; el A4 oficial y las respuestas móviles los omiten (Art. V.4).
* **Valor para el Negocio / Cliente:** Blindaje jurídico-sanitario completo y capacidad de respuesta en minutos ante inspecciones de Salud Pública o alertas alimentarias de proveedores.
* **Complejidad:** Media (2–2.5 días).

#### 31. 💹 Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (*Machine & Site Unit Economics BI*)
* **Estado:** ✅ **100% IMPLEMENTADO (Módulo 42: `42-machine-site-unit-economics-bi`)** — Motor BI de solo lectura, 0 migraciones DDL.
* **Propósito:** Unificar los datos económicos dispersos en VendGuard para determinar la rentabilidad operativa neta real por máquina, modelo, sede y zona territorial, detectando puntos de venta deficitarios (*"máquinas vampiro"*).
* **Componentes Técnicos:**
  * Motor analítico de solo lectura en PHP 8.2 puro sobre las 61 tablas canónicas (patrón minimalista del Módulo 38, sin nuevas tablas DDL): cruza ingresos arqueados en cámara (`vault_counted_eur`, Módulo 35) frente a coste de producto cargado (Módulos 32/34), mermas comerciales y sanitarias (Módulos 29/34/41), coste congelado de repuestos instalados y ahorro neto de taller (Módulos 06/27), reintegros digitales pagados (Módulo 08) y referencia de ventas `.dex` (Módulo 39), evitando dobles conteos.
  * Sub-pestaña «💹 Rentabilidad y Explotación» en Coordinación con 10 KPIs, semáforo de 4 estados (`NO_AUDIT`, `DEFICIT_VAMPIRE`, `WATCHLIST`, `PROFITABLE`), agregaciones por Máquina/Modelo/Sede/Zona, sugerencias deterministas, dos gráficos Chart.js y exportación CSV UTF-8 BOM auditada.
* **Certificación:** 9 suites propias con 508 aserciones (`UnitEconomicsBiDomainTest` 231/231, `UnitEconomicsBiServiceTest` 32/32, `PdoUnitEconomicsBiRepositoryTest` 64/64, `UnitEconomicsBiApiTest` 43/43, `UnitEconomicsBiConstitutionalTest` 37/37, `UnitEconomicsBiPerformanceTest` 2/2 con p95 de 33,5 ms, `unit_economics_bi_tab.test.mjs` 49/49, `UnitEconomicsBiLayoutBrowserTest` 39/39 en Chromium a 360 × 800 y 1440 × 900 y `UnitEconomicsBiQuarantineE2ETest` 11/11 con app real, PostgreSQL y Chromium), batería global 490 suites · 19.741 aserciones y canal `new_engine` 99/99 suites · 3.421 aserciones, todo con `exit=0`. Esquema intacto en 61 tablas / 67 tipos ENUM / 38 migraciones y seis ficheros protegidos sin cambios.
* **Tradeoffs y Consideraciones Constitucionales:**
  * Máximo valor de negocio sin riesgo estructural sobre el esquema; requiere consultas agregadas bien indexadas para respetar el presupuesto de latencia y blindaje RBAC estricto para ocultar todo importe económico a Sede, Técnico y Reponedor (Art. V.4).
* **Valor para el Negocio / Cliente:** Permite tomar decisiones basadas en margen neto real sobre renovación de contratos, retirada de máquinas no rentables y reajuste del surtido.
* **Complejidad:** Media (2 días).

#### 32. 🏛️ Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el Portal de Sede (*B2B Site Service History & Signed Sheets Vault*)
* **Estado:** ✅ **100% IMPLEMENTADA (Módulo 43: `43-site-service-history-vault`)**
* **Propósito:** Cubrir la brecha de autoservicio B2B del Portal de Sede permitiendo al Responsable de Ubicación consultar su histórico cerrado de actuaciones, descargar o imprimir los Albaranes de Servicio A4 firmados en su centro (alcance diferido del Módulo 19) y supervisar el cumplimiento mensual de su SLA contractual (Módulo 30).
* **Componentes Técnicos:**
  * Cuarta pestaña **«🏛️ Histórico y Albaranes»** en `LocationPortalView.js` con listado paginado de `RESOLVED`, `CLOSED` y `CANCELLED` de la sede autenticada, filtros por mes/máquina/estado/SLA/ticket y conmutador `month=all`.
  * Visor e impresión A4 de los Albaranes de Servicio (hoja vigente e histórica), panel mensual de SLA y modal `SiteMonthlySlaReportModal.js` con desglose por máquina e intervenciones.
  * Cuatro endpoints de solo lectura bajo `SiteAuthMiddleware`, proyección por lista blanca y auditoría `VIEW_SERVICE_SHEET` / `VIEW_SITE_SLA_REPORT`, sin DDL y sin exponer notas internas, costes, causa raíz, custodia ni identidades personales (Art. V.4).
* **Certificación (2026-12-14):** **9 suites propias con 614 aserciones verdes** (`SiteServiceHistoryDomainTest` 190/190, `SiteServiceHistoryServiceTest` 114/114, `PdoSiteServiceHistoryRepositoryTest` 80/80, `SiteServiceHistoryApiTest` 95/95, `SiteServiceHistoryConstitutionalTest` 47/47, `SiteServiceHistoryPerformanceTest` 8/8 con p95 11,1 / 8,9 / 15,9 ms, `site_service_history_tab.test.mjs` 34/34, `SiteServiceHistoryLayoutBrowserTest` 26/26 en Chromium real a 360 × 800 y 1440 × 900 y `SiteServiceHistoryPortalE2ETest` 20/20 con login real, filtros, paginación real de 22 actuaciones, informe A4 y albarán anterior en Chromium), batería global **493 suites · 19.967 aserciones** y canal `new_engine` **105/105 suites · 3.697 aserciones**, todo con `exit=0`. La suite E2E es repetible y siembra su propio escenario `INC-E2E-SHV-*`; se ejecuta con `php tests/run_new_engine.php SiteServiceHistoryPortalE2E` y sale con código `2` si falta Node 22+ o Chromium. Esquema intacto en 61 tablas / 67 tipos `ENUM` / 38 migraciones, 0 DDL y protectores Art. VI sin cambios. Matriz: `specs/43-site-service-history-vault/traceability-matrix.md`.
* **Tradeoffs y Consideraciones Constitucionales:**
  * Reduce drásticamente las solicitudes administrativas hacia Coordinación en hospitales y grandes cuentas; exige cobertura exhaustiva de pruebas de segregación de datos bajo el Art. V.4.
* **Valor para el Negocio / Cliente:** Transparencia contractual continua y respaldo documental inmediato para auditorías internas de clientes corporativos y administraciones públicas.
* **Complejidad:** Baja-Media (1.5–2 días).

#### 33. 📄 Auditoría Local mediante Importación de Ficheros Estándar EVA-DTS (`.dex`) en Ruta (*In-Situ EVA-DTS / DEX File Audit*)
* **Estado:** ✅ **100% IMPLEMENTADA (Módulo 39: `39-eva-dts-dex-audit`)** — Puente local a la Feature 18.
* **Propósito:** Incorporar telemetría real en parques sin módem 4G mediante la lectura y validación de ficheros estándar industriales EVA-DTS (`.dex`) extraídos en local por cable o puerto óptico durante las visitas de ruta.
* **Componentes Técnicos:**
  * Parser determinista en PHP 8.2+ puro conforme al estándar ASCII EVA-DTS (bloques `DXS`, `VA1`, `CA3`, `PA1`/`PA2`, `EA1`/`EA2`), sin librerías de terceros (Art. IV) ni simulaciones ficticias en producción (Art. I.3).
  * Carga opcional del fichero `.dex` en la visita de reposición/recaudación (Módulos 34 y 35) para pre-rellenar `sales_counter_reading`, auditar ventas reales por selección frente al planograma y sugerir escalado automático al SAT (Módulo 36) si el volcado registra códigos de fallo MDB recientes.
* **Tradeoffs y Consideraciones Constitucionales:**
  * Sirve de puente real y auditable hacia la futura ingesta remota de la Feature 18 utilizando el estándar abierto del sector vending; conlleva mayor complejidad de especificación y validación frente a variantes de firmware de fabricantes.
* **Valor para el Negocio / Cliente:** Elimina errores de transcripción manual de contadores, detecta descuadres exactos entre efectivo recaudado y ventas registradas por selección y anticipa averías ocultas en placa.
* **Complejidad:** Media-Alta (3 días).
* **Certificación:** `specs/39-eva-dts-dex-audit/traceability-matrix.md`, 14 suites propias (515 aserciones), `DexAuditLayoutBrowserTest` 26/26 en Chromium real y las baterías global y `new_engine` al 100 % en verde.

---

## 📌 Pendientes de Backlog Registrados al Cerrar el Módulo 48

### Guardia de cierre de sesión (`Salir`) del Reponedor sobre las 6 colas offline (`Q4`)
* **Estado:** ✅ **100% IMPLEMENTADA (Módulo 51: `51-field-offline-logout-guard`)** — Agregador acíclico `FieldOfflineQueueGuard.js` con carga dinámica perezosa, emisión de `vendguard:offline-queue-change` en las 6 colas offline (`RestockVisit`, `CashCollection`, `RestockerIncident`, `RestockRouteOverride`, `DexAudit`, `UsageWear`), guardia unificada en `AppNavbar.js` para `RESTOCKER` (6 colas) y `TECHNICIAN` (`OfflineStorage` + `DexAudit` + `UsageWear`), `watch.fieldSessionKey` con reseteo inmediato al cambiar de sesión, guarda generacional anti-carrera, recuperación de adaptadores perezosos ante fallo transitorio de `IndexedDB` y precache en `sw.js` `vendguard-app-shell-v51`.
* **Contexto:** Al ejecutar M48, `AppNavbar.js` mantiene el botón único `Salir` sin leer ni bloquear las 6 colas offline del Reponedor (`RestockVisitOfflineQueue.js`, `CashCollectionOfflineQueue.js`, `RestockerIncidentOfflineQueue.js`, `RestockRouteOverrideOfflineQueue.js`, `DexAuditOfflineQueue.js` y `UsageWearOfflineQueue.js`), que siguen aisladas por `restocker_id` en `IndexedDB`.
* **Mejora propuesta:** Añadir en una iteración dedicada una guardia en `AppNavbar.js` que detecte pendientes o conflictos en las 6 colas offline del Reponedor antes de cerrar sesión (`Salir`), ofreciendo sincronizar o volcar conflictos a auditoría, en paridad con el bloqueo de logout del Técnico (Módulo 24).
* **Valor:** Evita perder trabajo encolado en campo al cerrar sesión con cobertura intermitente, sin tocar backend ni la lógica interna de los 6 módulos de cola.

---

## 🧭 Resumen de la Hoja de Ruta Sugerida

```
====================================================================================
FASE DE COMUNICACIÓN Y PROTECCIÓN DE SLAs (CONCLUIDA AL 100%):
  1. Centro de Notificaciones Multicanal (Outbox + Worker CLI + Telegram) [✅ IMPLEMENTADO - Módulos 14 y 15]
  2. Estado "Pendiente de Información" (PENDING_INFO con Pausa de SLA) [✅ IMPLEMENTADO - Módulo 11]
  3. Hilo de Comentarios con Notas Internas Confidenciales (Art. V.4) [✅ IMPLEMENTADO - Módulo 10]
  *. Avería Oportunista In Situ y Reingreso en Ruta (Art. II, V.4) [✅ IMPLEMENTADO - Módulo 16]
------------------------------------------------------------------------------------
FASE DE CALIDAD, VALIDACIÓN Y LOGÍSTICA MÓVIL (CONCLUIDA AL 100%):
  4. Firma Digital en Móvil y Albarán de Servicio A4 [✅ IMPLEMENTADO - Módulo 19]
  5. Stock en Furgoneta del Técnico (Van Stock conectado a M2) [✅ IMPLEMENTADO ALCANCE MÍNIMO - Módulo 18]
  6. Encuesta CSAT de Sede [✅ IMPLEMENTADO - Módulo 20]
  7. Modo Offline PWA para Sótanos y Parkings [✅ IMPLEMENTADO - Módulo 24]
  8. Zonificación Operativa y Asignación Sugerida de Técnicos por Territorio [✅ IMPLEMENTADO - Módulo 17]
  9. Órdenes de Carga de Furgoneta y Cruce de Stock en Triaje (Fase 2 de Módulo 18 + Módulo 17) [✅ IMPLEMENTADO - Módulo 23]
 10. Gestión de Ausencias Temporales y Relevo de Fin de Turno (Suplencia Automática en Zona) [✅ IMPLEMENTADO - Módulo 21]
------------------------------------------------------------------------------------
FASE DE TRAZABILIDAD AVANZADA, TALLER Y EFICIENCIA OPERATIVA (CONCLUIDA AL 100%):
 11. Taxonomía de Causas Raíz y Análisis de Pareto [✅ IMPLEMENTADO - Módulo 25]
 12. Historial Detallado de Reasignaciones de Técnicos [✅ IMPLEMENTADO - Módulo 26]
 13. Fusión de Tickets Duplicados (Expediente Matriz) [✅ CUBIERTA EN ORIGEN - Módulos 01 y 02]
 14. Bandeja de Taller Central para Piezas Recuperadas (Economía Circular M2 -> Taller -> Stock) [✅ IMPLEMENTADO - Módulo 27]
 15. Guías Rápidas de Diagnóstico por Modelo (Playbooks In Situ para Reducir Reaperturas 48h) [✅ IMPLEMENTADO - Módulo 28]
 16. Acta de Merma y Destrucción de Lotes por Cuarentena Sanitaria (Trazabilidad APPCC Art. II) [✅ IMPLEMENTADO - Módulo 29]
 17. Perfiles de SLA Diferenciados por Tipo de Sede (Contratos Standard / Priority / 24x7) [✅ IMPLEMENTADO - Módulo 30]
 20. Registro de Jornada y Cómputo de Horas Efectivas (Time Tracking derivado de turnos) [✅ IMPLEMENTADO - Módulo 22]
------------------------------------------------------------------------------------
FASE DE OPERATIVA DE CARGA, REPOSICIÓN Y GESTIÓN DE REPONEDORES (CONCLUIDA AL 100%):
 21. Rol de Cargador/Reponedor de Ruta (RESTOCKER), Zonificación de Carga y Control de Jornada [✅ IMPLEMENTADO - Módulo 31]
 22. Catálogo Maestro de Productos, Consumibles y Planograma por Máquina (Slot Matrix + Art. II) [✅ IMPLEMENTADO - Módulo 32]
 23. Órdenes de Carga de Furgoneta de Reposición y Picking con Trazabilidad de Frío [✅ IMPLEMENTADO - Módulo 33]
 24. Visita de Reposición In Situ, Control FEFO de Caducidades y Limpieza Diaria (Art. II + Offline) [✅ IMPLEMENTADO - Módulo 34]
 25. Recaudación de Efectivo, Carga de Tubos de Cambio y Arqueo de Caja con Bolsa Precintada (Art. V.4) [✅ IMPLEMENTADO - Módulo 35]
 26. Sinergia Operativa Reponedor <-> Técnico SAT (Resolución de Nivel 1 y Escalado Técnico In Situ) [✅ IMPLEMENTADO - Módulo 36]
 27. Planificador de Rutas Periódicas de Carga y Priorización Dinámica por Demanda y Caducidad [✅ IMPLEMENTADO - Módulo 37]
 28. Cuadro de Mando de Reposición, Roturas de Stock (Stockout Rate) y Mermas Comerciales [✅ IMPLEMENTADO - Módulo 38]
------------------------------------------------------------------------------------
FASE DE EVOLUCIÓN POST-M38 SIN HARDWARE IOT (BACKLOG PROPUESTO):
 29. Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta [✅ IMPLEMENTADO - Módulo 40]
 30. Alerta y Retirada Sanitaria Transversal de Lotes (HACCP Batch Recall) [✅ IMPLEMENTADO - Módulo 41]
 31. Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (Unit Economics BI) [✅ IMPLEMENTADO - Módulo 42]
 32. Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el Portal de Sede [✅ IMPLEMENTADO - Módulo 43]
 33. Auditoría Local mediante Importación de Ficheros Estándar EVA-DTS (.dex) en Ruta [✅ IMPLEMENTADO - Módulo 39]
------------------------------------------------------------------------------------
FASE FUTURA (Industria 4.0 / IoT · Aparcada):
 18. Ingesta Telemática IoT (MDB/DEX, Alarmas de Frío y Lectura Automática de Ventas/Carriles)
 19. Mantenimiento Predictivo por Ciclos de Dispensación
====================================================================================
```
