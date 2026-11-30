<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

/**
 * SavepointTransactionManagerInterface
 *
 * Puerto opcional para las unidades de trabajo que necesitan aislar una
 * escritura que puede colisionar por clave única (`23505`) sin abortar la
 * transacción completa. PostgreSQL invalida el resto de la transacción tras
 * cualquier error; el savepoint permite deshacer solo el intento fallido y
 * reintentar con otro código o resolver la idempotencia.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface SavepointTransactionManagerInterface
{
    /**
     * Ejecuta la operación dentro de un savepoint y la propaga si falla.
     *
     * Si no hay una transacción abierta, la operación se ejecuta sin savepoint:
     * el gestor no debe inventar una unidad de trabajo que nadie pidió.
     *
     * @template T
     * @param callable():T $operation
     * @return T
     */
    public function runInSavepoint(callable $operation): mixed;
}
