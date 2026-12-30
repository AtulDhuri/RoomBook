import { Body, Controller, Param, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CsrfProtected } from "../auth/csrf.guard";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { parseBookingId } from "../bookings/booking.dto";
import { StaffRole } from "../staff/staff-account.entity";
import { InvoiceService } from "./invoice.service";

@Controller()
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}
  @Post("bookings/:id/invoice")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async issue(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const id = parseBookingId(rawId);
    const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const single = record.rooms === "one";
    const session = getRequestSession(request)!;
    await this.invoices.issue(id, single, {
      staffAccountId: session.staffAccountId!,
      sourceIp: request.ip ?? request.socket.remoteAddress ?? "unknown",
    });
    response.redirect(303, `/bookings/${id}/bill`);
  }
}
