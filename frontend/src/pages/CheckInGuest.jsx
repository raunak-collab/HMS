
import { useNavigate } from "react-router-dom";
import { BookingForm } from "../components/BookingForm";

export default function CheckInGuest() {
  const navigate = useNavigate();

  function handleSaved(bookingId, action, checkinError) {
    navigate("/front-office/check-in", {
      replace: true,
      state: {
        focusBookingId: bookingId,
        frontDeskAction: action,
        checkinError: checkinError || null,
      },
    });
  }

  return (
    <div className="min-h-full space-y-5">
      <BookingForm
        type="Check-In" // First letter must capital.
        checkIn
        onSaved={handleSaved}
      />
    </div>
  );
}
