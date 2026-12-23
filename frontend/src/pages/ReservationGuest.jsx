import { useNavigate, useSearchParams } from "react-router-dom";
import { BookingForm } from "../components/BookingForm.jsx";

export default function ReservationGuest() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialRoomType = searchParams.get("room_type") || "";
  const initialCheckIn = searchParams.get("check_in") || undefined;
  const initialCheckOut = searchParams.get("check_out") || undefined;

  function handleSaved(bookingId, action, checkinError, groupInfo) {
    navigate("/front-office/reservations", {
      replace: true,
      state: {
        focusBookingId: bookingId,
        frontDeskAction: action,
        checkinError: checkinError || null,
        groupInfo: groupInfo || null,
      },
    });
  }

  return (
    <div className="min-h-full space-y-5">
      <BookingForm
        type="Reservation"
        checkIn={false}
        initialRoomType={initialRoomType}
        initialCheckIn={initialCheckIn}
        initialCheckOut={initialCheckOut}
        onSaved={handleSaved}
      />
    </div>
  );
}
