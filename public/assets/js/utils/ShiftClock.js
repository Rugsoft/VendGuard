/**
 * VendGuard - Shared live shift clock (ShiftClock.js)
 *
 * Keeps the daily shift counter moving between API responses:
 * ON_SHIFT advances effective (and gross) time, MEAL_BREAK freezes effective
 * time and advances meal time, and OFF_SHIFT stays frozen. The timer wakes at
 * the next visible minute change instead of polling every second.
 *
 * Vanilla ES module, no dependencies.
 */

/**
 * Formats seconds as HHh MMm (e.g. 1800 -> '00h 30m').
 *
 * @param {number|string} seconds
 * @returns {string}
 */
export function formatShiftClockDuration(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
}

/**
 * Seconds elapsed since the last shift response while a shift is open.
 *
 * @param {string} shiftStatus
 * @param {number|string} anchorAt
 * @param {number|string} now
 * @returns {number}
 */
export function computeShiftElapsedSeconds(shiftStatus, anchorAt, now) {
  if (shiftStatus !== 'ON_SHIFT' && shiftStatus !== 'MEAL_BREAK') {
    return 0;
  }

  const anchor = Number(anchorAt);
  const reference = Number(now);
  if (!Number.isFinite(anchor) || !Number.isFinite(reference) || anchor <= 0) {
    return 0;
  }

  return Math.max(0, Math.floor((reference - anchor) / 1000));
}

/**
 * Builds the live daily summary for a given instant.
 *
 * @param {object} params
 * @param {object|null} params.todaySummary
 * @param {string} params.shiftStatus
 * @param {number|string} params.anchorAt
 * @param {number|string} params.now
 * @returns {object}
 */
export function computeLiveTodaySummary({ todaySummary, shiftStatus, anchorAt, now }) {
  const base = todaySummary && typeof todaySummary === 'object' ? todaySummary : null;
  if (!base) {
    return {
      gross_formatted: '00h 00m',
      meal_break_formatted: '00h 00m',
      effective_formatted: '00h 00m'
    };
  }

  const grossSeconds = Number(base.gross_seconds);
  const mealSeconds = Number(base.meal_break_seconds);
  const effectiveSeconds = Number(base.effective_seconds);
  const hasSeconds = Number.isFinite(grossSeconds)
    && Number.isFinite(mealSeconds)
    && Number.isFinite(effectiveSeconds);

  if (!hasSeconds) {
    return {
      ...base,
      effective_formatted: base.effective_formatted || '00h 00m',
      meal_break_formatted: base.meal_break_formatted || '00h 00m'
    };
  }

  const delta = computeShiftElapsedSeconds(shiftStatus, anchorAt, now);
  const isMealBreak = shiftStatus === 'MEAL_BREAK';
  const isOnShift = shiftStatus === 'ON_SHIFT';
  const gross = Math.max(0, grossSeconds) + (isOnShift || isMealBreak ? delta : 0);
  const meal = Math.max(0, mealSeconds) + (isMealBreak ? delta : 0);
  const effective = Math.max(0, effectiveSeconds) + (isOnShift ? delta : 0);

  return {
    ...base,
    gross_seconds: gross,
    gross_formatted: formatShiftClockDuration(gross),
    meal_break_seconds: meal,
    meal_break_formatted: formatShiftClockDuration(meal),
    effective_seconds: effective,
    effective_formatted: formatShiftClockDuration(effective)
  };
}

/**
 * Milliseconds until the visible minute of the active counter changes.
 * Returns null when no shift is open or there are no base seconds.
 *
 * @param {object} params
 * @param {string} params.shiftStatus
 * @param {object|null} params.todaySummary
 * @param {number|string} params.anchorAt
 * @param {number|string} params.now
 * @returns {number|null}
 */
export function computeMsUntilShiftMinuteChange({ shiftStatus, todaySummary, anchorAt, now }) {
  if (shiftStatus !== 'ON_SHIFT' && shiftStatus !== 'MEAL_BREAK') {
    return null;
  }

  const base = todaySummary;
  if (!base || typeof base !== 'object') {
    return null;
  }

  const anchor = Number(anchorAt);
  const reference = Number(now);
  if (!Number.isFinite(anchor) || !Number.isFinite(reference) || anchor <= 0) {
    return null;
  }

  const activeBase = Number(
    shiftStatus === 'ON_SHIFT' ? base.effective_seconds : base.meal_break_seconds
  );
  if (!Number.isFinite(activeBase)) {
    return null;
  }

  const safeBase = Math.max(0, activeBase);
  const elapsedMs = Math.max(0, reference - anchor);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const nextMinuteSeconds = (Math.floor((safeBase + elapsedSeconds) / 60) + 1) * 60;
  const targetElapsedMs = (nextMinuteSeconds - safeBase) * 1000;

  return Math.max(100, targetElapsedMs - elapsedMs);
}

/**
 * Vue 3 Options API methods for the shared live shift clock.
 * Views must declare `shiftClockAnchorAt` and `shiftClockNow` in data().
 */
export const shiftClockMethods = {
  /** Anchors the local clock at a received shift response timestamp. */
  anchorShiftClock(now = Date.now()) {
    const receivedAt = Number(now);
    if (!Number.isFinite(receivedAt)) {
      return;
    }

    this.shiftClockAnchorAt = receivedAt;
    this.shiftClockNow = receivedAt;
  },

  /** Calculates the live summary for a given instant (used by the clock and tests). */
  buildLiveTodaySummary(now = this.shiftClockNow) {
    return computeLiveTodaySummary({
      todaySummary: this.todaySummary,
      shiftStatus: this.shiftStatus,
      anchorAt: this.shiftClockAnchorAt,
      now
    });
  },

  /** Seconds elapsed since the last response while the shift is open. */
  liveShiftElapsedSeconds(now = this.shiftClockNow) {
    return computeShiftElapsedSeconds(this.shiftStatus, this.shiftClockAnchorAt, now);
  },

  /** Milliseconds until the next visible minute change, or null if inactive. */
  msUntilShiftMinuteChange(now = Date.now()) {
    return computeMsUntilShiftMinuteChange({
      shiftStatus: this.shiftStatus,
      todaySummary: this.todaySummary,
      anchorAt: this.shiftClockAnchorAt,
      now
    });
  },

  /** Schedules the next counter refresh exactly when the displayed minute changes. */
  scheduleNextShiftClockTick() {
    if (typeof setTimeout !== 'function') {
      return;
    }

    const delay = this.msUntilShiftMinuteChange(Date.now());
    if (delay === null) {
      return;
    }

    const timer = setTimeout(() => {
      this._shiftClock = null;
      const nextNow = Date.now();
      const previous = this.buildLiveTodaySummary(this.shiftClockNow || nextNow);
      const current = this.buildLiveTodaySummary(nextNow);
      if (
        previous.effective_formatted !== current.effective_formatted
        || previous.meal_break_formatted !== current.meal_break_formatted
      ) {
        this.tickShiftClock(nextNow);
      }
      this.scheduleNextShiftClockTick();
    }, delay);
    if (timer && typeof timer.unref === 'function') {
      timer.unref();
    }
    this._shiftClock = timer;
  },

  /** Starts the lightweight clock that refreshes the counter on minute changes. */
  startShiftClock() {
    this.stopShiftClock();
    this.scheduleNextShiftClockTick();
  },

  /** Releases the counter timer when the view unmounts or logs out. */
  stopShiftClock() {
    if (this._shiftClock && typeof clearTimeout === 'function') {
      clearTimeout(this._shiftClock);
    }
    this._shiftClock = null;
  },

  /** Updates the local reference instant of the counter. */
  tickShiftClock(now = Date.now()) {
    const numericNow = Number(now);
    if (Number.isFinite(numericNow)) {
      this.shiftClockNow = numericNow;
    }
  }
};

export default shiftClockMethods;
