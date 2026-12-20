const SUPPORTED_PROVIDERS = [
  "BookingCom",
  "Expedia",
];

const ADAPTER_MODES = [
  "mock",
  "live",
];

export function defineProviderAdapter({
  provider,
  authenticate,
  mode = "mock",
}) {
  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    throw new Error("Unsupported channel provider.");
  }

  if (typeof authenticate !== "function") {
    throw new Error(
      "Provider adapter must implement authenticate()."
    );
  }

  if (!ADAPTER_MODES.includes(mode)) {
    throw new Error("Invalid provider adapter mode.");
  }

  return Object.freeze({
    provider,
    mode,
    authenticate,
  });
}

export function validateAuthenticationResult(result) {
  if (
    !result ||
    typeof result !== "object" ||
    result.authenticated !== true ||
    typeof result.accessToken !== "string" ||
    result.accessToken.length === 0 ||
    !(result.expiresAt instanceof Date) ||
    Number.isNaN(result.expiresAt.getTime())
  ) {
    throw new Error(
      "Provider returned an invalid authentication result."
    );
  }

  return {
    authenticated: true,
    accessToken: result.accessToken,
    tokenType: result.tokenType || "Bearer",
    expiresAt: result.expiresAt,
  };
}