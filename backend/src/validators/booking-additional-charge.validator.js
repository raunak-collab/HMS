import {
    requireFields,
    str,
    decimal,
    oneOf,
    dateOnly,
} from "./common.js";
import { badRequest } from "../middleware/error.js"; 7

export const ADDITIONAL_CHARGE_TYPES = [
    "ExtraAdult",
    "ExtraChild",
    "EarlyCheckIn",
    "LateCheckout",
    "DayUse",
    "Custom",
];

function optionalText(body, key, max = 255) {
    if (body[key] === undefined) return undefined;
    if (body[key] === null) return null;
    return str(body[key], key, { min: 1, max });
}

function optionalDate(body, key) {
    if (body[key] === undefined) return undefined;
    if (body[key] === null || body[key] === "") return null;
    return dateOnly(body[key], key);
}

export function validateCreateAdditionalCharge(body = {}) {
    requireFields(body, [
        "charge_type",
        "description",
        "quantity",
        "unit_price",
        "reason",
    ]);

    return {
        charge_type: oneOf(
            body.charge_type,
            "charge_type",
            ADDITIONAL_CHARGE_TYPES
        ),
        description: str(body.description, "description", {
            min: 1,
            max: 255,
        }),
        charge_date: optionalDate(body, "charge_date") ?? null,
        quantity: decimal(body.quantity, "quantity", { min: 0.01 }),
        unit_price: decimal(body.unit_price, "unit_price", { min: 0 }),
        notes:
            body.notes == null
                ? null
                : str(body.notes, "notes", { max: 2000 }),
        reason: str(body.reason, "reason", { min: 3, max: 1000 }),
    };
}

export function validateUpdateAdditionalCharge(body = {}) {
    requireFields(body, ["reason"]);

    const result = {
        reason: str(body.reason, "reason", { min: 3, max: 1000 }),
    };

    if (body.charge_type !== undefined) {
        result.charge_type = oneOf(
            body.charge_type,
            "charge_type",
            ADDITIONAL_CHARGE_TYPES
        );
    }

    if (body.description !== undefined) {
        result.description = str(body.description, "description", {
            min: 1,
            max: 255,
        });
    }

    if (body.charge_date !== undefined) {
        result.charge_date = optionalDate(body, "charge_date");
    }

    if (body.quantity !== undefined) {
        result.quantity = decimal(body.quantity, "quantity", { min: 0.01 });
    }

    if (body.unit_price !== undefined) {
        result.unit_price = decimal(body.unit_price, "unit_price", {
            min: 0,
        });
    }

    if (body.notes !== undefined) {
        result.notes =
            body.notes === null
                ? null
                : str(body.notes, "notes", { max: 2000 });
    }

    const hasChange = Object.keys(result).some((key) => key !== "reason");

    if (!hasChange) {
        throw new Error("At least one charge field must be provided.");
    }

    if (!Object.keys(result).some((key) => key !== "reason")) {
        throw badRequest("At least one charge field must be provided.");
    }

    return result;
}

export function validateVoidAdditionalCharge(body = {}) {
    requireFields(body, ["reason"]);

    return {
        reason: str(body.reason, "reason", { min: 3, max: 1000 }),
    };
}
