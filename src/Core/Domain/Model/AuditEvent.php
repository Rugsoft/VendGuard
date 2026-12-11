<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use JsonSerializable;

/**
 * AuditEvent
 * 
 * Entidad inmutable que representa un evento atómico en el registro histórico de auditoría.
 * Cumple estrictamente con el Artículo III.3, Artículo V.1 y RF-05 (EARS 5.1 a 5.4).
 * 
 * Diseñado como registro de sólo adición (append-only), sin setters ni opciones de modificación.
 */
class AuditEvent implements JsonSerializable
{
    public const ENTITY_TICKET   = 'TICKET';
    public const ENTITY_MACHINE  = 'MACHINE';
    public const ENTITY_LOCATION = 'LOCATION';
    public const ENTITY_USER     = 'USER';

    /**
     * Identificador de los hechos globales sin entidad única.
     *
     * Solo lo admite `forGlobalExport()` para las exportaciones agregadas que
     * el contrato audita con `entity_id = 0` (por ejemplo
     * `EXPORT_RESTOCKING_BI_CSV`, `QA-1`). El constructor sigue rechazando
     * cualquier identificador no positivo en el resto de escrituras.
     */
    public const GLOBAL_SCOPE_ENTITY_ID = 0;

    /**
     * Entidades del módulo de reintegros (Módulo 08).
     *
     * 'REFUND_REQUEST' no puede reutilizarse como 'TICKET': el expediente de
     * reintegro tiene su propio espacio de identificadores, así que auditarlo
     * como ticket apuntaría a una avería ajena y rompería la trazabilidad del
     * dinero (RNF-REF-01, Art. III.3).
     */
    public const ENTITY_REFUND_REQUEST          = 'REFUND_REQUEST';
    public const ENTITY_UNCLAIMED_CASH_FINDING  = 'UNCLAIMED_CASH_FINDING';

    /**
     * Entidades del módulo de mantenimiento preventivo (Módulo 05).
     *
     * El enum de `audit_log` admitia estos valores desde la migracion 005, pero
     * el dominio los rechazaba, de modo que ninguna suite podia emitirlos. Los
     * servicios preventivos siguenregistrando bajo `MACHINE` y `TICKET`, que es
     * lo correcto para el historico ya escrito: reetiquetar eventos existentes
     * cambiaria su `entity_id` de referencia y romperia la trazabilidad
     * inmutable (Art. III.3). Estos tipos quedan disponibles para el historico
     * nuevo que se emita a partir de ahora.
     */
    public const ENTITY_PREVENTIVE_ORDER     = 'PREVENTIVE_ORDER';
    public const ENTITY_SANITARY_CERTIFICATE = 'SANITARY_CERTIFICATE';

    /**
     * Entidades del módulo de notificaciones y canal corporativo (Módulo 14).
     */
    public const ENTITY_NOTIFICATION_OUTBOX          = 'NOTIFICATION_OUTBOX';
    public const ENTITY_NOTIFICATION_CHANNEL_SETTING = 'NOTIFICATION_CHANNEL_SETTING';

    /**
     * Entidades del módulo de zonificación operativa (Módulo 17).
     *
     * La zona y su cuadrante técnico tienen espacio de identificadores propio, así
     * que auditarlos como `LOCATION` o `USER` apuntaría a una sede o a un técnico
     * ajenos y rompería la trazabilidad territorial (RNF-03, Art. III.3).
     */
    public const ENTITY_OPERATIONAL_ZONE = 'OPERATIONAL_ZONE';
    public const ENTITY_TECHNICIAN_ZONE  = 'TECHNICIAN_ZONE';

    /**
     * Cuadrante de carga de reponedores (Módulo 31).
     *
     * Tiene espacio de identificadores propio en `restocker_zone_assignments`, así
     * que auditarlo como `TECHNICIAN_ZONE` o `USER` apuntaría a otra fila y rompería
     * la trazabilidad del cuadrante (QA 1, Art. III.3).
     */
    public const ENTITY_RESTOCKER_ZONE = 'RESTOCKER_ZONE';

    /**
     * Saldo de repuestos de la furgoneta (Módulo 18, RF-05.1).
     *
     * El ajuste del stock referencia la pareja técnico/pieza, no una fila de
     * `spare_parts` ni de `users`: auditarlo como `MACHINE` o `USER` apuntaría a
     * otro objeto y rompería la trazabilidad (Art. III.3).
     */
    public const ENTITY_TECHNICIAN_VAN_STOCK = 'TECHNICIAN_VAN_STOCK';

    /**
     * Catálogo maestro de causas raíz y soluciones estandarizadas (Módulo 25).
     *
     * Cada alta o edición del catálogo registra su antes/después bajo este tipo
     * (Art. III.3, QA 1). La migración 021 añadió el valor al enum
     * `audit_entity_type`; reutilizar `MACHINE` o `TICKET` apuntaría a un
     * expediente ajeno y rompería la trazabilidad del catálogo.
     */
    public const ENTITY_ROOT_CAUSE_TAXONOMY = 'ROOT_CAUSE_TAXONOMY';

    /**
     * Expediente unitario de la bandeja de taller central (Módulo 27, Tabla 38).
     *
     * La unidad tiene espacio de identificadores propio: auditarla como `MACHINE`
     * o `TICKET` apuntaría a otra entidad y rompería la trazabilidad del ciclo
     * (Art. III.3). El valor existe en el ENUM `audit_entity_type` desde la
     * migración 023; aquí sólo se declara para que el dominio pueda emitirlo.
     */
    public const ENTITY_WORKSHOP_REPAIR_ITEM = 'WORKSHOP_REPAIR_ITEM';

    /**
     * Orden de carga de furgoneta (Módulo 23, RF-01 a RF-05).
     *
     * El enumerado `audit_log.entity_type` admite este valor desde la migración
     * 016 y el repositorio de órdenes lo escribe en cada transición. Sin la
     * entrada en la whitelist, el historial completo de auditoría no podía
     * hidratarse: el export del coordinador fallaba al reconstruir el evento.
     */
    public const ENTITY_VAN_RESTOCK_ORDER = 'VAN_RESTOCK_ORDER';

    /**
     * Visita de reposición in situ (Módulo 34, Tabla 47).
     *
     * El valor existe en el ENUM `audit_entity_type` desde la migración 030;
     * auditarla como `MACHINE` o `PRODUCT_LOADING_ORDER` apuntaría a otro
     * expediente y rompería la trazabilidad del Triple Cerrojo (Art. III.3).
     */
    public const ENTITY_MACHINE_RESTOCK_VISIT = 'MACHINE_RESTOCK_VISIT';

    /**
     * Recaudaciones y arqueos del Módulo 35.
     *
     * Tiene espacio de identificadores propio en `machine_cash_collections`, así
     * que auditarlo como `MACHINE` apuntaría a otra fila y rompería la
     * trazabilidad del dinero (Art. III.3).
     */
    public const ENTITY_MACHINE_CASH_COLLECTION = 'MACHINE_CASH_COLLECTION';

    /**
     * Guía rápida de diagnóstico por modelo y categoría (Módulo 28, Tabla 39).
     *
     * La migración 024 añadió el valor al enum `audit_entity_type`, pero la
     * whitelist del dominio no lo conocía: el alta, la edición y el cambio de
     * vigencia de una guía no podían dejar su rastro bajo el tipo que exige el
     * contrato. Reutilizar `MACHINE` apuntaría a una máquina ajena y rompería la
     * trazabilidad del catálogo (Art. III.3).
     */
    public const ENTITY_MACHINE_TROUBLESHOOTING_GUIDE = 'MACHINE_TROUBLESHOOTING_GUIDE';

    /**
     * Acta de merma y destrucción de lotes por cuarentena sanitaria (Módulo 29, Tabla 40).
     *
     * El acta APPCC tiene espacio de identificadores propio: auditarla como
     * `MACHINE` apuntaría a la máquina y no al acta, y rompería la trazabilidad
     * que exige una inspección de Sanidad (Art. III.3). El valor existe en el
     * enum `audit_entity_type` desde la migración 025; aquí se declara para que
     * el dominio pueda emitirlo y el visor ofrecer el filtro.
     */
    public const ENTITY_SANITARY_SPOILAGE_RECORD = 'SANITARY_SPOILAGE_RECORD';

    /**
     * Referencia del catálogo maestro comercial y de consumibles (Módulo 32).
     *
     * El producto tiene espacio de identificadores propio en `vending_products`:
     * auditarlo como `MACHINE` o `TICKET` apuntaría a otra entidad y rompería la
     * trazabilidad del catálogo (C3, Art. III.3). El valor existe en el enum
     * `audit_entity_type` desde la migración 028.
     */
    public const ENTITY_VENDING_PRODUCT = 'VENDING_PRODUCT';

    /**
     * Matriz de carriles y planograma por máquina (Módulo 32).
     *
     * El guardado, la clonación y la aplicación de plantilla se auditan contra el
     * planograma y no contra la máquina: el evento dice qué cambió en la matriz de
     * carriles (C3, Art. III.3). El valor existe en el enum `audit_entity_type`
     * desde la migración 028.
     */
    public const ENTITY_MACHINE_PLANOGRAM = 'MACHINE_PLANOGRAM';

    /**
     * Stock de producto por lote en la furgoneta del reponedor (Módulo 33).
     *
     * El ajuste manual referencia una fila de `restocker_van_product_stocks`, no
     * la máquina ni el usuario: auditarlo como `MACHINE` o `USER` apuntaría a
     * otra entidad y rompería la trazabilidad del saldo por lote (Art. III.3).
     * El valor existe en el enum `audit_entity_type` desde la migración 029.
     */
    public const ENTITY_RESTOCKER_VAN_STOCK = 'RESTOCKER_VAN_STOCK';

    /**
     * Orden de carga de producto (Módulo 33, migración 029).
     *
     * El enum `audit_entity_type` ya lo admite; el dominio lo declara para que la
     * auditoría de la orden (T-PLD-08) no diverja del esquema (Art. III.3).
     */
    public const ENTITY_PRODUCT_LOADING_ORDER = 'PRODUCT_LOADING_ORDER';

    /**
     * Agenda periódica de reposición (Módulo 37, Tabla 50).
     *
     * El versionado cierra e inserta filas con espacio de identificadores
     * propio; auditarlo como `MACHINE` apuntaría a la máquina y no a la versión
     * concreta (QA-2, Art. III.3). El valor existe en el enum desde la
     * migración 033.
     */
    public const ENTITY_MACHINE_RESTOCK_SCHEDULE = 'MACHINE_RESTOCK_SCHEDULE';

    /**
     * Excepción diaria de ruta (Módulo 37, Tabla 51).
     *
     * `SKIPPED`/`REASSIGNED` y sus revocaciones tienen identificador propio; el
     * visor debe poder reconstruir el ciclo sin confundirlo con la visita o la
     * agenda (C1, Art. III.3). El valor existe en el enum desde la migración 033.
     */
    public const ENTITY_RESTOCK_ROUTE_DAILY_OVERRIDE = 'RESTOCK_ROUTE_DAILY_OVERRIDE';

    /**
     * Volcado EVA-DTS `.dex` (Módulo 39, Tabla 52).
     *
     * El alta, la vinculación a una visita o recaudación y la anulación lógica
     * del volcado se auditan bajo este tipo propio; apuntar a `MACHINE` perdería
     * la trazabilidad del fichero concreto y su anulación (Art. III.3). El valor
     * existe en el enum desde la migración 035.
     */
    public const ENTITY_MACHINE_DEX_AUDIT = 'MACHINE_DEX_AUDIT';

    /**
     * Regla de desgaste por modelo y componente (Módulo 40, Tabla 55).
     *
     * La regla tiene espacio de identificadores propio en
     * `machine_wear_component_rules`: auditarla como `MACHINE` apuntaría a la
     * máquina y no a la regla que fija el límite de ciclos (Art. III.3). El
     * valor existe en el enum desde la migración 036.
     */
    public const ENTITY_WEAR_COMPONENT_RULE = 'WEAR_COMPONENT_RULE';

    /**
     * Lectura del contador de ciclos (Módulo 40, Tabla 56).
     *
     * El libro mayor de lecturas es append-only y su anulación lógica tiene
     * identidad propia; reutilizar `MACHINE` perdería la traza de qué lectura
     * concreta se capturó o se anuló (QA-2, Art. III.3).
     */
    public const ENTITY_MACHINE_USAGE_READING = 'MACHINE_USAGE_READING';

    /**
     * Estado vivo de desgaste por componente (Módulo 40, Tabla 57).
     *
     * El reseteo manual de Coordinación y el cierre de una orden modifican la
     * pareja máquina/regla, no la máquina entera: auditarlo como `MACHINE`
     * rompería la trazabilidad del componente (Art. III.3).
     */
    public const ENTITY_MACHINE_COMPONENT_WEAR = 'MACHINE_COMPONENT_WEAR';

    /**
     * Campaña de retirada sanitaria de lote (Módulo 41, Tabla 59).
     *
     * El alta, el cierre y la cancelación se auditan bajo este tipo propio; usar
     * `MACHINE` o `SANITARY_SPOILAGE_RECORD` perdería el expediente maestro que
     * agrupa todos los objetivos de la campaña (Art. III.3). El valor existe en
     * el enum desde la migración 038.
     */
    public const ENTITY_BATCH_RECALL_CAMPAIGN = 'BATCH_RECALL_CAMPAIGN';

    /**
     * Objetivo de la campaña en una máquina (Módulo 41, Tabla 60).
     *
     * La cuarentena, la retirada unificada y la liberación por falsa alarma se
     * auditan por objetivo: la máquina conserva su propia traza histórica y el
     * tipo apunta a la fila cuarentenada (Art. III.3, QA-1).
     */
    public const ENTITY_BATCH_RECALL_MACHINE_TARGET = 'BATCH_RECALL_MACHINE_TARGET';

    /**
     * Objetivo de la campaña en furgoneta u orden de carga (Módulo 41, Tabla 61).
     *
     * La retirada del saldo de la furgoneta y la depuración de una línea M33
     * tienen identidad propia; auditarlas contra `RESTOCKER_VAN_STOCK` o
     * `PRODUCT_LOADING_ORDER` rompería la trazabilidad del lote retirado
     * (Art. III.3, Q2, QA-3).
     */
    public const ENTITY_BATCH_RECALL_VAN_TARGET = 'BATCH_RECALL_VAN_TARGET';

    /**
     * Whitelist completa de tipos de entidad admitidos por el dominio.
     *
     * Debe coincidir exactamente con el enum `audit_log.entity_type` de la base
     * de datos: cualquier divergencia significa o bien un tipo que el motor
     * rechaza en silencio, o bien un valor del enum que el dominio prohibe.
     *
     * @var list<string>
     */
    public const ENTITY_TYPES = [
        self::ENTITY_TICKET,
        self::ENTITY_MACHINE,
        self::ENTITY_LOCATION,
        self::ENTITY_USER,
        self::ENTITY_PREVENTIVE_ORDER,
        self::ENTITY_SANITARY_CERTIFICATE,
        self::ENTITY_REFUND_REQUEST,
        self::ENTITY_UNCLAIMED_CASH_FINDING,
        self::ENTITY_NOTIFICATION_OUTBOX,
        self::ENTITY_NOTIFICATION_CHANNEL_SETTING,
        self::ENTITY_OPERATIONAL_ZONE,
        self::ENTITY_TECHNICIAN_ZONE,
        self::ENTITY_RESTOCKER_ZONE,
        self::ENTITY_TECHNICIAN_VAN_STOCK,
        self::ENTITY_VAN_RESTOCK_ORDER,
        self::ENTITY_MACHINE_RESTOCK_VISIT,
        self::ENTITY_MACHINE_CASH_COLLECTION,
        self::ENTITY_ROOT_CAUSE_TAXONOMY,
        self::ENTITY_WORKSHOP_REPAIR_ITEM,
        self::ENTITY_MACHINE_TROUBLESHOOTING_GUIDE,
        self::ENTITY_SANITARY_SPOILAGE_RECORD,
        self::ENTITY_VENDING_PRODUCT,
        self::ENTITY_MACHINE_PLANOGRAM,
        self::ENTITY_RESTOCKER_VAN_STOCK,
        self::ENTITY_PRODUCT_LOADING_ORDER,
        self::ENTITY_MACHINE_RESTOCK_SCHEDULE,
        self::ENTITY_RESTOCK_ROUTE_DAILY_OVERRIDE,
        self::ENTITY_MACHINE_DEX_AUDIT,
        self::ENTITY_WEAR_COMPONENT_RULE,
        self::ENTITY_MACHINE_USAGE_READING,
        self::ENTITY_MACHINE_COMPONENT_WEAR,
        self::ENTITY_BATCH_RECALL_CAMPAIGN,
        self::ENTITY_BATCH_RECALL_MACHINE_TARGET,
        self::ENTITY_BATCH_RECALL_VAN_TARGET,
    ];

    /**
     * Indica si un tipo de entidad está permitido por el dominio.
     *
     * @param string $entityType Tipo de entidad a comprobar.
     * @return bool
     */
    public static function isValidEntityType(string $entityType): bool
    {
        return in_array($entityType, self::ENTITY_TYPES, true);
    }

    private ?int $id;
    private string $entityType;
    private int $entityId;
    private string $action;
    private ?int $userId;
    private string $userRole;
    private string $userName;
    private ?array $previousState;
    private array $newState;
    private ?array $metadata;
    private string $createdAt;

    /**
     * @param int|null $id Identificador unívoco del registro en BD (null antes de persistir).
     * @param string $entityType Tipo de entidad ('TICKET', 'MACHINE', 'LOCATION', 'USER',
     *   'PREVENTIVE_ORDER', 'SANITARY_CERTIFICATE', 'REFUND_REQUEST', 'UNCLAIMED_CASH_FINDING').
     * @param int $entityId ID numérico de la entidad afectada.
     * @param string $action Acción ejecutada (ej. 'RESOLVE_INCIDENT', 'STATUS_CHANGE', 'ASSIGN_TECHNICIAN').
     * @param int|null $userId ID del usuario causante (null si es sistema o reporte anónimo).
     * @param string $userRole Rol del usuario ('COORDINATOR', 'TECHNICIAN', 'SYSTEM', 'PUBLIC').
     * @param string $userName Nombre del usuario o identificador de origen.
     * @param array|null $previousState Estado o valores previos.
     * @param array $newState Estado o valores nuevos resultantes.
     * @param array|null $metadata Metadatos contextuales adicionales.
     * @param string|null $createdAt Marca de tiempo de inserción (formato Y-m-d H:i:s).
     * @param bool $allowGlobalScopeEntityId Ámbito interno de `forGlobalExport()`; no
     *   debe usarse directamente, porque salta la guarda de entidad positiva.
     */
    public function __construct(
        ?int $id,
        string $entityType,
        int $entityId,
        string $action,
        ?int $userId,
        string $userRole,
        string $userName,
        ?array $previousState,
        array $newState,
        ?array $metadata = null,
        ?string $createdAt = null,
        bool $allowGlobalScopeEntityId = false
    ) {
        if (!self::isValidEntityType($entityType)) {
            throw new InvalidArgumentException("Tipo de entidad de auditoría inválido: {$entityType}");
        }

        $trimmedAction = trim($action);
        if ($trimmedAction === '') {
            throw new InvalidArgumentException('La acción de auditoría no puede estar vacía.');
        }

        if ($entityId <= 0) {
            if (!$allowGlobalScopeEntityId || $entityId !== self::GLOBAL_SCOPE_ENTITY_ID) {
                throw new InvalidArgumentException('El identificador de la entidad debe ser un entero positivo.');
            }
        } elseif ($allowGlobalScopeEntityId) {
            throw new InvalidArgumentException('El ámbito global solo admite el identificador cero.');
        }

        $this->id = $id;
        $this->entityType = $entityType;
        $this->entityId = $entityId;
        $this->action = $trimmedAction;
        $this->userId = $userId;
        $this->userRole = strtoupper(trim($userRole));
        $this->userName = trim($userName);
        $this->previousState = $previousState;
        $this->newState = $newState;
        $this->metadata = $metadata;
        // La marca del rastro se rinde **anclada** (con el desfase de la zona operativa), no como pared
        // desnuda: `audit_log.created_at` lleva zona horaria y el motor interpreta en la suya una marca
        // sin zona, de modo que el evento quedaba el huso entero en el futuro. La marca del rastro es la
        // que compara la consulta de «la sede ya respondió en la pausa vigente» —`a.created_at >=
        // i.paused_at`— y la que data el historial del expediente (Contrato del Reloj Operativo, §1).
        $this->createdAt = $createdAt
            ?? (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d\TH:i:sP');
    }

    /**
     * Evento global de exportación agregada (`QA-1`, Art. III.3).
     *
     * El hecho no pertenece a una entidad concreta —el CSV resume todo el
     * parque— y el contrato exige `entity_id = 0`. Esta fábrica es la única
     * puerta que admite ese valor: el constructor ordinario mantiene intacta la
     * guarda de identificador positivo para el resto de la auditoría.
     *
     * @param array<string, mixed>|null $previousState
     * @param array<string, mixed> $newState
     * @param array<string, mixed>|null $metadata
     */
    public static function forGlobalExport(
        string $entityType,
        string $action,
        ?int $userId,
        string $userRole,
        string $userName,
        ?array $previousState,
        array $newState,
        ?array $metadata = null,
        ?string $createdAt = null,
        ?int $id = null
    ): self {
        return new self(
            $id,
            $entityType,
            self::GLOBAL_SCOPE_ENTITY_ID,
            $action,
            $userId,
            $userRole,
            $userName,
            $previousState,
            $newState,
            $metadata,
            $createdAt,
            true
        );
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getEntityType(): string
    {
        return $this->entityType;
    }

    public function getEntityId(): int
    {
        return $this->entityId;
    }

    public function getAction(): string
    {
        return $this->action;
    }

    public function getUserId(): ?int
    {
        return $this->userId;
    }

    public function getUserRole(): string
    {
        return $this->userRole;
    }

    public function getUserName(): string
    {
        return $this->userName;
    }

    public function getPreviousState(): ?array
    {
        return $this->previousState;
    }

    public function getNewState(): array
    {
        return $this->newState;
    }

    public function getMetadata(): ?array
    {
        return $this->metadata;
    }

    public function getCreatedAt(): string
    {
        return $this->createdAt;
    }

    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'timestamp' => $this->createdAt,
            'entity_type' => $this->entityType,
            'entity_id' => $this->entityId,
            'action' => $this->action,
            'user' => [
                'id' => $this->userId,
                'role' => $this->userRole,
                'name' => $this->userName,
            ],
            'previous_state' => $this->previousState,
            'new_state' => $this->newState,
            'metadata' => $this->metadata,
        ];
    }

    public function jsonSerialize(): array
    {
        return $this->toArray();
    }
}
