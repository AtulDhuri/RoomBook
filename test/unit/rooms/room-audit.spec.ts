import "reflect-metadata";

import {
  AUDIT_ACTIONS,
  isAuditActionValue,
  sanitizeAuditMetadata,
  toAuditEventView,
} from "../../../src/audit/audit.service";
import {
  AuditEvent,
  AuditOutcome,
} from "../../../src/audit/audit-event.entity";

const ROOM_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e010";

describe("Room audit allowlists", () => {
  it("allows only the four Room actions", () => {
    for (const action of [
      "room_created",
      "room_updated",
      "room_deactivated",
      "room_reactivated",
    ]) {
      expect(isAuditActionValue(action)).toBe(true);
    }

    expect(AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        "room_created",
        "room_updated",
        "room_deactivated",
        "room_reactivated",
      ]),
    );
    expect(isAuditActionValue("room_deleted")).toBe(false);
  });

  it("keeps only roomId and safe changed field names", () => {
    expect(
      sanitizeAuditMetadata({
        roomId: ROOM_ID,
        changedFields: [
          "roomNumber",
          "roomType",
          "capacity",
          "baseNightlyRate",
          "status",
          "notAField",
        ],
        baseNightlyRate: "1250.50",
        roomNumber: "A-101",
        password: "must-not-be-kept",
      }),
    ).toEqual({
      roomId: ROOM_ID,
      changedFields: [
        "roomNumber",
        "roomType",
        "capacity",
        "baseNightlyRate",
        "status",
      ],
    });
  });

  it("rebuilds a stored Room audit event without rate values", () => {
    const event = Object.assign(new AuditEvent(), {
      id: "7",
      occurredAt: new Date("2026-01-02T03:04:05.006Z"),
      actorStaffAccountId: "admin-id",
      actorLoginIdentifier: null,
      sourceIp: "127.0.0.1",
      action: "room_updated",
      outcome: AuditOutcome.Success,
      metadata: {
        roomId: ROOM_ID,
        changedFields: ["baseNightlyRate"],
        baseNightlyRate: "9999.99",
        secret: "must-not-leak",
      },
    });

    const view = toAuditEventView(event);
    expect(view.metadata).toEqual({
      roomId: ROOM_ID,
      changedFields: ["baseNightlyRate"],
    });
    expect(JSON.stringify(view)).not.toContain("9999.99");
    expect(JSON.stringify(view)).not.toContain("must-not-leak");
  });
});