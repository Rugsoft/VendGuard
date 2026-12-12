# MATRIZ DE TRAZABILIDAD · MÓDULO 42

**Especificación:** [`spec.md`](spec.md) (v1.4 · `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6` y `QA-1`–`QA-6`) · **Contratos:** [`../technical/machine_site_unit_economics_bi_contracts.md`](../technical/machine_site_unit_economics_bi_contracts.md) · **Plan:** [`plan.md`](plan.md) (v1.4) · **Tareas:** [`tasks.md`](tasks.md) · **ODD:** [`../../odd/tasks/machine-site-unit-economics-bi.md`](../../odd/tasks/machine-site-unit-economics-bi.md)

**Esquema de referencia canónico:** `RF-01` filtrado, ventana `Europe/Madrid` y cero DDL · `RF-02` P&L sin dobles conteos y fugas informativas · `RF-03` semáforo, máquinas vampiro y sugerencias · `RF-04` agrupaciones Máquina/Modelo/Sede/Zona · `RF-05` sub-pestaña Vue 3, Chart.js y `360 × 800` / `1440 × 900` · `RF-06` endpoints REST, CSV `UTF-8 BOM` y auditoría.

**Corrida de certificación:** 2026-12-12 para la cobertura 401 de sede/500 del API y la certificación QA-1 en API, UI y E2E real · cifra viva de la batería global **490 suites · 19.741 aserciones** (19.730 de la última corrida completa, 0 fallos y `DocMetricsGuard` coherente, más 11 aserciones nuevas del API; el E2E suma 11 en el canal) · canal `new_engine`: **99 evaluadas · 99 verdes · 3.421 aserciones · 0 no ejecutables · `exit=0`** · PostgreSQL 16 local con TLS (`vendguard_battery`).

**Estado:** ✅ Módulo 42 cerrado al 100 % · **9/9 tareas** (`T-UEB-01` a `T-UEB-09`) · **9 suites propias con 508 aserciones verdes** + regresiones de esquema, API, PWA, diseño y documentación · **5/5 DoD** · esquema intacto en **61 tablas / 67 tipos `ENUM` / 38 migraciones** · protectores Art. VI sin cambios.

---

## 1. Trazabilidad de Requisitos Funcionales

| Requisito | Criterios EARS | Implementación | Evidencia verificada |
| :--- | :--- | :--- | :--- |
| **RF-01** · Filtrado, fechas de corte, validación e históricos | `01.1` ventana de 30 días `Europe/Madrid` y corte por hecho; `01.2` par `from`/`to`, formato/fecha estricta, `from <= to`, techo de 366 días, `to > today` admitido, IDs `>= 1` y listas blancas; `01.3` bajas lógicas, `available_filters` con `zone_id`, `Sin zona`, máquinas silenciosas y periodo vacío `200 OK` | `UnitEconomicsBiFilterValidator`, `UnitEconomicsBiFilterDto`, `PdoUnitEconomicsBiRepository`, `CoordinatorMetricsController`, `api.js` | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiApiTest` **43/43**; `exit=0` |
| **RF-02** · Cuenta de explotación sin dobles conteos y contexto de fugas | `02.1` ingreso en cámara solo de arqueos cerrados y bolsas pendientes fuera del ingreso; `02.2` coste de carga `COMPLETED`, repuestos, taller, reintegros y fórmula exacta del margen; `02.3` mermas, descuadres y `.dex` como contexto informativo sin doble resta | `UnitEconomicsBiCalculator`, `PdoUnitEconomicsBiRepository`, `UnitEconomicsBiAnalyticsService`, `UnitEconomicsBiExportService`, `CoordinatorUnitEconomicsBiTab.js` | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiConstitutionalTest` **37/37**; `exit=0` |
| **RF-03** · Semáforo de 4 estados, máquinas vampiro y sugerencias | `03.1` `NO_AUDIT` / `DEFICIT_VAMPIRE` / `WATCHLIST` / `PROFITABLE` con umbral `15,00 %`; `03.2` precedencia técnica `25 %`, merma comercial `15 %` solo `M34`, reintegros `5 %` y reubicación; `03.3` filtro de estado con contadores territoriales inmunes, incluida la cuarentena sin actividad, también en bajas lógicas | `UnitEconomicsBiCalculator`, `UnitEconomicsBiReportDto`, `PdoUnitEconomicsBiRepository`, `CoordinatorUnitEconomicsBiTab.js` | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiApiTest` **43/43**; `unit_economics_bi_tab.test.mjs` **49/49**; `exit=0` |
| **RF-04** · Agrupaciones multidimensionales | `04.1` inclusión por cualquier fuente, `NO_AUDIT` con bolsa o `.dex`, orden financiero puro y alerta sanitaria; `04.2` `by_model` normalizado, `by_location`/`by_zone` con `is_active`, porcentaje recalculado sobre totales, 4 contadores y orden por vampiros | `UnitEconomicsBiCalculator`, `PdoUnitEconomicsBiRepository`, `UnitEconomicsBiAnalyticsService`, `CoordinatorUnitEconomicsBiTab.js` | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiLayoutBrowserTest` **39/39**; `exit=0` |
| **RF-05** · Sub-pestaña Vue 3 y gráficos `window.Chart` | `05.1` pestaña «💹 Rentabilidad y Explotación», barra global de SAT oculta, filtros en cascada, avisos sanitario/bolsas/silenciosas, insignias y tokens sin hex; `05.2` P&L con eje negativo, Top 10 solo auditado, conmutador Peores/Mejores, vacío `NO_AUDIT` y degradación sin `window.Chart` | `CoordinatorUnitEconomicsBiTab.js`, `CoordinatorMetricsView.js`, `api.js`, `AuditActionLabels.js`, `public/sw.js` | `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39** en Chromium real; `UnitEconomicsBiConstitutionalTest` **37/37**; `exit=0` |
| **RF-06** · REST, CSV `UTF-8 BOM` y auditoría | `06.1` JSON con 8 bloques; `06.2` CSV de 5 secciones, BOM, `;`, anti-fórmulas, aviso Art. V.4, `.dex` solo por máquina y evento `EXPORT_UNIT_ECONOMICS_BI_CSV` con `entity_id = 0` y catálogo de etiquetas | `CoordinatorMetricsController`, `AppRouter`, `UnitEconomicsBiExportService`, `api.js`, `AuditActionLabels.js` | `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37**; `UnitEconomicsBiLayoutBrowserTest` **39/39**; `exit=0` |

### 1.1. Mapa de suites propias y regresiones directas

| Suite | Ruta | Recuento |
| :--- | :--- | ---: |
| `UnitEconomicsBiDomainTest` | [`tests/unit/UnitEconomicsBiDomainTest.php`](../../tests/unit/UnitEconomicsBiDomainTest.php) | 231/231 |
| `UnitEconomicsBiServiceTest` | [`tests/unit/UnitEconomicsBiServiceTest.php`](../../tests/unit/UnitEconomicsBiServiceTest.php) | 32/32 |
| `PdoUnitEconomicsBiRepositoryTest` | [`tests/integration/PdoUnitEconomicsBiRepositoryTest.php`](../../tests/integration/PdoUnitEconomicsBiRepositoryTest.php) | 64/64 |
| `UnitEconomicsBiApiTest` | [`tests/integration/UnitEconomicsBiApiTest.php`](../../tests/integration/UnitEconomicsBiApiTest.php) | 43/43 |
| `UnitEconomicsBiConstitutionalTest` | [`tests/integration/UnitEconomicsBiConstitutionalTest.php`](../../tests/integration/UnitEconomicsBiConstitutionalTest.php) | 37/37 |
| `UnitEconomicsBiPerformanceTest` | [`tests/integration/UnitEconomicsBiPerformanceTest.php`](../../tests/integration/UnitEconomicsBiPerformanceTest.php) | 2/2 · p95 33,5 ms |
| `unit_economics_bi_tab.test.mjs` | [`tests/frontend/unit_economics_bi_tab.test.mjs`](../../tests/frontend/unit_economics_bi_tab.test.mjs) | 49/49 |
| `UnitEconomicsBiLayoutBrowserTest` | [`tests/integration/UnitEconomicsBiLayoutBrowserTest.php`](../../tests/integration/UnitEconomicsBiLayoutBrowserTest.php) | 39/39 · Chromium real `360 × 800` y `1440 × 900` |
| `UnitEconomicsBiQuarantineE2ETest` | [`tests/integration/UnitEconomicsBiQuarantineE2ETest.php`](../../tests/integration/UnitEconomicsBiQuarantineE2ETest.php) | 11/11 · app real + PostgreSQL + Chromium |
| `PostgresSchemaTest` | [`tests/integration/PostgresSchemaTest.php`](../../tests/integration/PostgresSchemaTest.php) | 189/189 |
| `PostgresConstitutionalTest` | [`tests/integration/PostgresConstitutionalTest.php`](../../tests/integration/PostgresConstitutionalTest.php) | 98/98 |
| `SchemaConvergenceParityTest` | [`tests/integration/SchemaConvergenceParityTest.php`](../../tests/integration/SchemaConvergenceParityTest.php) | 42/42 |
| `AuditActionCatalogTest` | [`tests/unit/AuditActionCatalogTest.php`](../../tests/unit/AuditActionCatalogTest.php) | 27/27 |
| `OfflinePwaAssetsAndUiGuardTest` | [`tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`](../../tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs) | 45/45 |
| `FrontendTemplateCompileTest` | [`tests/unit/FrontendTemplateCompileTest.mjs`](../../tests/unit/FrontendTemplateCompileTest.mjs) | 15/15 |
| `DesignTokenDebtRatchetTest` | [`tests/unit/DesignTokenDebtRatchetTest.mjs`](../../tests/unit/DesignTokenDebtRatchetTest.mjs) | 3/3 |
| `NewEngineChannelDocumentationTest` | [`tests/unit/NewEngineChannelDocumentationTest.php`](../../tests/unit/NewEngineChannelDocumentationTest.php) | 9/9 |

---

## 2. Trazabilidad de Requisitos No Funcionales

| Requisito | Regla verificada | Evidencia |
| :--- | :--- | :--- |
| **RNF-01** · Cero evolución DDL e integridad relacional | 61 tablas, 67 tipos `ENUM`, 38 migraciones, cero DDL en fuentes, baja lógica preservada y auditoría append-only | `PostgresSchemaTest` **189/189**; `PostgresConstitutionalTest` **98/98**; `SchemaConvergenceParityTest` **42/42**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **RNF-02** · Eficiencia SQL y cero producto cartesiano | Consultas agregadas independientes por fuente, cruce en memoria PHP sin N+1 y `p95 < 250 ms` | `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiPerformanceTest` **2/2** (p95 33,5 ms); `UnitEconomicsBiDomainTest` **231/231** |
| **RNF-03** · RBAC, opacidad económica y error seguro | `401` sin sesión, `403` para técnico y reponedor, `401` para el token de sede (`LOCATION_RESPONSIBLE`, sin `UserRole` interno), rutas ausentes en Sede/QR/público, `500` genérico sin SQL ni trazas con fallo real inducido por la ruta real, token de coordinación y bloqueo de `machines`, y descarga solo `fetch` + `Blob` | `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **RNF-04** · Dogma Vanilla y conformidad visual | PHP 8.2+ estricto, PDO puro, Vue 3 ESM, Chart.js reutilizado, cero hex en JS, tokens por `getComputedStyle` y sin desbordamiento a `360 × 800` y `1440 × 900` | `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39**; `DesignTokenDebtRatchetTest` **3/3**; `FrontendTemplateCompileTest` **15/15**; `OfflinePwaAssetsAndUiGuardTest` **45/45** |
| **RNF-05** · Trazabilidad y cobertura de certificación | 9 suites propias con 508 aserciones, batería global y canal `new_engine` en verde, matriz viva y guardas documentales | **Cifra viva 490 suites · 19.741 aserciones**; última corrida completa `php tests/run_all.php` → **490 suites · 19.730 aserciones · `exit=0`** · `php tests/run_new_engine.php` → **99/99 suites · 3.421 aserciones · `exit=0`** |

---

## 3. Decisiones, Casos Límite, Resoluciones de Ambigüedad, Auditoría QA y Artículos Constitucionales

| Referencia | Decisión o caso | Cobertura |
| :--- | :--- | :--- |
| **D1** | Ingreso bruto en cámara y `.dex` como contexto informativo | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32** |
| **D2** | Margen operativo neto sin dobles conteos y coste técnico con devengo puro | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **D3** | Semáforo de 4 estados, `WATCHLIST_MARGIN_THRESHOLD_PCT = 15.00` y sugerencias deterministas | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiServiceTest` **32/32**; `unit_economics_bi_tab.test.mjs` **49/49** |
| **D4** | Agrupación por Máquina, Modelo, Sede y Zona; sub-pestaña y barra global oculta | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **D5** | Dos gráficos `window.Chart`, CSV de 5 secciones y auditoría `EXPORT_UNIT_ECONOMICS_BI_CSV` | `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiApiTest` **43/43**; `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **D6** | 0 DDL y una consulta agregada independiente por fuente, sin N+1 | `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiConstitutionalTest` **37/37**; `PostgresSchemaTest` **189/189** |
| **C1** | Ventana semiabierta DST-safe `Europe/Madrid` y fecha de corte por fuente | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64** |
| **C2** | Bajas lógicas visibles, snapshots monetarios, atribución territorial y orden financiero | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **C3** | Fail-fast `400`, filtro de estado y periodo vacío coherente | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiServiceTest` **32/32** |
| **C4** | Márgenes de grupo recalculados sobre totales y contadores por estado | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **C5** | RBAC `COORDINATOR`, `401`/`403`, `500` sin trazas y errores seguros | `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **C6** | *Non-Goals*: sin costes fijos, A4, comparativas, IoT, edición de planogramas ni vistas para otros roles | `UnitEconomicsBiConstitutionalTest` **37/37**; `unit_economics_bi_tab.test.mjs` **49/49** |
| **Q1** | Coste técnico neto negativo sin suelo en `0,00 €` | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiLayoutBrowserTest` **39/39** (eje negativo del Gráfico 1) |
| **Q2** | Bolsas pendientes `M35` inmunes al filtro de estado y fuera del ingreso | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiServiceTest` **32/32**; `unit_economics_bi_tab.test.mjs` **49/49** |
| **Q3** | Máquinas activas silenciosas fuera de `by_machine` y contadas en `summary` | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64** |
| **Q4** | Orden financiero puro más `has_sanitary_alert` e insignias en UI/CSV | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiConstitutionalTest` **37/37**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **Q5** | `.dex` elegible, fuera de orden excluido y aviso de reinicio de contador | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `unit_economics_bi_tab.test.mjs` **49/49** |
| **Q6** | IDs positivos inexistentes y cruce territorial devuelven `200 OK` vacío | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiApiTest` **43/43** |
| **QA-1** | Aviso sanitario territorial en cabecera además de la insignia por fila; incluye la cuarentena sin actividad del periodo, también en bajas lógicas, y su incremento real en API y UI | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiConstitutionalTest` **37/37**; `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **QA-2** | Auditoría de exportación reutilizando `ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0`, sin DDL | `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **QA-3** | `ADJUST_PLANOGRAM_SPOILAGE` solo con merma comercial `M34`, nunca `M29`/`M41` | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **QA-4** | Top 10 sin `NO_AUDIT`, conmutador Peores/Mejores y vacío explícito | `UnitEconomicsBiDomainTest` **231/231**; `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **QA-5** | Inclusión `NO_AUDIT` por bolsa pendiente o `.dex` elegible | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64** |
| **QA-6** | Etiqueta `by_model`, `.dex` solo por máquina, `is_active` y escala negativa | `UnitEconomicsBiDomainTest` **231/231**; `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **Art. I** | SDD aprobado, datos reales sin mocks en producción y cierre con matriz | Spec v1.4 aprobada; 9 suites propias, incluida E2E con app real; banner global y canal `new_engine` |
| **Art. II** | Exclusión térmica y prioridad sanitaria sin subordinar APPCC | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **Art. III** | Históricos inmutables, bajas lógicas y auditoría append-only | `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiServiceTest` **32/32**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **Art. IV** | Cero DDL, cero dependencias y PHP/Vue nativos | `UnitEconomicsBiConstitutionalTest` **37/37**; `PostgresSchemaTest` **189/189** |
| **Art. V.4** | RBAC `COORDINATOR`, opacidad económica y descarga autenticada | `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37**; `UnitEconomicsBiLayoutBrowserTest` **39/39** |
| **Art. VI** | Ficheros protegidos intactos y sin mención del módulo | `UnitEconomicsBiConstitutionalTest` **37/37** (huellas LF); `git diff --name-only HEAD` sin los seis protegidos |
| **Art. VII** | Sin enmienda constitucional; alcance y Non-Goals respetados | `spec.md` v1.4 · `plan.md` v1.4 · `C6` en **37/37** constitucional |

---

## 4. Definición de Hecho (§8)

| DoD | Evidencia |
| :--- | :--- |
| **1.** Dominio y servicios con cobertura `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6` y `QA-1`–`QA-6` | `UnitEconomicsBiDomainTest` **231/231**; `UnitEconomicsBiServiceTest` **32/32** |
| **2.** Repositorio PDO sin DDL y `p95 < 250 ms` | `PdoUnitEconomicsBiRepositoryTest` **64/64**; `UnitEconomicsBiPerformanceTest` **2/2** (p95 33,5 ms); `PostgresSchemaTest` **189/189** |
| **3.** Rutas REST con RBAC y auditoría `EXPORT_UNIT_ECONOMICS_BI_CSV` | `UnitEconomicsBiApiTest` **43/43**; `UnitEconomicsBiConstitutionalTest` **37/37** |
| **4.** Sub-pestaña integrada, precacheada `v39`, Chart.js y ambos tamaños | `unit_economics_bi_tab.test.mjs` **49/49**; `UnitEconomicsBiLayoutBrowserTest` **39/39**; `OfflinePwaAssetsAndUiGuardTest` **45/45** |
| **5.** Batería global, canal, guardas, matriz y cierre documental | **Cifra viva 490 suites · 19.741 aserciones**; última corrida completa `php tests/run_all.php` → **490 suites · 19.730 aserciones · 0 fallos · `DocMetricsGuard` coherente · `exit=0`**. `php tests/run_new_engine.php` → **99/99 suites · 3.421 aserciones · 0 no ejecutables · `exit=0`**. Residuo **0** de esquemas `t_*`. |

---

## 5. Evidencia de Certificación

| Puerta | Comando | Resultado |
| :--- | :--- | :--- |
| Batería global | `source deploy/local/postgres/.env.battery && php tests/run_all.php` | **Última corrida completa: 490 suites · 19.730 aserciones · 0 fallos** · `DocMetricsGuard` coherente · base restablecida · `exit=0`; cifra viva **19.741** |
| Canal `new_engine` | `PG_TEST_DSN` del motor TLS vigente + `php tests/run_new_engine.php` | **99 evaluadas · 99 verdes · 3.421 aserciones · 0 fallos · 0 no ejecutables · `exit=0`** |
| Esquema y despliegue | `PostgresSchemaTest` + `PostgresConstitutionalTest` + `SchemaConvergenceParityTest` | **189/189 · 98/98 · 42/42** · `exit=0` |
| Suites propias | Las 9 suites del mapa 1.1 | **508 aserciones · 0 fallos · `exit=0`** |
| Guardas de interfaz, PWA y auditoría | `AuditActionCatalogTest` + PWA + plantillas + tokens | **27/27 · 45/45 · 15/15 · 3/3** |
| Residuo de esquemas temporales | Consulta a `pg_namespace` tras el canal | **0** esquemas `t_*` ni `contract_convergence_check*` |

**Nota de cierre:** la cifra viva es **490 suites / 19.741 aserciones** (la última corrida completa midió **19.730**); las 9 suites propias suman **508** y el canal `new_engine` mide **99/99 suites / 3.421 aserciones**. La guarda constitucional admite como superficies frontend aprobadas el cliente API, la sub-pestaña y su vista de métricas, manteniendo que solo `api.js` compone las rutas HTTP. El esquema permanece en **61 tablas / 67 tipos `ENUM` / 38 migraciones** y los seis ficheros protegidos conservan sus huellas. La regresión de `QA-1` (cuarentena sin actividad, incluidas las bajas lógicas) se verificó el 2026-12-12: `PdoUnitEconomicsBiRepositoryTest` **64/64**, `UnitEconomicsBiApiTest` **43/43**, `UnitEconomicsBiLayoutBrowserTest` **39/39**, `UnitEconomicsBiQuarantineE2ETest` **11/11** y canal `new_engine` **99/99 suites · 3.421 aserciones**.

---

## 6. Mantenimiento

Esta matriz es un artefacto vivo: cualquier cambio en un `RF`, criterio EARS, `RNF`, decisión `D`, caso límite `C`, resolución `Q`/`QA` o artículo constitucional debe actualizar la fila correspondiente y su resultado medido en la misma entrega. La cifra viva de suites y aserciones de la batería global se declara solo en `README.md` y `docs/features_pendientes.md`; el canal `new_engine` se declara en `deploy/local/postgres/README.md` y en la cabecera de esta matriz.
