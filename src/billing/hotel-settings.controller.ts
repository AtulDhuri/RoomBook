import { Body, Controller, Get, Post, Query, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { Roles } from "../auth/permissions";
import { sourceIpForRequest } from "../auth/request-context";
import { getRequestSession } from "../auth/session.middleware";
import { PropertySettingsService } from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { billingLayout } from "./billing-layout";
import { parseHotelDetails } from "./hotel-details.dto";
import { HotelSettingsService } from "./hotel-settings.service";
import { DEFAULT_TAX_RULE, parseTaxRule } from "./tax";

@Controller()
export class HotelSettingsController {
  constructor(
    private readonly settings: PropertySettingsService,
    private readonly hotelSettings: HotelSettingsService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("settings")
  @Roles(StaffRole.Admin)
  @Render("settings/hotel")
  async hotelForm(@Req() request: Request, @Query("saved") saved?: unknown) {
    const session = getRequestSession(request);
    return {
      ...billingLayout(session, "/settings", session ? this.csrf.createToken(session) : ""),
      pageTitle: "Hotel details and tax",
      ...(await this.settingsModel()),
      ...(saved === "1" ? { feedback: { kind: "success", text: "Hotel details saved." } } : {}),
    };
  }

  @Post("settings")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async saveHotel(@Body() body: unknown, @Req() request: Request, @Res() response: Response): Promise<void> {
    const details = parseHotelDetails(body);
    const session = getRequestSession(request);
    await this.hotelSettings.updateHotelDetails(details, {
      sourceIp: sourceIpForRequest(request),
      actorStaffAccountId: session?.staffAccountId ?? null,
    });
    response.redirect(303, "/settings?saved=1");
  }

  private async settingsModel() {
    const hotel = await this.settings.getSettings();
    const rule = parseTaxRule(hotel.taxRule) ?? DEFAULT_TAX_RULE;
    return {
      hotel,
      tax: {
        mode: rule.mode,
        name: rule.name,
        percent: String(rule.rate / 100),
        freeUpTo: String(rule.freeUpTo),
        highAbove: String(rule.highAbove),
        highPercent: String(rule.highRate / 100),
      },
    };
  }
}
