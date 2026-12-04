<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use DateTimeZone;
use Exception;
use InvalidArgumentException;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\UserRole;

/**
 * UsageWearValidator
 *
 * Validador puro de entrada del mantenimiento preventivo por desgaste
 * (Módulo 40; RF-02.1, RF-03.2, RF-04.2, RF-05.2, RF-05.3, RF-07.2, RF-08,
 * Q2=A, QA-1, QA-2, Art. I.3, Art. II.2, Art. III.2, Art. V.1 y Art. V.4).
 *
 * Reglas que muerde, en el orden en que las aplica el servicio:
 *
 *   1. **Regla por modelo (422/409, RF-02.1).** `machine_model` se normaliza
 *      con la misma función que M28 y su clave va en minúsculas. Las cotas de
 *      ciclos, umbral, intervalo y repuesto se validan antes de construir la
 *      entidad; una pareja activa `(machine_model_key, component_code)`
 *      repetida devuelve `409 WEAR_RULE_ALREADY_EXISTS`.
 *   2. **Deriva temporal (422, RF-03.2, QA-2).** `captured_at` no puede superar
 *      `NOW() + 5 min`. El instante se compara por timestamp, no por el texto
 *      de la zona horaria, y se devuelve normalizado a UTC.
 *   3. **Motivos Art. V.1 (422).** `counter_reset_notes`, `void_reason`,
 *      `cancellation_reason`, `technician_notes` (diferimiento) y `reset_reason`
 *      exigen de 20 a 500 caracteres reales y al menos tres bloques
 *      alfanuméricos. El texto se recorta y colapsa espacios sin tocar acentos.
 *   4. **Retrocesos (422, Q2=A).** Sin lectura previa o con avance no hay
 *      choque. Un retroceso exige `is_counter_reset = TRUE` y un motivo real;
 *      un motivo de reseteo sin reseteo declarado es incoherente. El delta y la
 *      rama `RESET_FALLBACK` pertenecen a `UsageCycleDeltaCalculator`.
 *   5. **Perímetros y primacía sanitaria (403/409, RF-03.2, RF-08, QA-1).**
 *      Coordinación captura en cualquier máquina; el Técnico, en su perímetro;
 *      el Reponedor, solo en sus zonas y nunca con `QUARANTINE`,
 *      `SANITARY_QUARANTINE` o una incidencia `TEMPERATURE_COLD` abierta.
 *      Técnico y Coordinación conservan el acceso forense.
 *   6. **CSV sin fórmulas (RF-07.2, Art. III.2).** Las celdas que empiezan por
 *      `=`, `+`, `-`, `@`, tabulador o retorno de carro se prefijan con un
 *      apóstrofo, sin alterar el resto del contenido.
 *
 * No consulta ni escribe la base: recibe arrays y hechos ya leídos y devuelve
 * valores normalizados o la excepción con el código exacto del contrato. El
 * bloqueo `FOR UPDATE`, la existencia del repuesto y la pertenencia real a
 * zonas pertenecen al repositorio y al servicio de aplicación.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class UsageWearValidator
{
    /** Margen máximo de adelanto del reloj del cliente (QA-2). */
    public const MAX_FUTURE_DRIFT_SECONDS = 300;

    /** Cotas del rigor textual del Art. V.1. */
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;
    public const MIN_ALNUM_BLOCKS = 3;

    /** Campos que transportan un motivo real del Art. V.1. */
    public const REASON_FIELDS = [
        'counter_reset_notes',
        'void_reason',
        'cancellation_reason',
        'technician_notes',
        'reset_reason',
    ];

    /** Estatus sanitarios que bloquean la captura del Reponedor (QA-1). */
    public const BLOCKING_SANITARY_STATUSES = ['QUARANTINE', 'SANITARY_QUARANTINE'];

    /** Categoría persistida de la avería térmica que bloquea al Reponedor. */
    public const THERMAL_INCIDENT_CATEGORY = 'TEMPERATURE_COLD';

    /** Allowlist de roles normalizados con acceso a la captura manual (RF-03.2, Art. V.4). */
    private const MANUAL_READING_ROLES = ['COORDINATOR', 'TECHNICIAN', 'RESTOCKER'];

    /** Prefijos que Excel/LibreOffice interpretan como fórmula (Art. III.2). */
    public const CSV_FORMULA_PREFIXES = ['=', '+', '-', '@', "\t", "\r"];

    /** Cotas alineadas con `machine_wear_component_rules` y `machine_usage_readings`. */
    public const MAX_MODEL_LENGTH = 100;
    public const MAX_COMPONENT_NAME_LENGTH = 120;
    public const MAX_NOTES_LENGTH = 500;
    public const MAX_COUNTER_VALUE = 999999999;
    public const MAX_CYCLE_LIMIT = 999999999;
    public const MAX_INTERVAL_DAYS = 1825;

    /**
     * Normalización de modelo idéntica a M28: recorta y colapsa espacios.
     */
    public function normalizeMachineModel(string $rawModel): string
    {
        return MachineWearComponentRule::normalizeModelName($rawModel);
    }

    /**
     * Clave de emparejamiento idéntica a M28, en minúsculas.
     */
    public function normalizeMachineModelKey(string $rawModel): string
    {
        return MachineWearComponentRule::normalizeModelKey($rawModel);
    }

    /**
     * Valida y normaliza una regla antes de persistirla (RF-02.1).
     *
     * `$hasActiveDuplicate` lo aporta la consulta del repositorio: el validador
     * no conoce la base. La comprobación se hace con la clave y el componente
     * ya normalizados para que mayúsculas o espacios no burlen el índice único.
     *
     * @param array<string, mixed> $input
     * @param bool $hasActiveDuplicate Ya existe una regla activa de la pareja.
     *
     * @return array{
     *     machine_model: string,
     *     machine_model_key: string,
     *     component_code: string,
     *     component_name: string,
     *     cycle_limit: int,
     *     warning_threshold_pct: int,
     *     max_interval_days: int|null,
     *     spare_part_id: int|null,
     *     notes: string|null
     * }
     *
     * @throws UsageWearValidationException `422 INVALID_WEAR_RULE`
     * @throws UsageWearConflictException `409 WEAR_RULE_ALREADY_EXISTS`
     */
    public function validateRule(array $input, bool $hasActiveDuplicate = false): array
    {
        $machineModel = $this->normalizeMachineModel(
            $this->requiredString($input['machine_model'] ?? null, 'machine_model')
        );
        if ($machineModel === '' || mb_strlen($machineModel, 'UTF-8') > self::MAX_MODEL_LENGTH) {
            throw UsageWearValidationException::invalidRule(
                sprintf('machine_model debe tener entre 1 y %d caracteres.', self::MAX_MODEL_LENGTH),
                'machine_model'
            );
        }

        $componentCode = strtoupper(trim(
            $this->requiredString($input['component_code'] ?? null, 'component_code')
        ));
        if (preg_match(MachineWearComponentRule::COMPONENT_CODE_PATTERN, $componentCode) !== 1) {
            throw UsageWearValidationException::invalidRule(
                'component_code debe cumplir ^[A-Z0-9_]{3,40}$.',
                'component_code',
                ['component_code' => $componentCode]
            );
        }

        $componentName = trim($this->requiredString($input['component_name'] ?? null, 'component_name'));
        if ($componentName === '' || mb_strlen($componentName, 'UTF-8') > self::MAX_COMPONENT_NAME_LENGTH) {
            throw UsageWearValidationException::invalidRule(
                sprintf('component_name debe tener entre 1 y %d caracteres.', self::MAX_COMPONENT_NAME_LENGTH),
                'component_name'
            );
        }

        $cycleLimit = $this->integerValue($input['cycle_limit'] ?? null, 'cycle_limit');
        if ($cycleLimit < MachineWearComponentRule::MIN_CYCLE_LIMIT || $cycleLimit > self::MAX_CYCLE_LIMIT) {
            throw UsageWearValidationException::invalidRule(
                sprintf(
                    'cycle_limit debe estar entre %d y %d.',
                    MachineWearComponentRule::MIN_CYCLE_LIMIT,
                    self::MAX_CYCLE_LIMIT
                ),
                'cycle_limit',
                ['cycle_limit' => $cycleLimit]
            );
        }

        $warningThreshold = array_key_exists('warning_threshold_pct', $input) && $input['warning_threshold_pct'] !== null
            ? $this->integerValue($input['warning_threshold_pct'], 'warning_threshold_pct')
            : MachineWearComponentRule::DEFAULT_WARNING_THRESHOLD_PCT;
        if ($warningThreshold < MachineWearComponentRule::MIN_WARNING_THRESHOLD_PCT
            || $warningThreshold > MachineWearComponentRule::MAX_WARNING_THRESHOLD_PCT) {
            throw UsageWearValidationException::invalidRule(
                sprintf(
                    'warning_threshold_pct debe estar entre %d y %d.',
                    MachineWearComponentRule::MIN_WARNING_THRESHOLD_PCT,
                    MachineWearComponentRule::MAX_WARNING_THRESHOLD_PCT
                ),
                'warning_threshold_pct',
                ['warning_threshold_pct' => $warningThreshold]
            );
        }

        $maxIntervalDays = $this->nullableIntegerValue($input['max_interval_days'] ?? null, 'max_interval_days');
        if ($maxIntervalDays !== null
            && ($maxIntervalDays < MachineWearComponentRule::MIN_MAX_INTERVAL_DAYS
                || $maxIntervalDays > self::MAX_INTERVAL_DAYS)) {
            throw UsageWearValidationException::invalidRule(
                sprintf(
                    'max_interval_days debe ser NULL o estar entre %d y %d.',
                    MachineWearComponentRule::MIN_MAX_INTERVAL_DAYS,
                    self::MAX_INTERVAL_DAYS
                ),
                'max_interval_days',
                ['max_interval_days' => $maxIntervalDays]
            );
        }

        $sparePartId = $this->nullableIntegerValue($input['spare_part_id'] ?? null, 'spare_part_id');
        if ($sparePartId !== null && $sparePartId <= 0) {
            throw UsageWearValidationException::invalidRule(
                'spare_part_id debe ser un identificador positivo o NULL.',
                'spare_part_id',
                ['spare_part_id' => $sparePartId]
            );
        }

        $notes = $this->nullableString($input['notes'] ?? null, 'notes');
        $notes = $notes === null ? null : trim($notes);
        if ($notes === '') {
            $notes = null;
        }
        if ($notes !== null && mb_strlen($notes, 'UTF-8') > self::MAX_NOTES_LENGTH) {
            throw UsageWearValidationException::invalidRule(
                sprintf('notes no puede superar los %d caracteres.', self::MAX_NOTES_LENGTH),
                'notes'
            );
        }

        $machineModelKey = $this->normalizeMachineModelKey($machineModel);
        if ($hasActiveDuplicate) {
            throw UsageWearConflictException::duplicateRule($machineModelKey, $componentCode);
        }

        try {
            $rule = new MachineWearComponentRule(
                null,
                $machineModel,
                $componentCode,
                $componentName,
                $cycleLimit,
                $warningThreshold,
                $maxIntervalDays,
                $sparePartId,
                $notes
            );
        } catch (InvalidArgumentException $exception) {
            throw UsageWearValidationException::invalidRule($exception->getMessage());
        }

        return [
            'machine_model' => $rule->getMachineModel(),
            'machine_model_key' => $rule->getMachineModelKey(),
            'component_code' => $rule->getComponentCode(),
            'component_name' => $rule->getComponentName(),
            'cycle_limit' => $rule->getCycleLimit(),
            'warning_threshold_pct' => $rule->getWarningThresholdPct(),
            'max_interval_days' => $rule->getMaxIntervalDays(),
            'spare_part_id' => $rule->getSparePartId(),
            'notes' => $rule->getNotes(),
        ];
    }

    /**
     * Deriva temporal de una captura manual (RF-03.2, QA-2).
     *
     * @param DateTimeImmutable|null $now Reloj inyectable para pruebas; por
     *                                    defecto, el instante actual.
     *
     * @return string Instante normalizado a UTC (`Y-m-d H:i:sP`).
     *
     * @throws UsageWearValidationException `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`
     *         o `422 INVALID_USAGE_READING` si la fecha no es interpretable.
     */
    public function assertCapturedAtAllowed(string $capturedAt, ?DateTimeImmutable $now = null): string
    {
        $raw = trim($capturedAt);
        if ($raw === '') {
            throw UsageWearValidationException::invalidReading(
                'captured_at es obligatorio.',
                'captured_at'
            );
        }

        try {
            $captured = new DateTimeImmutable($raw);
        } catch (Exception $exception) {
            throw UsageWearValidationException::invalidReading(
                sprintf('captured_at no es una fecha interpretable: %s.', $exception->getMessage()),
                'captured_at',
                ['captured_at' => $raw]
            );
        }

        $utc = new DateTimeZone('UTC');
        $reference = ($now ?? new DateTimeImmutable('now'))->setTimezone($utc);
        $normalized = $captured->setTimezone($utc);

        if ($normalized->getTimestamp() > $reference->getTimestamp() + self::MAX_FUTURE_DRIFT_SECONDS) {
            throw UsageWearValidationException::futureCapturedAt($raw);
        }

        return $normalized->format('Y-m-d H:i:sP');
    }

    /**
     * Valida un motivo real del Art. V.1.
     *
     * @param string $field Uno de `REASON_FIELDS`.
     *
     * @return string Motivo recortado y con espacios colapsados.
     *
     * @throws UsageWearValidationException `422 INVALID_REASON`
     */
    public function validateReason(string $field, ?string $reason): string
    {
        $cleanField = trim($field);
        if (!in_array($cleanField, self::REASON_FIELDS, true)) {
            throw UsageWearValidationException::invalidReading(
                sprintf('El campo «%s» no es un motivo válido del Art. V.1.', $field),
                'field',
                ['field' => $field]
            );
        }

        $clean = $this->normalizeText((string)$reason);
        $length = mb_strlen($clean, 'UTF-8');

        if ($length < self::MIN_REASON_LENGTH || $length > self::MAX_REASON_LENGTH) {
            throw $this->reasonFailure($cleanField);
        }

        preg_match_all('/[\p{L}\p{N}]+/u', $clean, $blocks);
        if (count($blocks[0]) < self::MIN_ALNUM_BLOCKS) {
            throw $this->reasonFailure($cleanField);
        }

        return $clean;
    }

    /**
     * Coherencia de retroceso y motivo de reseteo (RF-03.2, Q2=A).
     *
     * No calcula el delta: solo decide si el retroceso está autorizado y
     * devuelve el motivo normalizado que el servicio persistirá.
     *
     * @return string|null Motivo normalizado, o `null` si no hay reseteo.
     *
     * @throws UsageWearValidationException `422 COUNTER_REGRESSION_REQUIRES_RESET`,
     *         `422 COUNTER_RESET_NOTES_REQUIRED` o `422 INVALID_USAGE_READING`.
     */
    public function validateCounterReset(
        ?int $previousCounter,
        int $counterValue,
        bool $isCounterReset,
        ?string $counterResetNotes
    ): ?string {
        if ($previousCounter !== null
            && ($previousCounter < 0 || $previousCounter > self::MAX_COUNTER_VALUE)) {
            throw UsageWearValidationException::invalidReading(
                sprintf('previous_counter debe estar entre 0 y %d.', self::MAX_COUNTER_VALUE),
                'previous_counter',
                ['previous_counter' => $previousCounter]
            );
        }

        if ($counterValue < 0 || $counterValue > self::MAX_COUNTER_VALUE) {
            throw UsageWearValidationException::invalidReading(
                sprintf('counter_value debe estar entre 0 y %d.', self::MAX_COUNTER_VALUE),
                'counter_value',
                ['counter_value' => $counterValue]
            );
        }

        if (!$isCounterReset) {
            if ($previousCounter !== null && $counterValue < $previousCounter) {
                throw UsageWearValidationException::counterRegressionRequiresReset(
                    $previousCounter,
                    $counterValue
                );
            }

            if ($counterResetNotes !== null && trim($counterResetNotes) !== '') {
                throw UsageWearValidationException::invalidReading(
                    'counter_reset_notes solo acompaña a una lectura con is_counter_reset = TRUE.',
                    'counter_reset_notes'
                );
            }

            return null;
        }

        return $this->validateReason('counter_reset_notes', $counterResetNotes);
    }

    /**
     * Autoriza una captura manual según rol, perímetro y estado sanitario.
     *
     * @return string Fuente canónica de la lectura (`MANUAL_*`).
     *
     * @throws UsageWearForbiddenException `403 MACHINE_OUTSIDE_*` / rol no válido.
     * @throws UsageWearConflictException `409 SANITARY_USAGE_READING_BLOCKED`.
     * @throws UsageWearValidationException `422 INVALID_USAGE_READING`.
     */
    public function authorizeManualReading(
        string $role,
        bool $coversTerritory,
        int $machineId,
        string $sanitaryStatus = 'OPERATIONAL',
        bool $hasOpenThermalIncident = false
    ): string {
        if ($machineId <= 0) {
            throw UsageWearValidationException::invalidReading(
                'La lectura manual exige una máquina identificada.',
                'machine_id',
                ['machine_id' => $machineId]
            );
        }

        $normalizedRole = strtoupper(trim($role));
        if (!in_array($normalizedRole, self::MANUAL_READING_ROLES, true)) {
            throw new UsageWearForbiddenException(
                sprintf('El rol «%s» no puede registrar lecturas de desgaste.', $role),
                UsageWearForbiddenException::WEAR_ACCESS_FORBIDDEN,
                ['role' => $role],
                'role'
            );
        }

        $userRole = UserRole::from($normalizedRole);

        if ($userRole === UserRole::COORDINATOR) {
            return 'MANUAL_COORDINATOR';
        }

        if (!$coversTerritory) {
            throw $userRole === UserRole::RESTOCKER
                ? UsageWearForbiddenException::machineOutsideRestockerZones($machineId)
                : UsageWearForbiddenException::machineOutsideTechnicianScope($machineId, 0);
        }

        if ($userRole === UserRole::TECHNICIAN) {
            return 'MANUAL_TECHNICIAN';
        }

        $sanitary = strtoupper(trim($sanitaryStatus));
        if (in_array($sanitary, self::BLOCKING_SANITARY_STATUSES, true) || $hasOpenThermalIncident) {
            $reason = $hasOpenThermalIncident
                ? sprintf('avería %s abierta', self::THERMAL_INCIDENT_CATEGORY)
                : sprintf('estado sanitario %s', $sanitary);
            throw UsageWearConflictException::sanitaryReadingBlocked($machineId, $reason);
        }

        return 'MANUAL_RESTOCKER';
    }

    /**
     * Guarda de rol para el gobierno del desgaste (RF-02, RF-05, RF-07).
     *
     * @return string Rol normalizado.
     *
     * @throws UsageWearForbiddenException `403 COORDINATOR_ROLE_REQUIRED`
     */
    public function assertCoordinator(string $role): string
    {
        $normalized = strtoupper(trim($role));
        if ($normalized !== UserRole::COORDINATOR->value) {
            throw UsageWearForbiddenException::coordinatorRequired($role);
        }

        return $normalized;
    }

    /**
     * Neutraliza la inyección de fórmulas en una celda CSV (RF-07.2).
     */
    public function sanitizeCsvCell(?string $value): string
    {
        $cell = (string)$value;
        if ($cell === '') {
            return '';
        }

        foreach (self::CSV_FORMULA_PREFIXES as $prefix) {
            if (str_starts_with($cell, $prefix)) {
                return "'" . $cell;
            }
        }

        return $cell;
    }

    /**
     * Texto obligatorio del transporte; un tipo ajeno es un 422 de regla.
     */
    private function requiredString(mixed $value, string $field): string
    {
        if (!is_string($value)) {
            throw UsageWearValidationException::invalidRule(
                sprintf('El campo %s debe ser texto.', $field),
                $field
            );
        }

        return $value;
    }

    /**
     * Texto opcional del transporte; `null` se conserva.
     */
    private function nullableString(mixed $value, string $field): ?string
    {
        if ($value === null) {
            return null;
        }

        return $this->requiredString($value, $field);
    }

    /**
     * Entero obligatorio, aceptando el número JSON y su representación decimal.
     */
    private function integerValue(mixed $value, string $field): int
    {
        if (is_int($value)) {
            return $value;
        }

        if (is_float($value) && is_finite($value) && floor($value) === $value) {
            return (int)$value;
        }

        if (is_string($value) && preg_match('/^-?\d+$/', trim($value)) === 1) {
            return (int)trim($value);
        }

        throw UsageWearValidationException::invalidRule(
            sprintf('El campo %s debe ser un entero.', $field),
            $field
        );
    }

    /**
     * Entero opcional del transporte; ausencia y `null` significan NULL.
     */
    private function nullableIntegerValue(mixed $value, string $field): ?int
    {
        if ($value === null) {
            return null;
        }

        return $this->integerValue($value, $field);
    }

    /**
     * Código canónico del motivo rechazado: la spec distingue los dos campos
     * con contrato HTTP propio (RF-03.2.2 y RF-03.2.4) del resto de motivos
     * Art. V.1, que conservan `INVALID_REASON`.
     */
    private function reasonFailure(string $field): UsageWearValidationException
    {
        return match ($field) {
            'counter_reset_notes' => UsageWearValidationException::counterResetNotesRequired(),
            'void_reason' => UsageWearValidationException::voidReasonRequired(),
            default => UsageWearValidationException::reasonRequired(
                $field,
                self::MIN_REASON_LENGTH,
                self::MAX_REASON_LENGTH
            ),
        };
    }

    /**
     * Recorta extremos y colapsa espacios repetidos sin tocar acentos.
     */
    private function normalizeText(string $value): string
    {
        $trimmed = trim($value);
        $collapsed = preg_replace('/\s+/u', ' ', $trimmed);

        return $collapsed ?? $trimmed;
    }
}
