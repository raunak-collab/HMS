import axios from "axios";

const publicApi = axios.create({
  baseURL: "/api",
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

export async function getPublicHotel(slug) {
  const response = await publicApi.get(
    `/public/hotels/${encodeURIComponent(slug)}`
  );

  return response.data?.hotel ?? response.data;
}

export async function getPublicAvailability(slug, filters) {
  const response = await publicApi.get(
    `/public/hotels/${encodeURIComponent(slug)}/availability`,
    {
      params: filters,
    }
  );

  return response.data;
}

export function getPublicError(error) {
  if (error.response?.data?.message) {
    return error.response.data.message;
  }

  if (error.code === "ECONNABORTED") {
    return "The request took too long. Please try again.";
  }

  if (!error.response) {
    return "Unable to connect to the booking server. Please try again.";
  }

  return "Something went wrong. Please try again.";
}

export function formatPrice(value) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) return "Price unavailable";

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getNights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;

  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);

  return Math.round((end - start) / 86400000);
}

export async function createPublicReservation(slug, payload) {
  const response = await publicApi.post(
    `/public/hotels/${encodeURIComponent(slug)}/reservations`,
    payload
  );

  return response.data;
}

export async function lookupPublicReservation(slug, payload) {
  const response = await publicApi.post(
    `/public/hotels/${encodeURIComponent(slug)}/reservations/lookup`,
    payload
  );

  return response.data?.reservation;
}