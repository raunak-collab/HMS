import {
  defineProviderAdapter,
} from "./provider-adapter.js";

const TOKEN_URL =
  "https://connectivity-authentication.booking.com/token-based-authentication/exchange";

export function createBookingComAdapter({
  fetchImpl = fetch,
} = {}) {
  return defineProviderAdapter({
    provider: "BookingCom",
    mode: "live",

    async authenticate(credentials) {
      if (
        !credentials ||
        typeof credentials.clientId !== "string" ||
        !credentials.clientId.trim() ||
        typeof credentials.clientSecret !== "string" ||
        !credentials.clientSecret.trim()
      ) {
        throw new Error(
          "Booking.com client credentials are missing."
        );
      }

      let response;

      try {
        response = await fetchImpl(TOKEN_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
          },
          body: JSON.stringify({
            client_id: credentials.clientId,
            client_secret: credentials.clientSecret,
          }),
        });
      } catch {
        throw new Error(
          "Booking.com authentication request failed."
        );
      }

      if (!response.ok) {
        throw new Error(
          "Booking.com authentication was rejected."
        );
      }

      let data;

      try {
        data = await response.json();
      } catch {
        throw new Error(
          "Booking.com returned an invalid response."
        );
      }

      if (
        !data ||
        typeof data.jwt !== "string" ||
        !data.jwt.trim()
      ) {
        throw new Error(
          "Booking.com returned an invalid access token."
        );
      }

      return {
        authenticated: true,
        accessToken: data.jwt,
        tokenType: "Bearer",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      };
    },
  });
}