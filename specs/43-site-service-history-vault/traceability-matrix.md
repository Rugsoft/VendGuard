# MATRIZ DE TRAZABILIDAD · MÓDULO 43

**Especificación:** [`spec.md`](spec.md) (v1.2 · `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6` y `QA-1`–`QA-4`) · **Plan:** [`plan.md`](plan.md) (v1.2) · **Tareas:** [`tasks.md`](tasks.md) · **ODD:** [`../../odd/tasks/site-service-history-vault.md`](../../odd/tasks/site-service-history-vault.md)

**Esquema de referencia canónico:** `RF-01` archivo paginado y filtrado · `RF-02` resumen mensual de SLA y frío · `RF-03` albarán A4 por lista blanca · `RF-04` informe mensual A4 · `RF-05` interfaz Vue 3, A4 y shell `v40` · `RF-06` cuatro rutas REST y auditoría.

**Corrida de certificación:** 2026-12-14 · cifra viva de la batería global **493 suites · 19.964 aserciones**, `DocMetricsGuard` coherente y `exit=0` · canal `new_engine`: **105 evaluadas · 105 verdes · 3.690 aserciones · 0 no ejecutables · `exit=0`** · PostgreSQL 16 local (`vendguard_battery`) con residuo **0** de esquemas temporales.

**Estado:** ✅ Módulo 43 cerrado al 100 % · **9/9 tareas** (`T-SHV-01` a `T-SHV-09`) · **9 suites propias con 605 aserciones verdes** + regresiones de esquema, API, PWA, diseño y documentación · **5/5 DoD** · esquema intacto en **61 tablas / 67 tipos `ENUM` / 38 migraciones** · protectores Art. VI sin cambios.

---

## 1. Trazabilidad de Requisitos Funcionales

| Requisito | Criterios EARS | Implementación | Evidencia verificada |
| :--- | :--- | :--- | :--- |
| **RF-01** · Archivo histórico paginado y filtrado | `01.1` universo `RESOLVED`/`CLOSED`/`CANCELLED`, exclusión de activos y preventivos, orden determinista y garantía de 48 h; `01.2` mes `YYYY-MM`/`all`, máquina, estado, SLA, `q`, paginación, `400` y máquina ajena `200` vacío; `01.3` lista blanca explícita sin datos internos | `SiteServiceHistoryFilterValidator`, `SiteServiceHistoryFilterDto`, `SiteServiceHistoryCalculator`, `PdoSiteServiceHistoryRepository`, `SiteServiceHistoryController`, `LocationServiceHistoryTab.js` | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `exit=0` |
| **RF-02** · Panel mensual de SLA y salvaguarda sanitaria | `02.1` paridad M11/M30, SLA neto, techo `240 min`, 5 KPI, `L1`+`L2`, regla `S7`, perfiles mixtos y resumen sin auditoría; `02.2` aviso `has_cold_chain_alert` | `SiteServiceHistoryCalculator`, `PdoSiteServiceHistoryRepository`, `SiteServiceHistoryService`, `SiteServiceHistoryController`, `LocationServiceHistoryTab.js` | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `exit=0` |
| **RF-03** · Albarán A4 de sede por lista blanca | `03.1` sesión de sede, `400`/`403`/`404`/`422`, exclusión L1 y reapertura con hoja previa; `03.2` `parts` solo nombre y cantidad, alias de operario, DNI de 4 caracteres, historial y auditoría `VIEW_SERVICE_SHEET` | `SiteServiceHistoryService`, `SiteServiceSheetProjector`, `PdoSiteServiceHistoryRepository`, `SiteServiceHistoryController`, `ServiceSheetModal.js`, `MachineCard.js`, `LocationPortalView.js` | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `AuditActionCatalogTest` **27/27**; `exit=0` |
| **RF-04** · Informe mensual de SLA A4 | `04.1` cabecera, resumen, `by_machine` ordenado por frío, intervenciones con tope `200`, avisos y auditoría `VIEW_SITE_SLA_REPORT`; `04.2` modal A4, `window.print()` y estilos de impresión sin hojas en blanco | `SiteServiceHistoryCalculator`, `SiteServiceHistoryService`, `SiteServiceHistoryController`, `SiteMonthlySlaReportModal.js`, `service-sheet.css` | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `exit=0` |
| **RF-05** · Interfaz Vue 3, revisión y shell `v40` | `05.1` cuarta pestaña, selector único de mes, 5 KPI, aviso Art. II, filtros, `month=all`, paginación, albarán, botón de hoja previa y modal `audience="site"`; `05.2` diseño, objetivos de 44 px, `360 × 800` / `1440 × 900` y precache `vendguard-app-shell-v40` | `LocationServiceHistoryTab.js`, `SiteMonthlySlaReportModal.js`, `ServiceSheetModal.js`, `MachineCard.js`, `LocationPortalView.js`, `service-sheet.css`, `public/sw.js` | `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21** en Chromium real; `OfflinePwaAssetsAndUiGuardTest` **45/45**; `DesignTokenDebtRatchetTest` **3/3**; `FrontendTemplateCompileTest` y `MobileShellLayoutGuardTest` verdes; `SiteServiceHistoryConstitutionalTest` **47/47**; `exit=0` |
| **RF-06** · Contratos REST y catálogo de auditoría | `06.1` cuatro rutas bajo `SiteAuthMiddleware` con orden de registro correcto; `06.2` `VIEW_SITE_SLA_REPORT` en grupo `location` y `VIEW_SERVICE_SHEET` en grupo `ticket` | `SiteServiceHistoryController`, `AppRouter.php`, `SiteServiceHistoryService`, `AuditActionLabels.js`, `api.js` | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47**; `AuditActionCatalogTest` **27/27**; `exit=0` |

### 1.1. Mapa de suites propias y regresiones directas

| Suite | Ruta | Recuento |
| :--- | :--- | ---: |
| `SiteServiceHistoryDomainTest` | [`tests/unit/SiteServiceHistoryDomainTest.php`](../../tests/unit/SiteServiceHistoryDomainTest.php) | 189/189 |
| `SiteServiceHistoryServiceTest` | [`tests/unit/SiteServiceHistoryServiceTest.php`](../../tests/unit/SiteServiceHistoryServiceTest.php) | 114/114 |
| `PdoSiteServiceHistoryRepositoryTest` | [`tests/integration/PdoSiteServiceHistoryRepositoryTest.php`](../../tests/integration/PdoSiteServiceHistoryRepositoryTest.php) | 80/80 · residuo 0 |
| `SiteServiceHistoryApiTest` | [`tests/integration/SiteServiceHistoryApiTest.php`](../../tests/integration/SiteServiceHistoryApiTest.php) | 94/94 |
| `SiteServiceHistoryConstitutionalTest` | [`tests/integration/SiteServiceHistoryConstitutionalTest.php`](../../tests/integration/SiteServiceHistoryConstitutionalTest.php) | 47/47 |
| `SiteServiceHistoryPerformanceTest` | [`tests/integration/SiteServiceHistoryPerformanceTest.php`](../../tests/integration/SiteServiceHistoryPerformanceTest.php) | 8/8 · p95 11,1 / 8,9 / 15,9 ms |
| `site_service_history_tab.test.mjs` | [`tests/frontend/site_service_history_tab.test.mjs`](../../tests/frontend/site_service_history_tab.test.mjs) | 33/33 |
| `SiteServiceHistoryLayoutBrowserTest` | [`tests/integration/SiteServiceHistoryLayoutBrowserTest.php`](../../tests/integration/SiteServiceHistoryLayoutBrowserTest.php) | 21/21 · Chromium real `360 × 800` y `1440 × 900` |
| `SiteServiceHistoryPortalE2ETest` | [`tests/integration/SiteServiceHistoryPortalE2ETest.php`](../../tests/integration/SiteServiceHistoryPortalE2ETest.php) | 19/19 · app real, login de sede, filtros, paginación real de 22 actuaciones, informe A4 y albarán anterior en Chromium |
| `AuditActionCatalogTest` | [`tests/unit/AuditActionCatalogTest.php`](../../tests/unit/AuditActionCatalogTest.php) | 27/27 |
| `OfflinePwaAssetsAndUiGuardTest` | [`tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`](../../tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs) | 45/45 |
| `DesignTokenDebtRatchetTest` | [`tests/unit/DesignTokenDebtRatchetTest.mjs`](../../tests/unit/DesignTokenDebtRatchetTest.mjs) | 3/3 |
| `FrontendTemplateCompileTest` | [`tests/unit/FrontendTemplateCompileTest.mjs`](../../tests/unit/FrontendTemplateCompileTest.mjs) | verde |
| `MobileShellLayoutGuardTest` | [`tests/unit/MobileShellLayoutGuardTest.mjs`](../../tests/unit/MobileShellLayoutGuardTest.mjs) | verde |
| `PostgresSchemaTest` | [`tests/integration/PostgresSchemaTest.php`](../../tests/integration/PostgresSchemaTest.php) | 189/189 |
| `PostgresConstitutionalTest` | [`tests/integration/PostgresConstitutionalTest.php`](../../tests/integration/PostgresConstitutionalTest.php) | 98/98 |
| `ApiContractDriftGuardTest` | [`tests/unit/ApiContractDriftGuardTest.php`](../../tests/unit/ApiContractDriftGuardTest.php) | 18/18 |
| `NewEngineChannelDocumentationTest` | [`tests/unit/NewEngineChannelDocumentationTest.php`](../../tests/unit/NewEngineChannelDocumentationTest.php) | 9/9 |

---

## 2. Trazabilidad de Requisitos No Funcionales

| Requisito | Regla verificada | Evidencia |
| :--- | :--- | :--- |
| **RNF-01** · Cero evolución DDL | 61 tablas, 67 tipos `ENUM`, 38 migraciones, cero DDL y baja lógica preservada | `SiteServiceHistoryConstitutionalTest` **47/47**; `PostgresSchemaTest` **189/189**; `PostgresConstitutionalTest` **98/98** |
| **RNF-02** · Rendimiento SQL y cero N+1 | Lecturas acotadas por sede, `LATERAL` de hoja vigente y `p95 < 250 ms` | `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryPerformanceTest` **8/8** (p95 11,1 / 8,9 / 15,9 ms); `SiteServiceHistoryConstitutionalTest` **47/47** |
| **RNF-03** · RBAC, aislamiento y error seguro | `401` sin sesión o con JWT interno, `403` inter-sede, `500` sin SQL y proyección Art. V.4 | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **RNF-04** · Dogma Vanilla y conformidad visual | PHP 8.2+ estricto, PDO puro, Vue 3 ESM sin dependencias, A4 nativa y cero desbordamiento en ambos tamaños | `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `DesignTokenDebtRatchetTest` **3/3**; `OfflinePwaAssetsAndUiGuardTest` **45/45**; `FrontendTemplateCompileTest` y `MobileShellLayoutGuardTest` verdes |
| **RNF-05** · Trazabilidad y cobertura de certificación | 9 suites propias con 605 aserciones, batería global y canal `new_engine` en verde, matriz viva y guardas documentales | **Cifra viva 493 suites · 19.964 aserciones**; `php tests/run_all.php` → **493/493 suites · 19.964 aserciones · `exit=0`**; `php tests/run_new_engine.php` → **105/105 suites · 3.690 aserciones · `exit=0`**; `SiteServiceHistoryPortalE2ETest` **19/19**; `NewEngineChannelDocumentationTest` **9/9** |

---

## 3. Decisiones, Casos Límite, Resoluciones, Auditoría QA y Artículos Constitucionales

| Referencia | Decisión o caso | Cobertura |
| :--- | :--- | :--- |
| **D1** | Universo de actuaciones finalizadas, garantía de 48 h y exclusión de activos y preventivos | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryApiTest` **94/94** |
| **D2** | SLA canónico `Europe/Madrid`, tiempo neto, techo `240 min` y ventana semiabierta | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **D3** | Albarán A4 por lista blanca, doble enmascaramiento, reapertura y auditoría | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **D4** | Resumen ligero sin auditoría frente a informe A4 auditado | `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **D5** | Cuarta pestaña, botón de hoja previa, modal `audience="site"` y shell `v40` | `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `OfflinePwaAssetsAndUiGuardTest` **45/45**; `SiteServiceHistoryServiceTest` **114/114** |
| **D6** | Arquitectura de solo lectura, sin tocar M19/M30 y con 0 DDL | `SiteServiceHistoryConstitutionalTest` **47/47**; `PostgresSchemaTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryPerformanceTest` **8/8** |
| **C1** | Mes por defecto, meses vacíos o futuros y `month=all` solo en el listado | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `site_service_history_tab.test.mjs` **33/33** |
| **C2** | Bajas lógicas visibles (`is_active` en `available_filters.machines`; `machine_is_active` en filas, `by_machine` e intervenciones) y `machine_id` ajeno con `200` vacío | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **C3** | Validación fail-fast `400`, `sheet_id` y parámetros fuera de rango | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94** |
| **C4** | Varias hojas, regla `S7`, ausencia de firma y exclusión de L1 | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **C5** | Canal de sede, `401`/`403`/`404`/`422`, `500` seguro y cero PII | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **C6** | *Non-Goals*: sin CSV, sin reapertura, sin preventivos duplicados y sin PDF de servidor | `SiteServiceHistoryConstitutionalTest` **47/47**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **Q1** | Albarán histórico de una reapertura `L2_SAT` con hoja previa y puerta en la tarjeta | `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **Q2** | `cancellation_reason` excluido y nota neutra de cancelación | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `site_service_history_tab.test.mjs` **33/33** |
| **Q3** | `L1_RESTOCKER` + `L2_SAT` en SLA/MTTR y solo `L2_SAT` en albaranes; alias diferenciados | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `site_service_history_tab.test.mjs` **33/33** |
| **Q4** | Regla `S7`: solo la hoja anclada a la resolución vigente cuenta como firmada | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **Q5** | Selector único de mes y `month=all` sin ocultar el resumen mensual | `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `SiteServiceHistoryApiTest` **94/94** |
| **Q6** | DNI con solo 4 caracteres visibles y tope de 200 intervenciones con aviso | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **QA-1** | Botón «📄 Albarán anterior» en tarjeta reabierta y pestaña 4 limitada a estados finales | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryServiceTest` **114/114**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **QA-2** | Correctivas con `preventive_order_id` incluidas; órdenes preventivas excluidas | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryConstitutionalTest` **47/47** |
| **QA-3** | Orden sanitario de `by_machine` y las 200 intervenciones más recientes | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **QA-4** | `s.technician_id`, `deleted_at IS NULL`, nulabilidad, perfiles mixtos, nomenclatura, meses y guarda de respuestas obsoletas | `SiteServiceHistoryDomainTest` **189/189**; `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryApiTest` **94/94**; `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **Art. I** | SDD aprobado, datos reales sin mocks en producción y cierre con matriz | Spec v1.2 aprobada; 9 suites propias con 605 aserciones; batería global y canal `new_engine` en verde; E2E real del portal |
| **Art. II** | Techo sanitario de `240 min`, aviso y orden por frío | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryPerformanceTest` **8/8**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **Art. III** | Históricos inmutables, baja lógica, solo lectura y auditoría append-only | `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryServiceTest` **114/114**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryApiTest` **94/94** |
| **Art. IV** | Cero DDL, cero dependencias y PHP/Vue nativos | `SiteServiceHistoryConstitutionalTest` **47/47**; `PostgresSchemaTest` **189/189**; `PostgresConstitutionalTest` **98/98**; `OfflinePwaAssetsAndUiGuardTest` **45/45** |
| **Art. V.4** | Aislamiento de sede, alias de operario, DNI parcial y exclusión de datos internos | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryLayoutBrowserTest` **21/21** |
| **Art. VI** | Ficheros protegidos intactos y alcance delimitado | `SiteServiceHistoryConstitutionalTest` **47/47** (huellas SHA-256 de 6 ficheros); `git diff` sin cambios en los protectores |
| **Art. VII** | Sin enmienda constitucional; alcance y *Non-Goals* respetados | `spec.md` v1.2 · `plan.md` v1.2 · `C6` en **47/47** constitucional |

---

## 4. Definición de Hecho (§8)

| DoD | Evidencia |
| :--- | :--- |
| **1.** Dominio y servicios con cobertura `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6` y `QA-1`–`QA-4` | `SiteServiceHistoryDomainTest` **189/189**; `SiteServiceHistoryServiceTest` **114/114** |
| **2.** Repositorio PDO sin DDL y `p95 < 250 ms` | `PdoSiteServiceHistoryRepositoryTest` **80/80**; `SiteServiceHistoryPerformanceTest` **8/8** (p95 11,1 / 8,9 / 15,9 ms); `PostgresSchemaTest` **189/189** |
| **3.** Cuatro rutas REST con RBAC, proyección y auditoría | `SiteServiceHistoryApiTest` **94/94**; `SiteServiceHistoryConstitutionalTest` **47/47**; `AuditActionCatalogTest` **27/27** |
| **4.** Pestaña, modal A4, hoja previa, impresión y shell `v40` en ambos tamaños | `site_service_history_tab.test.mjs` **33/33**; `SiteServiceHistoryLayoutBrowserTest` **21/21**; `SiteServiceHistoryPortalE2ETest` **19/19**; `OfflinePwaAssetsAndUiGuardTest` **45/45** |
| **5.** Batería global, canal, guardas, matriz y cierre documental | `php tests/run_all.php` → **493/493 suites · 19.964 aserciones · 0 fallos · cifras coherentes · `exit=0`**; `php tests/run_new_engine.php` → **105/105 suites · 3.690 aserciones · 0 no ejecutables · `exit=0`**; `SiteServiceHistoryPortalE2ETest` **19/19**; `ApiContractDriftGuardTest` **18/18**; `DocMetricsGuard` coherente; residuo **0** |

---

## 5. Evidencia de Certificación

| Puerta | Comando | Resultado |
| :--- | :--- | :--- |
| Batería global | `source deploy/local/postgres/.env.battery && php tests/run_all.php` | **493/493 suites · 19.964 aserciones · 0 fallos · `DocMetricsGuard` coherente · base restablecida · `exit=0`** |
| Canal `new_engine` | `PG_TEST_DSN` del motor del arnés + `php tests/run_new_engine.php` | **105 evaluadas · 105 verdes · 3.690 aserciones · 0 fallos · 0 no ejecutables · `exit=0`** |
| Esquema y despliegue | `PostgresSchemaTest` + `PostgresConstitutionalTest` | **189/189 · 98/98** · 61 tablas · 67 `ENUM` · 38 migraciones · `exit=0` |
| Contrato del hilo | `ApiContractDriftGuardTest` | **18/18** · 44 códigos documentados · 1.091 emitibles · `exit=0` |
| Suites propias | Las 9 suites del mapa 1.1 | **605 aserciones · 0 fallos · `exit=0`** |
| Guardas de interfaz, PWA y auditoría | `AuditActionCatalogTest` + PWA + plantillas + tokens + móvil | **27/27 · 45/45 · 3/3** y guardas de plantillas/móvil verdes |
| Residuo de esquemas temporales | Consulta a `pg_namespace` tras las corridas | **0** esquemas `t_*` |
