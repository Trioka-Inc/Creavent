import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiCreatedResponse } from '@nestjs/swagger';
import {
  applicationsToggleSchema,
  cancelEventSchema,
  eventOrderingSchema,
  createdEventSchema,
  createEventSchema,
  eventDetailsSchema,
  eventPaymentsSchema,
  eventPolicySchema,
  eventRequirementsSchema,
  eventSetupSchema,
  eventTypeSchema,
  organizerEventsSchema,
  publicFloorPlanSchema,
  slotRowSchema,
  slotSchema,
  setAsideSchema,
  slotSettingsSchema,
  venuePinSchema,
} from '@creavent/shared';
import { z } from 'zod';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { EventLifecycleService } from './event-lifecycle.service.js';
import { EventSlotsService } from './event-slots.service.js';
import { OrganizerEventsService } from './organizer-events.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

@Controller()
@UseGuards(AuthGuard)
export class OrganizerEventsController {
  constructor(
    private readonly events: OrganizerEventsService,
    private readonly slots: EventSlotsService,
    private readonly lifecycle: EventLifecycleService,
  ) {}

  @Get('event-types')
  @ResponseSchema(z.object({ eventTypes: z.array(eventTypeSchema) }))
  async eventTypes() {
    return { eventTypes: await this.events.eventTypes() };
  }

  @Post('organizer/events')
  @ApiCreatedResponse({ standardSchema: createdEventSchema })
  create(@CurrentUser() user: SessionUser, @Body({ schema: createEventSchema }) body: z.output<typeof createEventSchema>) {
    return this.events.create(user.id, body);
  }

  @Get('organizer/events')
  @ResponseSchema(organizerEventsSchema)
  list(@CurrentUser() user: SessionUser) {
    return this.events.list(user.id);
  }

  @Get('organizer/events/:id')
  @ResponseSchema(eventSetupSchema)
  setup(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.events.setup(user.id, id);
  }

  @Delete('organizer/events/:id')
  @HttpCode(204)
  async deleteDraft(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.events.deleteDraft(user.id, id);
  }

  @Put('organizer/events/:id/details')
  @ResponseSchema(eventSetupSchema)
  details(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: eventDetailsSchema }) body: z.output<typeof eventDetailsSchema>,
  ) {
    return this.events.updateDetails(user.id, id, body);
  }

  @Put('organizer/events/:id/venue-pin')
  @ResponseSchema(eventSetupSchema)
  venuePin(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: venuePinSchema }) body: z.output<typeof venuePinSchema>,
  ) {
    return this.events.updateVenuePin(user.id, id, body);
  }

  @Put('organizer/events/:id/requirements')
  @ResponseSchema(eventSetupSchema)
  requirements(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: eventRequirementsSchema }) body: z.output<typeof eventRequirementsSchema>,
  ) {
    return this.events.updateRequirements(user.id, id, body);
  }

  @Put('organizer/events/:id/policy')
  @ResponseSchema(eventSetupSchema)
  policy(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: eventPolicySchema }) body: z.output<typeof eventPolicySchema>,
  ) {
    return this.events.updatePolicy(user.id, id, body);
  }

  @Put('organizer/events/:id/payments')
  @ResponseSchema(eventSetupSchema)
  payments(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: eventPaymentsSchema }) body: z.output<typeof eventPaymentsSchema>,
  ) {
    return this.events.updatePayments(user.id, id, body);
  }

  @Post('organizer/events/:id/slots')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  addSlot(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: slotSchema }) body: z.output<typeof slotSchema>) {
    return this.slots.add(user.id, id, body);
  }

  @Post('organizer/events/:id/slots/row')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  addRow(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: slotRowSchema }) body: z.output<typeof slotRowSchema>) {
    return this.slots.addRow(user.id, id, body);
  }

  @Patch('organizer/events/:id/slots/:slotId')
  @ResponseSchema(eventSetupSchema)
  updateSlot(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @Body({ schema: slotSchema }) body: z.output<typeof slotSchema>,
  ) {
    return this.slots.update(user.id, id, slotId, body);
  }

  @Delete('organizer/events/:id/slots/:slotId')
  @ResponseSchema(eventSetupSchema)
  removeSlot(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Param('slotId', ParseUUIDPipe) slotId: string) {
    return this.slots.remove(user.id, id, slotId);
  }

  @Put('organizer/events/:id/slots/:slotId/set-aside')
  @ResponseSchema(eventSetupSchema)
  setAside(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @Body({ schema: setAsideSchema }) body: z.output<typeof setAsideSchema>,
  ) {
    return this.slots.setAside(user.id, id, slotId, body);
  }

  @Put('organizer/events/:id/slot-settings')
  @ResponseSchema(eventSetupSchema)
  slotSettings(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: slotSettingsSchema }) body: z.output<typeof slotSettingsSchema>,
  ) {
    return this.slots.settings(user.id, id, body);
  }

  @UseGuards(EventShopGuard)
  @Put('organizer/events/:id/ordering')
  @ResponseSchema(eventSetupSchema)
  ordering(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: eventOrderingSchema }) body: z.output<typeof eventOrderingSchema>,
  ) {
    return this.events.updateOrdering(user.id, id, body.enabled);
  }

  @Put('organizer/events/:id/public-floor-plan')
  @ResponseSchema(eventSetupSchema)
  publicFloorPlan(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: publicFloorPlanSchema }) body: z.output<typeof publicFloorPlanSchema>,
  ) {
    return this.slots.publicFloorPlan(user.id, id, body);
  }

  @Post('organizer/events/:id/open')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  open(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.events.open(user.id, id);
  }

  @Post('organizer/events/:id/announce')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  async announce(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.lifecycle.announce(user.id, id);
    return this.events.setup(user.id, id);
  }

  @Post('organizer/events/:id/undo-announce')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  async undoAnnounce(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.lifecycle.undoAnnounce(user.id, id);
    return this.events.setup(user.id, id);
  }

  @Post('organizer/events/:id/cancel')
  @ApiCreatedResponse({ standardSchema: eventSetupSchema })
  @ResponseSchema(eventSetupSchema)
  async cancel(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: cancelEventSchema }) body: z.output<typeof cancelEventSchema>,
  ) {
    await this.lifecycle.cancel(user.id, id, body.reason);
    return this.events.setup(user.id, id);
  }

  @Put('organizer/events/:id/applications')
  @ResponseSchema(eventSetupSchema)
  applications(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: applicationsToggleSchema }) body: z.output<typeof applicationsToggleSchema>,
  ) {
    return this.events.setApplications(user.id, id, body.open);
  }
}
