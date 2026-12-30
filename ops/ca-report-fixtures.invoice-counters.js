"use strict";

function createInvoiceCounter(runner) {
  const stateByFinancialYear = new Map();

  async function reserve(fy) {
    let state = stateByFinancialYear.get(fy);
    if (!state) {
      const counter = await runner.query(
        "SELECT last_sequence, updated_at FROM invoice_fy_counters WHERE financial_year = ? FOR UPDATE",
        [fy],
      );
      const maximum = await runner.query(
        "SELECT COALESCE(MAX(sequence_number), 0) AS n FROM issued_invoices WHERE financial_year = ?",
        [fy],
      );
      state = {
        existed: Boolean(counter[0]),
        previousSequence: counter[0] ? Number(counter[0].last_sequence) : 0,
        previousUpdatedAt: counter[0]?.updated_at ? new Date(counter[0].updated_at).toISOString() : null,
        current: Math.max(counter[0] ? Number(counter[0].last_sequence) : 0, Number(maximum[0].n)),
      };
      stateByFinancialYear.set(fy, state);
    }
    state.current += 1;
    return state.current;
  }

  async function finalize(manifest) {
    for (const [fy, state] of stateByFinancialYear) {
      manifest.counters[fy] = {
        existed: state.existed,
        previousSequence: state.previousSequence,
        previousUpdatedAt: state.previousUpdatedAt,
        fixtureSequence: state.current,
      };
      await runner.query(
        "INSERT INTO invoice_fy_counters (financial_year, last_sequence, updated_at) " +
          "VALUES (?, ?, UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE " +
          "last_sequence = VALUES(last_sequence), updated_at = VALUES(updated_at)",
        [fy, state.current],
      );
    }
  }

  return { reserve, finalize };
}

module.exports = { createInvoiceCounter };
