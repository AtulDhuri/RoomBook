import { LayoutViewModel } from "../common/views/view-models";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { Payment } from "../payments/payment.entity";
import { PaymentBalanceProjection } from "../payments/payment.service";
import { Room } from "../rooms/room.entity";
import { AvailableRoom } from "./availability.service";
import { BookingListViewModel } from "./booking-list-view.service";
import { BookingExtensionReview, BookingModificationReview, EarlyCheckOutReview } from "./booking-modification.service";
import { BookingWithDetails } from "./booking-query.service";
import { CancellationAssessment } from "./cancellation.service";
import { FoodNoteView } from "./food-note.service";

export interface BookingListPageModel extends LayoutViewModel, BookingListViewModel {}

export interface AvailabilityPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly searched: boolean;
  readonly availableRooms: readonly AvailableRoom[];
  readonly rooms: readonly AvailableRoom[];
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly occupants: string;
  };
}

export interface AdvanceBookingPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly guests: readonly Guest[];
  readonly rooms: readonly Room[];
  readonly cancellationPolicies: readonly CancellationPolicy[];
  readonly policies: readonly CancellationPolicy[];
  readonly form: {
    readonly guestId: string;
    readonly roomId: string;
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly adultCount: string;
    readonly childCount: string;
    readonly cancellationPolicyId: string;
  };
}

export interface WalkInBookingPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly guests: readonly Guest[];
  readonly rooms: readonly Room[];
  readonly cancellationPolicies: readonly CancellationPolicy[];
  readonly policies: readonly CancellationPolicy[];
  readonly form: {
    readonly guestId: string;
    readonly roomId: string;
    readonly departureDate: string;
    readonly adultCount: string;
    readonly childCount: string;
    readonly cancellationPolicyId: string;
  };
}

export interface BookingDetailPageModel extends LayoutViewModel {
  readonly canMarkNoShow: boolean;
  readonly tax: { readonly name: string; readonly amount: string } | null;
  readonly pageTitle: string;
  readonly canAdjustPrice: boolean;
  readonly booking: BookingWithDetails;
  readonly balance: PaymentBalanceProjection;
  readonly payments: readonly Payment[];
  readonly foodNotes: readonly FoodNoteView[];
  readonly hasOutstandingBalance: boolean;
  readonly hasOverpayment: boolean;
}

export interface CheckOutPageModel extends LayoutViewModel {
  readonly overdue: boolean;
  readonly pageTitle: string;
  readonly formAction: string;
  readonly booking: BookingWithDetails;
  readonly csrfToken?: string;
}

export interface CancellationPreviewPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly assessment: CancellationAssessment;
  readonly csrfToken?: string;
}

export interface BookingEditPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly currentRoomId: string;
  readonly rooms: readonly Room[];
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly roomId: string;
  };
}

export interface BookingEditReviewPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly editHref: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: BookingModificationReview;
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly roomId: string;
  };
}

export interface BookingExtendPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly currentDepartureDate: string;
  readonly form: { readonly departureDate: string };
}

export interface BookingExtendReviewPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly extendHref: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: BookingExtensionReview;
  readonly form: { readonly departureDate: string };
}

export interface EarlyCheckOutPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: EarlyCheckOutReview;
}
