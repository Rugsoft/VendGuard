<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\BatchRecallCampaign;

/**
 * BatchRecallNotificationEnqueuerInterface
 *
 * Puerto estrecho de encolado de la activación de una retirada sanitaria
 * (Módulo 41, D5, QA-7, Art. II y Art. V.4).
 *
 * El servicio de campañas decide **a quién** hay que avisar y con qué datos
 * neutros; la implementación de infraestructura decide **cómo** se construye la
 * fila de `notification_outbox` (prioridad `CRITICAL_SANITARY`, deduplicación,
 * renderizado y canales). Así la unidad de aplicación no depende del centro de
 * notificaciones completo y la prueba unitaria puede observar los destinatarios
 * sin abrir PostgreSQL.
 *
 * El aviso a la sede solo viaja para sedes con al menos una máquina recién
 * inmovilizada por el recall (`quarantine_applied_by_recall = TRUE`); la
 * implementación debe sanitizarlo antes de renderizar (Art. V.4).
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface BatchRecallNotificationEnqueuerInterface
{
    /**
     * Encola la alerta interna y los avisos sanitizados a sedes.
     *
     * @param list<array{id:int, name:string, email:string, telegram_chat_id:string|null}> $restockers
     * @param list<array{
     *     location_id:int,
     *     location_name:string,
     *     address:string,
     *     email:string,
     *     machine_codes:list<string>
     * }> $sites
     * @param array<string, mixed> $payload Datos internos neutros de la campaña.
     *
     * @return int Filas efectivamente encoladas (las deduplicadas no cuentan).
     */
    public function enqueueBatchRecallActivated(
        BatchRecallCampaign $campaign,
        array $restockers,
        array $sites,
        array $payload
    ): int;
}
