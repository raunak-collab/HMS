import { useMemo, useRef, useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Bot, X, Send, Sparkles, BookOpen, ArrowRight, MessageCircle,
  RotateCcw, ChevronRight
} from "lucide-react";

const WORKFLOWS = [
  {
    id: "booking-create", title: "Create a reservation", path: "/front-office/reservations",
    keywords: ["booking", "reservation", "new booking", "create booking", "walk in", "guest booking", "room book"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"],
    steps: [
      "Open Front Office → Reservations.",
      "Choose the new reservation action and enter the guest details.",
      "Select check-in/check-out dates, room type or room, and the applicable rate plan.",
      "Review the price and booking details, then save the reservation.",
      "Open the booking detail to review its confirmation and current status."
    ],
    note: "Availability and final price are validated by HMS when the reservation is saved. Do not promise a room until the booking is confirmed."
  },
  {
    id: "booking-cancel", title: "Cancel a reservation", path: "/front-office/reservations",
    keywords: ["cancel booking", "cancel reservation", "booking cancellation", "reservation cancellation", "cancel my booking"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"],
    steps: [
      "Open Front Office → Reservations and find the correct booking.",
      "Open the booking and verify the guest, dates and reservation reference.",
      "Review the cancellation terms and any applicable charges or refund policy.",
      "Use the cancellation action available on the booking and confirm only after the details are correct.",
      "Verify the booking status and any related financial records after cancellation."
    ],
    note: "Cancellation can affect availability and financial records. Do not promise a refund unless it has been approved and recorded through the supported payment process."
  },
  {
    id: "checkin", title: "Guest check-in", path: "/front-office/check-in",
    keywords: ["check in", "check-in", "arrival", "arrivals", "guest arrived", "checkin"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"],
    steps: [
      "Open Front Office → Check-in.",
      "Find the guest or reservation using the booking reference or guest details.",
      "Verify the reservation is Confirmed and check the guest, dates and room details.",
      "Complete the check-in action from the booking workflow.",
      "Confirm the booking status is now CheckedIn."
    ],
    note: "If the reservation or room is not eligible, resolve the displayed validation issue instead of bypassing it."
  },
  {
    id: "checkout", title: "Guest check-out", path: "/front-office/check-out",
    keywords: ["check out", "check-out", "departure", "departures", "checkout", "guest leaving"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"],
    steps: [
      "Open Front Office → Check-out.",
      "Search for the checked-in guest or booking.",
      "Review the folio, additional charges, invoices and outstanding balance.",
      "Record/verify payment according to the hotel's process.",
      "Complete check-out and verify the booking status is CheckedOut."
    ],
    note: "Only Admin and Manager can use the elevated auto-checkout workflow where enabled. Follow the permissions shown in the app."
  },
  {
    id: "calendar", title: "Reservation calendar", path: "/front-office/calendar",
    keywords: ["calendar", "reservation calendar", "booking calendar", "dates", "schedule"],
    roles: ["Admin", "Manager", "Receptionist"],
    steps: [
      "Open Front Office → Calendar.",
      "Choose the date range or navigate to the required day.",
      "Review reservations by date and room allocation.",
      "Open a reservation to inspect details or continue with an allowed action."
    ],
    note: "The calendar is a planning view. Always open the reservation before making a change."
  },
  {
    id: "room-rack", title: "Room rack and room status", path: "/front-office/room-rack",
    keywords: ["room rack", "room status", "available room", "occupied room", "vacant", "room matrix", "room allocation"],
    roles: ["Admin", "Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant"],
    steps: [
      "Open Front Office → Room Rack.",
      "Use the date and room filters to find the required room.",
      "Review its occupancy and operational status.",
      "Open the related booking or room record for more detail.",
      "Use the relevant room or housekeeping workflow to update status; do not change a room's status just to force availability."
    ]
  },
  {
    id: "guests", title: "Guest profiles and history", path: "/guests",
    keywords: ["guest", "guest profile", "guest history", "customer", "phone search", "guest details"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant"],
    steps: [
      "Open Guests.",
      "Search by guest name, phone number or available guest details.",
      "Open the matching profile and verify identity before using its information.",
      "Review the guest's reservation history and related records available to your role."
    ],
    note: "Guest information is tenant-specific and should only be accessed for legitimate hotel operations."
  },
  {
    id: "invoice", title: "Invoices and billing", path: "/billing",
    keywords: ["invoice", "billing", "bill", "folio", "tax invoice", "gst", "receipt"],
    roles: ["Admin", "Manager", "Accountant", "Receptionist"],
    steps: [
      "Open Billing or open the relevant reservation and its billing details.",
      "Select the correct guest/booking and review the charge lines.",
      "Verify room charges, restaurant/additional charges, discounts and applicable tax.",
      "Generate or open the invoice using the available billing action.",
      "Check the invoice total and status before sharing it with the guest."
    ],
    note: "HMS stores monetary values using the backend's financial calculations. Do not manually alter totals outside the supported workflow."
  },
  {
    id: "payments", title: "Record and review payments", path: "/billing",
    keywords: ["payment", "collect payment", "cash", "card", "upi", "refund", "outstanding", "receivable"],
    roles: ["Admin", "Manager", "Accountant", "Receptionist"],
    steps: [
      "Open Billing or the relevant booking's payment section.",
      "Confirm the guest, booking and amount due.",
      "Choose the supported payment method and enter the amount received.",
      "Save the payment and verify it appears in the booking/payment history.",
      "Recheck the outstanding balance and invoice status."
    ],
    note: "Do not record a payment until the hotel has actually received or verified it. Refunds and adjustments must follow the hotel's authorization process."
  },
  {
    id: "restaurant-order", title: "Restaurant orders", path: "/restaurant",
    keywords: ["restaurant", "food order", "order", "kitchen", "table order", "food", "room service"],
    roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"],
    steps: [
      "Open Restaurant.",
      "Select the relevant guest/checked-in booking or order context.",
      "Add menu items and quantities, then review the order.",
      "Save the order and follow its displayed status through service.",
      "Verify the order is associated with the correct guest or booking."
    ],
    note: "Restaurant access and order visibility depend on the user's role and booking status."
  },
  {
    id: "menu", title: "Manage restaurant menu", path: "/menu",
    keywords: ["menu", "menu item", "food item", "dish", "price menu", "restaurant menu"],
    roles: ["Admin", "Manager", "Restaurant"],
    steps: [
      "Open Menu.",
      "Review the existing menu items and categories.",
      "Use the available add/edit controls to maintain item details and prices.",
      "Save changes and verify the updated item is available to the restaurant workflow."
    ]
  },
  {
    id: "housekeeping", title: "Housekeeping workflow", path: "/housekeeping",
    keywords: ["housekeeping", "cleaning", "clean room", "dirty room", "room clean", "assign cleaner", "inspection"],
    roles: ["Admin", "Manager", "Housekeeping", "Receptionist"],
    steps: [
      "Open Housekeeping.",
      "Review rooms requiring cleaning or inspection.",
      "Open the room/task and review its current status and assignee.",
      "Update the task through the available housekeeping controls.",
      "Verify the room status reflects the actual operational condition."
    ],
    note: "A room should only be marked ready after the hotel's cleaning/inspection process is complete."
  },
  {
    id: "maintenance", title: "Report room maintenance", path: "/maintenance",
    keywords: ["maintenance", "repair", "broken", "out of order", "fault", "issue room"],
    roles: ["Admin", "Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant"],
    steps: [
      "Open Maintenance.",
      "Create or open the maintenance record for the affected room/equipment.",
      "Describe the issue clearly and set the available priority/status fields.",
      "Track the task until the repair is completed.",
      "Only return the room to sellable/available status after it is operational."
    ]
  },
  {
    id: "inventory", title: "Inventory management", path: "/inventory",
    keywords: ["inventory", "stock", "purchase", "item stock", "low stock", "consumable"],
    roles: ["Admin", "Manager", "Accountant", "Housekeeping", "Restaurant"],
    steps: [
      "Open Inventory.",
      "Search for the item and review its current stock and unit.",
      "Use the available stock or movement workflow to record the actual transaction.",
      "Review the updated balance and movement history."
    ],
    note: "Record real stock movements accurately; do not use inventory adjustments to hide discrepancies."
  },
  {
    id: "rate-plans", title: "Rate plans and pricing", path: "/rate-plans",
    keywords: ["rate plan", "pricing", "room price", "meal plan", "cancellation policy", "seasonal rate"],
    roles: ["Admin", "Manager"],
    steps: [
      "Open Rate Plans.",
      "Review the active plan, room type, meal inclusion and cancellation terms.",
      "Use the permitted management controls to create or update a plan.",
      "Verify the plan is active and correctly associated before using it for a reservation."
    ],
    note: "Rate-plan changes affect new reservations. Existing reservations use their saved pricing snapshots and overrides."
  },
  {
    id: "reports", title: "Understand management reports", path: "/reports",
    keywords: ["report", "reports", "revenue", "occupancy", "adr", "revpar", "sales", "analytics", "performance"],
    roles: ["Admin", "Manager", "Accountant"],
    steps: [
      "Open Reports.",
      "Choose the From and To dates and select the required trend granularity.",
      "Review revenue KPIs, revenue trend, room performance, restaurant sales and payment summaries.",
      "Use the table pagination controls to load additional rows where available.",
      "Compare figures using the methodology notes shown on the Reports page."
    ],
    note: "Reports use the selected date window and backend reporting rules. Check the displayed methodology before comparing figures."
  },
  {
    id: "employees", title: "Employee management", path: "/employees",
    keywords: ["employee", "staff", "team member", "employee details"],
    roles: ["Admin", "Manager"],
    steps: [
      "Open Employees.",
      "Search for the employee or use the available create action.",
      "Enter accurate employee details and save.",
      "Review the saved employee record."
    ]
  },
  {
    id: "users-roles", title: "Users and role permissions", path: "/users",
    keywords: ["user", "users", "role", "permission", "access", "staff login", "account"],
    roles: ["Admin", "Manager"],
    steps: [
      "Open Users.",
      "Select the relevant user or create a user through the available action.",
      "Assign only the role needed for the person's job responsibilities.",
      "Save and verify the user's status and role."
    ],
    note: "HMS enforces permissions on the backend too. Hiding a menu item is not a substitute for server authorization."
  },
  {
    id: "settings-branding", title: "Hotel settings and branding", path: "/settings",
    keywords: ["settings", "branding", "logo", "primary color", "accent color", "hotel name", "theme"],
    roles: ["Admin"],
    steps: [
      "Open Settings.",
      "Review the hotel profile and branding options available to your role.",
      "Update the hotel details, logo or brand colors as required.",
      "Save changes and verify the workspace reflects the hotel's branding."
    ],
    note: "Each hotel's branding and workspace data are isolated from other hotels."
  },
  {
    id: "channel-manager", title: "Channel Manager setup", path: "/channels",
    keywords: ["channel", "channel manager", "booking.com", "booking com", "expedia", "ota", "mapping", "sync", "credentials"],
    roles: ["Admin", "Manager"],
    steps: [
      "Open Channel Manager.",
      "Review the provider's setup/readiness status and hotel/property configuration.",
      "Configure the external property details and map the HMS room types.",
      "Map the relevant HMS rate plans to the provider's plans.",
      "Configure credentials securely and verify the provider connection before attempting live synchronization."
    ],
    note: "Do not treat a saved mapping as proof of a live OTA connection. Live synchronization requires valid provider credentials and an enabled, verified connection."
  },
];

const QUICK_PROMPTS = [
  "How do I create a new booking?",
  "Explain guest check-in",
  "How do I generate an invoice?",
  "How does housekeeping work?",
  "How do I understand Reports?",
];

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findWorkflow(question) {
  const q = normalize(question);
  if (!q) return null;
  const tokens = q.split(/\s+/).filter((word) => word.length > 2);
  let best = null;
  let bestScore = 0;
  for (const item of WORKFLOWS) {
    let score = 0;
    for (const keyword of item.keywords) {
      const key = normalize(keyword);
      if (q.includes(key)) score += key.includes(" ") ? 5 : 3;
      else if (tokens.includes(key)) score += 2;
    }
    for (const word of normalize(item.title).split(" ")) {
      if (word.length > 3 && tokens.includes(word)) score += 1;
    }
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return bestScore >= 3 ? best : null;
}

function makeAnswer(question, role) {
  const q = normalize(question);
  if (/^(hi|hello|hey|namaste|hii)$/.test(q)) {
    return {
      title: "Welcome to HMS",
      body: "Namaste! Main aapko HMS ke workflows samjha sakta hoon. Booking, check-in, billing, housekeeping, restaurant, reports ya settings ke baare mein poochhein.",
    };
  }
  if (q.includes("what can you do") || q.includes("help") || q.includes("features")) {
    return {
      title: "I can guide you through HMS",
      body: "Main Front Office, Reservations, Rooms, Guests, Billing, Payments, Restaurant, Housekeeping, Inventory, Maintenance, Rate Plans, Reports, Users, Settings aur Channel Manager ke workflows explain kar sakta hoon. Aap apna task simple words mein likhein.",
    };
  }
  const item = findWorkflow(question);
  if (!item) {
    return {
      title: "I need a little more detail",
      body: "Is sawal ka exact workflow meri current HMS guide mein match nahi hua. Aap module ka naam aur task bata dein, jaise “Front Office mein booking cancel kaise karun?” Main unsupported steps guess nahi karunga.",
    };
  }
  const allowed = role === "Admin" || item.roles.includes(role);
  return {
    title: item.title,
    body: allowed
      ? item.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")
      : `Is workflow ke liye current role (${role || "Unknown"}) ko guide mein access listed nahi hai. Aap apne hotel Admin/Manager se required permission confirm karein.`,
    note: allowed ? item.note : "Permissions are enforced by HMS. The assistant cannot grant access or bypass role restrictions.",
    route: allowed ? item.path : null,
    routeLabel: allowed ? "Open this section" : null,
  };
}

export default function HMSGuideAssistant({ role }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [showTopics, setShowTopics] = useState(true);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  const currentModule = useMemo(() => {
    const path = location.pathname;
    return WORKFLOWS.find((item) => path === item.path || (item.path !== "/" && path.startsWith(`${item.path}/`)));
  }, [location.pathname]);

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open]);

  function ask(value) {
    const text = String(value || "").trim();
    if (!text) return;
    const answer = makeAnswer(text, role);
    setMessages((current) => [
      ...current,
      { id: `${Date.now()}-u`, from: "user", text },
      { id: `${Date.now()}-a`, from: "assistant", ...answer },
    ]);
    setQuestion("");
    setShowTopics(false);
  }

  function resetChat() {
    setMessages([]);
    setQuestion("");
    setShowTopics(true);
  }

  return (
    <div className="hms-guide">
      <button
        type="button"
        className="hms-guide-trigger"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close HMS guidance assistant" : "Open HMS guidance assistant"}
        aria-expanded={open}
        title="HMS Guidance Assistant"
      >
        {open ? <X size={18} /> : <Bot size={19} />}
        <span className="hms-guide-trigger-label">HMS Guide</span>
        <span className="hms-guide-online-dot" />
      </button>

      {open && (
        <>
          <button className="hms-guide-backdrop" type="button" aria-label="Close assistant" onClick={() => setOpen(false)} />
          <section className="hms-guide-panel" role="dialog" aria-modal="false" aria-label="HMS Guidance Assistant">
            <header className="hms-guide-header">
              <div className="hms-guide-avatar"><Bot size={21} /></div>
              <div className="min-w-0 flex-1">
                <div className="hms-guide-heading">HMS Assistant <Sparkles size={13} /></div>
                <p>Workflow guidance · {role || "HMS user"}</p>
              </div>
              <button type="button" className="hms-guide-icon-button" onClick={resetChat} title="Start a new conversation" aria-label="Start a new conversation"><RotateCcw size={16} /></button>
              <button type="button" className="hms-guide-icon-button" onClick={() => setOpen(false)} title="Close assistant" aria-label="Close assistant"><X size={18} /></button>
            </header>

            <div className="hms-guide-context">
              <BookOpen size={14} />
              {currentModule ? `Current section: ${currentModule.title}` : "Ask about any HMS module or workflow"}
            </div>

            <div className="hms-guide-messages" ref={listRef}>
              {messages.length === 0 && (
                <div className="hms-guide-welcome">
                  <div className="hms-guide-welcome-icon"><MessageCircle size={20} /></div>
                  <h3>Namaste! How can I help?</h3>
                  <p>Main aapko HMS use karne ke step-by-step instructions de sakta hoon. Aap apna task poochhein.</p>
                  {showTopics && (
                    <div className="hms-guide-prompts">
                      <span>TRY ASKING</span>
                      {QUICK_PROMPTS.map((prompt) => (
                        <button type="button" key={prompt} onClick={() => ask(prompt)}>
                          {prompt}<ChevronRight size={14} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {messages.map((message) => (
                <div key={message.id} className={`hms-guide-message hms-guide-message-${message.from}`}>
                  {message.from === "assistant" && <div className="hms-guide-message-avatar"><Bot size={15} /></div>}
                  <div className="hms-guide-bubble">
                    {message.title && <strong>{message.title}</strong>}
                    <p className="hms-guide-answer">{message.text || message.body}</p>
                    {message.note && <div className="hms-guide-note">{message.note}</div>}
                    {message.route && (
                      <button type="button" className="hms-guide-route" onClick={() => { navigate(message.route); setOpen(false); }}>
                        {message.routeLabel}<ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form className="hms-guide-compose" onSubmit={(event) => { event.preventDefault(); ask(question); }}>
              <input
                ref={inputRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask about an HMS workflow..."
                aria-label="Ask HMS Assistant"
                maxLength={500}
              />
              <button type="submit" disabled={!question.trim()} aria-label="Send question"><Send size={17} /></button>
            </form>
            <p className="hms-guide-disclaimer">Guidance only · No bookings, payments or settings are changed by this assistant.</p>
          </section>
        </>
      )}
    </div>
  );
}
