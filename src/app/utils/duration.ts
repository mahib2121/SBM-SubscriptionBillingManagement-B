const UNIT_MS: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
};

/**
 * Converts a duration like "15m", "1d", "7d" or "3600" (seconds) to milliseconds.
 * Uses the same notation as jsonwebtoken's expiresIn.
 */
export const durationToMs = (value: string): number => {
    const match = /^(\d+)\s*([smhdw])?$/i.exec(value.trim());
    if (!match) {
        throw new Error(`Invalid duration "${value}". Use a number of seconds or e.g. 15m, 1d, 7d.`);
    }
    const amount = Number(match[1]);
    const unit = (match[2] ?? "s").toLowerCase();
    return amount * UNIT_MS[unit];
};
