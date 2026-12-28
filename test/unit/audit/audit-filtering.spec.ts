import "reflect-metadata";

import { RequestMethod } from "@nestjs/common";
import {
  METHOD_METADATA,
  PATH_METADATA,
} from "@nestjs/common/constants";

import { AppModule } from "../../../src/app.module";
import { AuditModule } from "../../../src/audit/audit.module";
import {
  AUDIT_BASE_PATH,
  AuditController,
} from "../../../src/audit/audit.controller";
import {
  AuditEventFilterDto,
  AuditFilterFieldIssue,
  AuditFilterValidationError,
  parseAuditEventFilterQuery,
} from "../../../src/audit/audit-filter.dto";
import { AuditEvent, AuditOutcome } from "../../../src/audit/audit-event.entity";
import {
  AuditAction,
  AuditEventFilter,
  AuditService,
} from "../../../src/audit/audit.service";
import { AuthModule } from "../../../src/auth/auth.module";
import {
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
} from "../../../src/auth/permissions";
import { StaffModule } from "../../../src/staff/staff.module";
import { StaffRole } from "../../../src/staff/staff-account.entity";

function filterIssues(query: unknown): readonly AuditFilterFieldIssue[] {
  try {
    parseAuditEventFilterQuery(query);
  } catch (error) {
    expect(error).toBeInstanceOf(AuditFilterValidationError);
    const validation = error as AuditFilterValidationError;
    expect(validation.getStatus()).toBe(400);
    return validation.issues;
  }

  throw new Error("Expected the audit filter to be rejected.");
}

interface QueryCall {
  readonly expression: string;
  readonly parameters?: Record<string, unknown>;
}

function serviceWithEvents(events: AuditEvent[]): {
  service: AuditService;
  calls: QueryCall[];
  orderBy: jest.Mock;
  addOrderBy: jest.Mock;
} {
  const calls: QueryCall[] = [];
  const builder = {} as {
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    addOrderBy: jest.Mock;
    getMany: jest.Mock;
  };

  builder.andWhere = jest.fn(
    (expression: string, parameters?: Record<string, unknown>) => {
      calls.push({ expression, parameters });
      return builder;
    },
  );
  builder.orderBy = jest.fn(() => builder);
  builder.addOrderBy = jest.fn(() => builder);
  builder.getMany = jest.fn().mockResolvedValue(events);

  const repository = {
    createQueryBuilder: jest.fn(() => builder),
  };

  return {
    service: new AuditService(repository as never),
    calls,
    orderBy: builder.orderBy,
    addOrderBy: builder.addOrderBy,
  };
}

describe("audit filter validation", () => {
  it("accepts allowlisted filters and canonicalizes UTC day bounds", () => {
    const dto = AuditEventFilterDto.fromQuery({
      from: "2026-01-02",
      to: "2026-01-03",
      actor: "  admin@example.test  ",
      action: "login",
      outcome: "failure",
    });

    expect(dto.toFilter()).toEqual({
      from: new Date(Date.UTC(2026, 0, 2, 0, 0, 0, 0)),
      to: new Date(Date.UTC(2026, 0, 3, 23, 59, 59, 999)),
      actor: "admin@example.test",
      action: "login",
      outcome: "failure",
    });
  });

  it("treats blank optional fields as omitted", () => {
    expect(
      parseAuditEventFilterQuery({
        from: "",
        to: "   ",
        actor: "",
        action: "",
        outcome: "",
      }),
    ).toEqual({});
  });

  it("rejects unknown fields, non-scalars, and non-allowlisted values", () => {
    expect(filterIssues({ unexpected: "value" })).toEqual(
      expect.arrayContaining([
        { field: "query", rule: "unknown_filter" },
      ]),
    );
    expect(filterIssues({ actor: ["one", "two"] })).toEqual(
      expect.arrayContaining([{ field: "actor", rule: "type" }]),
    );
    expect(filterIssues({ action: "login_success" })).toEqual(
      expect.arrayContaining([{ field: "action", rule: "allowlist" }]),
    );
    expect(filterIssues({ outcome: "SUCCESS" })).toEqual(
      expect.arrayContaining([
        { field: "outcome", rule: "allowlist" },
      ]),
    );
  });

  it("rejects impossible dates, reversed ranges, and control characters", () => {
    expect(filterIssues({ from: "2026-02-30" })).toEqual(
      expect.arrayContaining([
        { field: "from", rule: "calendar_date" },
      ]),
    );
    expect(
      filterIssues({ from: "2026-03-02", to: "2026-03-01" }),
    ).toEqual(
      expect.arrayContaining([{ field: "to", rule: "range_order" }]),
    );
    expect(filterIssues({ actor: "bad\u0000actor" })).toEqual(
      expect.arrayContaining([
        { field: "actor", rule: "control_character" },
      ]),
    );
  });
});

describe("audit query construction", () => {
  it("binds every supplied criterion and combines all filters with AND", async () => {
    const { service, calls, orderBy, addOrderBy } =
      serviceWithEvents([]);
    const from = new Date("2026-01-01T00:00:00.000Z");
    const to = new Date("2026-01-31T23:59:59.999Z");
    const actor = "admin' OR '1'='1";
    const filter: AuditEventFilter = {
      from,
      to,
      actor,
      action: AuditAction.Login,
      outcome: AuditOutcome.Failure,
    };

    await expect(service.query(filter)).resolves.toEqual([]);

    expect(calls).toHaveLength(5);
    expect(calls.map((call) => call.expression)).toEqual([
      "auditEvent.occurredAt >= :occurredFrom",
      "auditEvent.occurredAt <= :occurredTo",
      "(auditEvent.actorStaffAccountId = :actor OR auditEvent.actorLoginIdentifier = :actor)",
      "auditEvent.action = :action",
      "auditEvent.outcome = :outcome",
    ]);

    for (const call of calls) {
      expect(call.expression).not.toContain(actor);
      expect(call.expression).not.toContain("2026-01-01");
    }

    expect(calls[0].parameters).toEqual({ occurredFrom: from });
    expect(calls[1].parameters).toEqual({ occurredTo: to });
    expect(calls[2].parameters).toEqual({ actor });
    expect(calls[3].parameters).toEqual({ action: AuditAction.Login });
    expect(calls[4].parameters).toEqual({
      outcome: AuditOutcome.Failure,
    });
    expect(orderBy).toHaveBeenCalledWith(
      "auditEvent.occurredAt",
      "DESC",
    );
    expect(addOrderBy).toHaveBeenCalledWith("auditEvent.id", "DESC");
  });

  it("adds no criterion for omitted filters", async () => {
    const { service, calls } = serviceWithEvents([]);

    await service.query();

    expect(calls).toEqual([]);
  });
});

describe("audit event projection", () => {
  it("rebuilds metadata through the allowlist and drops secret values", async () => {
    const event = Object.assign(new AuditEvent(), {
      id: "42",
      occurredAt: new Date("2026-01-02T03:04:05.006Z"),
      actorStaffAccountId: "actor-id",
      actorLoginIdentifier: "admin@example.test",
      sourceIp: "127.0.0.1",
      action: "staff_account_updated",
      outcome: AuditOutcome.Success,
      metadata: {
        changedFields: [
          "displayName",
          "password",
          "passwordHash",
          "displayName",
        ],
        previousRole: StaffRole.Staff,
        newRole: StaffRole.Admin,
        previousStatus: "active",
        newStatus: "deactivated",
        password: "plaintext-must-not-leak",
        passwordHash: "$argon2id$secret",
        sessionToken: "session-secret",
        nested: { csrfToken: "csrf-secret" },
      },
    });
    const { service } = serviceWithEvents([event]);

    const [view] = await service.query({ actor: "actor-id" });

    expect(view).toEqual({
      id: "42",
      occurredAt: new Date("2026-01-02T03:04:05.006Z"),
      actorStaffAccountId: "actor-id",
      actorLoginIdentifier: "admin@example.test",
      sourceIp: "127.0.0.1",
      action: "staff_account_updated",
      outcome: AuditOutcome.Success,
      metadata: {
        changedFields: ["displayName", "password"],
        previousRole: StaffRole.Staff,
        newRole: StaffRole.Admin,
        previousStatus: "active",
        newStatus: "deactivated",
      },
    });

    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("plaintext-must-not-leak");
    expect(serialized).not.toContain("$argon2id$secret");
    expect(serialized).not.toContain("session-secret");
    expect(serialized).not.toContain("csrf-secret");
  });
});

describe("audit route and module wiring", () => {
  it("declares GET /activity-log with explicit Admin permission", () => {
    const handler = AuditController.prototype.list;

    expect(Reflect.getMetadata(PATH_METADATA, AuditController)).toBe(
      "activity-log",
    );
    expect(AUDIT_BASE_PATH).toBe("/activity-log");
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe("/");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(
      Reflect.getMetadata(PERMISSION_METADATA_KEY, handler),
    ).toBe(PERMISSION_MAP.admin);
    expect(PERMISSION_MAP.admin.roles).toEqual([StaffRole.Admin]);
  });

  it("passes the validated filter to the service", async () => {
    const expected = [
      {
        id: "1",
        occurredAt: new Date("2026-01-01T00:00:00.000Z"),
        actorStaffAccountId: null,
        actorLoginIdentifier: "admin@example.test",
        sourceIp: "127.0.0.1",
        action: "login",
        outcome: AuditOutcome.Success,
        metadata: {},
      },
    ];
    const audit = {
      query: jest.fn().mockResolvedValue(expected),
    };
    const controller = new AuditController(
      audit as unknown as AuditService,
    );

    await expect(
      controller.list({
        from: "2026-01-01",
        actor: "admin@example.test",
        action: "login",
        outcome: "success",
      }),
    ).resolves.toEqual(expected);

    expect(audit.query).toHaveBeenCalledWith({
      from: new Date(Date.UTC(2026, 0, 1, 0, 0, 0, 0)),
      actor: "admin@example.test",
      action: "login",
      outcome: "success",
    });
  });

  it("rejects invalid filters before invoking the service", async () => {
    const audit = { query: jest.fn() };
    const controller = new AuditController(
      audit as unknown as AuditService,
    );

    await expect(
      controller.list({ action: "login' OR '1'='1" }),
    ).rejects.toBeInstanceOf(AuditFilterValidationError);
    expect(audit.query).not.toHaveBeenCalled();
  });

  it("registers AuditModule without dropping AuthModule or StaffModule", () => {
    const dynamic = AppModule.register({} as never);
    const importedModules = (dynamic.imports ?? []).map((entry) => {
      if (typeof entry === "function") {
        return entry;
      }
      if (
        typeof entry === "object" &&
        entry !== null &&
        "module" in entry
      ) {
        return (entry as { readonly module?: unknown }).module;
      }
      return undefined;
    });

    expect(importedModules).toEqual(
      expect.arrayContaining([AuditModule, AuthModule, StaffModule]),
    );
  });
});