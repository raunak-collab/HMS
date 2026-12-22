import { useNavigate } from "react-router-dom";
import { BookingForm } from "../components/BookingForm.jsx";

export default function ReservationGuest() {
  const navigate = useNavigate();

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
        type="Reservation" // First letter must capital.
        checkIn={false}
        onSaved={handleSaved}
      />
    </div>
  );
}